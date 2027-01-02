-- PR 6a: Grounded RAG foundation (pgvector + TranscriptChunk)
-- Non-destructive additive migration. Existing tables and rows are untouched.
-- Note: Prisma's Unsupported("vector(768)") does not model HNSW/GIN functional indexes,
-- so `prisma migrate diff` will report those DB-side indexes as extra objects.
--
-- Rollback (only if requested):
--   DROP TABLE IF EXISTS "TranscriptChunk";
--   (Keep vector extension enabled or DROP EXTENSION vector only if unused.)

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE "TranscriptChunk" (
  "id" TEXT NOT NULL,
  "transcriptId" TEXT NOT NULL,
  "collegeId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "topicTags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "chunkText" TEXT NOT NULL,
  "contentHash" TEXT NOT NULL,
  "embedding" vector(768),
  "embeddingModel" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "TranscriptChunk_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "TranscriptChunk"
  ADD CONSTRAINT "TranscriptChunk_transcriptId_fkey"
  FOREIGN KEY ("transcriptId") REFERENCES "Transcript"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "TranscriptChunk_transcriptId_position_key"
  ON "TranscriptChunk"("transcriptId", "position");

CREATE INDEX "TranscriptChunk_collegeId_idx"
  ON "TranscriptChunk"("collegeId");

CREATE INDEX "TranscriptChunk_embedding_hnsw_idx"
  ON "TranscriptChunk"
  USING hnsw ("embedding" vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX "TranscriptChunk_fts_idx"
  ON "TranscriptChunk"
  USING gin (to_tsvector('english', "chunkText"));
