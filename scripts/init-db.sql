-- Enable pgvector extension (run as superuser or DB owner)
-- Install from: https://github.com/pgvector/pgvector#installation
CREATE EXTENSION IF NOT EXISTS vector;

-- Table for RAG chunks. Embedding dimension must match your EMBED_MODEL (e.g. 768 for nomic-embed-text)
CREATE TABLE IF NOT EXISTS chunks (
  id         SERIAL PRIMARY KEY,
  content    TEXT NOT NULL,
  embedding  vector(768) NOT NULL,
  metadata   JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Index for fast cosine similarity search (operator <=>)
CREATE INDEX IF NOT EXISTS chunks_embedding_hnsw_idx
  ON chunks
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS chunks_metadata_gin_idx
  ON chunks
  USING gin (metadata);

-- Optional: IVFFlat alternative (faster build, good for static data)
-- CREATE INDEX chunks_embedding_ivfflat_idx ON chunks USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);

COMMENT ON TABLE chunks IS 'RAG chunks with embeddings for vector similarity search';
COMMENT ON COLUMN chunks.embedding IS 'Vector dimension must match Ollama embed model (e.g. 768)';
COMMENT ON COLUMN chunks.metadata IS 'Optional chunk metadata: title, heading, path, source, page, breadcrumbs, section';
