/**
 * Idempotent PR 4 backfill script for Transcript provenance, moderationStatus,
 * interviewSeason/interviewYear, and QuestionAnswer.position.
 *
 * Defaults to --dry-run (zero writes). Pass --apply ONLY after reviewing the
 * dry-run output and taking a manual pg_dump backup (see docs/BACKUP_RUNBOOK.md).
 *
 * Rules approved for PR 4:
 *   - contactInfo starting with 'reddit:' -> sourceType = REDDIT, sourceId = postId
 *   - blank contactInfo                   -> sourceType = COMMUNITY, sourceId = null
 *   - Duplicate-candidate rows (7) + invalid future-dated rows (1) -> PENDING
 *   - Remaining clean rows (947)          -> APPROVED
 *   - QuestionAnswer.position numbered sequentially per transcript (0, 1, 2...)
 *
 * Usage:
 *   npx tsx scripts/backfill_transcripts.ts --dry-run
 *   npx tsx scripts/backfill_transcripts.ts --apply
 */

import { PrismaClient } from '@prisma/client';
import {
  deriveInterviewSeasonFields,
  findAllDuplicateGroupIds,
  resolveBackfillSource,
} from '../src/lib/moderation';
import { getTodayInIst, MIN_INTERVIEW_YEAR } from '../src/lib/validation';

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');

async function main() {
  const now = new Date();
  const todayIst = getTodayInIst(now);

  console.log(`=== PR 4 Backfill (${APPLY ? 'APPLY MODE' : 'DRY-RUN MODE'}) ===`);

  const rows = await prisma.transcript.findMany({
    select: {
      id: true,
      collegeId: true,
      date: true,
      contactInfo: true,
      fullText: true,
      sourceType: true,
      sourceId: true,
      moderationStatus: true,
      interviewYear: true,
      interviewSeason: true,
      questions: { select: { id: true, position: true }, orderBy: { id: 'asc' } },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

  const beforeTotal = rows.length;
  const dupIds = findAllDuplicateGroupIds(rows);

  const plan = {
    toReddit: 0,
    toCommunity: 0,
    toApprove: 0,
    heldPendingDup: 0,
    heldPendingDate: 0,
    qaPositioned: 0,
    rowsNeedingUpdate: 0,
  };

  const pendingReasons: Array<{ id: string; collegeId: string; reason: string }> = [];

  for (const row of rows) {
    const {
      sourceType: nextSourceType,
      sourceId: nextSourceId,
      clearContactInfo,
    } = resolveBackfillSource(row);

    const dUtc = Date.UTC(
      row.date.getUTCFullYear(),
      row.date.getUTCMonth(),
      row.date.getUTCDate()
    );
    const hasDateAnomaly =
      Number.isNaN(row.date.getTime()) ||
      row.date.getUTCFullYear() < MIN_INTERVIEW_YEAR ||
      dUtc > todayIst.utcMidnightMs;

    const isDup = dupIds.has(row.id);
    const nextStatus = hasDateAnomaly || isDup ? 'PENDING' : 'APPROVED';
    const { interviewSeason, interviewYear } = deriveInterviewSeasonFields(row.date, now);

    if (nextSourceType === 'REDDIT') plan.toReddit += 1;
    else plan.toCommunity += 1;

    if (nextStatus === 'APPROVED') {
      plan.toApprove += 1;
    } else if (hasDateAnomaly) {
      plan.heldPendingDate += 1;
      pendingReasons.push({
        id: row.id,
        collegeId: row.collegeId,
        reason: `invalid_date:${row.date.toISOString()}`,
      });
    } else {
      plan.heldPendingDup += 1;
      pendingReasons.push({
        id: row.id,
        collegeId: row.collegeId,
        reason: 'duplicate_candidate',
      });
    }

    const qaNeedsUpdate = row.questions.some((q, idx) => q.position !== idx);
    if (qaNeedsUpdate) plan.qaPositioned += row.questions.length;

    const transcriptNeedsUpdate =
      row.sourceType !== nextSourceType ||
      row.sourceId !== nextSourceId ||
      row.moderationStatus !== nextStatus ||
      row.interviewSeason !== interviewSeason ||
      row.interviewYear !== interviewYear ||
      clearContactInfo;

    if (transcriptNeedsUpdate || qaNeedsUpdate) {
      plan.rowsNeedingUpdate += 1;
    }

    if (APPLY) {
      if (transcriptNeedsUpdate) {
        await prisma.transcript.update({
          where: { id: row.id },
          data: {
            sourceType: nextSourceType,
            sourceId: nextSourceId,
            moderationStatus: nextStatus,
            interviewSeason,
            interviewYear,
            ...(clearContactInfo ? { contactInfo: null } : {}),
          },
        });
      }

      if (qaNeedsUpdate) {
        for (let idx = 0; idx < row.questions.length; idx += 1) {
          await prisma.questionAnswer.update({
            where: { id: row.questions[idx].id },
            data: { position: idx },
          });
        }
      }
    }
  }

  console.log(`Total transcripts before: ${beforeTotal}`);
  console.log(`Planned sourceType -> REDDIT: ${plan.toReddit}, COMMUNITY: ${plan.toCommunity}`);
  console.log(
    `Planned moderationStatus -> APPROVED: ${plan.toApprove}, PENDING (dup): ${plan.heldPendingDup}, PENDING (date anomaly): ${plan.heldPendingDate}`
  );
  console.log(`Q&A rows needing position numbering: ${plan.qaPositioned}`);
  console.log(`Rows needing changes: ${plan.rowsNeedingUpdate}`);

  if (pendingReasons.length > 0) {
    console.log('\nRows held as PENDING for moderation review:');
    for (const p of pendingReasons) {
      console.log(`  - ${p.collegeId} / ${p.id}: ${p.reason}`);
    }
  }

  if (APPLY) {
    const afterTotal = await prisma.transcript.count();
    const afterApproved = await prisma.transcript.count({ where: { moderationStatus: 'APPROVED' } });
    const afterPending = await prisma.transcript.count({ where: { moderationStatus: 'PENDING' } });
    console.log(`\nReconciliation AFTER apply:`);
    console.log(`  Total before: ${beforeTotal} | Total after: ${afterTotal}`);
    console.log(`  APPROVED: ${afterApproved} | PENDING: ${afterPending}`);
    if (afterTotal !== beforeTotal) {
      throw new Error(`Row count mismatch! before=${beforeTotal}, after=${afterTotal}`);
    }
  } else {
    console.log('\nDry-run complete. Zero writes performed. Re-run with --apply to execute.');
  }
}

main()
  .catch((err) => {
    console.error('Backfill failed:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
