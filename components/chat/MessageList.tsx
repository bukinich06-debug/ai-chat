"use client";

import { useEffect, useRef } from "react";
import { MessageBubble } from "./MessageBubble";

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
}

export interface MessageListProps {
  messages: Message[];
}

export function MessageList({ messages }: MessageListProps) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  return (
    <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">
      <div className="mx-auto flex max-w-3xl flex-col gap-3">
        {messages.length === 0 ? (
          <div className="flex flex-1 items-center justify-center py-12 text-center">
            <p className="text-zinc-500 dark:text-zinc-400 text-sm">
              No messages yet. Type below to start the conversation.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <MessageBubble key={msg.id} role={msg.role} content={msg.content} />
          ))
        )}
        <div ref={endRef} aria-hidden />
      </div>
    </div>
  );
}
