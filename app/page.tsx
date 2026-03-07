"use client";

import { ChatLayout } from "@/components/chat/ChatLayout";
import type { Message } from "@/components/chat/MessageList";
import { useCallback, useState } from "react";

function generateId() {
  return Math.random().toString(36).slice(2);
}

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSend = useCallback(async () => {
    const text = inputValue.trim();
    if (!text || loading) return;
    const userMessage: Message = {
      id: generateId(),
      role: "user",
      content: text,
    };
    setMessages((prev) => [...prev, userMessage]);
    setInputValue("");
    setLoading(true);

    const messageList = [...messages, userMessage];

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: messageList.map((m) => ({ id: m.id, role: m.role, content: m.content })),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        const assistantMessage: Message = {
          id: generateId(),
          role: "assistant",
          content: data.content ?? data.error ?? "Ошибка запроса.",
        };
        setMessages((prev) => [...prev, assistantMessage]);
        return;
      }

      if (data.ollamaRequest != null) console.log("[Ollama request JSON]", data.ollamaRequest);
      if (data.ollamaResponse != null)
        console.log("[Ollama response JSON]", data.ollamaResponse);

      const assistantMessage: Message = {
        id: generateId(),
        role: "assistant",
        content: data.content ?? "",
      };

      setMessages((prev) => [...prev, assistantMessage]);
    } catch {
      const assistantMessage: Message = {
        id: generateId(),
        role: "assistant",
        content: "Не удалось отправить сообщение. Проверьте сеть и сервер.",
      };

      setMessages((prev) => [...prev, assistantMessage]);
    } finally {
      setLoading(false);
    }
  }, [inputValue, messages, loading]);

  return (
    <ChatLayout
      messages={messages}
      inputValue={inputValue}
      onInputChange={setInputValue}
      onSend={handleSend}
      disabled={loading}
      loading={loading}
    />
  );
}
