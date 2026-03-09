"use client";

import { ChatLayout } from "@/components/chat/ChatLayout";
import { RagSearchTest } from "@/components/chat/RagSearchTest";
import { EmbedSearchTest } from "@/components/chat/EmbedSearchTest";
import { EmbedSearchTest1024 } from "@/components/chat/EmbedSearchTest1024";
import type { Message } from "@/components/chat/MessageList";
import { useCallback, useState } from "react";

function generateId() {
  return Math.random().toString(36).slice(2);
}

type TabId = "chat" | "search" | "embed-search" | "embed-search-1024";

export default function Home() {
  const [activeTab, setActiveTab] = useState<TabId>("chat");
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
    <div className="flex h-screen flex-col bg-background text-foreground">
      <header className="shrink-0 border-b border-zinc-200 dark:border-zinc-800 px-4 py-3">
        <div className="mx-auto max-w-3xl flex gap-6">
          <button
            type="button"
            onClick={() => setActiveTab("chat")}
            className={`text-sm font-medium transition-colors ${
              activeTab === "chat"
                ? "text-(--chat-accent)"
                : "text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Чат
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("search")}
            className={`text-sm font-medium transition-colors ${
              activeTab === "search"
                ? "text-(--chat-accent)"
                : "text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Тест поиска
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("embed-search")}
            className={`text-sm font-medium transition-colors ${
              activeTab === "embed-search"
                ? "text-(--chat-accent)"
                : "text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Прямой поиск (chunks_384)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("embed-search-1024")}
            className={`text-sm font-medium transition-colors ${
              activeTab === "embed-search-1024"
                ? "text-(--chat-accent)"
                : "text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Прямой поиск (chunks_1024)
          </button>
        </div>
      </header>
      <div className="flex-1 min-h-0">
        {activeTab === "chat" && (
          <ChatLayout
            messages={messages}
            inputValue={inputValue}
            onInputChange={setInputValue}
            onSend={handleSend}
            disabled={loading}
            loading={loading}
          />
        )}
        {activeTab === "search" && <RagSearchTest />}
        {activeTab === "embed-search" && <EmbedSearchTest />}
        {activeTab === "embed-search-1024" && <EmbedSearchTest1024 />}
      </div>
    </div>
  );
}
