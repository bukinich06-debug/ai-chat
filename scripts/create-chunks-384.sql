-- New RAG chunks table with 384-dim embeddings (for external embed service).
-- Run once: psql $DATABASE_URL -f scripts/create-chunks-384.sql
-- Then run: npm run rembed (reads from chunks, fills chunks_384 via embed service).

CREATE TABLE IF NOT EXISTS chunks_384 (
  id         SERIAL PRIMARY KEY,
  content    TEXT NOT NULL,
  embedding  vector(384) NOT NULL,
  metadata   JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS chunks_384_embedding_hnsw_idx
  ON chunks_384
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS chunks_384_metadata_gin_idx
  ON chunks_384
  USING gin (metadata);

COMMENT ON TABLE chunks_384 IS 'RAG chunks with 384-dim embeddings (e.g. from external embed service)';
COMMENT ON COLUMN chunks_384.embedding IS 'Vector dimension 384';
