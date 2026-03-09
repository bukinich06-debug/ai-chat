/**
 * Форматирование чанка для подстановки в контекст LLM.
 */
import type { ChunkMetadata } from "@/lib/vector-search/types";

export function formatChunkForContext(match: {
  content: string;
  metadata?: ChunkMetadata | null;
}): string {
  const lines: string[] = [];
  const metadata = match.metadata;
  if (metadata?.title) lines.push(`Заголовок: ${metadata.title}`);
  if (metadata?.heading) lines.push(`Раздел: ${metadata.heading}`);
  if (metadata?.path) lines.push(`Путь: ${metadata.path}`);
  if (metadata?.breadcrumbs) {
    const breadcrumbs = Array.isArray(metadata.breadcrumbs)
      ? metadata.breadcrumbs.map((item) => String(item)).join(" → ")
      : String(metadata.breadcrumbs);
    if (breadcrumbs.trim()) lines.push(`Навигация: ${breadcrumbs.trim()}`);
  }
  if (metadata?.page != null) lines.push(`Страница: ${metadata.page}`);
  if (metadata?.source) lines.push(`Источник: ${metadata.source}`);
  lines.push(match.content);
  return lines.join("\n");
}
