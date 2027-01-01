/**
 * Import THEOMI 2026 transcripts (762 college-mapped) into MBAUnlocked.
 *
 * Usage (from repo root, DATABASE_URL/DIRECT_URL set as usual):
 *   npx tsx scripts/import_theomi.ts            # dry-run, writes nothing
 *   npx tsx scripts/import_theomi.ts --apply    # upsert all 762
 *
 * Data file: scripts/data/theomi-staging-762.json (do NOT commit it if the
 * repo is public; keep it local / gitignored).
 * Idempotent: upserts on unique (sourceType, sourceId), so re-running
 * updates the same rows instead of duplicating them.
 * Rollback: deleteMany({ where: { ingestionRunId: RUN_ID } }).
 */
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { COLLEGES } from '../src/lib/data';

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');
const RUN_ID = 'theomi-2026-import-2027-01-01';
const BATCH_SIZE = 50;

type Row = {
  sourceId: string;
  collegeId: string;
  category: string;
  gradField: string;
  gender: string;
  catPercentile: string;
  workExperience: string;
  date: string;
  verdict: string;
  interviewYear: string;
  fullText: string;
};

async function main() {
  const path = join(process.cwd(), 'scripts/data/theomi-staging-762.json');
  const rows: Row[] = JSON.parse(readFileSync(path, 'utf-8'));
  const validColleges = new Set(COLLEGES.map((c) => c.id));

  const bad = rows.filter((r) => !validColleges.has(r.collegeId) || !r.fullText?.trim());
  if (bad.length) throw new Error(`Invalid rows: ${bad.map((r) => r.sourceId).join(', ')}`);

  const byCollege = new Map<string, number>();
  for (const r of rows) byCollege.set(r.collegeId, (byCollege.get(r.collegeId) ?? 0) + 1);
  console.log(`Rows: ${rows.length}`);
  for (const [c, n] of [...byCollege].sort((a, b) => b[1] - a[1])) console.log(`  ${c}: ${n}`);

  const existing = await prisma.transcript.count({
    where: { sourceType: 'IMPORT', sourceId: { startsWith: 'theomi-2026-' } },
  });
  console.log(`Already in DB from this source: ${existing}`);

  if (!APPLY) {
    console.log('Dry-run only. Re-run with --apply to write.');
    return;
  }

  let done = 0;
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const chunk = rows.slice(i, i + BATCH_SIZE);
    const values: unknown[] = [];
    const tuples = chunk.map((r, idx) => {
      const base = idx * 14;
      values.push(
        randomUUID(),
        r.collegeId,
        r.category || 'NA',
        r.gradField || 'Other',
        r.gender || 'NA',
        r.catPercentile || 'NA',
        r.workExperience || 'NA',
        0, // panelSize 0 = not stated; hidden by TranscriptCard
        new Date(r.date),
        r.verdict || 'Unknown',
        r.fullText,
        r.sourceId,
        RUN_ID,
        Number(r.interviewYear) || null
      );
      return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, NULL, false, $${base + 8}, $${base + 9}, $${base + 10}, true, NULL, $${base + 11}, 'IMPORT'::"TranscriptSourceType", $${base + 12}, NULL, $${base + 13}, 'APPROVED'::"ModerationStatus", 'CHECKED'::"PiiRedactionStatus", $${base + 14}, CURRENT_TIMESTAMP)`;
    });

    await prisma.$executeRawUnsafe(
      `INSERT INTO "Transcript" (
        "id", "collegeId", "category", "gradField", "gender", "catPercentile",
        "workExperience", "companyName", "hasMasters", "panelSize", "date",
        "verdict", "anonymous", "contactInfo", "fullText", "sourceType",
        "sourceId", "sourceUrl", "ingestionRunId", "moderationStatus",
        "piiRedactionStatus", "interviewYear", "updatedAt"
      )
      VALUES ${tuples.join(',\n')}
      ON CONFLICT ("sourceType", "sourceId") DO UPDATE SET
        "collegeId" = EXCLUDED."collegeId",
        "category" = EXCLUDED."category",
        "gradField" = EXCLUDED."gradField",
        "gender" = EXCLUDED."gender",
        "catPercentile" = EXCLUDED."catPercentile",
        "workExperience" = EXCLUDED."workExperience",
        "companyName" = EXCLUDED."companyName",
        "hasMasters" = EXCLUDED."hasMasters",
        "panelSize" = EXCLUDED."panelSize",
        "date" = EXCLUDED."date",
        "verdict" = EXCLUDED."verdict",
        "anonymous" = EXCLUDED."anonymous",
        "contactInfo" = EXCLUDED."contactInfo",
        "fullText" = EXCLUDED."fullText",
        "sourceUrl" = EXCLUDED."sourceUrl",
        "ingestionRunId" = EXCLUDED."ingestionRunId",
        "moderationStatus" = EXCLUDED."moderationStatus",
        "piiRedactionStatus" = EXCLUDED."piiRedactionStatus",
        "interviewYear" = EXCLUDED."interviewYear",
        "updatedAt" = CURRENT_TIMESTAMP`,
      ...values
    );
    done += chunk.length;
    console.log(`  ${done}/${rows.length}`);
  }

  const total = await prisma.transcript.count({ where: { ingestionRunId: RUN_ID } });
  const approved = await prisma.transcript.count({ where: { moderationStatus: 'APPROVED' } });
  console.log(`Imported rows in DB: ${total}. Total APPROVED transcripts: ${approved}.`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
