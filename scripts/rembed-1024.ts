/**
 * Re-embed script for E5 (1024-dim): read chunks from table `chunks` → get embeddings
 * from external embed service (intfloat/multilingual-e5-large-instruct, role: passage)
 * → insert into table `chunks_1024`. Does not touch the original table.
 * Usage: npm run rembed:1024
 *
 * Creates chunks_1024 automatically if it does not exist.
 *
 * Required env: DATABASE_URL
 * Optional: EMBED_SERVICE_URL (default http://127.0.0.1:8000)
 *
 * Expects embed service: POST { "text": "...", "role": "passage" } → "embedding": number[] or "embeddings": number[][]
 * (1024-dim for multilingual-e5-large-instruct)
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { Client } from "pg";
import { toVectorLiteral } from "../lib/vector-search";

const EMBED_DIM = 1024;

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

const EMBED_SERVICE_URL = (process.env.EMBED_SERVICE_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
const EMBED_PATH = `${EMBED_SERVICE_URL}/embed`;

type EmbedResponse =
  | { embedding: number[] }
  | { embeddings: number[][] };

async function getEmbedding(text: string): Promise<number[]> {
  const res = await fetch(EMBED_PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, role: "passage" }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Embed service error ${res.status}: ${body}`);
  }
  const json = (await res.json()) as EmbedResponse;
  let embedding: number[];
  if (Array.isArray((json as { embedding?: number[] }).embedding)) {
    embedding = (json as { embedding: number[] }).embedding;
  } else if (Array.isArray((json as { embeddings?: number[][] }).embeddings)) {
    const arr = (json as { embeddings: number[][] }).embeddings;
    if (arr.length === 0) throw new Error("Embed service returned empty embeddings array");
    embedding = arr[0];
  } else {
    throw new Error("Embed response must contain 'embedding' or 'embeddings'");
  }
  if (embedding.length !== EMBED_DIM) {
    throw new Error(
      `Embed service returned vector length ${embedding.length}, expected ${EMBED_DIM} (multilingual-e5-large-instruct)`
    );
  }
  return embedding;
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("Set DATABASE_URL in .env");
    process.exit(1);
  }

  console.log("Re-embed (1024): reading from chunks, writing to chunks_1024, embed service:", EMBED_PATH);

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  const tableCheck = await client.query(
    "SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'chunks_1024'"
  );
  if (tableCheck.rows.length === 0) {
    console.log("Creating table chunks_1024...");
    await client.query(`
      CREATE TABLE chunks_1024 (
        id         SERIAL PRIMARY KEY,
        content    TEXT NOT NULL,
        embedding  vector(1024) NOT NULL,
        metadata   JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await client.query(`
      CREATE INDEX chunks_1024_embedding_hnsw_idx
        ON chunks_1024 USING hnsw (embedding vector_cosine_ops)
        WITH (m = 16, ef_construction = 64)
    `);
    await client.query(`
      CREATE INDEX chunks_1024_metadata_gin_idx ON chunks_1024 USING gin (metadata)
    `);
    console.log("Table chunks_1024 created.");
  }

  const select = await client.query<{ id: number; content: string; metadata: unknown }>(
    "SELECT id, content, metadata FROM chunks ORDER BY id"
  );
  const rows = select.rows;
  const total = rows.length;

  if (total === 0) {
    console.log("No chunks in table chunks.");
    await client.end();
    return;
  }

  await client.query("TRUNCATE TABLE chunks_1024 RESTART IDENTITY");
  console.log("Chunks to process:", total);

  let inserted = 0;
  for (let i = 0; i < rows.length; i++) {
    const { id, content, metadata } = rows[i];
    try {
      const embedding = await getEmbedding(content ?? "");
      const vec = toVectorLiteral(embedding);
      await client.query(
        "INSERT INTO chunks_1024 (content, embedding, metadata) VALUES ($1, $2::vector(1024), $3::jsonb)",
        [content, vec, metadata != null ? JSON.stringify(metadata) : null]
      );
      inserted++;
      if ((i + 1) % 10 === 0 || i === rows.length - 1) {
        console.log("Inserted", inserted, "/", total);
      }
    } catch (err) {
      console.error("Chunk id=" + id + ":", err);
      throw err;
    }
  }

  await client.end();
  console.log("Done. Total inserted into chunks_1024:", inserted);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
