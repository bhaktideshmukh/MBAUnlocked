import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { submitReport, REPORT_DAILY_LIMIT, type ReportDbClient } from '../src/lib/report-service';

function createMockDb(overrides?: {
  generations?: number;
  lastResetAt?: Date;
  failCreate?: boolean;
  transcript?: { id: string; collegeId: string } | null;
}) {
  const createdRecords: Array<Record<string, unknown>> = [];
  const quotaCalls: Array<{ key: string; limit: number }> = [];
  let count = overrides?.generations ?? 0;

  const db: ReportDbClient = {
    transcript: {
      findUnique: async ({ where }) => {
        if (overrides && 'transcript' in overrides) {
          return overrides.transcript ?? null;
        }
        return { id: where.id, collegeId: 'iima' };
      },
    },
    $queryRaw: async <T,>(_strings: TemplateStringsArray, ...values: unknown[]) => {
      const key = String(values[0]);
      const now = values[1] as Date;
      const windowStart = values[2] as Date;
      const limit = Number(values[6]);
      quotaCalls.push({ key, limit });
      const lastReset = overrides?.lastResetAt ?? now;
      if (lastReset < windowStart) {
        count = 1;
        return [{ generations: count, lastResetAt: now }] as unknown as T;
      }
      if (count < limit) {
        count += 1;
        return [{ generations: count, lastResetAt: lastReset }] as unknown as T;
      }
      return [] as unknown as T;
    },
    report: {
      create: async ({ data }) => {
        if (overrides?.failCreate) {
          throw new Error('DB connection lost');
        }
        createdRecords.push(data);
        return { id: 'rep-test-123', status: data.status };
      },
    },
  };

  return { db, createdRecords, quotaCalls };
}

describe('submitReport', () => {
  const now = new Date('2026-12-31T10:00:00.000Z');

  it('rejects invalid input without hitting the database', async () => {
    const { db, createdRecords } = createMockDb();
    const res = await submitReport(
      db,
      { collegeId: 'iima', category: 'Bad', message: 'short' },
      '1.2.3.4',
      now
    );

    assert.equal(res.ok, false);
    assert.equal(res.status, 400);
    assert.equal(createdRecords.length, 0);
  });

  it('persists valid report as PENDING and consumes atomic quota slot', async () => {
    const { db, createdRecords, quotaCalls } = createMockDb({ generations: 2, lastResetAt: now });
    const res = await submitReport(
      db,
      {
        collegeId: 'iima',
        transcriptId: 't-1',
        category: 'Wrong college',
        message: 'This interview is clearly for IIM Bangalore, not IIM Ahmedabad.',
        reporterEmail: 'helper@example.com',
      },
      '10.0.0.5',
      now
    );

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.status, 201);
      assert.equal(res.id, 'rep-test-123');
      assert.equal(res.reportStatus, 'PENDING');
    }
    assert.equal(createdRecords.length, 1);
    assert.equal(createdRecords[0].status, 'PENDING');
    assert.equal(createdRecords[0].reporterEmail, 'helper@example.com');
    assert.equal(quotaCalls.length, 1);
    assert.equal(quotaCalls[0].key, 'report:10.0.0.5');
  });

  it('returns 429 when daily report rate limit is exceeded', async () => {
    const { db, createdRecords } = createMockDb({
      generations: REPORT_DAILY_LIMIT,
      lastResetAt: now,
    });
    const res = await submitReport(
      db,
      {
        collegeId: 'iima',
        category: 'Formatting issue',
        message: 'Markdown headings are broken in this transcript.',
      },
      '10.0.0.5',
      now
    );

    assert.equal(res.ok, false);
    assert.equal(res.status, 429);
    assert.equal(createdRecords.length, 0);
  });

  it('rejects report when referenced transcriptId does not exist', async () => {
    const { db, createdRecords, quotaCalls } = createMockDb({ transcript: null });
    const res = await submitReport(
      db,
      {
        collegeId: 'iima',
        transcriptId: 'missing-id',
        category: 'Incorrect details',
        message: 'This transcript has an incorrect CAT percentile value.',
      },
      '10.0.0.7',
      now
    );

    assert.equal(res.ok, false);
    assert.equal(res.status, 404);
    assert.equal(createdRecords.length, 0);
    assert.equal(quotaCalls.length, 0);
  });

  it('rejects report when transcriptId does not belong to collegeId', async () => {
    const { db, createdRecords, quotaCalls } = createMockDb({
      transcript: { id: 't-iimb', collegeId: 'iimb' },
    });
    const res = await submitReport(
      db,
      {
        collegeId: 'iima',
        transcriptId: 't-iimb',
        category: 'Wrong college',
        message: 'College mismatch should be rejected before saving report.',
      },
      '10.0.0.8',
      now
    );

    assert.equal(res.ok, false);
    assert.equal(res.status, 400);
    assert.equal(createdRecords.length, 0);
    assert.equal(quotaCalls.length, 0);
  });

  it('never reports success when DB insert fails', async () => {
    const { db } = createMockDb({
      failCreate: true,
      transcript: { id: 't-dms', collegeId: 'dms' },
    });
    const res = await submitReport(
      db,
      {
        collegeId: 'dms',
        transcriptId: 't-dms',
        category: 'Privacy / PII concern',
        message: 'Personal phone number appears inside paragraph two.',
      },
      '10.0.0.9',
      now
    );

    assert.equal(res.ok, false);
    assert.equal(res.status, 500);
  });
});
