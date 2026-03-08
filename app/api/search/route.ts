import { NextRequest, NextResponse } from "next/server";
import { buildRagQueryPlan, searchRagMatches } from "@/lib/rag-search";

export type SearchRequestBody = { query: string; topK?: number };

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as SearchRequestBody;
    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (!query) {
      return NextResponse.json(
        { error: "query is required and must be a non-empty string" },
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
