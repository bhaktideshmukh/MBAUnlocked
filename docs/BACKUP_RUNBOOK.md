# Backup, Restore & Migration Runbook

> **Current status (confirmed): Supabase Free tier**
>
> **Automated daily backups and Point-in-Time Recovery (PITR) are NOT enabled on the Supabase Free tier.**
> If a bad migration, accidental delete, or corruption happens without a manual backup taken beforehand, data cannot be recovered automatically by Supabase.

## Recommended Action Before Every Production Migration

1. Take a manual logical backup (`pg_dump`) using `DIRECT_URL` (never the PgBouncer pooled URL).
2. Store the backup file **outside** the repository (never commit database dumps containing user emails or password hashes).
3. Verify the dump is non-empty and readable (`pg_restore --list`).
4. Consider upgrading to Supabase Pro (automated daily backups; PITR is a separate paid add-on) or scheduling an encrypted off-host `pg_dump` job once traffic grows.

## Manual Backup (`pg_dump`)

```bash
# Use DIRECT_URL from .env (non-pooled connection, port 5432)
pg_dump --format=custom --no-owner --no-privileges \
  --file="mbaunlocked_backup_$(date -u +%Y%m%dT%H%M%SZ).dump" \
  "$DIRECT_URL"

# Verify archive table of contents
pg_restore --list mbaunlocked_backup_*.dump | head -n 40
```

## Restore (`pg_restore`)

**Always test restores on a fresh/staging database before touching production.**

```bash
pg_restore --clean --if-exists --no-owner --no-privileges \
  --dbname="$TARGET_DATABASE_URL" \
  mbaunlocked_backup_YYYYMMDDTHHMMSSZ.dump
```

After restoring:
1. Run `npx tsx scripts/data_quality_report.ts` and confirm row counts match expectations (expected pre-PR-4 total: `955` transcripts).
2. Hit `GET /api/health` and verify `{ "status": "ok", "checks": { "db": "ok" } }`.

## `_prisma_migrations` Baseline Note

Production Postgres was historically synced via `prisma db push` (no `_prisma_migrations` table exists yet), and PR 1's `Report` table was applied via raw SQL. Before running `prisma migrate deploy` in production:

1. Take a verified manual `pg_dump` backup above.
2. Confirm the exact SQL in `prisma/migrations/20270101000000_add_moderation_and_provenance/migration.sql`.
3. Baseline existing migration history if using Prisma Migrate:
   ```bash
   npx prisma migrate resolve --applied 20261231000000_add_report_model
   ```
4. Apply PR 4 migration SQL:
   ```bash
   npx prisma migrate deploy
   ```
5. Run backfill dry-run first, inspect output, then apply:
   ```bash
   npx tsx scripts/backfill_transcripts.ts --dry-run
   npx tsx scripts/backfill_transcripts.ts --apply
   ```
6. Re-run `npx tsx scripts/data_quality_report.ts` and verify:
   - Total transcripts unchanged (`955`).
   - `APPROVED` = `947`, `PENDING` = `8` (7 duplicate candidates + 1 future-dated `iimudaipur` row).

## PR 4 Rollback SQL (Emergency Only)

Only run if rolling back the PR 4 migration before relying on new provenance/audit data:

```sql
DROP TABLE IF EXISTS "ModerationAuditLog";

DROP INDEX IF EXISTS "Transcript_sourceType_sourceId_key";
DROP INDEX IF EXISTS "Transcript_collegeId_moderationStatus_idx";
DROP INDEX IF EXISTS "Transcript_verdict_idx";
DROP INDEX IF EXISTS "Transcript_interviewYear_idx";
DROP INDEX IF EXISTS "Transcript_createdAt_idx";
DROP INDEX IF EXISTS "QuestionAnswer_transcriptId_position_idx";

ALTER TABLE "Report"
  DROP COLUMN IF EXISTS "resolvedById",
  DROP COLUMN IF EXISTS "resolvedAt",
  DROP COLUMN IF EXISTS "resolutionNote";

ALTER TABLE "QuestionAnswer"
  DROP COLUMN IF EXISTS "position";

ALTER TABLE "Transcript"
  DROP COLUMN IF EXISTS "sourceType",
  DROP COLUMN IF EXISTS "sourceId",
  DROP COLUMN IF EXISTS "sourceUrl",
  DROP COLUMN IF EXISTS "ingestionRunId",
  DROP COLUMN IF EXISTS "moderationStatus",
  DROP COLUMN IF EXISTS "qualityScore",
  DROP COLUMN IF EXISTS "piiRedactionStatus",
  DROP COLUMN IF EXISTS "interviewSeason",
  DROP COLUMN IF EXISTS "interviewYear",
  DROP COLUMN IF EXISTS "moderatedById",
  DROP COLUMN IF EXISTS "moderatedAt",
  DROP COLUMN IF EXISTS "moderationReason",
  DROP COLUMN IF EXISTS "takenDownAt",
  DROP COLUMN IF EXISTS "takenDownReason",
  DROP COLUMN IF EXISTS "updatedAt";

ALTER TABLE "User"
  DROP COLUMN IF EXISTS "role";

DROP TYPE IF EXISTS "PiiRedactionStatus";
DROP TYPE IF EXISTS "ModerationStatus";
DROP TYPE IF EXISTS "TranscriptSourceType";
DROP TYPE IF EXISTS "UserRole";
```

## Promoting an Admin User

New accounts default to `role = 'USER'`. To grant moderation access to your own account:

```sql
UPDATE "User" SET "role" = 'ADMIN' WHERE "email" = 'your-admin-email@example.com';
```
