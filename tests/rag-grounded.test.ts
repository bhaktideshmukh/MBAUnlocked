import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateGroundedQuestionsWithGemini,
  parseGroundedGeminiText,
} from '../src/lib/gemini';
import {
  handleAiMockGeneration,
  type AiMockDbClient,
  type AiMockLogEvent,
} from '../src/lib/ai-mock-service';
import { resetPurgeThrottle } from '../src/lib/purge';
import { resetVoyageCooldown } from '../src/lib/rag/retrieve';
import { SCHEMA_EMBEDDING_DIMENSION } from '../src/lib/env';

function makeVecLiteral(): string {
  const arr = new Array<number>(SCHEMA_EMBEDDING_DIMENSION).fill(0);
  arr[0] = 1;
  return `[${arr.join(',')}]`;
}

const sampleInput = {
  collegeId: 'iima',
  category: '',
  gradField: 'BTech Computer Science',
  gender: '',
  workEx: '24',
  companyName: 'Fintech Co',
  location: '',
  familyBackground: '',
  catPercentile: '99.7',
  stream: 'CS',
  ugCollege: 'NIT',
  academicScores: '95/92/88',
  sop: 'SECRET_SOP_TEXT_DO_NOT_LOG',
  cvText: 'SECRET_CV_TEXT_DO_NOT_LOG',
  consent: true as const,
};

describe('parseGroundedGeminiText', () => {
  it('validates grounded JSON and strips hallucinated or duplicate sourceIds', () => {
    const raw = JSON.stringify([
      { question: 'Explain repo rate impact on fintech?', whyAsked: 'Echoes excerpt.', sourceIds: ['S1', 'S1', 'S9'] },
      { question: 'Walk through your undergrad project?', whyAsked: 'Tests CS fundamentals.', sourceIds: ['S2', 'S7'] },
      { question: 'Why MBA now?', whyAsked: 'Classic HR question.', sourceIds: [] },
    ]);

    const parsed = parseGroundedGeminiText(raw, new Set(['S1', 'S2']));
    assert.ok(parsed);
    assert.equal(parsed.invalidSourceIdsStripped, 2); // S9 and S7 stripped
    assert.deepEqual(parsed.items[0].sourceIds, ['S1']);
    assert.deepEqual(parsed.items[1].sourceIds, ['S2']);
    assert.deepEqual(parsed.items[2].sourceIds, []);
  });

  it('forces empty sourceIds when retrieval provided zero markers', () => {
    const raw = JSON.stringify([
      { question: 'Q1 about your background?', whyAsked: 'Profile check.', sourceIds: ['S1'] },
      { question: 'Q2 about your goals?', whyAsked: 'Goals check.', sourceIds: ['S2'] },
      { question: 'Q3 about leadership?', whyAsked: 'Behavioural check.', sourceIds: [] },
    ]);
    const parsed = parseGroundedGeminiText(raw, new Set());
    assert.ok(parsed);
    assert.equal(parsed.invalidSourceIdsStripped, 2);
    assert.ok(parsed.items.every((i) => i.sourceIds.length === 0));
  });
});

describe('generateGroundedQuestionsWithGemini', () => {
  it('does NOT retry HTTP 429 and returns fallback', async () => {
    let calls = 0;
    const res = await generateGroundedQuestionsWithGemini({
      apiKey: 'test-key',
      systemPrompt: 'prompt',
      targetCollege: 'IIM Ahmedabad',
      validMarkerIds: ['S1'],
      backoffMs: 1,
      fetchImpl: (async () => {
        calls += 1;
        return new Response('limited', { status: 429, headers: { 'Retry-After': '45' } });
      }) as typeof fetch,
    });
    assert.equal(calls, 1);
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.reason, 'rate_limited');
      assert.equal(res.retryAfterSeconds, 45);
    }
  });
});

