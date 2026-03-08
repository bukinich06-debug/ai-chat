/**
 * Гибридный RAG-поиск: план запроса + keyword по БД + эмбеддинги + векторный поиск + реранк.
 * Используется только при провайдере по умолчанию. При замене на внешний API этот модуль не вызывается.
 */

import { Client } from "pg";
import { defaultEmbeddingProvider } from "@/lib/embeddings";
import { defaultVectorSearchProvider } from "@/lib/vector-search";
import type { ChunkMetadata, RagChunkMatch, RagQueryPlan, RetrievalOptions } from "./types";
import { buildRagQueryPlan } from "./query-plan";

const DEFAULT_EMBED_MODEL = process.env.EMBED_MODEL ?? "nomic-embed-text";
const RAG_TOP_K = Math.min(Math.max(parseInt(process.env.RAG_TOP_K ?? "5", 10), 1), 20);
const CHUNKS_TABLE = process.env.CHUNKS_TABLE ?? "chunks";
if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(CHUNKS_TABLE)) {
  throw new Error("CHUNKS_TABLE must be a valid SQL identifier (e.g. chunks or chunks_384)");
}

type RagChunkRow = {
  id: number;
  content: string;
  metadata: ChunkMetadata | null;
  distance?: number;
};

type Candidate = {
  id: number;
  content: string;
  metadata: ChunkMetadata | null;
  keywordScore: number;
  vectorScore: number;
  tokenScore: number;
  score: number;
  matchedBy: Set<string>;
};

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function metadataToText(metadata: ChunkMetadata | null): string {
  if (!metadata) return "";
  const parts: string[] = [];
  for (const key of ["title", "heading", "path", "source", "section", "page"] as const) {
    const value = metadata[key];
    if (typeof value === "string" && value.trim()) parts.push(value.trim());
    else if (typeof value === "number") parts.push(String(value));
  }
  const breadcrumbs = metadata.breadcrumbs;
  if (Array.isArray(breadcrumbs)) {
    const joined = breadcrumbs.map((item) => String(item).trim()).filter(Boolean).join(" → ");
    if (joined) parts.push(joined);
  } else if (typeof breadcrumbs === "string" && breadcrumbs.trim()) {
    parts.push(breadcrumbs.trim());
  }
  return normalizeWhitespace(parts.join(" "));
}

function buildHaystack(content: string, metadata: ChunkMetadata | null): string {
  return `${content} ${metadataToText(metadata)}`.toLowerCase();
}

async function withDbClient<T>(work: (client: Client) => Promise<T>): Promise<T> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL не задан");
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

async function searchChunksByKeyword(
  client: Client,
  keyword: string,
  limit: number
): Promise<RagChunkRow[]> {
  const trimmed = normalizeWhitespace(keyword);
  if (!trimmed || trimmed.length < 2) return [];
  const result = await client.query<RagChunkRow>(
    `SELECT id, content, metadata FROM ${CHUNKS_TABLE} WHERE POSITION(LOWER($1) IN LOWER(COALESCE(content, '') || ' ' || COALESCE(metadata::text, ''))) > 0 LIMIT $2`,
    [trimmed, limit]
  );
  return result.rows.map((row) => ({
    id: row.id,
    content: row.content,
    metadata: isRecord(row.metadata) ? row.metadata : null,
  }));
}

function addKeywordCandidate(
  bucket: Map<number, Candidate>,
  row: RagChunkRow,
  variant: string,
  plan: RagQueryPlan
): void {
  const candidate =
    bucket.get(row.id) ??
    ({
      id: row.id,
      content: row.content,
      metadata: row.metadata ?? null,
      keywordScore: 0,
      vectorScore: 0,
      tokenScore: 0,
      score: 0,
      matchedBy: new Set<string>(),
    } satisfies Candidate);
  const haystack = buildHaystack(candidate.content, candidate.metadata);
  const phrase = variant.toLowerCase();
  const exactBoost = haystack.includes(phrase) ? 3.5 : 0;
  const entityBoost =
    plan.entityPhrase && phrase === plan.entityPhrase.toLowerCase() && haystack.includes(phrase) ? 1.5 : 0;
  candidate.keywordScore = Math.max(candidate.keywordScore, exactBoost + entityBoost);
  candidate.matchedBy.add(`keyword:${variant}`);
  bucket.set(candidate.id, candidate);
}

function addVectorCandidate(
  bucket: Map<number, Candidate>,
  row: RagChunkRow,
  variant: string
): void {
  const candidate =
    bucket.get(row.id) ??
    ({
      id: row.id,
      content: row.content,
      metadata: row.metadata ?? null,
      keywordScore: 0,
      vectorScore: 0,
      tokenScore: 0,
      score: 0,
      matchedBy: new Set<string>(),
    } satisfies Candidate);
  const similarity = Math.max(0, 1 - Math.min(Number(row.distance ?? 1), 2) / 2);
  candidate.vectorScore = Math.max(candidate.vectorScore, similarity * 4);
  candidate.matchedBy.add(`vector:${variant}`);
  bucket.set(candidate.id, candidate);
}

