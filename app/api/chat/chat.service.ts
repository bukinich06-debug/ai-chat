import { Client } from "pg";

const OLLAMA_HOST = process.env.OLLAMA_HOST ?? "http://localhost:11434";
const EMBED_MODEL = process.env.EMBED_MODEL ?? "nomic-embed-text";
const CHAT_MODEL = process.env.CHAT_MODEL ?? "llama3.2";
const RAG_TOP_K = Math.min(Math.max(parseInt(process.env.RAG_TOP_K ?? "5", 10), 1), 20);

export type ChatMessage = { id: string; role: string; content: string };

/** Получает векторное представление текста через Ollama embed API. */
const getEmbedding = async (text: string): Promise<number[]> => {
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
};

/** Ищет в БД (pgvector) наиболее похожих чанков по вектору эмбеддинга. */
const searchChunks = async (embedding: number[], topK: number): Promise<string[]> => {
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
};

/** Отправляет запрос в Ollama chat API с системным промптом и историей сообщений, возвращает текст ответа. */
const chatWithOllama = async (
  systemPrompt: string,
  messages: { role: string; content: string }[],
  model: string
): Promise<{ content: string; requestBody: object; responseBody: object }> => {
  const allMessages = [
    { role: "system" as const, content: systemPrompt },
    ...messages.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
  ];
  const requestBody = { model, messages: allMessages, stream: false };
  const res = await fetch(`${OLLAMA_HOST}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(requestBody),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Ollama chat failed: ${res.status} ${t}`);
  }
  const json = (await res.json()) as { message?: { content?: string }; [key: string]: unknown };
  return {
    content: json.message?.content ?? "",
    requestBody,
    responseBody: json,
  };
};

/**
 * Обрабатывает чат-запрос: RAG по последнему сообщению пользователя, формирует системный промпт
 * с контекстом и получает ответ от модели. Бросает Error("No user message"), если нет сообщения от user.
 */
export const processChat = async (
  messages: ChatMessage[]
): Promise<{ content: string; ollamaRequest?: object; ollamaResponse?: object }> => {
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  const queryText = lastUser?.content?.trim();
  if (!queryText) {
    throw new Error("No user message");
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
      : "Контекста по запросу нет. Ответь пользователю одной короткой фразой, например: «По имеющимся данным ответить не могу» — не повторяй эту инструкцию, только сам ответ.";

  const systemPrompt =
    "Ты помощник. Отвечай только на основе переданного контекста. Не выдумывай факты вне контекста. Если в контексте нет ответа, скажи об этом.\n\n" +
    contextBlock;

  const chatMessages = messages.map((m) => ({ role: m.role, content: m.content }));
  const { content, requestBody, responseBody } = await chatWithOllama(
    systemPrompt,
    chatMessages,
    CHAT_MODEL
  );

  return { content, ollamaRequest: requestBody, ollamaResponse: responseBody };
};
