/**
 * Семантический поиск по таблице chunks_1024.
 * Текст запроса отправляется в embed-сервис с role: "query" (другая модель),
 * по полученному вектору выполняется поиск по chunks_1024.
 */
import { searchChunks1024 } from "@/lib/semantic-search-1024";
import { toVectorLiteral } from "@/lib/vector-search";
import { NextRequest, NextResponse } from "next/server";

export type EmbedSearch1024RequestBody = { text: string };

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as EmbedSearch1024RequestBody;

    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text) {
      return NextResponse.json(
        { error: "Текст запроса обязателен." },
        { status: 400 }
      );
    }

    const topK = Number(process.env.RAG_TOP_K);

    const { chunks, embedding } = await searchChunks1024(text, topK);
    const vec = toVectorLiteral(embedding);

    return NextResponse.json({ chunks, vec });
  } catch (err) {
    console.error("Embed search 1024 API error:", err);

    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message, chunks: [] }, { status: 500 });
  }
}
