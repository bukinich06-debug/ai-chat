/**
 * Пример: провайдер векторного поиска через внешний REST API.
 * Используйте, когда другое приложение инкапсулирует и эмбеддинги, и векторный поиск.
 *
 * Подставьте в lib/vector-search/index.ts вместо defaultVectorSearchProvider или инжектируйте в вызывающий код.
 *
 * Вариант A: API принимает текст запроса и возвращает чанки (весь RAG одним вызовом).
 * Вариант B: API принимает вектор эмбеддинга и возвращает чанки (эмбеддинг считаем через EmbeddingProvider).
 * В этом файле реализован вариант B: поиск по вектору. Для варианта A реализуйте один вызов «поиск по запросу» в провайдере RAG (lib/rag-search), который дергает внешний API.
 */

import type { VectorSearchProvider, VectorSearchRow, ChunkMetadata } from "./types";

const API_BASE = process.env.VECTOR_SEARCH_API_URL ?? "http://localhost:8080";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Ожидается POST { "embedding": number[], "limit": number }
 * -> { "chunks": Array<{ id: number; content: string; metadata?: object; distance: number }> }
 */
export const restVectorSearchProvider: VectorSearchProvider = {
  async searchByVector(embedding: number[], limit: number): Promise<VectorSearchRow[]> {
    const res = await fetch(`${API_BASE}/search/vector`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ embedding, limit }),
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`Vector search API ошибка: ${res.status} ${t}`);
    }
    const json = (await res.json()) as {
      chunks: Array<{ id: number; content: string; metadata?: unknown; distance: number }>;
    };
    return json.chunks.map((row) => ({
      id: row.id,
      content: row.content,
      metadata: isRecord(row.metadata) ? (row.metadata as ChunkMetadata) : null,
      distance: Number(row.distance),
    }));
  },
};
