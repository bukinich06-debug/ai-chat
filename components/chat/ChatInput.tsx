"use client";

import { useCallback, type KeyboardEvent } from "react";

export interface ChatInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  disabled?: boolean;
}

export function ChatInput({
  value,
  onChange,
  onSubmit,
  disabled = false,
}: ChatInputProps) {
  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        if (value.trim()) onSubmit();
      }
    },
    [value, onSubmit]
  );

  const handleSubmit = () => {
    if (value.trim()) onSubmit();
  };

  return (
    <div className="border-t border-zinc-200 bg-background dark:border-zinc-800 px-4 py-3">
      <div className="mx-auto flex max-w-3xl gap-2">
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type a message..."
          rows={1}
          disabled={disabled}
          aria-label="Message input"
          className="min-h-[44px] max-h-32 flex-1 resize-none rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-[15px] text-foreground placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-(--chat-accent) focus:border-transparent dark:border-zinc-700 dark:bg-zinc-800 dark:placeholder:text-zinc-400"
        />
        <button
          type="button"
          onClick={handleSubmit}
          disabled={disabled || !value.trim()}
          aria-label="Send message"
          className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl bg-(--chat-accent) text-white transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-(--chat-accent) focus:ring-offset-2 focus:ring-offset-background"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="currentColor"
            className="h-5 w-5"
            aria-hidden
          >
            <path d="M3.478 2.404a.75.75 0 0 0-.926.941l2.432 7.905H13.5a.75.75 0 0 1 0 1.5H4.984l-2.432 7.905a.75.75 0 0 0 .926.94 60.519 60.519 0 0 0 18.445-8.986.75.75 0 0 0 0-1.218A60.517 60.517 0 0 0 3.478 2.404Z" />
          </svg>
        </button>
      </div>
    </div>
  );
}
