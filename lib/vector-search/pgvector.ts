/**
 * Провайдер векторного поиска на PostgreSQL pgvector (таблица `chunks`, столбец `embedding`).
 */

import { Client } from "pg";
import type { VectorSearchProvider, VectorSearchRow, ChunkMetadata } from "./types";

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
        "SELECT id, content, metadata, embedding <=> $1::vector AS distance FROM chunks ORDER BY embedding <=> $1::vector LIMIT $2",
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
