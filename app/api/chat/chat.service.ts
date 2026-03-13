import { formatChunkForContext } from "@/lib/format-chunk";
import { searchChunks1024 } from "@/lib/semantic-search-1024";

const OLLAMA_HOST = process.env.OLLAMA_HOST ?? "http://localhost:11434";
const CHAT_MODEL = process.env.CHAT_MODEL ?? "llama3.2";

export type ChatMessage = { id: string; role: string; content: string };

/** В ответе бота убирает маркдаун-выделение **...**, удаляя символы **. */
function replaceMarkdownBoldWithQuotes(text: string): string {
  return text.replace(/\*\*/g, "");
}

/** Отправляет запрос в Ollama chat API с системным промптом и историей сообщений, возвращает текст ответа. */
const chatWithOllama = async (
  systemPrompt: string,
  messages: { role: string; content: string }[],
  model: string
): Promise<{ content: string; requestBody: object; responseBody: object }> => {
  const allMessages = [
    { role: "system" as const, content: systemPrompt },
    ...messages.map((message) => ({
      role: message.role as "user" | "assistant",
      content: message.content,
    })),
  ];
  const requestBody = { model, messages: allMessages, stream: false };
  const res = await fetch(`${OLLAMA_HOST}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(requestBody),
  });
  if (!res.ok) {
    const responseText = await res.text();
    throw new Error(`Ollama chat failed: ${res.status} ${responseText}`);
  }
  const json = (await res.json()) as { message?: { content?: string }; [key: string]: unknown };
  return {
    content: json.message?.content ?? "",
    requestBody,
    responseBody: json,
  };
};

/**
 * Обрабатывает чат-запрос: поиск по базе знаний по последнему сообщению пользователя,
 * формирует системный промпт с контекстом и получает ответ от модели.
 * Бросает Error("No user message"), если нет сообщения от user.
 */
export const processChat = async (
  messages: ChatMessage[]
): Promise<{ content: string; ollamaRequest?: object; ollamaResponse?: object }> => {
  const lastUser = [...messages].reverse().find((message) => message.role === "user");
  const queryText = lastUser?.content?.trim();
  if (!queryText) {
    throw new Error("No user message");
  }

  let contextParts: string[] = [];
  try {
    const topK = Number(process.env.RAG_TOP_K);
    const { chunks } = await searchChunks1024(queryText, topK);
    contextParts = chunks.map((chunk) => formatChunkForContext(chunk));
  } catch (error) {
    console.error("Ошибка семантического поиска (chunks_1024):", error);
  }

  const contextBlock =
    contextParts.length > 0
      ? "Контекст из базы знаний:\n\n" + contextParts.join("\n\n")
      : "Контекста по запросу нет. Ответь пользователю одной короткой фразой, например: «По имеющимся данным ответить не могу».";

  const systemPrompt =
    "Ты бот-помощник по инструкциям плагинов СМЭВ в \"Дело\". Ты не выполняешь действия в приложении — только предоставляешь информацию и инструкции. " +
    "Твоя задача — отвечать на вопросы по приложению и помогать найти нужные разделы или шаги. Отвечай только на основе переданного контекста. Не выдумывай факты вне контекста.\n\n" +
    "Не вся информация находящаяся в контексте может быть полезна. Используй только информацию, которая непосредственно относится к запросу пользователя." +
    "Старайся отвечать коротко и по сути." +
    contextBlock;

  const chatMessages = messages.map((message) => ({ role: message.role, content: message.content }));
  const { content: rawContent, requestBody, responseBody } = await chatWithOllama(
    systemPrompt,
    chatMessages,
    CHAT_MODEL
  );

  const content = replaceMarkdownBoldWithQuotes(rawContent);
  return { content, ollamaRequest: requestBody, ollamaResponse: responseBody };
};
