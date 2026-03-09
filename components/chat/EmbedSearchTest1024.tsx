"use client";

import { useCallback, type KeyboardEvent, useState } from "react";
import type { ChunkMetadata } from "@/lib/vector-search/types";

type SearchState = "idle" | "loading" | "result" | "error";

type SimpleChunk = {
  id: number;
  content: string;
  metadata: ChunkMetadata | null;
  distance: number;
};

export function EmbedSearchTest1024() {
  const [query, setQuery] = useState("");
  const [chunks, setChunks] = useState<SimpleChunk[]>([]);
  const [searchState, setSearchState] = useState<SearchState>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [vec, setVec] = useState<string | null>(null);

  const runSearch = useCallback(async () => {
    const text = query.trim();
    if (!text) return;
    setSearchState("loading");
    setErrorMessage(null);
    try {
      const res = await fetch("/api/embed-search-1024", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error ?? "Ошибка запроса");
        setChunks([]);
        setVec(null);
        setSearchState("error");
        return;
      }
      const rawChunks = data.chunks ?? [];
      setChunks(
        rawChunks.map((c: { id: number; content: string; metadata?: unknown; distance: number }) => ({
          id: c.id,
          content: c.content,
          metadata: c.metadata && typeof c.metadata === "object" && !Array.isArray(c.metadata)
            ? (c.metadata as ChunkMetadata)
            : null,
          distance: c.distance,
        }))
      );
      setVec(data.vec ?? null);
      setSearchState("result");
    } catch {
      setErrorMessage("Не удалось выполнить поиск. Проверьте сеть и сервер.");
      setChunks([]);
      setSearchState("error");
    }
  }, [query]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        if (query.trim()) runSearch();
      }
    },
    [query, runSearch]
  );

  return (
    <div className="flex h-full flex-col bg-background text-foreground font-sans">
      <div className="shrink-0 border-b border-zinc-200 dark:border-zinc-800 px-4 py-3">
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Семантический поиск по таблице chunks_1024: введите текст → эмбеддинг через /embed с
          role: &quot;query&quot; → поиск по векторам (1024).
        </p>
      </div>
      <div className="border-t border-zinc-200 dark:border-zinc-800 px-4 py-3">
        <div className="mx-auto flex max-w-3xl gap-2">
          <textarea
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Текст для семантического поиска..."
            rows={2}
            disabled={searchState === "loading"}
            aria-label="Search text"
            className="min-h-[44px] max-h-32 flex-1 resize-none rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-[15px] text-foreground placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-(--chat-accent) focus:border-transparent dark:border-zinc-700 dark:bg-zinc-800 dark:placeholder:text-zinc-400"
          />
          <button
            type="button"
            onClick={runSearch}
            disabled={searchState === "loading" || !query.trim()}
            aria-label="Search"
            className="flex h-[44px] min-w-[100px] shrink-0 items-center justify-center rounded-xl bg-(--chat-accent) text-white transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-(--chat-accent) focus:ring-offset-2 focus:ring-offset-background"
          >
            {searchState === "loading" ? "..." : "Поиск"}
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">
        <div className="mx-auto max-w-3xl flex flex-col gap-4">
          {searchState === "error" && errorMessage && (
            <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-800 dark:text-red-200">
              {errorMessage}
            </div>
          )}
          {searchState === "result" && (
            <>
              <p className="text-sm font-medium text-zinc-600 dark:text-zinc-400">
                Найдено чанков: {chunks.length}
              </p>
              {vec && (
                <pre className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 break-all whitespace-pre-wrap">
                  {vec}
                </pre>
              )}
              {chunks.length === 0 ? (
                <p className="text-sm text-zinc-500 dark:text-zinc-400">
                  По запросу чанки не найдены.
                </p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {chunks.map((chunk, i) => {
                    const breadcrumbs = Array.isArray(chunk.metadata?.breadcrumbs)
                      ? chunk.metadata?.breadcrumbs.join(" → ")
                      : chunk.metadata?.breadcrumbs;
                    return (
                      <li
                        key={chunk.id}
                        className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/50 px-4 py-3 text-sm text-foreground"
                      >
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                          <span className="font-mono">#{i + 1}</span>
                          <span className="font-mono">id={chunk.id}</span>
                          <span className="font-mono">distance={chunk.distance.toFixed(4)}</span>
                        </div>
                        {chunk.metadata && (
                          <div className="mt-2 flex flex-col gap-1 text-xs text-zinc-600 dark:text-zinc-300">
                            {chunk.metadata.title && <p>Заголовок: {chunk.metadata.title}</p>}
                            {chunk.metadata.heading && <p>Раздел: {chunk.metadata.heading}</p>}
                            {chunk.metadata.path && <p>Путь: {chunk.metadata.path}</p>}
                            {breadcrumbs && <p>Навигация: {breadcrumbs}</p>}
                            {chunk.metadata.source && <p>Источник: {chunk.metadata.source}</p>}
                            {chunk.metadata.page != null && (
                              <p>Страница: {chunk.metadata.page}</p>
                            )}
                          </div>
                        )}
                        <span className="mt-2 block whitespace-pre-wrap">{chunk.content}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
          {searchState === "idle" && !errorMessage && (
            <div className="flex flex-1 items-center justify-center py-12 text-center">
              <p className="text-zinc-500 dark:text-zinc-400 text-sm">
                Введите текст и нажмите «Поиск» — будет получен эмбеддинг (role: query) и выполнен
                поиск по chunks_1024.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
