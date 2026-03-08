/**
 * Форма метаданных RAG-чанка (совместима с использованием в chat и поиске).
 */
export type ChunkMetadata = {
  title?: string;
  heading?: string;
  path?: string;
  source?: string;
  page?: string | number;
  section?: string;
  breadcrumbs?: string[] | string;
  [key: string]: unknown;
};

/** Одна строка результата векторного поиска по чанкам. */
export type VectorSearchRow = {
  id: number;
  content: string;
  metadata: ChunkMetadata | null;
  distance: number;
};

/**
 * Провайдер семантического (векторного) поиска по сохранённым эмбеддингам.
 * Реализуйте интерфейс для PostgreSQL pgvector, REST API другого приложения или другого бэкенда.
 */
export interface VectorSearchProvider {
  /** Поиск чанков по вектору эмбеддинга; возвращает строки, отсортированные по расстоянию (по возрастанию). */
  searchByVector(embedding: number[], limit: number): Promise<VectorSearchRow[]>;
}
