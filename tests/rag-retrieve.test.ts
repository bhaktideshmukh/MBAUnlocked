import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyContextTokenBudget,
  buildFtsQueryTerms,
  buildRetrievalQuery,
  buildSourceSnippet,
  computeQueryCacheKey,
  computeRecencyBoost,
  fuseAndRankCandidates,
  MAX_RETRIEVAL_QUERY_CHARS,
  MAX_SNIPPET_CHARS,
  resetVoyageCooldown,
  retrieveChunksForProfile,
  type FtsCandidateRow,
  type RetrievalDbClient,
  type VectorCandidateRow,
} from '../src/lib/rag/retrieve';
import { SCHEMA_EMBEDDING_DIMENSION } from '../src/lib/env';

function makeUnitVector(dim = SCHEMA_EMBEDDING_DIMENSION, seed = 1): number[] {
  const arr = new Array<number>(dim).fill(0);
  arr[seed % dim] = 1;
  return arr;
}

describe('RAG retrieval pure helpers', () => {
  it('builds compact normalized retrieval queries capped at 600 chars', () => {
    const q = buildRetrievalQuery('IIM Ahmedabad', {
      collegeId: 'iima',
      gradField: 'BTech Computer Science',
      stream: 'CS',
      workEx: '24 months',
      companyName: 'Fintech Startup',
      category: 'NA',
      sop: 'Interested in fintech, monetary policy, and financial inclusion '.repeat(30),
      cvText: 'Built scalable distributed payments infrastructure '.repeat(30),
    });

    assert.ok(q.length > 0 && q.length <= MAX_RETRIEVAL_QUERY_CHARS);
    assert.ok(q.includes('iim ahmedabad'));
    assert.ok(q.includes('workex 12-36m'));
    assert.ok(!q.includes(' not shared'));
    assert.ok(q.includes('fintech'));
  });

  it('scopes query cache key by provider, model, dimension, and normalized query', () => {
    const k1 = computeQueryCacheKey('voyage', 'voyage-4-large', 1024, 'iima btech');
    const k2 = computeQueryCacheKey('voyage', 'voyage-4-large', 768, 'iima btech');
    const k3 = computeQueryCacheKey('gemini', 'voyage-4-large', 1024, 'iima btech');
    const k4 = computeQueryCacheKey('voyage', 'voyage-3', 1024, 'iima btech');
    const k5 = computeQueryCacheKey('voyage', 'voyage-4-large', 1024, 'iimb btech');

    assert.equal(k1.length, 64);
    assert.notEqual(k1, k2);
    assert.notEqual(k1, k3);
    assert.notEqual(k1, k4);
    assert.notEqual(k1, k5);
  });

  it('produces safe OR-joined FTS tsquery terms without stopwords or syntax characters', () => {
    const ts = buildFtsQueryTerms('IIM Ahmedabad! What about the GDP, fintech & ML? 99');
    assert.ok(ts.includes(' | '));
    assert.ok(ts.includes('fintech'));
    assert.ok(ts.includes('gdp'));
    assert.ok(!/\bthe\b/.test(ts));
    assert.ok(!/[!&?,]/.test(ts));
  });

  it('applies mild linear recency boost capped at +10% over 4 years', () => {
    const approx = (actual: number, expected: number) =>
      assert.ok(Math.abs(actual - expected) < 1e-9, `expected ${expected}, got ${actual}`);
    approx(computeRecencyBoost(2026, 2026), 0.1);
    approx(computeRecencyBoost(2025, 2026), 0.075);
    approx(computeRecencyBoost(2024, 2026), 0.05);
    approx(computeRecencyBoost(2023, 2026), 0.025);
    assert.equal(computeRecencyBoost(2022, 2026), 0);
    assert.equal(computeRecencyBoost(2019, 2026), 0);
    assert.equal(computeRecencyBoost(null, 2026), 0);
  });

  it('fuses vector and FTS ranks with RRF, breaks near-ties by recency, and caps 2 per transcript', () => {
    const vRows: VectorCandidateRow[] = [
      { chunkId: 'c1', transcriptId: 't1', collegeId: 'iima', position: 0, topicTags: ['hr'], chunkText: 'chunk 1', interviewYear: 2025, vectorScore: 0.9 },
      { chunkId: 'c2', transcriptId: 't1', collegeId: 'iima', position: 1, topicTags: ['hr'], chunkText: 'chunk 2', interviewYear: 2025, vectorScore: 0.88 },
      { chunkId: 'c3', transcriptId: 't1', collegeId: 'iima', position: 2, topicTags: ['hr'], chunkText: 'chunk 3', interviewYear: 2025, vectorScore: 0.87 },
      { chunkId: 'c4', transcriptId: 't2', collegeId: 'iima', position: 0, topicTags: ['gk'], chunkText: 'chunk 4', interviewYear: 2026, vectorScore: 0.82 },
    ];
    const fRows: FtsCandidateRow[] = [
      { chunkId: 'c4', transcriptId: 't2', collegeId: 'iima', position: 0, topicTags: ['gk'], chunkText: 'chunk 4', interviewYear: 2026, ftsScore: 0.7 },
      { chunkId: 'c5', transcriptId: 't3', collegeId: 'iima', position: 0, topicTags: ['workex'], chunkText: 'chunk 5', interviewYear: 2024, ftsScore: 0.6 },
    ];

    const fused = fuseAndRankCandidates(vRows, fRows, {
      topK: 8,
      maxPerTranscript: 2,
      currentYear: 2026,
    });

    // c4 appears in BOTH lists and is 2026 → must rank #1 (S1)
    assert.equal(fused[0].chunkId, 'c4');
    assert.equal(fused[0].marker, 'S1');
    // t1 has 3 candidates in vector pool, but diversity cap allows at most 2
    const t1Count = fused.filter((c) => c.transcriptId === 't1').length;
    assert.equal(t1Count, 2);
    assert.ok(!fused.some((c) => c.chunkId === 'c3'));
    assert.deepEqual(
      fused.map((c) => c.marker),
      ['S1', 'S2', 'S3', 'S4']
    );
  });

  it('caps context token budget and strips markdown from snippets <= 200 chars', () => {
    const bigText = 'word '.repeat(1200).trim(); // 6,000 chars each (~1,500 tokens)
    const chunks = [0, 1, 2, 3].map((i) => ({
      marker: `S${i + 1}`,
      chunkId: `c${i}`,
      transcriptId: `t${i}`,
      collegeId: 'iima',
      position: 0,
      topicTags: [],
      interviewYear: 2026,
      chunkText: bigText,
      vectorScore: 0.9,
      ftsScore: null,
      rrfScore: 0.016,
      finalScore: 0.017,
    }));

    const budgeted = applyContextTokenBudget(chunks, 2000); // 8,000 chars max
    const totalChars = budgeted.reduce((sum, c) => sum + c.chunkText.length, 0);
    assert.ok(totalChars <= 8000);
    assert.equal(budgeted.length, 2);

    const snippet = buildSourceSnippet('**Q1:**   Tell me about   __your__ project! ' + 'details '.repeat(50));
    assert.ok(snippet.length <= MAX_SNIPPET_CHARS);
    assert.ok(!snippet.includes('**'));
    assert.ok(!snippet.includes('__'));
    assert.ok(snippet.endsWith('…'));
  });
});

