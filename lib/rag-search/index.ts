/**
 * Провайдер RAG-поиска: по запросу возвращает релевантные чанки.
 * По умолчанию — гибридный поиск (план запроса + keyword + vector + реранк).
 * При замене на внешний API подставьте провайдер, который просто шлёт запрос в API и возвращает чанки — план запроса и токены не используются.
 */

export type {
  ChunkMetadata,
  RagQueryPlan,
  RagChunkMatch,
  RetrievalOptions,
  RetrievalProvider,
} from "./types";

export { buildRagQueryPlan } from "./query-plan";
export { searchRagMatches, searchRagChunks } from "./hybrid-retrieval";
export { formatChunkForContext } from "@/lib/format-chunk";

import type { RetrievalProvider, RetrievalOptions, RagChunkMatch } from "./types";
import { searchRagMatches } from "./hybrid-retrieval";

/** Провайдер по умолчанию: гибридный поиск (keyword + vector + реранк). */
export const defaultRetrievalProvider: RetrievalProvider = {
  search(queryText: string, options?: RetrievalOptions): Promise<RagChunkMatch[]> {
    return searchRagMatches(queryText, options);
  },
};