function rerankCandidate(candidate: Candidate, plan: RagQueryPlan): Candidate {
  const haystack = buildHaystack(candidate.content, candidate.metadata);
  const matchedTokens = plan.salientTokens.filter((token) => haystack.includes(token)).length;
  const tokenCoverage = plan.salientTokens.length > 0 ? matchedTokens / plan.salientTokens.length : 0;
  const tokenScore = tokenCoverage * 3;
  const metadataText = metadataToText(candidate.metadata).toLowerCase();
  const metadataBoost =
    plan.entityPhrase && metadataText.includes(plan.entityPhrase.toLowerCase())
      ? 1.5
      : tokenCoverage > 0 && metadataText
        ? 0.75
        : 0;
  const navigationBoost =
    plan.asksForLocation &&
    (Boolean(candidate.metadata?.path) || /→|->|\b(вкладк|раздел|меню|настройк|сервис)\b/i.test(haystack))
      ? 1
      : 0;
  candidate.tokenScore = tokenScore;
  candidate.score = candidate.keywordScore + candidate.vectorScore + tokenScore + metadataBoost + navigationBoost;
  return candidate;
}

/** Форматирует чанк для подстановки в контекст LLM. */
export function formatChunkForContext(match: Pick<RagChunkMatch, "content" | "metadata">): string {
  const lines: string[] = [];
  const metadata = match.metadata;
  if (metadata?.title) lines.push(`Заголовок: ${metadata.title}`);
  if (metadata?.heading) lines.push(`Раздел: ${metadata.heading}`);
  if (metadata?.path) lines.push(`Путь: ${metadata.path}`);
  if (metadata?.breadcrumbs) {
    const breadcrumbs = Array.isArray(metadata.breadcrumbs)
      ? metadata.breadcrumbs.map((item) => String(item)).join(" → ")
      : String(metadata.breadcrumbs);
    if (breadcrumbs.trim()) lines.push(`Навигация: ${breadcrumbs.trim()}`);
  }
  if (metadata?.page != null) lines.push(`Страница: ${metadata.page}`);
  if (metadata?.source) lines.push(`Источник: ${metadata.source}`);
  lines.push(match.content);
  return lines.join("\n");
}

/**
 * Гибридный RAG-поиск: план запроса, keyword + vector, объединение и реранк.
 */
export async function searchRagMatches(
  queryText: string,
  options?: RetrievalOptions
): Promise<RagChunkMatch[]> {
  const topK = options?.topK ?? RAG_TOP_K;
  const embedModel = options?.embedModel ?? DEFAULT_EMBED_MODEL;
  const plan = buildRagQueryPlan(queryText);
  const candidateLimit = Math.max(topK * 6, 12);

  return withDbClient(async (client) => {
    const candidates = new Map<number, Candidate>();

    for (const variant of plan.keywordVariants) {
      const rows = await searchChunksByKeyword(client, variant, candidateLimit);
      for (const row of rows) addKeywordCandidate(candidates, row, variant, plan);
    }

    for (const variant of plan.embeddingVariants) {
      const embedding = await defaultEmbeddingProvider.embed(variant, { model: embedModel });
      const rows = await defaultVectorSearchProvider.searchByVector(embedding, candidateLimit);
      for (const row of rows) addVectorCandidate(candidates, row, variant);
    }

    return [...candidates.values()]
      .map((candidate) => rerankCandidate(candidate, plan))
      .sort((left, right) => {
        if (right.score !== left.score) return right.score - left.score;
        if (right.keywordScore !== left.keywordScore) return right.keywordScore - left.keywordScore;
        return right.vectorScore - left.vectorScore;
      })
      .slice(0, topK)
      .map((candidate) => ({
        id: candidate.id,
        content: candidate.content,
        metadata: candidate.metadata,
        score: Number(candidate.score.toFixed(4)),
        vectorScore: Number(candidate.vectorScore.toFixed(4)),
        keywordScore: Number(candidate.keywordScore.toFixed(4)),
        tokenScore: Number(candidate.tokenScore.toFixed(4)),
        matchedBy: [...candidate.matchedBy],
        embeddingModel: embedModel,
      }));
  });
}

/** Поиск чанков по запросу, результат — строки для контекста. */
export async function searchRagChunks(
  queryText: string,
  options?: RetrievalOptions
): Promise<string[]> {
  const matches = await searchRagMatches(queryText, options);
  return matches.map((match) => formatChunkForContext(match));
}
