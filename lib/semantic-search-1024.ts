/**
 * Чистый семантический поиск по таблице chunks_1024.
 * Текст запроса отправляется в embed-сервис с role: "query", по вектору выполняется поиск.
 */
import { toVectorLiteral } from "@/lib/vector-search";
import { Client } from "pg";
import type { ChunkMetadata } from "@/lib/vector-search/types";

const EMBED_PATH = "http://127.0.0.1:8000/embed";

type EmbedResponse = { embedding?: number[] } | { embeddings?: number[][] };

async function getEmbedding(text: string): Promise<number[]> {
  const res = await fetch(EMBED_PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, role: "query" }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Embed service error ${res.status}: ${body}`);
  }

  const json = (await res.json()) as EmbedResponse;

  if ("embedding" in json && Array.isArray(json.embedding)) return json.embedding;
  if ("embeddings" in json && Array.isArray(json.embeddings) && json.embeddings.length > 0)
    return json.embeddings[0];

  throw new Error("Embed response must contain 'embedding' or 'embeddings'");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export type SemanticChunk1024 = {
  id: number;
  content: string;
  metadata: ChunkMetadata | null;
  distance: number;
};

/**
 * Семантический поиск по chunks_1024: эмбеддинг запроса (role: "query") + поиск по вектору.
 * Возвращает чанки и вектор эмбеддинга (для отладки/тестов).
 */
export async function searchChunks1024(
  queryText: string,
  topK: number
): Promise<{ chunks: SemanticChunk1024[]; embedding: number[] }> {
  const embedding = await getEmbedding(queryText);

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL не задан");

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    const vec = toVectorLiteral(embedding);

    const result = await client.query<{
      id: number;
      content: string;
      metadata: unknown;
      distance: string | number;
    }>(
      `SELECT id, content, metadata, embedding <=> $1::vector(1024) AS distance
       FROM chunks_1024
       ORDER BY embedding <=> $1::vector(1024)
       LIMIT $2`,
      [vec, topK]
    );

    const chunks = result.rows.map((row) => ({
      id: row.id,
      content: row.content,
      metadata: isRecord(row.metadata) ? (row.metadata as ChunkMetadata) : null,
      distance: Number(row.distance),
    }));

    return { chunks, embedding };
  } finally {
    await client.end();
  }
}
