/**
 * Абстракция векторного (семантического) поиска.
 * По умолчанию используется PostgreSQL pgvector; замените на другую реализацию
 * (например REST API приложения, которое инкапсулирует эмбеддинги и поиск), подставив другой провайдер.
 */

export type { VectorSearchProvider, VectorSearchRow, ChunkMetadata } from "./types";
export { pgVectorSearchProvider, toVectorLiteral } from "./pgvector";

import { pgVectorSearchProvider } from "./pgvector";
import type { VectorSearchProvider } from "./types";

/** Провайдер векторного поиска по умолчанию (PostgreSQL pgvector). */
export const defaultVectorSearchProvider: VectorSearchProvider = pgVectorSearchProvider;
