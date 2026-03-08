/**
 * Типы для RAG-поиска (поиск релевантных чанков по запросу).
 * Провайдер поиска можно заменить на внешний API — тогда план запроса и гибридная логика не используются.
 */

import type { ChunkMetadata } from "@/lib/vector-search";

export type { ChunkMetadata };

/** План запроса: варианты для keyword/vector поиска и метаданные для реранжирования. */
export type RagQueryPlan = {
  rawQuery: string;
  cleanQuery: string;
  keywordVariants: string[];
  embeddingVariants: string[];
  salientTokens: string[];
  asksForLocation: boolean;
  entityPhrase: string | null;
};

/** Один найденный чанк с оценками и метаданными. */
export type RagChunkMatch = {
  id: number;
  content: string;
  metadata: ChunkMetadata | null;
  score: number;
  vectorScore: number;
  keywordScore: number;
  tokenScore: number;
  matchedBy: string[];
  embeddingModel: string;
};

/** Опции поиска. */
export type RetrievalOptions = {
  topK?: number;
  embedModel?: string;
};

/**
 * Провайдер поиска по базе знаний.
 * Реализация по умолчанию — гибридный поиск (keyword + vector + реранк).
 * Для внешнего API реализуйте провайдер, который по тексту запроса возвращает чанки (план запроса не нужен).
 */
export interface RetrievalProvider {
  search(queryText: string, options?: RetrievalOptions): Promise<RagChunkMatch[]>;
}
