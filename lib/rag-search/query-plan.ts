/**
 * Построение плана запроса: варианты для keyword/vector поиска, токены, признак «где находится».
 * Используется только гибридным провайдером; при замене на внешний API не вызывается.
 */

import type { RagQueryPlan } from "./types";

const LEADING_QUERY_TOKENS = new Set([
  "где", "как", "что", "какой", "какая", "какие", "какое", "зачем", "почему", "когда", "куда",
  "откуда", "чей", "сколько", "ли", "можно", "может", "нужно", "надо", "надобно", "следует",
  "необходимо", "найти", "найдти", "посмотреть", "открыть", "перейти", "перехожу", "перейдем",
  "настроить", "настроен", "настроена", "настроено", "настроены", "настраивать", "настраивается",
  "настраиваются", "находится", "находятся", "расположен", "расположена", "расположены",
  "лежит", "лежат", "есть", "это", "раздел", "вкладка", "пункт", "в", "во", "на",
]);

const QUERY_STOPWORDS = new Set([
  ...LEADING_QUERY_TOKENS,
  "для", "по", "из", "со", "с", "у", "к", "и", "или", "а", "но", "про", "об", "обо", "же", "бы", "мне", "пожалуйста",
]);

const NAVIGATION_HINT_RE = /\b(где|куда|перейти|открыть|вкладк|раздел|меню|настро(?:йк|ить)|располож|наход)\b/i;

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function uniqueStrings(items: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const value = normalizeWhitespace(item ?? "");
    if (!value || value.length < 2) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .map((part) => part.trim())
    .filter((part) => part.length >= 2);
}

/** Извлекает фразы в кавычках «...» и "...", чтобы искать по ним отдельно. */
function extractQuotedPhrases(text: string): string[] {
  const phrases: string[] = [];
  const guillemetRe = /«([^»]+)»/g;
  let match: RegExpExecArray | null;
  while ((match = guillemetRe.exec(text)) !== null) {
    const phrase = normalizeWhitespace(match[1]);
    if (phrase && !phrases.includes(phrase)) phrases.push(phrase);
  }
  const quoteRe = /"([^"]+)"/g;
  while ((match = quoteRe.exec(text)) !== null) {
    const phrase = normalizeWhitespace(match[1]);
    if (phrase && !phrases.includes(phrase)) phrases.push(phrase);
  }
  return phrases;
}

/** Для вопроса без кавычек извлекает сущность без вопросительных слов и вспомогательных глаголов. */
function extractQuestionCore(text: string): string | null {
  const clean = normalizeWhitespace(text.replace(/[?!.]+$/g, ""));
  const tokens = tokenize(clean);
  if (tokens.length === 0) return null;
  let start = 0;
  while (start < tokens.length && LEADING_QUERY_TOKENS.has(tokens[start])) {
    start++;
  }
  const core = tokens.slice(start).join(" ");
  if (core.length >= 2 && core !== tokens.join(" ")) return core;
  return null;
}

/** Строит план запроса: варианты для keyword/vector, токены, признак «где находится». */
export function buildRagQueryPlan(queryText: string): RagQueryPlan {
  const rawQuery = normalizeWhitespace(queryText);
  const cleanQuery = normalizeWhitespace(rawQuery.replace(/[?!.]+$/g, ""));
  const quotedPhrases = extractQuotedPhrases(cleanQuery);
  const questionCore = extractQuestionCore(cleanQuery);
  const salientTokens = uniqueStrings(
    tokenize(questionCore ?? cleanQuery).filter((token) => !QUERY_STOPWORDS.has(token))
  );
  const entityPhrase =
    questionCore ?? (salientTokens.length > 0 ? salientTokens.join(" ") : cleanQuery || null);
  const keywordVariants = uniqueStrings([rawQuery, cleanQuery, ...quotedPhrases, entityPhrase]);
  const embeddingVariants = uniqueStrings([rawQuery, entityPhrase, ...quotedPhrases]);
  return {
    rawQuery,
    cleanQuery,
    keywordVariants,
    embeddingVariants,
    salientTokens,
    asksForLocation: NAVIGATION_HINT_RE.test(rawQuery),
    entityPhrase,
  };
}