describe('handleAiMockGeneration with RAG_ENABLED=true', () => {
  it('runs hybrid retrieval, strips invalid sourceIds, caches rag-v2 payload, and omits raw text from logs', async () => {
    resetPurgeThrottle();
    resetVoyageCooldown();
    const logs: AiMockLogEvent[] = [];
    const cacheStore = new Map<string, unknown>();
    const quotaCounts = new Map<string, number>();
    let reserveCalls = 0;
    let embedCalls = 0;

    const db: AiMockDbClient = {
      transcript: {
        findMany: async () => [],
      },
      aiPredictionCache: {
        findUnique: async ({ where }) => {
          const val = cacheStore.get(where.profileHash);
          return val ? { questions: val } : null;
        },
        create: async ({ data }) => {
          cacheStore.set(data.profileHash, data.questions);
          return {};
        },
      },
      $queryRaw: async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
        const sql = strings.join(' ');
        if (sql.includes('"IpRateLimit"')) {
          reserveCalls += 1;
          const key = String(values[0]);
          const cur = (quotaCounts.get(key) ?? 0) + 1;
          quotaCounts.set(key, cur);
          return [{ generations: cur, lastResetAt: new Date() }] as unknown as T;
        }
        if (sql.includes('"QueryEmbeddingCache"')) {
          return [{ embedding: makeVecLiteral(), embeddingModel: 'voyage-4-large' }] as unknown as T;
        }
        if (sql.includes('<=>')) {
          return [
            { chunkId: 'c1', transcriptId: 't1', collegeId: 'iima', position: 0, topicTags: ['economics'], chunkText: 'Panel asked about RBI repo rate and inflation.', interviewYear: 2026, vectorScore: 0.9 },
          ] as unknown as T;
        }
        if (sql.includes('to_tsquery')) {
          return [
            { chunkId: 'c2', transcriptId: 't2', collegeId: 'iima', position: 0, topicTags: ['workex'], chunkText: 'Panel probed fintech scaling trade-offs.', interviewYear: 2025, ftsScore: 0.7 },
          ] as unknown as T;
        }
        return [] as unknown as T;
      },
      $executeRaw: async () => 1,
    };

    const geminiFetch = (async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify([
                      { question: 'How does RBI policy affect fintech lenders?', whyAsked: 'Echoes [S1] economics discussion.', sourceIds: ['S1', 'S8'] },
                      { question: 'What trade-offs did your platform make?', whyAsked: 'Echoes [S2] scaling probes.', sourceIds: ['S2'] },
                      { question: 'Why MBA now?', whyAsked: 'Standard goals question.', sourceIds: [] },
                    ]),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      )) as typeof fetch;

    const first = await handleAiMockGeneration({
      db,
      input: sampleInput,
      clientIp: '1.2.3.4',
      activeUserId: null,
      apiKey: 'gemini-key',
      voyageApiKey: 'voyage-key',
      ragEnabled: true,
      requestId: 'req-rag-1',
      fetchImpl: geminiFetch,
      embedFetchImpl: (async () => {
        embedCalls += 1;
        throw new Error('Should hit query cache');
      }) as typeof fetch,
      log: (e) => logs.push(e),
    });

    assert.equal(embedCalls, 0);
    assert.equal(first.retrievalMode, 'hybrid');
    assert.equal(first.sources?.length, 2);
    assert.equal(first.questionDetails?.length, 3);
    assert.deepEqual(first.questionDetails?.[0].sourceIds, ['S1']); // S8 stripped
    assert.equal(reserveCalls, 1);

    const logJson = JSON.stringify(logs);
    assert.ok(!logJson.includes('SECRET_SOP_TEXT_DO_NOT_LOG'));
    assert.ok(!logJson.includes('SECRET_CV_TEXT_DO_NOT_LOG'));
    assert.ok(logs.some((l) => l.event === 'ai_generated' && l.invalidSourceIdsStripped === 1));

    // Second call hits AiPredictionCache and consumes ZERO additional quota
    const second = await handleAiMockGeneration({
      db,
      input: sampleInput,
      clientIp: '1.2.3.4',
      activeUserId: null,
      apiKey: 'gemini-key',
      voyageApiKey: 'voyage-key',
      ragEnabled: true,
      requestId: 'req-rag-2',
    });
    assert.equal(second.cached, true);
    assert.equal(second.retrievalMode, 'hybrid');
    assert.equal(second.sources?.length, 2);
    assert.equal(reserveCalls, 1);
  });

  it('refunds quota when Gemini fails on RAG path and labels none when retrieval is empty', async () => {
    resetPurgeThrottle();
    resetVoyageCooldown();
    let released = 0;

    const db: AiMockDbClient = {
      transcript: {
        findMany: async () => [],
      },
      aiPredictionCache: {
        findUnique: async () => null,
        create: async () => ({}),
      },
      $queryRaw: async <T,>(strings: TemplateStringsArray) => {
        const sql = strings.join(' ');
        if (sql.includes('"IpRateLimit"')) {
          return [{ generations: 1, lastResetAt: new Date() }] as unknown as T;
        }
        return [] as unknown as T;
      },
      $executeRaw: async (strings) => {
        if (strings.join(' ').includes('GREATEST')) released += 1;
        return 1;
      },
    };

    const res = await handleAiMockGeneration({
      db,
      input: sampleInput,
      clientIp: '7.7.7.7',
      activeUserId: null,
      apiKey: 'gemini-key',
      voyageApiKey: 'voyage-key',
      ragEnabled: true,
      requestId: 'req-rag-fail',
      embedFetchImpl: (async () => new Response('limited', { status: 429 })) as typeof fetch,
      fetchImpl: (async () => new Response('oops', { status: 429 })) as typeof fetch,
    });

    assert.equal(res.fallback, true);
    assert.equal(res.retrievalMode, 'none');
    assert.equal(released, 1);
    assert.deepEqual(res.sources, []);
  });

  it('falls back to legacy sampled Q&A when both vector and FTS return empty', async () => {
    resetPurgeThrottle();
    resetVoyageCooldown();

    const db: AiMockDbClient = {
      transcript: {
        findMany: async ({ where }) => {
          assert.equal(where.moderationStatus, 'APPROVED');
          return [{ questions: [{ q: 'Legacy approved question?' }] }];
        },
      },
      aiPredictionCache: {
        findUnique: async () => null,
        create: async () => ({}),
      },
      $queryRaw: async <T,>(strings: TemplateStringsArray) => {
        if (strings.join(' ').includes('"IpRateLimit"')) {
          return [{ generations: 1, lastResetAt: new Date() }] as unknown as T;
        }
        return [] as unknown as T;
      },
      $executeRaw: async () => 0,
    };

    const res = await handleAiMockGeneration({
      db,
      input: sampleInput,
      clientIp: '8.8.8.8',
      activeUserId: null,
      apiKey: 'gemini-key',
      voyageApiKey: undefined,
      ragEnabled: true,
      requestId: 'req-rag-sampled',
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify([
                        { question: 'Q1 about profile?', whyAsked: 'From profile.', sourceIds: ['S1'] },
                        { question: 'Q2 about work?', whyAsked: 'From profile.', sourceIds: [] },
                        { question: 'Q3 about goals?', whyAsked: 'From profile.', sourceIds: [] },
                      ]),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        )) as typeof fetch,
    });

    assert.equal(res.retrievalMode, 'sampled');
    assert.deepEqual(res.sources, []);
    assert.ok(res.questionDetails?.every((q) => q.sourceIds.length === 0));
  });
});
