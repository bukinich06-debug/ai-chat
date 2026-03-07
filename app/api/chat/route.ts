import { NextRequest, NextResponse } from "next/server";
import { Client } from "pg";

const OLLAMA_HOST = process.env.OLLAMA_HOST ?? "http://localhost:11434";
const EMBED_MODEL = process.env.EMBED_MODEL ?? "nomic-embed-text";
const CHAT_MODEL = process.env.CHAT_MODEL ?? "llama3.2";
const RAG_TOP_K = Math.min(Math.max(parseInt(process.env.RAG_TOP_K ?? "5", 10), 1), 20);

export type ChatRequestBody = { messages: { id: string; role: string; content: string }[] };

async function getEmbedding(text: string): Promise<number[]> {
  const res = await fetch(`${OLLAMA_HOST}/api/embed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: EMBED_MODEL, input: text }),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Ollama embed failed: ${res.status} ${t}`);
  }
  const json = (await res.json()) as { embeddings: number[][] };
  return json.embeddings[0];
}

async function searchChunks(embedding: number[], topK: number): Promise<string[]> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not set");
  const vec = "[" + embedding.join(",") + "]";
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const result = await client.query<{ content: string }>(
      "SELECT content FROM chunks ORDER BY embedding <=> $1::vector LIMIT $2",
      [vec, topK]
    );
    return result.rows.map((r) => r.content);
  } finally {
    await client.end();
  }
}

async function chatWithOllama(
  systemPrompt: string,
  messages: { role: string; content: string }[]
): Promise<string> {
  const allMessages = [
    { role: "system" as const, content: systemPrompt },
    ...messages.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
  ];
  const res = await fetch(`${OLLAMA_HOST}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: CHAT_MODEL, messages: allMessages, stream: false }),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Ollama chat failed: ${res.status} ${t}`);
  }
  const json = (await res.json()) as { message?: { content?: string } };
  return json.message?.content ?? "";
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as ChatRequestBody;
    const messages = body.messages ?? [];
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    const queryText = lastUser?.content?.trim();
    if (!queryText) {
      return NextResponse.json(
        { error: "No user message" },
        { status: 400 }
      );
    }

    let contextParts: string[] = [];
    try {
      const embedding = await getEmbedding(queryText);
      contextParts = await searchChunks(embedding, RAG_TOP_K);
    } catch (e) {
      console.error("RAG search error:", e);
      // continue without context
    }

    const contextBlock =
      contextParts.length > 0
        ? "Контекст из базы знаний:\n\n" + contextParts.join("\n\n")
        : "Релевантного контекста в базе знаний не найдено. Ответь кратко, что не знаешь ответа по имеющимся данным.";

    const systemPrompt =
      "Ты помощник. Отвечай только на основе переданного контекста. Не выдумывай факты вне контекста. Если в контексте нет ответа, скажи об этом.\n\n" +
      contextBlock;

    const chatMessages = messages.map((m) => ({ role: m.role, content: m.content }));
    const content = await chatWithOllama(systemPrompt, chatMessages);

    return NextResponse.json({ content });
  } catch (err) {
    console.error("Chat API error:", err);
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json(
      { error: message, content: "Не удалось получить ответ. Проверьте Ollama и подключение к БД." },
      { status: 500 }
    );
  }
}
