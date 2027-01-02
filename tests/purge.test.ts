import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_CACHE_TTL_MS,
  maybePurgeExpiredRows,
  PURGE_THROTTLE_MS,
  RATE_LIMIT_TTL_MS,
  resetPurgeThrottle,
  type PurgeDbClient,
} from '../src/lib/purge';

describe('maybePurgeExpiredRows', () => {
  it('deletes expired rate-limit (>48h) and AI cache (>14d) rows while keeping unexpired rows', async () => {
    resetPurgeThrottle();
    const now = new Date('2026-12-31T12:00:00.000Z');

    const rateLimits = [
      { ip: 'old-rl', lastResetAt: new Date(now.getTime() - RATE_LIMIT_TTL_MS - 60_000) },
      { ip: 'fresh-rl', lastResetAt: new Date(now.getTime() - RATE_LIMIT_TTL_MS + 60_000) },
    ];
    const cacheRows = [
      { id: 'old-cache', createdAt: new Date(now.getTime() - AI_CACHE_TTL_MS - 60_000) },
      { id: 'fresh-cache', createdAt: new Date(now.getTime() - AI_CACHE_TTL_MS + 60_000) },
    ];
    const queryCacheRows = [
      { queryHash: 'old-qvec', expiresAt: new Date(now.getTime() - 60_000) },
      { queryHash: 'fresh-qvec', expiresAt: new Date(now.getTime() + 60_000) },
    ];

    const db: PurgeDbClient = {
      $executeRaw: async (strings, ...values) => {
        const sql = strings.join(' ');
        const cutoff = values[0] as Date;
        if (sql.includes('"IpRateLimit"')) {
          const before = rateLimits.length;
          for (let i = rateLimits.length - 1; i >= 0; i -= 1) {
            if (rateLimits[i].lastResetAt < cutoff) rateLimits.splice(i, 1);
          }
          return before - rateLimits.length;
        }
        if (sql.includes('"AiPredictionCache"')) {
          const before = cacheRows.length;
          for (let i = cacheRows.length - 1; i >= 0; i -= 1) {
            if (cacheRows[i].createdAt < cutoff) cacheRows.splice(i, 1);
          }
          return before - cacheRows.length;
        }
        if (sql.includes('"QueryEmbeddingCache"')) {
          const before = queryCacheRows.length;
          for (let i = queryCacheRows.length - 1; i >= 0; i -= 1) {
            if (queryCacheRows[i].expiresAt < cutoff) queryCacheRows.splice(i, 1);
          }
          return before - queryCacheRows.length;
        }
        return 0;
      },
    };

    const first = await maybePurgeExpiredRows(db, now);
    assert.equal(first.ran, true);
    assert.equal(first.deletedRateLimits, 1);
    assert.equal(first.deletedAiCache, 1);
    assert.equal(first.deletedQueryCache, 1);
    assert.deepEqual(rateLimits.map((r) => r.ip), ['fresh-rl']);
    assert.deepEqual(cacheRows.map((c) => c.id), ['fresh-cache']);
    assert.deepEqual(queryCacheRows.map((q) => q.queryHash), ['fresh-qvec']);

    // Within throttle window: skipped
    const throttled = await maybePurgeExpiredRows(db, new Date(now.getTime() + 1000));
    assert.equal(throttled.ran, false);

    // After throttle window: runs again
    const later = await maybePurgeExpiredRows(db, new Date(now.getTime() + PURGE_THROTTLE_MS + 1000));
    assert.equal(later.ran, true);
  });

  it('never throws when purge query fails', async () => {
    resetPurgeThrottle();
    const db: PurgeDbClient = {
      $executeRaw: async () => {
        throw new Error('DB busy');
      },
    };
    const res = await maybePurgeExpiredRows(db, new Date('2026-12-31T12:00:00.000Z'));
    assert.equal(res.ran, true);
    assert.equal(res.failed, true);
    assert.equal(res.deletedRateLimits, 0);
    assert.equal(res.deletedAiCache, 0);
  });
});
