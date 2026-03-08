/**
 * Пример: провайдер поиска через внешний REST API.
 * Вся логика (эмбеддинги, векторный поиск, реранк) на стороне API — план запроса и токены здесь не нужны.
 *
 * Подставьте в lib/rag-search/index.ts вместо defaultRetrievalProvider или инжектируйте в сервис.
 */

import type { RetrievalProvider, RagChunkMatch, ChunkMetadata, RetrievalOptions } from "./types";

const API_BASE = process.env.RAG_SEARCH_API_URL ?? "http://localhost:8080";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Ожидается POST { "query": string, "topK"?: number }
 * -> { "chunks": Array<{ id, content, metadata?, score?, ... }> }
 * Подстройте под контракт вашего API.
 */
export const restRetrievalProvider: RetrievalProvider = {
  async search(queryText: string, options?: RetrievalOptions): Promise<RagChunkMatch[]> {
    const topK = options?.topK ?? 5;
    const res = await fetch(`${API_BASE}/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: queryText, topK }),
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`RAG Search API ошибка: ${res.status} ${t}`);
    }
    const json = (await res.json()) as {
      chunks: Array<{
        id: number;
        content: string;
        metadata?: unknown;
        score?: number;
        vectorScore?: number;
        keywordScore?: number;
        tokenScore?: number;
        matchedBy?: string[];
        embeddingModel?: string;
      }>;
    };
    return (json.chunks ?? []).map((row) => ({
      id: row.id,
      content: row.content,
      metadata: isRecord(row.metadata) ? (row.metadata as ChunkMetadata) : null,
      score: Number(row.score ?? 0),
      vectorScore: Number(row.vectorScore ?? 0),
      keywordScore: Number(row.keywordScore ?? 0),
      tokenScore: Number(row.tokenScore ?? 0),
      matchedBy: Array.isArray(row.matchedBy) ? row.matchedBy : [],
      embeddingModel: row.embeddingModel ?? "",
    }));
  },
};
