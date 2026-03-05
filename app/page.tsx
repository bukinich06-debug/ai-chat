"use client";

import { useState, useCallback } from "react";
import { ChatLayout } from "@/components/chat/ChatLayout";
import type { Message } from "@/components/chat/MessageList";

function generateId() {
  return Math.random().toString(36).slice(2);
}

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState("");

  const handleSend = useCallback(() => {
    const text = inputValue.trim();
    if (!text) return;
    const userMessage: Message = {
      id: generateId(),
      role: "user",
      content: text,
    };
    setMessages((prev) => [...prev, userMessage]);
    setInputValue("");
    // Placeholder assistant reply so both bubble styles are visible
    const assistantMessage: Message = {
      id: generateId(),
      role: "assistant",
      content: "Message received.",
    };
    setMessages((prev) => [...prev, assistantMessage]);
  }, [inputValue]);

  return (
    <ChatLayout
      messages={messages}
      inputValue={inputValue}
      onInputChange={setInputValue}
      onSend={handleSend}
    />
  );
}
