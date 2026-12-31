import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { consumeAtomicQuota, DAY_MS, type AtomicRateLimitDb } from '../src/lib/rate-limit';

describe('consumeAtomicQuota', () => {
  it('allows at most `limit` concurrent requests under serialized row-locked upsert semantics', async () => {
    // Simulates PostgreSQL row-level locking on INSERT ... ON CONFLICT ... DO UPDATE ... WHERE
    const store = new Map<string, { generations: number; lastResetAt: Date }>();
    let lock = Promise.resolve();

    const db: AtomicRateLimitDb = {
      $queryRaw: async <T,>(_strings: TemplateStringsArray, ...values: unknown[]) => {
        const key = String(values[0]);
        const now = values[1] as Date;
        const windowStart = values[2] as Date;
        const limit = Number(values[6]);

        let result: unknown[] = [];
        const prev = lock;
        let release!: () => void;
        lock = new Promise((r) => {
          release = r;
        });

        await prev;
        try {
          const existing = store.get(key);
          if (!existing) {
            const row = { generations: 1, lastResetAt: now };
            store.set(key, row);
            result = [{ ...row }];
          } else if (existing.lastResetAt < windowStart) {
            const row = { generations: 1, lastResetAt: now };
            store.set(key, row);
            result = [{ ...row }];
          } else if (existing.generations < limit) {
            existing.generations += 1;
            result = [{ ...existing }];
          } else {
            result = [];
          }
        } finally {
          release();
        }
        return result as unknown as T;
      },
    };

    const now = new Date('2026-12-31T12:00:00.000Z');
    const results = await Promise.all(
      Array.from({ length: 12 }, () => consumeAtomicQuota(db, 'ai:ip:203.0.113.5', 3, DAY_MS, now))
    );

    const allowed = results.filter((r) => r.allowed);
    const denied = results.filter((r) => !r.allowed);
    assert.equal(allowed.length, 3);
    assert.equal(denied.length, 9);
    assert.deepEqual(
      allowed.map((r) => r.count).sort((a, b) => (a ?? 0) - (b ?? 0)),
      [1, 2, 3]
    );
  });

  it('resets quota cleanly after window expires', async () => {
    const store = new Map<string, { generations: number; lastResetAt: Date }>();
    const db: AtomicRateLimitDb = {
      $queryRaw: async <T,>(_strings: TemplateStringsArray, ...values: unknown[]) => {
        const key = String(values[0]);
        const now = values[1] as Date;
        const windowStart = values[2] as Date;
        const limit = Number(values[6]);
        const existing = store.get(key);
        if (!existing || existing.lastResetAt < windowStart) {
          const row = { generations: 1, lastResetAt: now };
          store.set(key, row);
          return [row] as unknown as T;
        }
        if (existing.generations < limit) {
          existing.generations += 1;
          return [{ ...existing }] as unknown as T;
        }
        return [] as unknown as T;
      },
    };

    const t0 = new Date('2026-12-30T10:00:00.000Z');
    assert.equal((await consumeAtomicQuota(db, 'ai:ip:1.1.1.1', 1, DAY_MS, t0)).allowed, true);
    assert.equal((await consumeAtomicQuota(db, 'ai:ip:1.1.1.1', 1, DAY_MS, t0)).allowed, false);

    const t1 = new Date(t0.getTime() + DAY_MS + 1000);
    assert.equal((await consumeAtomicQuota(db, 'ai:ip:1.1.1.1', 1, DAY_MS, t1)).allowed, true);
  });
});
