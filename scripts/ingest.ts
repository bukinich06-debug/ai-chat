/**
 * Ingest script: read JSON chunks → get embeddings from external embed service (same as rembed:1024)
 * → store in PostgreSQL table chunks_1024.
 * Usage: npm run ingest [path-to-chunks.json]
 * Default path: ./chunks.json
 *
 * Required env: DATABASE_URL (from .env / .env.local when running via npm run ingest).
 * Optional: EMBED_SERVICE_URL (default http://127.0.0.1:8000)
 *
 * Expects embed service: POST { "text": "...", "role": "passage" } → "embedding": number[] or "embeddings": number[][]
 * (1024-dim for multilingual-e5-large-instruct). Creates chunks_1024 if it does not exist.
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { Client } from "pg";
import { toVectorLiteral } from "../lib/vector-search";

const EMBED_DIM = 1024;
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

type ChunkInput = {
  text?: string;
  content?: string;
  metadata?: unknown;
  title?: unknown;
  heading?: unknown;
  path?: unknown;
  source?: unknown;
  page?: unknown;
  section?: unknown;
  breadcrumbs?: unknown;
};
type ChunkMetadata = Record<string, unknown> & {
  title?: string;
  heading?: string;
  path?: string;
  source?: string;
  page?: string | number;
  section?: string;
  breadcrumbs?: string[] | string;
};
type NormalizedChunk = { content: string; metadata: ChunkMetadata | null };

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readScalar(value: unknown): string | number | undefined {
  if (typeof value === "number") return value;
  return readString(value);
}

function readBreadcrumbs(value: unknown): string[] | string | undefined {
  if (Array.isArray(value)) {
    const parts = value.map((item) => String(item).trim()).filter(Boolean);
    return parts.length > 0 ? parts : undefined;
  }
  return readString(value);
}

function normalizeMetadata(item: ChunkInput): ChunkMetadata | null {
  const metadata: Record<string, unknown> = isRecord(item.metadata) ? { ...item.metadata } : {};
  for (const key of ["title", "heading", "path", "source", "page", "section"] as const) {
    const topLevelValue = readScalar(item[key]);
    if (topLevelValue != null && metadata[key] == null) metadata[key] = topLevelValue;
  }
  const breadcrumbs = readBreadcrumbs(item.breadcrumbs);
  if (breadcrumbs != null && metadata.breadcrumbs == null) metadata.breadcrumbs = breadcrumbs;

  const normalized: ChunkMetadata = {};
  for (const key of ["title", "heading", "path", "source", "page", "section"] as const) {
    const value = readScalar(metadata[key]);
    if (value != null) {
      (normalized as Record<string, unknown>)[key] = value;
    }
  }
  const normalizedBreadcrumbs = readBreadcrumbs(metadata.breadcrumbs);
  if (normalizedBreadcrumbs != null) normalized.breadcrumbs = normalizedBreadcrumbs;

  for (const [key, value] of Object.entries(metadata)) {
    if (normalized[key] != null) continue;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed) normalized[key] = trimmed;
      continue;
    }
    if (typeof value === "number" || typeof value === "boolean") {
      normalized[key] = value;
      continue;
    }
    if (Array.isArray(value)) {
      const parts = value.map((item) => String(item).trim()).filter(Boolean);
      if (parts.length > 0) normalized[key] = parts;
      continue;
    }
  }

  return Object.keys(normalized).length > 0 ? normalized : null;
}

function buildSearchableContent(content: string, metadata: ChunkMetadata | null): string {
  if (!metadata) return normalizeWhitespace(content);
  const prefixes: string[] = [];
  if (metadata.title) prefixes.push(`Заголовок: ${metadata.title}`);
  if (metadata.heading) prefixes.push(`Раздел: ${metadata.heading}`);
  if (metadata.path) prefixes.push(`Путь: ${metadata.path}`);
  if (metadata.breadcrumbs) {
    const breadcrumbs = Array.isArray(metadata.breadcrumbs)
      ? metadata.breadcrumbs.join(" → ")
      : metadata.breadcrumbs;
    if (breadcrumbs.trim()) prefixes.push(`Навигация: ${breadcrumbs.trim()}`);
  }
  if (metadata.source) prefixes.push(`Источник: ${metadata.source}`);
  if (metadata.page != null) prefixes.push(`Страница: ${metadata.page}`);
  const prefixBlock = prefixes
    .filter((line) => !content.toLowerCase().includes(line.replace(/^[^:]+:\s*/, "").toLowerCase()))
    .join("\n");
  if (!prefixBlock) return normalizeWhitespace(content);
  return `${prefixBlock}\n\n${content}`.trim();
}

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
    const metadata = normalizeMetadata(item);
    return { content: buildSearchableContent(content, metadata), metadata };
  });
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
  console.log("Loaded", chunks.length, "chunks. Embed service:", EMBED_PATH);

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

  let inserted = 0;
  for (let i = 0; i < chunks.length; i++) {
    const { content, metadata } = chunks[i];
    const embedding = await getEmbedding(content);
    const vec = toVectorLiteral(embedding);
    await client.query(
      "INSERT INTO chunks_1024 (content, embedding, metadata) VALUES ($1, $2::vector(1024), $3::jsonb)",
      [content, vec, metadata ? JSON.stringify(metadata) : null]
    );
    inserted++;
    if ((i + 1) % 10 === 0 || i === chunks.length - 1) {
      console.log("Inserted", inserted, "/", chunks.length);
    }
  }

  await client.end();
  console.log("Done. Total rows:", inserted);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
