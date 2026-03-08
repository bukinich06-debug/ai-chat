/**
 * API-маршрут поиска по знаниям (RAG).
 * Используется для семантического поиска релевантных фрагментов текста по запросу пользователя.
 * Возвращает найденные чанки и диагностику запроса (варианты ключевых слов, эмбеддингов, сущности и т.д.).
 * Вызывается при необходимости подобрать контекст для ответа чата или для отладки поиска.
 */
import { buildRagQueryPlan, searchRagMatches } from "@/lib/rag-search";
import { NextRequest, NextResponse } from "next/server";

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

    const topK = body.topK != null ? Math.min(Math.max(Number(body.topK), 1), 20) : undefined;
    const plan = buildRagQueryPlan(query);
    const chunks = await searchRagMatches(query, topK != null ? { topK } : undefined);
    
    return NextResponse.json({
      chunks,
      diagnostics: {
        keywordVariants: plan.keywordVariants,
        embeddingVariants: plan.embeddingVariants,
        salientTokens: plan.salientTokens,
        asksForLocation: plan.asksForLocation,
        entityPhrase: plan.entityPhrase,
      },
    });
  } catch (err) {
    console.error("Search API error:", err);
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json(
      { error: message, chunks: [] },
      { status: 500 }
    );
  }
}
