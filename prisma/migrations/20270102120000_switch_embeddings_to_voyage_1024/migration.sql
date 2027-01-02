-- PR 6a provider switch: vector(768) Gemini -> vector(1024) Voyage AI (voyage-4-large)
-- Clears any existing 768-dim embeddings so all chunks are cleanly re-embedded
-- with a single model (voyage-4-large, 1024 dims) and rebuilds the HNSW cosine index.
-- Note: Existing chunk text rows and all Transcript data remain untouched.
--
-- Rollback (only if requested):
--   DROP INDEX IF EXISTS "TranscriptChunk_embedding_hnsw_idx";
--   UPDATE "TranscriptChunk" SET "embedding" = NULL, "embeddingModel" = NULL;
--   ALTER TABLE "TranscriptChunk" ALTER COLUMN "embedding" TYPE vector(768) USING NULL;
--   CREATE INDEX "TranscriptChunk_embedding_hnsw_idx"
--     ON "TranscriptChunk" USING hnsw ("embedding" vector_cosine_ops)
--     WITH (m = 16, ef_construction = 64);

DROP INDEX IF EXISTS "TranscriptChunk_embedding_hnsw_idx";

UPDATE "TranscriptChunk"
SET "embedding" = NULL,
    "embeddingModel" = NULL,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "embedding" IS NOT NULL
   OR "embeddingModel" IS NOT NULL;

ALTER TABLE "TranscriptChunk"
  ALTER COLUMN "embedding" TYPE vector(1024)
  USING NULL;

CREATE INDEX "TranscriptChunk_embedding_hnsw_idx"
  ON "TranscriptChunk"
  USING hnsw ("embedding" vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
