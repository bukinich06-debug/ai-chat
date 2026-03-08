/**
 * Провайдер векторного поиска на PostgreSQL pgvector (таблица из CHUNKS_TABLE, столбец `embedding`).
 */

import { Client } from "pg";
import type { VectorSearchProvider, VectorSearchRow, ChunkMetadata } from "./types";

const CHUNKS_TABLE = process.env.CHUNKS_TABLE ?? "chunks";
if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(CHUNKS_TABLE)) {
  throw new Error("CHUNKS_TABLE must be a valid SQL identifier (e.g. chunks or chunks_384)");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

/** Форматирует массив эмбеддинга в литерал вектора для PostgreSQL. */
export function toVectorLiteral(embedding: number[]): string {
  return "[" + embedding.join(",") + "]";
}

export const pgVectorSearchProvider: VectorSearchProvider = {
  async searchByVector(embedding: number[], limit: number): Promise<VectorSearchRow[]> {
    return withDbClient(async (client) => {
      const vec = toVectorLiteral(embedding);
      const result = await client.query<
        VectorSearchRow & { distance: string | number; metadata: unknown }
      >(
        `SELECT id, content, metadata, embedding <=> $1::vector AS distance FROM ${CHUNKS_TABLE} ORDER BY embedding <=> $1::vector LIMIT $2`,
        [vec, limit]
      );
      return result.rows.map((row) => ({
        id: row.id,
        content: row.content,
        metadata: isRecord(row.metadata) ? (row.metadata as ChunkMetadata) : null,
        distance: Number(row.distance),
      }));
    });
  },
};
