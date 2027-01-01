import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { handleAiMockGeneration, type AiMockDbClient } from '../src/lib/ai-mock-service';
import { resetPurgeThrottle } from '../src/lib/purge';

function createMockAiDb(options?: {
  cachedQuestions?: string[];
  initialQuota?: Map<string, number>;
}) {
  const quotaCounts = options?.initialQuota ?? new Map<string, number>();
  const cacheStore = new Map<string, string[]>();
  const reserveCalls: Array<{ key: string; limit: number }> = [];
  const releaseCalls: string[] = [];

  const db: AiMockDbClient = {
    transcript: {
      findMany: async ({ where }) => {
        assert.equal(where.moderationStatus, 'APPROVED');
        return [];
      },
    },
    aiPredictionCache: {
      findUnique: async ({ where }) => {
        if (options?.cachedQuestions) return { questions: options.cachedQuestions };
        const q = cacheStore.get(where.profileHash);
        return q ? { questions: q } : null;
      },
      create: async ({ data }) => {
        cacheStore.set(data.profileHash, data.questions);
        return {};
      },
    },
    $queryRaw: async <T,>(_strings: TemplateStringsArray, ...values: unknown[]) => {
      const key = String(values[0]);
      const limit = Number(values[6]);
      reserveCalls.push({ key, limit });
      const cur = quotaCounts.get(key) ?? 0;
      if (cur < limit) {
        quotaCounts.set(key, cur + 1);
        return [{ generations: cur + 1, lastResetAt: new Date() }] as unknown as T;
      }
      return [] as unknown as T;
    },
    $executeRaw: async (strings, ...values) => {
      const sql = strings.join(' ');
      if (sql.includes('GREATEST')) {
        const key = String(values[0]);
        releaseCalls.push(key);
        const cur = quotaCounts.get(key) ?? 0;
        quotaCounts.set(key, Math.max(0, cur - 1));
        return 1;
      }
      return 0;
    },
  };

  return { db, quotaCounts, reserveCalls, releaseCalls };
}

const baseInput = {
  collegeId: 'iima',
  category: '',
  gradField: 'Engineer',
  gender: '',
  workEx: '12',
  companyName: '',
  location: '',
  familyBackground: '',
  catPercentile: '99.5',
  stream: '',
  ugCollege: '',
  academicScores: '',
  sop: '',
  cvText: '',
  consent: true as const,
};

describe('handleAiMockGeneration quota & fallback rules', () => {
  it('missing GEMINI_API_KEY logs ai_not_configured, returns labelled fallback, and consumes NO quota', async () => {
    resetPurgeThrottle();
    const { db, reserveCalls } = createMockAiDb();
    const events: string[] = [];

    const res = await handleAiMockGeneration({
      db,
      input: baseInput,
      clientIp: '1.2.3.4',
      activeUserId: null,
      apiKey: undefined,
      requestId: 'req-1',
      log: (e) => events.push(`${e.level}:${e.event}`),
    });

    assert.equal(res.fallback, true);
    assert.equal(res.fallbackReason, 'missing_api_key');
    assert.equal(reserveCalls.length, 0);
    assert.ok(events.includes('error:ai_not_configured'));
  });

  it('cache hits consume NO quota', async () => {
    resetPurgeThrottle();
    const { db, reserveCalls } = createMockAiDb({
      cachedQuestions: ['Cached Q1?', 'Cached Q2?', 'Cached Q3?'],
    });

    const res = await handleAiMockGeneration({
      db,
      input: baseInput,
      clientIp: '1.2.3.4',
      activeUserId: null,
      apiKey: 'test-key',
      requestId: 'req-2',
    });

    assert.equal(res.cached, true);
    assert.equal(reserveCalls.length, 0);
    assert.deepEqual(res.questions, ['Cached Q1?', 'Cached Q2?', 'Cached Q3?']);
  });

  it('failed Gemini call releases reserved quota slot so fallback never consumes quota', async () => {
    resetPurgeThrottle();
    const { db, quotaCounts, releaseCalls } = createMockAiDb();

    const res = await handleAiMockGeneration({
      db,
      input: baseInput,
      clientIp: '5.5.5.5',
      activeUserId: null,
      apiKey: 'test-key',
      requestId: 'req-3',
      fetchImpl: (async () => new Response('limited', { status: 429 })) as typeof fetch,
    });

    assert.equal(res.fallback, true);
    assert.equal(res.fallbackReason, 'rate_limited');
    assert.equal(releaseCalls.length, 1);
    assert.equal(quotaCounts.get('ai:ip:5.5.5.5'), 0);
  });

  it('signed-in users get 5/24h per account (not capped by 3/24h IP limit); signed-out get 3/24h per IP', async () => {
    resetPurgeThrottle();
    const ipLimitMap = new Map<string, number>([['ai:ip:9.9.9.9', 3]]);
    const { db, reserveCalls } = createMockAiDb({ initialQuota: ipLimitMap });

    // Signed-out from IP 9.9.9.9 is capped at 3
    const anonRes = await handleAiMockGeneration({
      db,
      input: baseInput,
      clientIp: '9.9.9.9',
      activeUserId: null,
      apiKey: 'test-key',
      requestId: 'req-4',
    });
    assert.equal(anonRes.limitReached, true);
    assert.equal(anonRes.quotaType, 'ip');
    assert.equal(anonRes.quotaLimit, 3);

    // Signed-in user from the SAME IP uses per-user quota (5/24h)
    const userRes = await handleAiMockGeneration({
      db,
      input: baseInput,
      clientIp: '9.9.9.9',
      activeUserId: 'user-42',
      apiKey: 'test-key',
      requestId: 'req-5',
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    { text: JSON.stringify(['Question 1?', 'Question 2?', 'Question 3?']) },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        )) as typeof fetch,
    });
    assert.equal(userRes.limitReached, undefined);
    assert.equal(userRes.quotaType, 'user');
    assert.equal(userRes.quotaLimit, 5);
    assert.equal(reserveCalls[reserveCalls.length - 1].key, 'ai:user:user-42');
    assert.equal(reserveCalls[reserveCalls.length - 1].limit, 5);
  });
});
