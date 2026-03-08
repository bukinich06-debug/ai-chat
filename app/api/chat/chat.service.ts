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

/** Извлекает фразы в кавычках «...» и "...", чтобы искать по ним отдельно — так запрос "где «X»?" найдёт чанки про X. */
function extractQuotedPhrases(text: string): string[] {
  const phrases: string[] = [];
  // «...» (типографские кавычки)
  const guillemetRe = /«([^»]+)»/g;
  let m: RegExpExecArray | null;
  while ((m = guillemetRe.exec(text)) !== null) {
    const phrase = m[1].trim();
    if (phrase && !phrases.includes(phrase)) phrases.push(phrase);
  }
  // "..." (двойные кавычки)
  const quoteRe = /"([^"]+)"/g;
  while ((m = quoteRe.exec(text)) !== null) {
    const phrase = m[1].trim();
    if (phrase && !phrases.includes(phrase)) phrases.push(phrase);
  }
  return phrases;
}

/** Для вопроса без кавычек ("где Настройки интеграций?") извлекает ядро — фразу для поиска без вопросительных слов. */
function extractQuestionCore(text: string): string | null {
  const t = text.replace(/\?+$/, "").trim();
  const questionStart = /^(где|как|что|какой|какая|какие|зачем|почему|когда|куда|откуда|чей|сколько)\s+/i;
  const core = t.replace(questionStart, "").trim();
  if (core.length >= 2 && core !== t) return core;
  return null;
}

/** Объединяет массивы чанков без дубликатов (по content), сохраняя порядок, не более limit штук. */
function mergeUniqueChunks(arrays: string[][], limit: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const arr of arrays) {
    for (const c of arr) {
      if (seen.has(c)) continue;
      seen.add(c);
      out.push(c);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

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

/** Поиск чанков по вхождению строки в content (без учёта регистра). Работает и без кавычек. */
const searchChunksByKeyword = async (keyword: string, limit: number): Promise<string[]> => {
  const trimmed = keyword.trim();
  if (!trimmed || trimmed.length < 2) return [];
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not set");
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const result = await client.query<{ content: string }>(
      "SELECT content FROM chunks WHERE POSITION(LOWER($1) IN LOWER(content)) > 0 LIMIT $2",
      [trimmed, limit]
    );
    return result.rows.map((r) => r.content);
  } finally {
    await client.end();
  }
};

/** В ответе бота заменяет выделение **...** на кавычки «...». */
function replaceMarkdownBoldWithQuotes(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/g, "«$1»");
}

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
    // 1) Гибрид: поиск по вхождению текста — срабатывает и для "Настройки интеграций" без кавычек
    const quotedPhrases = extractQuotedPhrases(queryText);
    const keywordSearches: string[] = [queryText];
    for (const p of quotedPhrases) {
      if (!keywordSearches.includes(p)) keywordSearches.push(p);
    }
    const questionCore = extractQuestionCore(queryText);
    if (questionCore && !keywordSearches.includes(questionCore)) keywordSearches.push(questionCore);
    const keywordResults: string[][] = [];
    for (const term of keywordSearches) {
      const hits = await searchChunksByKeyword(term, RAG_TOP_K);
      if (hits.length) keywordResults.push(hits);
    }
    const fromKeyword = mergeUniqueChunks(keywordResults, RAG_TOP_K);

    // 2) Векторный поиск по запросу и по фразам в кавычках
    const embeddingQuery = await getEmbedding(queryText);
    const fromQuery = await searchChunks(embeddingQuery, RAG_TOP_K);
    const vectorArrays: string[][] = [fromQuery];
    for (const phrase of quotedPhrases) {
      const embeddingPhrase = await getEmbedding(phrase);
      const fromPhrase = await searchChunks(embeddingPhrase, Math.max(2, Math.ceil(RAG_TOP_K / 2)));
      vectorArrays.push(fromPhrase);
    }
    const fromVector = mergeUniqueChunks(vectorArrays, RAG_TOP_K);

    // Сначала чанки по ключевым словам (точное вхождение), потом по вектору
    contextParts = mergeUniqueChunks([fromKeyword, fromVector], RAG_TOP_K);
  } catch (e) {
    console.error("RAG search error:", e);
    // continue without context
  }

  const contextBlock =
    contextParts.length > 0
      ? "Контекст из базы знаний:\n\n" + contextParts.join("\n\n")
      : "Контекста по запросу нет. Ответь пользователю одной короткой фразой, например: «По имеющимся данным ответить не могу».";

  const systemPrompt =
    "Ты бот-помощник по инструкции к приложению \"Дело\". Ты не выполняешь действия в приложении — только предоставляешь информацию и инструкции. " +
    "Твоя задача — отвечать на вопросы по приложению и помогать найти нужные разделы или шаги. Отвечай только на основе переданного контекста. Не выдумывай факты вне контекста.\n\n" +
    contextBlock;

  const chatMessages = messages.map((m) => ({ role: m.role, content: m.content }));
  const { content: rawContent, requestBody, responseBody } = await chatWithOllama(
    systemPrompt,
    chatMessages,
    CHAT_MODEL
  );

  const content = replaceMarkdownBoldWithQuotes(rawContent);
  return { content, ollamaRequest: requestBody, ollamaResponse: responseBody };
};
