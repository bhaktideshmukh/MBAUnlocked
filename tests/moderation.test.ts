import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveInterviewSeasonFields,
  findAllDuplicateGroupIds,
  findDuplicateCandidateIds,
  formatSourceLabel,
  resolveBackfillSource,
} from '../src/lib/moderation';
import { executeModerationAction, type ModerationDbClient } from '../src/lib/moderation-service';

function createInMemoryModerationDb() {
  const transcripts = new Map<string, Record<string, unknown>>([
    ['t-pending', { id: 't-pending', collegeId: 'iima', moderationStatus: 'PENDING', fullText: 'Original text here for testing moderation.' }],
    ['t-approved', { id: 't-approved', collegeId: 'iimb', moderationStatus: 'APPROVED', fullText: 'Already approved transcript text body here.' }],
  ]);
  const reports = new Map<string, Record<string, unknown>>([
    ['r-open', { id: 'r-open', status: 'PENDING' }],
  ]);
  const auditLogs: Array<Record<string, unknown>> = [];

  const db: ModerationDbClient = {
    $transaction: async (fn) =>
      fn({
        transcript: {
          findUnique: async ({ where }) => {
            const row = transcripts.get(where.id);
            return row
              ? { id: String(row.id), moderationStatus: String(row.moderationStatus) }
              : null;
          },
          update: async ({ where, data }) => {
            const row = transcripts.get(where.id);
            if (row) Object.assign(row, data);
            return row;
          },
        },
        report: {
          findUnique: async ({ where }) => {
            const row = reports.get(where.id);
            return row ? { id: String(row.id), status: String(row.status) } : null;
          },
          update: async ({ where, data }) => {
            const row = reports.get(where.id);
            if (row) Object.assign(row, data);
            return row;
          },
        },
        moderationAuditLog: {
          create: async ({ data }) => {
            auditLogs.push(data);
            return data;
          },
        },
      }),
  };

  return { db, transcripts, reports, auditLogs };
}

describe('moderation helpers', () => {
  it('returns plain-language source labels', () => {
    assert.equal(formatSourceLabel('COMMUNITY'), 'Community submission');
    assert.equal(formatSourceLabel('REDDIT'), 'Sourced from public post');
    assert.equal(formatSourceLabel('IMPORT'), 'Imported submission');
    assert.equal(formatSourceLabel('ADMIN'), 'Added by maintainer');
  });

  it('derives season fields only for plausible non-future dates', () => {
    const now = new Date('2027-01-01T10:00:00.000Z');
    assert.deepEqual(deriveInterviewSeasonFields('2026-03-10T00:00:00.000Z', now), {
      interviewSeason: '2026',
      interviewYear: 2026,
    });
    assert.deepEqual(deriveInterviewSeasonFields('2028-03-27T00:00:00.000Z', now), {
      interviewSeason: null,
      interviewYear: null,
    });
  });

  it('detects duplicate candidates within same college and deterministic backfill dup group', () => {
    const body =
      'IIM Ahmedabad interview experience at New Delhi hotel with two panelists asking economics, statistics, current affairs, and detailed work experience questions.';
    const pool = [
      { id: 'a', collegeId: 'iima', interviewYear: 2026, fullText: body },
      { id: 'b', collegeId: 'iima', interviewYear: 2026, fullText: body + ' Extra words.' },
      { id: 'c', collegeId: 'iimb', interviewYear: 2026, fullText: body },
    ];
    assert.deepEqual(findDuplicateCandidateIds(pool[0], pool), ['b']);
    assert.deepEqual(Array.from(findAllDuplicateGroupIds(pool)), ['b']);
  });

  it('resolveBackfillSource is idempotent after contactInfo is cleared on REDDIT rows', () => {
    assert.deepEqual(
      resolveBackfillSource({ contactInfo: 'reddit:abc123', sourceType: 'COMMUNITY', sourceId: null }),
      { sourceType: 'REDDIT', sourceId: 'abc123', clearContactInfo: true }
    );
    assert.deepEqual(
      resolveBackfillSource({ contactInfo: null, sourceType: 'REDDIT', sourceId: 'abc123' }),
      { sourceType: 'REDDIT', sourceId: 'abc123', clearContactInfo: false }
    );
    assert.deepEqual(
      resolveBackfillSource({ contactInfo: null, sourceType: 'COMMUNITY', sourceId: null }),
      { sourceType: 'COMMUNITY', sourceId: null, clearContactInfo: false }
    );
  });
});

describe('executeModerationAction', () => {
  const admin = { id: 'admin-1', role: 'ADMIN' };
  const regular = { id: 'user-1', role: 'USER' };
  const now = new Date('2027-01-01T12:00:00.000Z');

  it('blocks unauthenticated (401) and non-admin (403) callers', async () => {
    const { db, auditLogs } = createInMemoryModerationDb();
    assert.equal(
      (await executeModerationAction(db, null, { action: 'APPROVE', transcriptId: 't-pending' }, now)).status,
      401
    );
    assert.equal(
      (await executeModerationAction(db, regular, { action: 'APPROVE', transcriptId: 't-pending' }, now)).status,
      403
    );
    assert.equal(auditLogs.length, 0);
  });

  it('approves, rejects (requires reason), edits-and-approves, takes down, and resolves reports with audit logs', async () => {
    const { db, transcripts, reports, auditLogs } = createInMemoryModerationDb();

    // APPROVE
    const approveRes = await executeModerationAction(db, admin, { action: 'APPROVE', transcriptId: 't-pending' }, now);
    assert.equal(approveRes.ok, true);
    assert.equal(transcripts.get('t-pending')?.moderationStatus, 'APPROVED');

    // REJECT without reason fails
    const badReject = await executeModerationAction(db, admin, { action: 'REJECT', transcriptId: 't-pending', reason: '' }, now);
    assert.equal(badReject.ok, false);
    assert.equal(badReject.status, 400);

    // EDIT_APPROVE
    const editRes = await executeModerationAction(
      db,
      admin,
      {
        action: 'EDIT_APPROVE',
        transcriptId: 't-pending',
        updates: { verdict: 'Converted', piiRedactionStatus: 'CHECKED' },
      },
      now
    );
    assert.equal(editRes.ok, true);
    assert.equal(transcripts.get('t-pending')?.verdict, 'Converted');
    assert.equal(transcripts.get('t-pending')?.piiRedactionStatus, 'CHECKED');

    // TAKEDOWN
    const tdRes = await executeModerationAction(
      db,
      admin,
      { action: 'TAKEDOWN', transcriptId: 't-approved', reason: 'PII removal requested by candidate' },
      now
    );
    assert.equal(tdRes.ok, true);
    assert.equal(transcripts.get('t-approved')?.moderationStatus, 'TAKEN_DOWN');
    assert.equal(transcripts.get('t-approved')?.takenDownReason, 'PII removal requested by candidate');

    // REPORT_RESOLVE
    const repRes = await executeModerationAction(
      db,
      admin,
      { action: 'REPORT_RESOLVE', reportId: 'r-open', reason: 'Transcript taken down.' },
      now
    );
    assert.equal(repRes.ok, true);
    assert.equal(reports.get('r-open')?.status, 'RESOLVED');

    // Audit log recorded all 4 successful actions with actorUserId
    assert.equal(auditLogs.length, 4);
    assert.ok(auditLogs.every((l) => l.actorUserId === 'admin-1'));
  });
});
