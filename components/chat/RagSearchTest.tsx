"use client";

import { useCallback, type KeyboardEvent, useState } from "react";

type SearchState = "idle" | "loading" | "result" | "error";
type SearchDiagnostics = {
  keywordVariants: string[];
  embeddingVariants: string[];
  salientTokens: string[];
  asksForLocation: boolean;
  entityPhrase: string | null;
};
type SearchChunk = {
  id: number;
  content: string;
  metadata: {
    title?: string;
    heading?: string;
    path?: string;
    source?: string;
    page?: string | number;
    section?: string;
    breadcrumbs?: string[] | string;
  } | null;
  score: number;
  vectorScore: number;
  keywordScore: number;
  tokenScore: number;
  matchedBy: string[];
  embeddingModel: string;
};

export function RagSearchTest() {
  const [query, setQuery] = useState("");
  const [chunks, setChunks] = useState<SearchChunk[]>([]);
  const [diagnostics, setDiagnostics] = useState<SearchDiagnostics | null>(null);
  const [vec, setVec] = useState<string | null>(null);
  const [searchState, setSearchState] = useState<SearchState>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const [answerLoading, setAnswerLoading] = useState(false);

  const runSearch = useCallback(async () => {
    const text = query.trim();
    if (!text) return;
    setSearchState("loading");
    setErrorMessage(null);
    setAnswer(null);
    setDiagnostics(null);
    setVec(null);
    try {
      const res = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: text }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error ?? "Ошибка запроса");
        setChunks([]);
        setDiagnostics(null);
        setVec(null);
        setSearchState("error");
        return;
      }
      setChunks(data.chunks ?? []);
      setDiagnostics(data.diagnostics ?? null);
      setVec(data.vec ?? null);
      setSearchState("result");
    } catch {
      setErrorMessage("Не удалось выполнить поиск. Проверьте сеть и сервер.");
      setChunks([]);
      setDiagnostics(null);
      setVec(null);
      setSearchState("error");
    }
  }, [query]);

  const generateAnswer = useCallback(async () => {
    const text = query.trim();
    if (!text || answerLoading) return;
    setAnswerLoading(true);
    setAnswer(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [{ id: "1", role: "user", content: text }],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAnswer(data.content ?? data.error ?? "Ошибка запроса");
        return;
      }
      setAnswer(data.content ?? "");
    } catch {
      setAnswer("Не удалось получить ответ. Проверьте сеть и сервер.");
    } finally {
      setAnswerLoading(false);
    }
  }, [query, answerLoading]);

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
          Введите запрос — будут показаны чанки семантического поиска, затем можно сгенерировать ответ через Ollama.
        </p>
      </div>
      <div className="border-t border-zinc-200 dark:border-zinc-800 px-4 py-3">
        <div className="mx-auto flex max-w-3xl gap-2">
          <textarea
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Запрос для поиска по базе знаний..."
            rows={2}
            disabled={searchState === "loading"}
            aria-label="Search query"
            className="min-h-[44px] max-h-32 flex-1 resize-none rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-[15px] text-foreground placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-(--chat-accent) focus:border-transparent dark:border-zinc-700 dark:bg-zinc-800 dark:placeholder:text-zinc-400"
          />
          <div className="flex shrink-0 flex-col gap-2">
            <button
              type="button"
              onClick={runSearch}
              disabled={searchState === "loading" || !query.trim()}
              aria-label="Search"
              className="flex h-[44px] min-w-[100px] items-center justify-center rounded-xl bg-(--chat-accent) text-white transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-(--chat-accent) focus:ring-offset-2 focus:ring-offset-background"
            >
              {searchState === "loading" ? "..." : "Поиск"}
            </button>
            {searchState === "result" && chunks.length > 0 && (
              <button
                type="button"
                onClick={generateAnswer}
                disabled={answerLoading}
                className="flex h-[44px] min-w-[100px] items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 text-foreground transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-zinc-400 focus:ring-offset-2 focus:ring-offset-background"
              >
                {answerLoading ? "..." : "Сгенерировать ответ"}
              </button>
            )}
          </div>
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
              {diagnostics && (
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/50 px-4 py-3 text-sm text-zinc-700 dark:text-zinc-300">
                  <p className="font-medium text-zinc-600 dark:text-zinc-400">Диагностика запроса</p>
                  <p className="mt-2">
                    Сущность: <span className="font-mono">{diagnostics.entityPhrase ?? "—"}</span>
                  </p>
                  <p>
                    Навигационный вопрос: {diagnostics.asksForLocation ? "да" : "нет"}
                  </p>
                  <p>
                    Keyword variants:{" "}
                    <span className="font-mono">
                      {diagnostics.keywordVariants.join(" | ") || "—"}
                    </span>
                  </p>
                  <p>
                    Embedding variants:{" "}
                    <span className="font-mono">
                      {diagnostics.embeddingVariants.join(" | ") || "—"}
                    </span>
                  </p>
                  <p>
                    Смысловые токены:{" "}
                    <span className="font-mono">
                      {diagnostics.salientTokens.join(", ") || "—"}
                    </span>
                  </p>
                </div>
              )}
              <p className="text-sm font-medium text-zinc-600 dark:text-zinc-400">
                Найдено чанков: {chunks.length}
              </p>
              {vec != null && (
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
                        <span className="font-mono">score={chunk.score}</span>
                        <span className="font-mono">keyword={chunk.keywordScore}</span>
                        <span className="font-mono">vector={chunk.vectorScore}</span>
                        <span className="font-mono">tokens={chunk.tokenScore}</span>
                        <span className="font-mono">{chunk.embeddingModel}</span>
                      </div>
                      {chunk.metadata && (
                        <div className="mt-2 flex flex-col gap-1 text-xs text-zinc-600 dark:text-zinc-300">
                          {chunk.metadata.title && <p>Заголовок: {chunk.metadata.title}</p>}
                          {chunk.metadata.heading && <p>Раздел: {chunk.metadata.heading}</p>}
                          {chunk.metadata.path && <p>Путь: {chunk.metadata.path}</p>}
                          {breadcrumbs && <p>Навигация: {breadcrumbs}</p>}
                          {chunk.metadata.source && <p>Источник: {chunk.metadata.source}</p>}
                          {chunk.metadata.page != null && <p>Страница: {chunk.metadata.page}</p>}
                        </div>
                      )}
                      <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
                        Matched by: {chunk.matchedBy.join(", ")}
                      </p>
                      <span className="mt-2 block whitespace-pre-wrap">{chunk.content}</span>
                    </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
          {answer !== null && (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800/50 px-4 py-3">
              <p className="text-sm font-medium text-zinc-600 dark:text-zinc-400 mb-2">
                Ответ Ollama
              </p>
              <p className="text-sm whitespace-pre-wrap">{answer}</p>
            </div>
          )}
          {searchState === "idle" && !errorMessage && (
            <div className="flex flex-1 items-center justify-center py-12 text-center">
              <p className="text-zinc-500 dark:text-zinc-400 text-sm">
                Введите запрос и нажмите «Поиск», чтобы увидеть найденные чанки.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
