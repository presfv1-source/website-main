CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS conversation_embeddings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE UNIQUE,
  brokerage_id UUID NOT NULL REFERENCES brokerages(id),
  embedding vector(1536) NOT NULL,
  conversation_text TEXT NOT NULL,
  final_score INTEGER NOT NULL DEFAULT 0,
  lead_status VARCHAR(30) NOT NULL,
  is_converted BOOLEAN NOT NULL DEFAULT false,
  time_to_claim_minutes INTEGER,
  message_count INTEGER NOT NULL DEFAULT 0,
  intent_type VARCHAR(50) DEFAULT 'unknown',
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS conversation_embeddings_brokerage_id_idx
  ON conversation_embeddings(brokerage_id);

CREATE INDEX IF NOT EXISTS conversation_embeddings_lead_status_idx
  ON conversation_embeddings(lead_status);

CREATE INDEX IF NOT EXISTS conversation_embeddings_final_score_idx
  ON conversation_embeddings(final_score);

CREATE INDEX IF NOT EXISTS conversation_embeddings_embedding_idx
  ON conversation_embeddings USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE TABLE IF NOT EXISTS rag_retrieval_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brokerage_id UUID NOT NULL REFERENCES brokerages(id),
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  retrieved_count INTEGER NOT NULL DEFAULT 0,
  query_time_ms INTEGER NOT NULL DEFAULT 0,
  retrieved_ids JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMP NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rag_retrieval_log_brokerage_id_idx
  ON rag_retrieval_log(brokerage_id);

CREATE INDEX IF NOT EXISTS rag_retrieval_log_created_at_idx
  ON rag_retrieval_log(created_at);
