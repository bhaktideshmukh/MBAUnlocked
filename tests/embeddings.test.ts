import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateEnv } from '../src/lib/env';
import {
  embedBatch,
  embedBatchWithGemini,
  embedBatchWithVoyage,
  estimateEmbeddingCostUsd,
  formatVectorLiteral,
  getProviderMaxBatchSize,
  getProviderStandardCostPer1M,
  l2Normalize,
  resolveEmbeddingConfig,
  VOYAGE_COST_PER_1M_TOKENS,
} from '../src/lib/rag/embeddings';

function norm(vec: number[]): number {
  return Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
}

function makeRawVector(dim = 1024, scale = 5): number[] {
  return Array.from({ length: dim }, (_, i) => ((i % 7) - 3) * scale + 0.5);
}

describe('embedding config, provider selection & dimension guard', () => {
  it('defaults to voyage / voyage-4-large / dimension 1024', () => {
    const cfg = resolveEmbeddingConfig({});
    assert.deepEqual(cfg, { provider: 'voyage', model: 'voyage-4-large', dimension: 1024 });
    assert.equal(getProviderMaxBatchSize('voyage'), 1000);
    assert.equal(getProviderMaxBatchSize('gemini'), 100);
    assert.equal(getProviderStandardCostPer1M('voyage'), VOYAGE_COST_PER_1M_TOKENS);
  });

  it('supports switching to gemini behind the abstraction', () => {
    const cfg = resolveEmbeddingConfig({ EMBEDDING_PROVIDER: 'gemini' });
    assert.deepEqual(cfg, { provider: 'gemini', model: 'gemini-embedding-001', dimension: 1024 });
  });

  it('rejects unsupported EMBEDDING_PROVIDER', () => {
    assert.throws(() => resolveEmbeddingConfig({ EMBEDDING_PROVIDER: 'openai' }), /voyage/);
    assert.throws(
      () =>
        validateEnv({
          DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
          JWT_SECRET: 'a-very-long-valid-secret-at-least-32-chars',
          EMBEDDING_PROVIDER: 'openai',
        }),
      /EMBEDDING_PROVIDER/
    );
  });

  it('fails fast when EMBEDDING_DIMENSION does not equal schema vector(1024)', () => {
    for (const badDim of ['768', '512', '1536', '2048', '3072', '0', 'abc']) {
      assert.throws(() => resolveEmbeddingConfig({ EMBEDDING_DIMENSION: badDim }), /1024/);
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

describe('L2 normalization & formatting (1024 dims)', () => {
  it('normalizes vectors to unit length for cosine similarity', () => {
    const raw = makeRawVector(1024, 4);
    assert.ok(norm(raw) > 10, 'Raw vector should not already be unit-normalized');
    const normalized = l2Normalize(raw);
    assert.equal(normalized.length, 1024);
    assert.ok(Math.abs(norm(normalized) - 1.0) < 1e-9);
  });

  it('rejects empty, zero-norm, and non-finite vectors', () => {
    assert.throws(() => l2Normalize([]), /empty/);
    assert.throws(() => l2Normalize([0, 0, 0]), /zero-norm/);
    assert.throws(() => l2Normalize([1, Number.NaN]), /non-finite/);
  });

  it('formats pgvector literal and rejects mismatched dimension', () => {
    const vec = l2Normalize(makeRawVector(1024, 1));
    const lit = formatVectorLiteral(vec, 1024);
    assert.ok(lit.startsWith('[') && lit.endsWith(']'));
    assert.throws(() => formatVectorLiteral([0.1, 0.2], 1024), /mismatch/);
  });

  it('estimates embedding cost at Voyage and Gemini rates', () => {
    assert.ok(Math.abs(estimateEmbeddingCostUsd(1_000_000, 0.12) - 0.12) < 1e-9);
    assert.ok(Math.abs(estimateEmbeddingCostUsd(1_000_000, 0.15) - 0.15) < 1e-9);
  });
});

describe('embedBatchWithVoyage (mocked, zero live API calls)', () => {
  it('sends Bearer auth, output_dimension=1024, input_type, sorts by index, and L2-normalizes', async () => {
    let capturedUrl = '';
    let capturedAuth = '';
    let capturedBody = '';
    const v0 = makeRawVector(1024, 3);
    const v1 = makeRawVector(1024, 7);

    const out = await embedBatchWithVoyage({
      texts: ['doc one', 'doc two'],
      apiKey: 'pa-mock-voyage-key',
      model: 'voyage-4-large',
      dimension: 1024,
      inputType: 'document',
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        capturedUrl = String(url);
        capturedAuth = String((init?.headers as Record<string, string>)?.Authorization ?? '');
        capturedBody = String(init?.body ?? '');
        // Return out-of-order indexes to verify sorting
        return new Response(
          JSON.stringify({
            data: [
              { index: 1, embedding: v1 },
              { index: 0, embedding: v0 },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch,
    });

    assert.equal(capturedUrl, 'https://api.voyageai.com/v1/embeddings');
    assert.equal(capturedAuth, 'Bearer pa-mock-voyage-key');
    const parsed = JSON.parse(capturedBody) as {
      model: string;
      input_type: string;
      output_dimension: number;
      input: string[];
    };
    assert.equal(parsed.model, 'voyage-4-large');
    assert.equal(parsed.input_type, 'document');
    assert.equal(parsed.output_dimension, 1024);
    assert.deepEqual(parsed.input, ['doc one', 'doc two']);

    assert.equal(out.length, 2);
    assert.equal(out[0].length, 1024);
    assert.ok(Math.abs(norm(out[0]) - 1.0) < 1e-9);
    assert.ok(Math.abs(norm(out[1]) - 1.0) < 1e-9);
  });

  it('retries transient 503, bounds 429 retries, and rejects wrong dimension', async () => {
    let calls503 = 0;
    const vec = makeRawVector(1024, 2);
    const res = await embedBatch({
      provider: 'voyage',
      kind: 'query',
      texts: ['sample query'],
      apiKey: 'mock-key',
      backoffMs: 1,
      fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
        calls503 += 1;
        const body = JSON.parse(String(init?.body ?? '')) as { input_type: string };
        assert.equal(body.input_type, 'query');
        if (calls503 === 1) return new Response('unavailable', { status: 503 });
        return new Response(JSON.stringify({ data: [{ index: 0, embedding: vec }] }), { status: 200 });
      }) as typeof fetch,
    });
    assert.equal(calls503, 2);
    assert.equal(res.length, 1);

    let calls429 = 0;
    await assert.rejects(
      () =>
        embedBatchWithVoyage({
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

    await assert.rejects(
      () =>
        embedBatchWithVoyage({
          texts: ['hello'],
          apiKey: 'mock-key',
          dimension: 1024,
          maxRetries: 0,
          fetchImpl: (async () =>
            new Response(JSON.stringify({ data: [{ index: 0, embedding: [0.1, 0.2] }] }), {
              status: 200,
            })) as typeof fetch,
        }),
      /dimension mismatch/i
    );
  });
});

describe('embedBatchWithGemini (retained behind abstraction)', () => {
  it('routes through unified embedBatch with outputDimensionality=1024 and L2 normalization', async () => {
    let capturedBody = '';
    const unnormalized = makeRawVector(1024, 3);

    const out = await embedBatch({
      provider: 'gemini',
      kind: 'document',
      texts: ['chunk one'],
      apiKey: 'mock-key',
      dimension: 1024,
      fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
        capturedBody = String(init?.body ?? '');
        return new Response(JSON.stringify({ embeddings: [{ values: unnormalized }] }), {
          status: 200,
        });
      }) as typeof fetch,
    });

    const parsed = JSON.parse(capturedBody) as {
      requests: Array<{ outputDimensionality: number; taskType: string }>;
    };
    assert.equal(parsed.requests[0].outputDimensionality, 1024);
    assert.equal(parsed.requests[0].taskType, 'RETRIEVAL_DOCUMENT');
    assert.ok(Math.abs(norm(out[0]) - 1.0) < 1e-9);
    // Direct helper remains callable
    assert.equal(typeof embedBatchWithGemini, 'function');
  });
});
