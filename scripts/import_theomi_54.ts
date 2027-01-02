/**
 * Import THEOMI 2026 transcripts (54 remaining classified) into MBAUnlocked.
 *
 * Usage (from repo root, DATABASE_URL/DIRECT_URL set as usual):
 *   npx tsx scripts/import_theomi.ts            # dry-run, writes nothing
 *   npx tsx scripts/import_theomi.ts --apply    # upsert all 54
 *
 * Data file: scripts/data/theomi-staging-54.json (do NOT commit it if the
 * repo is public; keep it local / gitignored).
 * Idempotent: upserts on unique (sourceType, sourceId), so re-running
 * updates the same rows instead of duplicating them.
 * Rollback: deleteMany({ where: { ingestionRunId: RUN_ID } }).
 */
import { PrismaClient } from '@prisma/client';
import { readFileSync } from 'fs';
import { join } from 'path';
import { COLLEGES } from '../src/lib/data';

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');
const RUN_ID = 'theomi-2026-import-54-2027-01-02';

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
  const path = join(process.cwd(), 'scripts/data/theomi-staging-54.json');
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
  for (const r of rows) {
    const data = {
      collegeId: r.collegeId,
      category: r.category || 'NA',
      gradField: r.gradField || 'Other',
      gender: r.gender || 'NA',
      catPercentile: r.catPercentile || 'NA',
      workExperience: r.workExperience || 'NA',
      companyName: null,
      hasMasters: false,
      panelSize: 0, // 0 = not stated; UI must hide it (verify on cards)
      date: new Date(r.date),
      verdict: r.verdict || 'Unknown',
      anonymous: true,
      contactInfo: null,
      fullText: r.fullText,
      sourceType: 'IMPORT' as const,
      sourceId: r.sourceId,
      sourceUrl: null,
      ingestionRunId: RUN_ID,
      moderationStatus: 'APPROVED' as const,
      piiRedactionStatus: 'CHECKED' as const, // poster names/handles stripped pre-import
      interviewYear: Number(r.interviewYear) || null,
    };
    await prisma.transcript.upsert({
      where: { sourceType_sourceId: { sourceType: 'IMPORT', sourceId: r.sourceId } },
      create: data,
      update: data,
    });
    if (++done % 100 === 0) console.log(`  ${done}/${rows.length}`);
  }

  const total = await prisma.transcript.count({ where: { ingestionRunId: RUN_ID } });
  const approved = await prisma.transcript.count({ where: { moderationStatus: 'APPROVED' } });
  console.log(`Imported rows in DB: ${total}. Total APPROVED transcripts: ${approved}.`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
