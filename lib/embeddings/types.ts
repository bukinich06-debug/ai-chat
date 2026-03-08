/**
 * Опции запроса эмбеддингов.
 */
export type EmbeddingOptions = {
  /** Имя модели (зависит от провайдера). */
  model?: string;
};

/**
 * Провайдер вычисления эмбеддингов текста.
 * Реализуйте интерфейс для переключения между Ollama, REST API другого приложения или другим бэкендом.
 */
export interface EmbeddingProvider {
  /** Получить вектор эмбеддинга для одного текста. */
  embed(text: string, options?: EmbeddingOptions): Promise<number[]>;

  /**
   * Получить векторы эмбеддингов для нескольких текстов (пакетом).
   * Реализация по умолчанию может вызывать embed() по очереди; переопределите для пакетных API.
   */
  embedBatch(texts: string[], options?: EmbeddingOptions): Promise<number[][]>;
}
