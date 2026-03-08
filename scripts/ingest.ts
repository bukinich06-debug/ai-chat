/**
 * Ingest script: read JSON chunks → get embeddings from Ollama → store in PostgreSQL.
 * Usage: npm run ingest [path-to-chunks.json]
 * Default path: ./chunks.json
 *
 * Required env: DATABASE_URL (from .env / .env.local when running via npm run ingest).
 * Optional: OLLAMA_HOST, EMBED_MODEL
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { Client } from "pg";

// Load .env and .env.local so DATABASE_URL etc. are set when running via tsx (not Next.js)
function loadEnv(): void {
  const root = resolve(process.cwd());
  for (const name of [".env", ".env.local"]) {
    const path = resolve(root, name);
    if (!existsSync(path)) continue;
    const raw = readFileSync(path, "utf-8");
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const value = trimmed.slice(eq + 1).trim();
      if (key && process.env[key] === undefined) {
        process.env[key] = value.replace(/^["']|["']$/g, "");
      }
    }
  }
}
loadEnv();

const OLLAMA_HOST = process.env.OLLAMA_HOST ?? "http://localhost:11434";
const EMBED_MODEL = process.env.EMBED_MODEL ?? "nomic-embed-text";
const BATCH_SIZE = 32;

type ChunkInput = { text?: string; content?: string };
type NormalizedChunk = { content: string };

function loadChunks(filePath: string): NormalizedChunk[] {
  const raw = readFileSync(filePath, "utf-8");
  const data = JSON.parse(raw) as unknown;
  const arr = Array.isArray(data) ? data : (data as { chunks?: unknown[] }).chunks;
  if (!Array.isArray(arr)) {
    throw new Error("JSON must be an array of chunks or { chunks: [...] }");
  }
  return arr.map((item: ChunkInput) => {
    const content = (item.text ?? item.content ?? "").trim();
    if (!content) throw new Error("Each chunk must have 'text' or 'content'");
    return { content };
  });
}

async function getEmbeddings(inputs: string[]): Promise<number[][]> {
  const res = await fetch(`${OLLAMA_HOST}/api/embed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: EMBED_MODEL, input: inputs }),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Ollama embed failed ${res.status}: ${t}`);
  }
  const json = (await res.json()) as { embeddings: number[][] };
  return json.embeddings;
}

function toVectorLiteral(embedding: number[]): string {
  return "[" + embedding.join(",") + "]";
}

async function main() {
  const filePath = resolve(process.argv[2] ?? "chunks.json");
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("Set DATABASE_URL");
    process.exit(1);
  }

  console.log("Loading chunks from", filePath);
  const chunks = loadChunks(filePath);
  console.log("Loaded", chunks.length, "chunks. Embed model:", EMBED_MODEL);

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  let inserted = 0;
  for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
    const batch = chunks.slice(i, i + BATCH_SIZE);
    const texts = batch.map((c) => c.content);
    const embeddings = await getEmbeddings(texts);
    for (let j = 0; j < batch.length; j++) {
      const content = batch[j].content;
      const vec = toVectorLiteral(embeddings[j]);
      await client.query(
        "INSERT INTO chunks (content, embedding) VALUES ($1, $2::vector)",
        [content, vec]
      );
      inserted++;
    }
    console.log("Inserted", inserted, "/", chunks.length);
  }

  await client.end();
  console.log("Done. Total rows:", inserted);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
