/**
 * Read-only Data-Quality Report script for MBAUnlocked transcripts.
 * Outputs a markdown summary table per college + anomalies across the corpus.
 *
 * Run: npx tsx scripts/data_quality_report.ts
 * Zero writes are performed.
 */

import { PrismaClient } from '@prisma/client';
import { COLLEGES } from '../src/lib/data';
import { detectContactPatterns } from '../src/lib/privacy';
import { getTodayInIst, MIN_INTERVIEW_YEAR } from '../src/lib/validation';

const prisma = new PrismaClient();

function isMissing(val: string | null | undefined): boolean {
  if (!val) return true;
  const norm = val.trim().toLowerCase();
  return norm === '' || norm === 'na' || norm === 'n/a' || norm === 'unknown' || norm === 'none';
}

function pct(count: number, total: number): string {
  if (total === 0) return '0%';
  return `${Math.round((count / total) * 100)}%`;
}

function normalizeForDup(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^a-z0-9 ]/g, '')
    .trim()
    .slice(0, 140);
}

async function main() {
  const now = new Date();
  const todayIst = getTodayInIst(now);

  const transcripts = await prisma.transcript.findMany({
    select: {
      id: true,
      collegeId: true,
      catPercentile: true,
      gradField: true,
      verdict: true,
      panelSize: true,
      date: true,
      createdAt: true,
      contactInfo: true,
      fullText: true,
      anonymous: true,
      _count: { select: { questions: true } },
    },
    orderBy: [{ collegeId: 'asc' }, { date: 'asc' }],
  });

  const collegeNameMap = new Map(COLLEGES.map((c) => [c.id, c.name]));

  // Aggregate global source breakdown & anomalies
  let redditCount = 0;
  let communityCount = 0;
  let unknownSourceCount = 0;
  let totalDups = 0;
  let totalDateAnomalies = 0;
  let totalMarkdown = 0;
  let totalPii = 0;

  const dateAnomalyRows: Array<{ id: string; collegeId: string; date: string; createdAt: string }> = [];
  const dupGroups = new Map<string, string[]>();
  const piiSamples: Array<{ id: string; collegeId: string; hasEmail: boolean; hasPhone: boolean }> = [];

  for (const t of transcripts) {
    if (t.contactInfo && t.contactInfo.startsWith('reddit:')) {
      redditCount += 1;
    } else if (t.contactInfo === null || t.contactInfo.trim() === '') {
      communityCount += 1;
    } else {
      unknownSourceCount += 1;
    }

    const sig = `${t.collegeId}:${normalizeForDup(t.fullText)}`;
    if (t.fullText && normalizeForDup(t.fullText).length >= 40) {
      const list = dupGroups.get(sig) ?? [];
      list.push(t.id);
      dupGroups.set(sig, list);
    }
  }

  // Group by collegeId
  const byCollege = new Map<string, typeof transcripts>();
  for (const c of COLLEGES) byCollege.set(c.id, []);
  for (const t of transcripts) {
    const arr = byCollege.get(t.collegeId) ?? [];
    arr.push(t);
    byCollege.set(t.collegeId, arr);
  }

  console.log('# MBAUnlocked Data-Quality Report (Read-Only Pre-Backfill)');
  console.log('');
  console.log(`Generated: ${now.toISOString()}`);
  console.log(`Total transcripts in DB: **${transcripts.length}**`);
  console.log(
    `Source inference (pre-backfill): \`reddit:*\` = **${redditCount}**, blank contactInfo = **${communityCount}**, other contactInfo = **${unknownSourceCount}**`
  );
  console.log('');
  console.log(
    '> Note: Pre-migration DB has no `moderationStatus` column yet, so Approved/Pending columns are currently `n/a (pre-migration)`.'
  );
  console.log('');
  console.log(
    '| College ID | Name | Total | Approved | Pending | Missing %ile | Missing Grad | Missing Verdict | Panel Sizes | Dup Pairs | Date Anom. | Has `**` | Possible PII |'
  );
  console.log(
    '| :--- | :--- | ---: | :---: | :---: | ---: | ---: | ---: | :--- | ---: | ---: | ---: | ---: |'
  );

  const entries = Array.from(byCollege.entries()).sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])
  );

  for (const [collegeId, rows] of entries) {
    const total = rows.length;
    const missPct = rows.filter((r) => isMissing(r.catPercentile)).length;
    const missGrad = rows.filter((r) => isMissing(r.gradField)).length;
    const missVerdict = rows.filter((r) => isMissing(r.verdict)).length;

    const panelDist = new Map<number, number>();
    let dups = 0;
    let dateAnom = 0;
    let mdCount = 0;
    let piiCount = 0;

    const seenInCollege = new Map<string, number>();

    for (const r of rows) {
      panelDist.set(r.panelSize, (panelDist.get(r.panelSize) ?? 0) + 1);

      const sig = normalizeForDup(r.fullText);
      if (sig.length >= 40) {
        const prev = seenInCollege.get(sig) ?? 0;
        if (prev > 0) dups += 1;
        seenInCollege.set(sig, prev + 1);
      }

      const d = r.date;
      const dUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
      const isBadDate =
        Number.isNaN(d.getTime()) ||
        d.getUTCFullYear() < MIN_INTERVIEW_YEAR ||
        dUtc > todayIst.utcMidnightMs;
      if (isBadDate) {
        dateAnom += 1;
        dateAnomalyRows.push({
          id: r.id,
          collegeId: r.collegeId,
          date: d.toISOString(),
          createdAt: r.createdAt.toISOString(),
        });
      }

      if (r.fullText && r.fullText.includes('**')) mdCount += 1;

      const pii = detectContactPatterns(r.fullText);
      if (pii.hasEmail || pii.hasPhone) {
        piiCount += 1;
        if (piiSamples.length < 15) {
          piiSamples.push({
            id: r.id,
            collegeId: r.collegeId,
            hasEmail: pii.hasEmail,
            hasPhone: pii.hasPhone,
          });
        }
      }
    }

    totalDups += dups;
    totalDateAnomalies += dateAnom;
    totalMarkdown += mdCount;
    totalPii += piiCount;

    const panelSummary = Array.from(panelDist.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([k, v]) => `${k}:${v}`)
      .join(', ');

    console.log(
      `| \`${collegeId}\` | ${collegeNameMap.get(collegeId) ?? collegeId} | ${total} | n/a | n/a | ${pct(missPct, total)} | ${pct(missGrad, total)} | ${pct(missVerdict, total)} | ${panelSummary || '-'} | ${dups} | ${dateAnom} | ${mdCount} | ${piiCount} |`
    );
  }

  console.log('');
  console.log('## Summary Totals');
  console.log(`- Duplicate-candidate rows (same college + matching first 140 normalized chars): **${totalDups}**`);
  console.log(`- Date anomalies (before ${MIN_INTERVIEW_YEAR} or future IST date): **${totalDateAnomalies}**`);
  console.log(`- Transcripts containing \`**\` markdown markers: **${totalMarkdown}**`);
  console.log(`- Transcripts matching possible email/phone PII patterns: **${totalPii}**`);

  if (dateAnomalyRows.length > 0) {
    console.log('');
    console.log('## Date Anomalies');
    for (const row of dateAnomalyRows) {
      console.log(`- \`${row.collegeId}\` / \`${row.id}\`: date=\`${row.date}\` (createdAt=\`${row.createdAt}\`)`);
    }
  }

  if (piiSamples.length > 0) {
    console.log('');
    console.log(`## Possible PII Samples (first ${piiSamples.length} of ${totalPii})`);
    for (const s of piiSamples) {
      const kind = [s.hasEmail ? 'email' : '', s.hasPhone ? 'phone' : ''].filter(Boolean).join('+');
      console.log(`- \`${s.collegeId}\` / \`${s.id}\`: ${kind}`);
    }
  }

  // Check duplicate reddit IDs in contactInfo
  const redditIds = new Map<string, number>();
  for (const t of transcripts) {
    if (t.contactInfo && t.contactInfo.startsWith('reddit:')) {
      redditIds.set(t.contactInfo, (redditIds.get(t.contactInfo) ?? 0) + 1);
    }
  }
  const dupRedditIds = Array.from(redditIds.entries()).filter(([, c]) => c > 1);
  console.log('');
  console.log(`## Duplicate \`reddit:*\` Keys in \`contactInfo\`: **${dupRedditIds.length}**`);
  for (const [k, c] of dupRedditIds.slice(0, 20)) {
    console.log(`- \`${k}\`: ${c} rows`);
  }
}

main()
  .catch((err) => {
    console.error('Data-quality report failed:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
