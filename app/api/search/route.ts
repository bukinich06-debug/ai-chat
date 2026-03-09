/**
 * Простой семантический поиск по базе знаний.
 * Только векторный поиск: эмбеддинг запроса через Ollama -> поиск по pgvector.
 */
import { defaultEmbeddingProvider } from "@/lib/embeddings";
import { defaultVectorSearchProvider, toVectorLiteral } from "@/lib/vector-search";
import { NextRequest, NextResponse } from "next/server";

const DEFAULT_EMBED_MODEL = process.env.EMBED_MODEL ?? "nomic-embed-text";

export type SearchRequestBody = { query: string; topK?: number };

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as SearchRequestBody;
    const query = typeof body.query === "string" ? body.query.trim() : "";

    if (!query) {
      return NextResponse.json(
        { error: "Запрос обязателен и должен представлять собой непустую строку." },
        { status: 400 }
      );
    }

    // topK полностью контролируется через переменную окружения RAG_TOP_K
    const topK = Number(process.env.RAG_TOP_K);

    // 1) Эмбеддинг запроса через Ollama
    const embedding = await defaultEmbeddingProvider.embed(query, { model: DEFAULT_EMBED_MODEL });

    // 2) Чистый векторный поиск по базе чанков
    const rows = await defaultVectorSearchProvider.searchByVector(embedding, topK);

    // Приводим к форме, совместимой с текущим UI RagSearchTest, но без гибридных метрик.
    const chunks = rows.map((row) => {
      const distance = Number(row.distance);
      const similarity = Math.max(0, 1 - Math.min(isNaN(distance) ? 1 : distance, 2) / 2);
      const vectorScore = Number(similarity.toFixed(4));
      const score = vectorScore;
      return {
        id: row.id,
        content: row.content,
        metadata: row.metadata,
        score,
        vectorScore,
        keywordScore: 0,
        tokenScore: 0,
        matchedBy: ["vector"],
        embeddingModel: DEFAULT_EMBED_MODEL,
      };
    });

    return NextResponse.json({ chunks, vec: toVectorLiteral(embedding) });
  } catch (err) {
    console.error("Search API error:", err);
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message, chunks: [] }, { status: 500 });
  }
}
