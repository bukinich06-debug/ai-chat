/**
 * Compare RAG retrieval quality for several embedding models on the same DB.
 * Usage:
 *   npm run benchmark:embeddings
 *   npm run benchmark:embeddings -- benchmarks/retrieval-cases.json evilfreelancer/enbeddrus bge-m3
 */

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildRagQueryPlan, searchRagMatches } from "../lib/rag-search";

type BenchmarkCase = {
  id: string;
  query: string;
  expectedAny: string[];
  topK?: number;
  note?: string;
};

type BenchmarkFile = {
  cases: BenchmarkCase[];
};

function loadEnv(): void {
  const root = resolve(process.cwd());
  for (const name of [".env", ".env.local"]) {
    const path = resolve(root, name);
    if (!existsSync(path)) continue;
    const raw = readFileSync(path, "utf-8");
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const value = trimmed.slice(eq + 1).trim();
      if (key && process.env[key] === undefined) {
        process.env[key] = value.replace(/^["']|["']$/g, "");
      }
    }
  }
}

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function parseArgs(): { filePath: string; models: string[] } {
  const args = process.argv.slice(2);
  const fileArg = args.find((arg) => arg.endsWith(".json"));
  const filePath = resolve(fileArg ?? "benchmarks/retrieval-cases.json");
  const explicitModels = args.filter((arg) => arg !== fileArg);
  const envModels = (process.env.BENCHMARK_MODELS ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const models = explicitModels.length > 0 ? explicitModels : envModels;
  return {
    filePath,
    models:
      models.length > 0
        ? models
        : [process.env.EMBED_MODEL ?? "evilfreelancer/enbeddrus", "bge-m3", "nomic-embed-text"],
  };
}

function loadCases(filePath: string): BenchmarkCase[] {
  if (!existsSync(filePath)) {
    throw new Error(`Benchmark file not found: ${filePath}`);
  }
  const raw = readFileSync(filePath, "utf-8");
  const parsed = JSON.parse(raw) as BenchmarkFile;
  if (!Array.isArray(parsed.cases) || parsed.cases.length === 0) {
    throw new Error("Benchmark file must contain a non-empty 'cases' array");
  }
  return parsed.cases;
}

async function listLocalModels(): Promise<Set<string>> {
  const host = process.env.OLLAMA_HOST ?? "http://localhost:11434";
  const res = await fetch(`${host}/api/tags`);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Ollama tags failed: ${res.status} ${text}`);
  }
  const json = (await res.json()) as { models?: Array<{ name?: string }> };
  return new Set((json.models ?? []).map((model) => model.name).filter(Boolean) as string[]);
}

function computeRank(contents: string[], expectedAny: string[]): number {
  const normalizedExpected = expectedAny.map((item) => normalizeWhitespace(item).toLowerCase());
  return contents.findIndex((content) =>
    normalizedExpected.some((expected) => content.toLowerCase().includes(expected))
  );
}

async function main() {
  loadEnv();
  const { filePath, models } = parseArgs();
  const cases = loadCases(filePath);
  const localModels = await listLocalModels();
  const availableModels = models.filter((model) => localModels.has(model));

  if (availableModels.length === 0) {
    throw new Error(
      `None of the requested models are available locally. Requested: ${models.join(", ")}`
    );
  }

  console.log(`Benchmark file: ${filePath}`);
  console.log(`Models: ${availableModels.join(", ")}`);
  if (availableModels.length !== models.length) {
    const skipped = models.filter((model) => !localModels.has(model));
    console.log(`Skipped missing models: ${skipped.join(", ")}`);
  }
  console.log("");

  for (const model of availableModels) {
    console.log(`=== ${model} ===`);

    try {
      let totalScore = 0;
      let top1Hits = 0;
      let top3Hits = 0;

      for (const benchCase of cases) {
        const topK = benchCase.topK ?? 5;
        const plan = buildRagQueryPlan(benchCase.query);
        const matches = await searchRagMatches(benchCase.query, { topK, embedModel: model });
        const contents = matches.map((match) => `${match.content}\n${JSON.stringify(match.metadata ?? {})}`);
        const rank = computeRank(contents, benchCase.expectedAny);
        const score = rank === 0 ? 3 : rank >= 0 && rank < 3 ? 2 : rank >= 0 ? 1 : 0;
        totalScore += score;
        if (rank === 0) top1Hits++;
        if (rank >= 0 && rank < 3) top3Hits++;

        console.log(
          `${benchCase.id}: score=${score} rank=${rank >= 0 ? rank + 1 : "miss"} query="${benchCase.query}"`
        );
        console.log(`  entity=${plan.entityPhrase ?? "—"} variants=${plan.embeddingVariants.join(" | ")}`);
        if (benchCase.note) console.log(`  note=${benchCase.note}`);
        if (matches[0]) {
          const top = matches[0];
          const preview = normalizeWhitespace(top.content).slice(0, 160);
          console.log(`  top1=${preview}`);
        }
      }

      console.log(
        `SUMMARY ${model}: total=${totalScore}/${cases.length * 3} top1=${top1Hits}/${cases.length} top3=${top3Hits}/${cases.length}`
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.log(`FAILED ${model}: ${message}`);
    }
    console.log("");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
