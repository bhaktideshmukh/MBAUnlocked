-- PR 6b: QueryEmbeddingCache (hash + vector(1024) only, zero raw query/profile text, 7d TTL)
-- Non-destructive additive migration. Existing tables and rows are untouched.
--
-- Rollback (only if requested):
--   DROP TABLE IF EXISTS "QueryEmbeddingCache";

CREATE TABLE "QueryEmbeddingCache" (
  "queryHash" TEXT NOT NULL,
  "embedding" vector(1024) NOT NULL,
  "embeddingModel" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "QueryEmbeddingCache_pkey" PRIMARY KEY ("queryHash")
);

CREATE INDEX "QueryEmbeddingCache_expiresAt_idx"
  ON "QueryEmbeddingCache"("expiresAt");
