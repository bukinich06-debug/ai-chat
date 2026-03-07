"use client";

import { MessageList, type Message } from "./MessageList";
import { ChatInput } from "./ChatInput";

export interface ChatLayoutProps {
  messages: Message[];
  inputValue: string;
  onInputChange: (value: string) => void;
  onSend: () => void;
  disabled?: boolean;
  loading?: boolean;
}

export function ChatLayout({
  messages,
  inputValue,
  onInputChange,
  onSend,
  disabled = false,
  loading = false,
}: ChatLayoutProps) {
  return (
    <div className="flex h-screen flex-col bg-background text-foreground font-sans">
      <header className="shrink-0 border-b border-zinc-200 dark:border-zinc-800 px-4 py-3">
        <div className="mx-auto max-w-3xl">
          <h1 className="text-lg font-semibold tracking-tight">Chat</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Send a message to start
          </p>
        </div>
      </header>
      <MessageList messages={messages} loading={loading} />
      <ChatInput
        value={inputValue}
        onChange={onInputChange}
        onSubmit={onSend}
        disabled={disabled}
      />
    </div>
  );
}
