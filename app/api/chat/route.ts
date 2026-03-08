import { NextRequest, NextResponse } from "next/server";
import { processChat } from "./chat.service";

export type ChatRequestBody = { messages: { id: string; role: string; content: string }[] };

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as ChatRequestBody;
    const messages = body.messages ?? [];

    if (messages.length === 0) {
      return NextResponse.json(
        { error: "No user message" },
        { status: 400 }
      );
    }

    const result = await processChat(messages);

    return NextResponse.json(result);
  } catch (err) {
    console.error("Chat API error:", err);

    const message = err instanceof Error ? err.message : "Unknown error";
    if (message === "No user message") {
      return NextResponse.json(
        { error: message },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { error: message, content: "Не удалось получить ответ. Проверьте Ollama и подключение к БД." },
      { status: 500 }
    );
  }
}
