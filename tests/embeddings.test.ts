import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateEnv } from '../src/lib/env';
import {
  embedBatchWithGemini,
  estimateEmbeddingCostUsd,
  formatVectorLiteral,
  l2Normalize,
  resolveEmbeddingConfig,
} from '../src/lib/rag/embeddings';

function norm(vec: number[]): number {
  return Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
}

function makeRawVector(dim = 768, scale = 5): number[] {
  return Array.from({ length: dim }, (_, i) => ((i % 7) - 3) * scale + 0.5);
}

describe('embedding config & dimension guard', () => {
  it('defaults to gemini-embedding-001 and dimension 768', () => {
    const cfg = resolveEmbeddingConfig({});
    assert.deepEqual(cfg, { model: 'gemini-embedding-001', dimension: 768 });
  });

  it('fails fast when EMBEDDING_DIMENSION does not equal schema vector(768)', () => {
    for (const badDim of ['512', '1536', '3072', '0', 'abc']) {
      assert.throws(() => resolveEmbeddingConfig({ EMBEDDING_DIMENSION: badDim }), /768/);
      assert.throws(
        () =>
          validateEnv({
            DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
            JWT_SECRET: 'a-very-long-valid-secret-at-least-32-chars',
            EMBEDDING_DIMENSION: badDim,
          }),
        /EMBEDDING_DIMENSION/
      );
    }
  });
});

describe('L2 normalization & formatting', () => {
  it('normalizes vectors to unit length (required for truncated 768-dim MRL vectors)', () => {
    const raw = makeRawVector(768, 4);
    assert.ok(norm(raw) > 10, 'Raw vector should not already be unit-normalized');
    const normalized = l2Normalize(raw);
    assert.equal(normalized.length, 768);
    assert.ok(Math.abs(norm(normalized) - 1.0) < 1e-9);
  });

  it('rejects empty, zero-norm, and non-finite vectors', () => {
    assert.throws(() => l2Normalize([]), /empty/);
    assert.throws(() => l2Normalize([0, 0, 0]), /zero-norm/);
    assert.throws(() => l2Normalize([1, Number.NaN]), /non-finite/);
  });

  it('formats pgvector literal and rejects mismatched dimension', () => {
    const vec = l2Normalize(makeRawVector(768, 1));
    const lit = formatVectorLiteral(vec, 768);
    assert.ok(lit.startsWith('[') && lit.endsWith(']'));
    assert.throws(() => formatVectorLiteral([0.1, 0.2], 768), /mismatch/);
  });

  it('estimates embedding cost at standard and batch rates', () => {
    assert.ok(Math.abs(estimateEmbeddingCostUsd(1_000_000, 0.15) - 0.15) < 1e-9);
    assert.ok(Math.abs(estimateEmbeddingCostUsd(1_000_000, 0.075) - 0.075) < 1e-9);
  });
});

describe('embedBatchWithGemini (mocked, zero live API calls)', () => {
  it('sends outputDimensionality=768, RETRIEVAL_DOCUMENT, and L2-normalizes returned vectors', async () => {
    let capturedUrl = '';
    let capturedBody = '';
    const unnormalized = makeRawVector(768, 3);

    const out = await embedBatchWithGemini({
      texts: ['chunk one', 'chunk two'],
      apiKey: 'mock-key',
      model: 'gemini-embedding-001',
      dimension: 768,
      taskType: 'RETRIEVAL_DOCUMENT',
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        capturedUrl = String(url);
        capturedBody = String(init?.body ?? '');
        return new Response(
          JSON.stringify({
            embeddings: [{ values: unnormalized }, { values: unnormalized }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch,
    });

    assert.ok(capturedUrl.includes('gemini-embedding-001:batchEmbedContents'));
    const parsed = JSON.parse(capturedBody) as { requests: Array<{ outputDimensionality: number; taskType: string }> };
    assert.equal(parsed.requests.length, 2);
    assert.equal(parsed.requests[0].outputDimensionality, 768);
    assert.equal(parsed.requests[0].taskType, 'RETRIEVAL_DOCUMENT');

    assert.equal(out.length, 2);
    assert.equal(out[0].length, 768);
    assert.ok(Math.abs(norm(out[0]) - 1.0) < 1e-9);
  });

  it('retries transient 503 and respects bounded 429 retry', async () => {
    let calls503 = 0;
    const vec = makeRawVector(768, 2);
    const res = await embedBatchWithGemini({
      texts: ['hello'],
      apiKey: 'mock-key',
      backoffMs: 1,
      fetchImpl: (async () => {
        calls503 += 1;
        if (calls503 === 1) return new Response('unavailable', { status: 503 });
        return new Response(JSON.stringify({ embeddings: [{ values: vec }] }), { status: 200 });
      }) as typeof fetch,
    });
    assert.equal(calls503, 2);
    assert.equal(res.length, 1);

    let calls429 = 0;
    await assert.rejects(
      () =>
        embedBatchWithGemini({
          texts: ['hello'],
          apiKey: 'mock-key',
          backoffMs: 1,
          maxRetries: 1,
          fetchImpl: (async () => {
            calls429 += 1;
            return new Response('limited', { status: 429, headers: { 'Retry-After': '0' } });
          }) as typeof fetch,
        }),
      /429/
    );
    assert.equal(calls429, 2);
  });

  it('rejects returned vectors with wrong dimension', async () => {
    await assert.rejects(
      () =>
        embedBatchWithGemini({
          texts: ['hello'],
          apiKey: 'mock-key',
          dimension: 768,
          maxRetries: 0,
          fetchImpl: (async () =>
            new Response(JSON.stringify({ embeddings: [{ values: [0.1, 0.2, 0.3] }] }), {
              status: 200,
            })) as typeof fetch,
        }),
      /dimension mismatch/i
    );
  });
});
