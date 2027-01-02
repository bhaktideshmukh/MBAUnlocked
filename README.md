# MBAUnlocked

Community-driven platform for Indian MBA aspirants preparing for WAT-PI interviews across **41 colleges and admission routes** (IIMs, XLRI, FMS, ISB, SPJIMR, MDI, IIFT, IIT management programs, IIM CAP, IIM JAP/SAP, and more).

## Architecture Overview

- **Framework:** Next.js 16.2 (`App Router`), React 19.2, TypeScript 5
- **Database & ORM:** PostgreSQL (Supabase in production) with Prisma 5.22
- **Auth:** Email/password with `bcryptjs` hashing (72-byte cap) and HS256 JWT cookies via `jose` (`USER` / `ADMIN` roles)
- **AI Mock Questions:** Google Gemini API (`POST /api/ai-predict`) with strict Zod input/output validation, atomic DB-backed quotas (`3/24h` signed-out per IP, `5/24h` signed-in per account), cache-before-quota lookup, consent gating, and labelled fallback responses when unconfigured or unavailable
- **Moderation & Provenance:** All new submissions and imported posts enter as `PENDING` and only appear publicly once approved (`moderationStatus = 'APPROVED'`). Admins review submissions and PR 1 correction reports at `/admin/moderation` with transactional audit logging (`ModerationAuditLog`).
- **Observability:**
  - `GET /api/health`: lightweight `SELECT 1` DB check with a 3-second timeout (returns `200 ok` or `503 degraded`)
  - Structured JSON logs with `requestId` correlation and no user content/secrets
  - Optional Sentry integration (`@sentry/nextjs`) for server + browser errors with PII scrubbing; completely disabled when `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN` are unset
  - External uptime monitor setup: see [docs/uptime.md](docs/uptime.md)
  - Backup & restore runbook: see [docs/BACKUP_RUNBOOK.md](docs/BACKUP_RUNBOOK.md)

## Local Setup

### Prerequisites
- Node.js `20` (LTS)
- npm
- PostgreSQL `15+` (production runs PostgreSQL `17.6`)

### Steps
```bash
git clone https://github.com/bhaktideshmukh/MBAUnlocked.git
cd MBAUnlocked
npm ci
cp .env.example .env
# Fill in DATABASE_URL, DIRECT_URL, and JWT_SECRET (minimum 32 random chars)
npx prisma migrate deploy
npx prisma generate
npm run dev
```

Generate a `JWT_SECRET`:
```bash
openssl rand -base64 32
```

Open [http://localhost:3000](http://localhost:3000).

## Environment Variables

See [.env.example](.env.example) for template formatting. Never commit `.env`.

| Variable | Required | Purpose |
| :--- | :---: | :--- |
| `DATABASE_URL` | Yes | Pooled PostgreSQL connection string used at runtime (e.g. Supabase PgBouncer port `6543` with `?pgbouncer=true`) |
| `DIRECT_URL` | Optional | Direct/session PostgreSQL URL used by Prisma CLI migrations (recommended on pooled hosts) |
| `JWT_SECRET` | Yes | HS256 signing secret (min 32 chars). Server fails fast at startup if missing or shorter |
| `GEMINI_API_KEY` | Optional | Google Gemini API key for AI Mock Questions. If unset, returns labelled fallback questions |
| `GEMINI_MODEL` | Optional | Gemini model override (defaults to `gemini-3.5-flash`) |
| `SENTRY_DSN` | Optional | Server-side Sentry DSN. Disabled when unset |
| `NEXT_PUBLIC_SENTRY_DSN` | Optional | Browser-side Sentry DSN (also added to CSP `connect-src` when set). Disabled when unset |
| `RESET_BEFORE_SCRAPE` | Optional | Used only by `scripts/scrape.ts` |
| `REDDIT_CLIENT_ID` / `REDDIT_CLIENT_SECRET` / `REDDIT_USER_AGENT` / `REDDIT_USERNAME` / `REDDIT_PASSWORD` | Optional | Reddit API credentials used only by `scripts/scrape.ts` |

## Tests & CI Commands

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Next.js development server |
| `npx tsc --noEmit` | TypeScript strict typecheck |
| `npm run lint` | Run ESLint |
| `npm test` | Run unit tests (`tsx --test tests/*.test.ts`) |
| `npm run build` | Run `prisma generate && next build` |
| `npm run test:e2e` | Run Playwright smoke tests against a locally built server (`e2e/smoke.spec.ts`) |
| `npm run scrape` | Run idempotent Reddit ingestion script (`scripts/scrape.ts`) |

CI (`.github/workflows/ci.yml`) runs on pull requests to `master` and pushes to `pr5-*` branches:
1. `verify`: `npm ci` → `prisma generate` → `tsc --noEmit` → `npm run lint` → `npm test` → `npm run build` (uses CI-only placeholder env vars, never real secrets)
2. `e2e`: ephemeral `postgres:17` service container → `prisma migrate deploy` → `scripts/seed_e2e.ts` (enforces `localhost`/`127.0.0.1` only) → `npm run build` → `npm run test:e2e`

## Database Migration Workflow

- **Never deploy application code ahead of its schema migration.** Apply additive migrations first, verify row counts and compatibility, then merge/deploy code.
- **Baseline already recorded:** `_prisma_migrations` in production tracks:
  1. `20260101000000_0_init` (baseline pre-Report schema, resolved as applied)
  2. `20261231000000_add_report_model` (PR 1 `Report` table, resolved as applied)
  3. `20270101000000_add_moderation_and_provenance` (PR 4 migration, deployed)
- **Supabase port `5432` note:** The Supabase session pooler (`port 5432`) is unreachable/times out from the maintainer's local network, and `db.<project-ref>.supabase.co` is IPv6-only. Run production `prisma migrate deploy` from GitHub Actions (with `DIRECT_URL` and `DATABASE_URL` stored as repo secrets), **not** from the blocked local network.
- **Backups before schema changes:** Supabase Free tier has no automated daily backups or PITR. Always take and restore-verify a manual `pg_dump` before applying migrations or backfills (see [docs/BACKUP_RUNBOOK.md](docs/BACKUP_RUNBOOK.md)).
- **Backfill script:** `scripts/backfill_transcripts.ts` defaults to `--dry-run` (zero writes) and is idempotent on re-runs.

## Deployment

Production deploys automatically on push/merge to `master` via Vercel (`https://mba-unlocked.vercel.app`).

1. Ensure required Vercel environment variables (`DATABASE_URL`, `JWT_SECRET`, and optional `GEMINI_API_KEY`, `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`) are configured.
2. If the change includes a schema migration, back up production first and apply the migration before merging to `master`.
3. Open a PR to `master`, wait for both CI jobs (`verify` and `e2e`) to pass, and review the diff.
4. Merge to `master` and verify `/api/health`, `/colleges`, and `/admin/moderation` (admin account gets access; non-admin gets `403`).
