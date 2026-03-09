/**
 * Семантический поиск по таблице chunks_1024.
 * Текст запроса отправляется в embed-сервис с role: "query" (другая модель),
 * по полученному вектору выполняется поиск по chunks_1024.
 */
import { toVectorLiteral } from "@/lib/vector-search";
import { NextRequest, NextResponse } from "next/server";
import { Client } from "pg";

const EMBED_PATH = "http://127.0.0.1:8000/embed";

type EmbedResponse = { embedding?: number[] } | { embeddings?: number[][] };

const getEmbedding = async (text: string): Promise<number[]> => {
  const res = await fetch(EMBED_PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, role: "query" }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Embed service error ${res.status}: ${body}`);
  }

  const json = (await res.json()) as EmbedResponse;

  if ("embedding" in json && Array.isArray(json.embedding)) return json.embedding;
  if ("embeddings" in json && Array.isArray(json.embeddings) && json.embeddings.length > 0)
    return json.embeddings[0];

  throw new Error("Embed response must contain 'embedding' or 'embeddings'");
};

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

    const embedding = await getEmbedding(text);

    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new Error("DATABASE_URL не задан");

    const client = new Client({ connectionString: databaseUrl });
    await client.connect();

    try {
      const vec = toVectorLiteral(embedding);

      const result = await client.query<{
        id: number;
        content: string;
        metadata: unknown;
        distance: string | number;
      }>(
        `SELECT id, content, metadata, embedding <=> $1::vector(1024) AS distance
         FROM chunks_1024
         ORDER BY embedding <=> $1::vector(1024)
         LIMIT $2`,
        [vec, topK]
      );

      const chunks = result.rows.map((row) => ({
        id: row.id,
        content: row.content,
        metadata: row.metadata,
        distance: Number(row.distance),
      }));

      return NextResponse.json({ chunks, vec });
    } finally {
      await client.end();
    }
  } catch (err) {
    console.error("Embed search 1024 API error:", err);

    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message, chunks: [] }, { status: 500 });
  }
}
