/**
 * Провайдер эмбеддингов через Ollama /api/embed.
 */

import type { EmbeddingProvider, EmbeddingOptions } from "./types";

const OLLAMA_HOST = process.env.OLLAMA_HOST ?? "http://localhost:11434";
const DEFAULT_MODEL = process.env.EMBED_MODEL ?? "nomic-embed-text";

export const ollamaEmbeddingProvider: EmbeddingProvider = {
  async embed(text: string, options?: EmbeddingOptions): Promise<number[]> {
    const model = options?.model ?? DEFAULT_MODEL;
    const res = await fetch(`${OLLAMA_HOST}/api/embed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, input: text }),
    });
    if (!res.ok) {
      const responseText = await res.text();
      throw new Error(`Ollama embed failed: ${res.status} ${responseText}`);
    }
    const json = (await res.json()) as { embeddings: number[][] };
    return json.embeddings[0];
  },

  async embedBatch(texts: string[], options?: EmbeddingOptions): Promise<number[][]> {
    if (texts.length === 0) return [];
    const model = options?.model ?? DEFAULT_MODEL;
    const res = await fetch(`${OLLAMA_HOST}/api/embed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, input: texts }),
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`Ollama embed failed ${res.status}: ${t}`);
    }
    const json = (await res.json()) as { embeddings: number[][] };
    return json.embeddings;
  },
};
