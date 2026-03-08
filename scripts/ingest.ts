/**
 * Ingest script: read JSON chunks → get embeddings via embedding provider → store in PostgreSQL.
 * Usage: npm run ingest [path-to-chunks.json]
 * Default path: ./chunks.json
 *
 * Required env: DATABASE_URL (from .env / .env.local when running via npm run ingest).
 * Optional: OLLAMA_HOST, EMBED_MODEL (for default Ollama provider); or use another provider in lib/embeddings.
 */

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { Client } from "pg";
import { defaultEmbeddingProvider } from "../lib/embeddings";
import { toVectorLiteral } from "../lib/vector-search";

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

const EMBED_MODEL = process.env.EMBED_MODEL ?? "nomic-embed-text";
const BATCH_SIZE = 32;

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
  console.log("Loaded", chunks.length, "chunks. Embed model:", EMBED_MODEL);

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  let inserted = 0;
  for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
    const batch = chunks.slice(i, i + BATCH_SIZE);
    const texts = batch.map((c) => c.content);
    const embeddings = await defaultEmbeddingProvider.embedBatch(texts, { model: EMBED_MODEL });
    for (let j = 0; j < batch.length; j++) {
      const content = batch[j].content;
      const metadata = batch[j].metadata;
      const vec = toVectorLiteral(embeddings[j]);
      await client.query(
        "INSERT INTO chunks (content, embedding, metadata) VALUES ($1, $2::vector, $3::jsonb)",
        [content, vec, metadata ? JSON.stringify(metadata) : null]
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
