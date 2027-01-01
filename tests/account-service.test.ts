import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import {
  deleteUserAccount,
  ACCOUNT_DELETE_DAILY_LIMIT,
  type AccountDbClient,
} from '../src/lib/account-service';
import { resolveActiveUser, type UserLookupDb } from '../src/lib/auth';

interface MemUser {
  id: string;
  name: string;
  email: string;
  role: 'USER' | 'ADMIN';
  passwordHash: string;
  createdAt: Date;
}
interface MemTranscript {
  id: string;
  userId: string | null;
  anonymous: boolean;
  contactInfo: string | null;
}
interface MemReport {
  id: string;
  reporterEmail: string | null;
}

function createInMemoryAccountDb(passwordHash: string, rateLimitGenerations = 0) {
  const users: MemUser[] = [
    { id: 'u1', name: 'Alice', email: 'alice@example.com', role: 'USER', passwordHash, createdAt: new Date() },
    { id: 'u2', name: 'Bob', email: 'bob@example.com', role: 'USER', passwordHash, createdAt: new Date() },
  ];
  const transcripts: MemTranscript[] = [
    { id: 't1', userId: 'u1', anonymous: false, contactInfo: 'linkedin.com/in/alice' },
    { id: 't2', userId: 'u1', anonymous: false, contactInfo: 'alice@example.com' },
    { id: 't3', userId: 'u2', anonymous: false, contactInfo: 'linkedin.com/in/bob' },
    { id: 't4', userId: null, anonymous: true, contactInfo: null },
  ];
  const reports: MemReport[] = [
    { id: 'r1', reporterEmail: 'ALICE@example.com' },
    { id: 'r2', reporterEmail: 'bob@example.com' },
  ];

  const now = new Date('2026-12-31T10:00:00.000Z');

  let rlCount = rateLimitGenerations;
  const db: AccountDbClient & UserLookupDb = {
    user: {
      findUnique: async ({ where }) => {
        const u = users.find((x) => x.id === where.id);
        return u ?? null;
      },
    },
    $queryRaw: async <T,>(_strings: TemplateStringsArray, ...values: unknown[]) => {
      const limit = Number(values[6]);
      if (rlCount < limit) {
        rlCount += 1;
        return [{ generations: rlCount, lastResetAt: now }] as unknown as T;
      }
      return [] as unknown as T;
    },
    $transaction: async (fn) =>
      fn({
        transcript: {
          updateMany: async ({ where, data }) => {
            let count = 0;
            for (const t of transcripts) {
              if (t.userId === where.userId) {
                t.userId = data.userId;
                t.anonymous = data.anonymous;
                t.contactInfo = data.contactInfo;
                count += 1;
              }
            }
            return { count };
          },
          deleteMany: async ({ where }) => {
            let count = 0;
            for (let i = transcripts.length - 1; i >= 0; i -= 1) {
              if (transcripts[i].userId === where.userId) {
                transcripts.splice(i, 1);
                count += 1;
              }
            }
            return { count };
          },
        },
        report: {
          updateMany: async ({ where, data }) => {
            let count = 0;
            for (const r of reports) {
              if (
                r.reporterEmail &&
                r.reporterEmail.toLowerCase() === where.reporterEmail.equals.toLowerCase()
              ) {
                r.reporterEmail = data.reporterEmail;
                count += 1;
              }
            }
            return { count };
          },
        },
        user: {
          delete: async ({ where }) => {
            const idx = users.findIndex((u) => u.id === where.id);
            if (idx >= 0) users.splice(idx, 1);
            return {};
          },
        },
      }),
  };

  return { db, users, transcripts, reports, now };
}

describe('deleteUserAccount', () => {
  it('choice (a) deletes account only, unlinks & anonymises own transcripts, leaves others untouched', async () => {
    const hash = await bcrypt.hash('secret123', 4);
    const { db, users, transcripts, reports, now } = createInMemoryAccountDb(hash);

    const res = await deleteUserAccount(
      db,
      'u1',
      { mode: 'account-only', password: 'secret123' },
      '1.2.3.4',
      now
    );

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.mode, 'account-only');
      assert.equal(res.affectedTranscripts, 2);
      assert.equal(res.clearedReportEmails, 1);
    }

    assert.deepEqual(users.map((u) => u.id), ['u2']);
    assert.equal(transcripts.find((t) => t.id === 't1')?.userId, null);
    assert.equal(transcripts.find((t) => t.id === 't1')?.anonymous, true);
    assert.equal(transcripts.find((t) => t.id === 't1')?.contactInfo, null);
    assert.equal(transcripts.find((t) => t.id === 't3')?.userId, 'u2');
    assert.equal(transcripts.find((t) => t.id === 't4')?.userId, null);
    assert.equal(reports.find((r) => r.id === 'r1')?.reporterEmail, null);
    assert.equal(reports.find((r) => r.id === 'r2')?.reporterEmail, 'bob@example.com');

    // Old JWT payload belonging to deleted user is rejected
    const active = await resolveActiveUser(
      { id: 'u1', email: 'alice@example.com', name: 'Alice' },
      db
    );
    assert.equal(active, null);
  });

  it('choice (b) deletes account AND linked transcripts while leaving other users untouched', async () => {
    const hash = await bcrypt.hash('secret123', 4);
    const { db, users, transcripts, reports, now } = createInMemoryAccountDb(hash);

    const res = await deleteUserAccount(
      db,
      'u1',
      { mode: 'account-and-transcripts', password: 'secret123' },
      '1.2.3.4',
      now
    );

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.mode, 'account-and-transcripts');
      assert.equal(res.affectedTranscripts, 2);
    }

    assert.deepEqual(users.map((u) => u.id), ['u2']);
    assert.deepEqual(transcripts.map((t) => t.id), ['t3', 't4']);
    assert.equal(reports.find((r) => r.id === 'r1')?.reporterEmail, null);
    assert.equal(reports.find((r) => r.id === 'r2')?.reporterEmail, 'bob@example.com');
  });

  it('rejects unauthenticated, missing mode, wrong password, and rate-limited requests', async () => {
    const hash = await bcrypt.hash('secret123', 4);
    const { db, users, now } = createInMemoryAccountDb(hash);

    const unauth = await deleteUserAccount(db, null, { mode: 'account-only', password: 'secret123' }, '1.2.3.4', now);
    assert.equal(unauth.ok, false);
    assert.equal(unauth.status, 401);

    const noMode = await deleteUserAccount(db, 'u1', { password: 'secret123' }, '1.2.3.4', now);
    assert.equal(noMode.ok, false);
    assert.equal(noMode.status, 400);

    const badPass = await deleteUserAccount(db, 'u1', { mode: 'account-only', password: 'wrong' }, '1.2.3.4', now);
    assert.equal(badPass.ok, false);
    assert.equal(badPass.status, 401);

    const limited = createInMemoryAccountDb(hash, ACCOUNT_DELETE_DAILY_LIMIT);
    const rl = await deleteUserAccount(limited.db, 'u1', { mode: 'account-only', password: 'secret123' }, '1.2.3.4', now);
    assert.equal(rl.ok, false);
    assert.equal(rl.status, 429);

    // Nobody was deleted
    assert.equal(users.length, 2);
  });
});
