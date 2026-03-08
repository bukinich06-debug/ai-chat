/**
 * Пример: провайдер эмбеддингов через внешний REST API.
 * Используйте как шаблон, когда эмбеддинги отдаёт другой сервис.
 *
 * Подмена по умолчанию в lib/embeddings/index.ts:
 *   import { restEmbeddingProvider } from "@/lib/embeddings/rest-example";
 *   export const defaultEmbeddingProvider = restEmbeddingProvider;
 *
 * Либо инжектируйте провайдер в вызывающий код (например в chat.service).
 */

import type { EmbeddingProvider, EmbeddingOptions } from "./types";

const API_BASE = process.env.EMBED_API_URL ?? "http://localhost:8080";
const DEFAULT_MODEL = process.env.EMBED_MODEL ?? "default";

/**
 * Ожидается POST { "text": string, "model"?: string } -> { "embedding": number[] }
 * или POST { "texts": string[], "model"?: string } -> { "embeddings": number[][] }
 * Подстройте под контракт вашего API.
 */
export const restEmbeddingProvider: EmbeddingProvider = {
  async embed(text: string, options?: EmbeddingOptions): Promise<number[]> {
    const model = options?.model ?? DEFAULT_MODEL;
    const res = await fetch(`${API_BASE}/embed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, model }),
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`Embed API ошибка: ${res.status} ${t}`);
    }
    const json = (await res.json()) as { embedding: number[] };
    return json.embedding;
  },

  async embedBatch(texts: string[], options?: EmbeddingOptions): Promise<number[][]> {
    if (texts.length === 0) return [];
    const model = options?.model ?? DEFAULT_MODEL;
    const res = await fetch(`${API_BASE}/embed/batch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texts, model }),
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`Embed API ошибка: ${res.status} ${t}`);
    }
    const json = (await res.json()) as { embeddings: number[][] };
    return json.embeddings;
  },
};
