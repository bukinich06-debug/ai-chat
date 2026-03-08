/**
 * Абстракция провайдера эмбеддингов.
 * По умолчанию используется Ollama; замените на другую реализацию (например REST API),
 * подставив нужный провайдер в index.ts или инжектируя его в вызывающий код.
 */

export type { EmbeddingProvider, EmbeddingOptions } from "./types";
export { ollamaEmbeddingProvider } from "./ollama";

import { ollamaEmbeddingProvider } from "./ollama";
import type { EmbeddingProvider } from "./types";

/** Провайдер эмбеддингов по умолчанию (Ollama). При необходимости замените на другую реализацию. */
export const defaultEmbeddingProvider: EmbeddingProvider = ollamaEmbeddingProvider;