describe('retrieveChunksForProfile integration (mocked DB & Voyage)', () => {
  it('enforces collegeId + APPROVED filters and hits hybrid mode with valid cache write', async () => {
    resetVoyageCooldown();
    const capturedSql: string[] = [];
    const executedSql: string[] = [];
    let voyageCalls = 0;

    const db: RetrievalDbClient = {
      $queryRaw: async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
        const sql = strings.join(' ');
        capturedSql.push(sql);
        if (sql.includes('"QueryEmbeddingCache"')) {
          return [] as unknown as T; // cache miss
        }
        if (sql.includes('<=>')) {
          assert.ok(sql.includes('c."collegeId" ='));
          assert.ok(sql.includes("t.\"moderationStatus\" = 'APPROVED'"));
          assert.ok(values.includes('iima'));
          return [
            { chunkId: 'c1', transcriptId: 't1', collegeId: 'iima', position: 0, topicTags: ['workex'], chunkText: 'Workex chunk', interviewYear: 2026, vectorScore: 0.85 },
          ] as unknown as T;
        }
        if (sql.includes('to_tsquery')) {
          assert.ok(sql.includes('c."collegeId" ='));
          assert.ok(sql.includes("t.\"moderationStatus\" = 'APPROVED'"));
          assert.ok(values.includes('iima'));
          return [
            { chunkId: 'c2', transcriptId: 't2', collegeId: 'iima', position: 0, topicTags: ['gk'], chunkText: 'GK chunk', interviewYear: 2025, ftsScore: 0.6 },
          ] as unknown as T;
        }
        return [] as unknown as T;
      },
      $executeRaw: async (strings) => {
        executedSql.push(strings.join(' '));
        return 1;
      },
    };

    const res = await retrieveChunksForProfile({
      db,
      collegeId: 'iima',
      collegeName: 'IIM Ahmedabad',
      input: { collegeId: 'iima', gradField: 'BTech CS', workEx: '24' },
      embeddingApiKey: 'voyage-test-key',
      fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
        voyageCalls += 1;
        const body = JSON.parse(String(init?.body));
        assert.equal(body.input_type, 'query');
        assert.equal(body.output_dimension, SCHEMA_EMBEDDING_DIMENSION);
        return new Response(
          JSON.stringify({ data: [{ index: 0, embedding: makeUnitVector() }] }),
          { status: 200 }
        );
      }) as typeof fetch,
      now: new Date('2026-12-01T00:00:00.000Z'),
    });

    assert.equal(voyageCalls, 1);
    assert.equal(res.embedCacheHit, false);
    assert.equal(res.retrievalMode, 'hybrid');
    assert.equal(res.chunks.length, 2);
    assert.ok(capturedSql.some((s) => s.includes('"expiresAt" >')));
    assert.ok(executedSql.some((s) => s.includes('ON CONFLICT ("queryHash") DO UPDATE')));
  });

  it('uses QueryEmbeddingCache hit and makes ZERO Voyage API calls', async () => {
    resetVoyageCooldown();
    let voyageCalls = 0;
    const vecLiteral = `[${makeUnitVector().join(',')}]`;

    const db: RetrievalDbClient = {
      $queryRaw: async <T,>(strings: TemplateStringsArray) => {
        const sql = strings.join(' ');
        if (sql.includes('"QueryEmbeddingCache"')) {
          return [{ embedding: vecLiteral, embeddingModel: 'voyage-4-large' }] as unknown as T;
        }
        if (sql.includes('<=>')) {
          return [
            { chunkId: 'c1', transcriptId: 't1', collegeId: 'cap', position: 0, topicTags: ['finance'], chunkText: 'CAP finance Q&A', interviewYear: 2026, vectorScore: 0.9 },
          ] as unknown as T;
        }
        return [
          { chunkId: 'c1', transcriptId: 't1', collegeId: 'cap', position: 0, topicTags: ['finance'], chunkText: 'CAP finance Q&A', interviewYear: 2026, ftsScore: 0.5 },
        ] as unknown as T;
      },
      $executeRaw: async () => 1,
    };

    const res = await retrieveChunksForProfile({
      db,
      collegeId: 'cap',
      collegeName: 'IIM CAP',
      input: { collegeId: 'cap', gradField: 'BCom', workEx: 'fresher' },
      embeddingApiKey: 'voyage-test-key',
      fetchImpl: (async () => {
        voyageCalls += 1;
        throw new Error('Voyage should not be called on cache hit');
      }) as typeof fetch,
    });

    assert.equal(voyageCalls, 0);
    assert.equal(res.embedCacheHit, true);
    assert.equal(res.retrievalMode, 'hybrid');
  });

  it('falls back immediately to fts on Voyage 429 and sets cooldown for subsequent call', async () => {
    resetVoyageCooldown();
    let voyageCalls = 0;

    const db: RetrievalDbClient = {
      $queryRaw: async <T,>(strings: TemplateStringsArray) => {
        const sql = strings.join(' ');
        if (sql.includes('to_tsquery')) {
          return [
            { chunkId: 'f1', transcriptId: 't9', collegeId: 'iimb', position: 0, topicTags: ['workex'], chunkText: 'Mechanical manufacturing interview', interviewYear: 2026, ftsScore: 0.8 },
          ] as unknown as T;
        }
        return [] as unknown as T;
      },
      $executeRaw: async () => 0,
    };

    const now = new Date('2026-12-01T12:00:00.000Z');
    const first = await retrieveChunksForProfile({
      db,
      collegeId: 'iimb',
      collegeName: 'IIM Bangalore',
      input: { collegeId: 'iimb', gradField: 'Mechanical Engineering', workEx: '36' },
      embeddingApiKey: 'voyage-test-key',
      now,
      fetchImpl: (async () => {
        voyageCalls += 1;
        return new Response('rate limited', { status: 429 });
      }) as typeof fetch,
    });

    assert.equal(voyageCalls, 1, 'Expected zero retries on online Voyage 429');
    assert.equal(first.retrievalMode, 'fts');
    assert.equal(first.vectorFallbackReason, 'rate_limited');
    assert.equal(first.chunks.length, 1);

    // Second call within 25s cooldown skips Voyage entirely
    const second = await retrieveChunksForProfile({
      db,
      collegeId: 'iimb',
      collegeName: 'IIM Bangalore',
      input: { collegeId: 'iimb', gradField: 'Mechanical Engineering', workEx: '36' },
      embeddingApiKey: 'voyage-test-key',
      now: new Date(now.getTime() + 5_000),
      fetchImpl: (async () => {
        voyageCalls += 1;
        throw new Error('Should skip Voyage during cooldown');
      }) as typeof fetch,
    });
    assert.equal(voyageCalls, 1);
    assert.equal(second.retrievalMode, 'fts');
    assert.equal(second.vectorFallbackReason, 'cooldown');
  });

  it('uses vector mode when FTS returns empty (small corpus like iitroorkee)', async () => {
    resetVoyageCooldown();
    const db: RetrievalDbClient = {
      $queryRaw: async <T,>(strings: TemplateStringsArray) => {
        const sql = strings.join(' ');
        if (sql.includes('<=>')) {
          return [
            { chunkId: 'r1', transcriptId: 'tr1', collegeId: 'iitroorkee', position: 0, topicTags: ['hr'], chunkText: 'Roorkee interview 1', interviewYear: 2026, vectorScore: 0.7 },
            { chunkId: 'r2', transcriptId: 'tr2', collegeId: 'iitroorkee', position: 0, topicTags: ['workex'], chunkText: 'Roorkee interview 2', interviewYear: 2026, vectorScore: 0.65 },
          ] as unknown as T;
        }
        return [] as unknown as T;
      },
      $executeRaw: async () => 1,
    };

    const res = await retrieveChunksForProfile({
      db,
      collegeId: 'iitroorkee',
      collegeName: 'IIT Roorkee',
      input: { collegeId: 'iitroorkee', sop: 'semiconductor lithography patent' },
      embeddingApiKey: 'voyage-test-key',
      fetchImpl: (async () =>
        new Response(JSON.stringify({ data: [{ index: 0, embedding: makeUnitVector() }] }), { status: 200 })
      ) as typeof fetch,
    });

    assert.equal(res.retrievalMode, 'vector');
    assert.deepEqual(
      res.chunks.map((c) => c.marker),
      ['S1', 'S2']
    );
  });

  it('returns mode none cleanly when both vector and FTS fail', async () => {
    resetVoyageCooldown();
    const db: RetrievalDbClient = {
      $queryRaw: async () => {
        throw new Error('DB timeout');
      },
      $executeRaw: async () => 0,
    };

    const res = await retrieveChunksForProfile({
      db,
      collegeId: 'bitsom',
      collegeName: 'BITSoM',
      input: { collegeId: 'bitsom', gradField: 'BBA' },
      embeddingApiKey: 'voyage-test-key',
      fetchImpl: (async () => {
        throw new Error('network error');
      }) as typeof fetch,
    });

    assert.equal(res.retrievalMode, 'none');
    assert.equal(res.chunks.length, 0);
    assert.equal(res.sources.length, 0);
  });
});
