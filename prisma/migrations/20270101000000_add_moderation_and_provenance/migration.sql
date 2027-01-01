-- PR 4: Corpus quality, provenance, moderation, Q&A ordering, and audit trail
-- Non-destructive additive migration. Existing rows default to:
--   User.role = 'USER'
--   Transcript.sourceType = 'COMMUNITY' (updated to REDDIT by backfill script)
--   Transcript.moderationStatus = 'PENDING' (clean 947 approved by backfill script after review)
--   Transcript.piiRedactionStatus = 'NOT_CHECKED'
--   QuestionAnswer.position = 0 (numbered sequentially by backfill script)
--
-- Rollback instructions: see docs/BACKUP_RUNBOOK.md

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('USER', 'ADMIN');

-- CreateEnum
CREATE TYPE "TranscriptSourceType" AS ENUM ('COMMUNITY', 'REDDIT', 'IMPORT', 'ADMIN');

-- CreateEnum
CREATE TYPE "ModerationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'TAKEN_DOWN');

-- CreateEnum
CREATE TYPE "PiiRedactionStatus" AS ENUM ('NOT_CHECKED', 'CHECKED', 'REDACTED');

-- AlterTable: User
ALTER TABLE "User"
  ADD COLUMN "role" "UserRole" NOT NULL DEFAULT 'USER';

-- AlterTable: Transcript
ALTER TABLE "Transcript"
  ADD COLUMN "sourceType" "TranscriptSourceType" NOT NULL DEFAULT 'COMMUNITY',
  ADD COLUMN "sourceId" TEXT,
  ADD COLUMN "sourceUrl" TEXT,
  ADD COLUMN "ingestionRunId" TEXT,
  ADD COLUMN "moderationStatus" "ModerationStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "qualityScore" DOUBLE PRECISION,
  ADD COLUMN "piiRedactionStatus" "PiiRedactionStatus" NOT NULL DEFAULT 'NOT_CHECKED',
  ADD COLUMN "interviewSeason" TEXT,
  ADD COLUMN "interviewYear" INTEGER,
  ADD COLUMN "moderatedById" TEXT,
  ADD COLUMN "moderatedAt" TIMESTAMP(3),
  ADD COLUMN "moderationReason" TEXT,
  ADD COLUMN "takenDownAt" TIMESTAMP(3),
  ADD COLUMN "takenDownReason" TEXT,
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable: QuestionAnswer
ALTER TABLE "QuestionAnswer"
  ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;

-- AlterTable: Report
ALTER TABLE "Report"
  ADD COLUMN "resolvedById" TEXT,
  ADD COLUMN "resolvedAt" TIMESTAMP(3),
  ADD COLUMN "resolutionNote" TEXT;

-- CreateTable: ModerationAuditLog
CREATE TABLE "ModerationAuditLog" (
  "id" TEXT NOT NULL,
  "targetType" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "reason" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ModerationAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex (PostgreSQL treats NULL sourceIds as distinct, so multiple COMMUNITY rows
-- with sourceId IS NULL are allowed while duplicate non-null (sourceType, sourceId) fail)
CREATE UNIQUE INDEX "Transcript_sourceType_sourceId_key" ON "Transcript"("sourceType", "sourceId");

CREATE INDEX "Transcript_collegeId_moderationStatus_idx" ON "Transcript"("collegeId", "moderationStatus");
CREATE INDEX "Transcript_verdict_idx" ON "Transcript"("verdict");
CREATE INDEX "Transcript_interviewYear_idx" ON "Transcript"("interviewYear");
CREATE INDEX "Transcript_createdAt_idx" ON "Transcript"("createdAt");

CREATE INDEX "QuestionAnswer_transcriptId_position_idx" ON "QuestionAnswer"("transcriptId", "position");

CREATE INDEX "ModerationAuditLog_targetType_targetId_idx" ON "ModerationAuditLog"("targetType", "targetId");
CREATE INDEX "ModerationAuditLog_actorUserId_createdAt_idx" ON "ModerationAuditLog"("actorUserId", "createdAt");
