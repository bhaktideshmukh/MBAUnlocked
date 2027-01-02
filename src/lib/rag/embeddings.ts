import {
  DEFAULT_EMBEDDING_PROVIDER,
  DEFAULT_GEMINI_EMBEDDING_MODEL,
  DEFAULT_VOYAGE_EMBEDDING_MODEL,
  SCHEMA_EMBEDDING_DIMENSION,
  type EmbeddingProvider,
} from '../env';

export type { EmbeddingProvider };

export const VOYAGE_COST_PER_1M_TOKENS = 0.12;
export const STANDARD_EMBED_COST_PER_1M_TOKENS = 0.15;
export const BATCH_EMBED_COST_PER_1M_TOKENS = 0.075;

export const MAX_VOYAGE_EMBED_BATCH_SIZE = 1000;
export const MAX_VOYAGE_BATCH_TOKENS = 120_000;
export const MAX_GEMINI_EMBED_BATCH_SIZE = 100;

export interface EmbeddingConfig {
  provider: EmbeddingProvider;
  model: string;
  dimension: number;
}

export function getProviderMaxBatchSize(provider: EmbeddingProvider): number {
  return provider === 'voyage' ? MAX_VOYAGE_EMBED_BATCH_SIZE : MAX_GEMINI_EMBED_BATCH_SIZE;
}

export function getProviderStandardCostPer1M(provider: EmbeddingProvider): number {
  return provider === 'voyage' ? VOYAGE_COST_PER_1M_TOKENS : STANDARD_EMBED_COST_PER_1M_TOKENS;
}

/**
 * Resolves and strictly validates embedding config against the DB vector(1024) column.
 * Defaults to Voyage AI (voyage-4-large, 1024 dims).
 * Fails fast if EMBEDDING_PROVIDER is unsupported or EMBEDDING_DIMENSION !== 1024.
 */
export function resolveEmbeddingConfig(
  source: Record<string, string | undefined> = process.env
): EmbeddingConfig {
  const rawProvider = (source.EMBEDDING_PROVIDER?.trim() || DEFAULT_EMBEDDING_PROVIDER).toLowerCase();
  if (rawProvider !== 'voyage' && rawProvider !== 'gemini') {
    throw new Error(
      `Invalid EMBEDDING_PROVIDER ("${rawProvider}"): must be "voyage" or "gemini".`
    );
  }
  const provider: EmbeddingProvider = rawProvider;

  const defaultModel =
    provider === 'voyage' ? DEFAULT_VOYAGE_EMBEDDING_MODEL : DEFAULT_GEMINI_EMBEDDING_MODEL;
  const model = (source.EMBEDDING_MODEL?.trim() || defaultModel).trim();
  if (!/^[a-zA-Z0-9._-]+$/.test(model)) {
    throw new Error(`Invalid EMBEDDING_MODEL: "${model}"`);
  }

  const rawDim = source.EMBEDDING_DIMENSION?.trim();
  const dimension = rawDim ? Number(rawDim) : SCHEMA_EMBEDDING_DIMENSION;
  if (!Number.isInteger(dimension) || dimension !== SCHEMA_EMBEDDING_DIMENSION) {
    throw new Error(
      `Invalid EMBEDDING_DIMENSION (${rawDim}): must equal ${SCHEMA_EMBEDDING_DIMENSION} to match TranscriptChunk vector(${SCHEMA_EMBEDDING_DIMENSION}). Changing dimension requires a new SQL migration.`
    );
  }

  return { provider, model, dimension };
}

/**
 * L2-normalizes an embedding vector so its Euclidean norm is 1.0.
 * Required for consistent cosine similarity across truncated MRL dimensions
 * and when providers do not guarantee unit-norm outputs.
 */
export function l2Normalize(vector: number[]): number[] {
  if (!Array.isArray(vector) || vector.length === 0) {
    throw new Error('Cannot normalize an empty embedding vector.');
  }

  let sumSq = 0;
  for (let i = 0; i < vector.length; i += 1) {
    const val = vector[i];
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      throw new Error(`Embedding vector contains non-finite value at index ${i}.`);
    }
    sumSq += val * val;
  }

  const norm = Math.sqrt(sumSq);
  if (!Number.isFinite(norm) || norm === 0) {
    throw new Error('Cannot normalize a zero-norm embedding vector.');
  }

  return vector.map((val) => val / norm);
}

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

export function estimateEmbeddingCostUsd(
  tokens: number,
  ratePer1M: number = VOYAGE_COST_PER_1M_TOKENS
): number {
  if (tokens <= 0) return 0;
  return (tokens / 1_000_000) * ratePer1M;
}

export function formatVectorLiteral(
  vector: number[],
  expectedDim: number = SCHEMA_EMBEDDING_DIMENSION
): string {
  if (vector.length !== expectedDim) {
    throw new Error(`Embedding dimension mismatch: expected ${expectedDim}, got ${vector.length}.`);
  }
  for (let i = 0; i < vector.length; i += 1) {
    if (!Number.isFinite(vector[i])) {
      throw new Error(`Embedding vector contains non-finite value at index ${i}.`);
    }
  }
  return `[${vector.join(',')}]`;
}

export class EmbeddingApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly retryAfterSeconds?: number
  ) {
    super(message);
    this.name = 'EmbeddingApiError';
  }
}

function parseRetryAfterMs(headerVal: string | null, fallbackMs: number): number {
  if (!headerVal) return fallbackMs;
  const secs = Number(headerVal);
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.min(60_000, Math.round(secs * 1000));
  }
  return fallbackMs;
}

function assertValidDimension(dimension: number): void {
  if (dimension !== SCHEMA_EMBEDDING_DIMENSION) {
    throw new Error(
      `Invalid EMBEDDING_DIMENSION (${dimension}): must equal ${SCHEMA_EMBEDDING_DIMENSION} to match schema vector(${SCHEMA_EMBEDDING_DIMENSION}).`
    );
  }
}

export interface EmbedVoyageBatchOptions {
  texts: string[];
  apiKey: string;
  model?: string;
  dimension?: number;
  inputType?: 'document' | 'query';
  fetchImpl?: typeof fetch;
  maxRetries?: number;
  backoffMs?: number;
  timeoutMs?: number;
}

/**
 * Calls Voyage AI's /v1/embeddings endpoint with output_dimension=1024 and input_type,
 * sorts returned embeddings by index, verifies exact dimension, and L2-normalizes each vector.
 * Never logs chunk text or API keys.
 */
export async function embedBatchWithVoyage(opts: EmbedVoyageBatchOptions): Promise<number[][]> {
  const model = opts.model || DEFAULT_VOYAGE_EMBEDDING_MODEL;
  const dimension = opts.dimension ?? SCHEMA_EMBEDDING_DIMENSION;
  const inputType = opts.inputType || 'document';
  const fetchFn = opts.fetchImpl ?? fetch;
  const maxRetries = opts.maxRetries ?? 3;
  const baseBackoffMs = opts.backoffMs ?? 1_000;
  const timeoutMs = opts.timeoutMs ?? 30_000;

  if (!opts.apiKey || !opts.apiKey.trim()) {
    throw new EmbeddingApiError('VOYAGE_API_KEY is required to generate Voyage embeddings.');
  }
  assertValidDimension(dimension);
  if (opts.texts.length === 0) return [];
  if (opts.texts.length > MAX_VOYAGE_EMBED_BATCH_SIZE) {
    throw new Error(
      `Batch size ${opts.texts.length} exceeds Voyage AI limit ${MAX_VOYAGE_EMBED_BATCH_SIZE}.`
    );
  }
  const estBatchTokens = opts.texts.reduce((sum, t) => sum + estimateTokens(t), 0);
  if (estBatchTokens > MAX_VOYAGE_BATCH_TOKENS) {
    throw new Error(
      `Batch estimated tokens (${estBatchTokens}) exceeds Voyage AI limit ${MAX_VOYAGE_BATCH_TOKENS}.`
    );
  }

  const url = 'https://api.voyageai.com/v1/embeddings';
  const body = JSON.stringify({
    input: opts.texts,
    model,
    input_type: inputType,
    output_dimension: dimension,
    truncation: true,
  });

  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${opts.apiKey.trim()}`,
        },
        body,
        signal: controller.signal,
      });

      if (res.status === 429) {
        const retryAfterMs = parseRetryAfterMs(
          res.headers.get('Retry-After'),
          baseBackoffMs * Math.pow(2, attempt)
        );
        lastErr = new EmbeddingApiError(
          'Voyage AI embedding rate limit (429)',
          429,
          Math.ceil(retryAfterMs / 1000)
        );
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, retryAfterMs));
          continue;
        }
        throw lastErr;
      }

      if (res.status >= 500) {
        lastErr = new EmbeddingApiError(`Voyage AI server error (${res.status})`, res.status);
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, baseBackoffMs * Math.pow(2, attempt)));
          continue;
        }
        throw lastErr;
      }

      if (!res.ok) {
        throw new EmbeddingApiError(`Voyage AI embedding request failed (${res.status})`, res.status);
      }

      const payload = (await res.json()) as {
        data?: Array<{ index?: number; embedding?: unknown }>;
      };

      if (!Array.isArray(payload.data) || payload.data.length !== opts.texts.length) {
        throw new EmbeddingApiError(
          `Unexpected Voyage embedding response length: expected ${opts.texts.length}, got ${
            Array.isArray(payload.data) ? payload.data.length : 'invalid'
          }`
        );
      }

      const sorted = [...payload.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      return sorted.map((item, idx) => {
        if (!item || !Array.isArray(item.embedding) || item.embedding.length !== dimension) {
          throw new EmbeddingApiError(
            `Embedding vector dimension mismatch at index ${idx}: expected ${dimension}`
          );
        }
        return l2Normalize(item.embedding as number[]);
      });
    } catch (err) {
      if (
        err instanceof EmbeddingApiError &&
        err.status &&
        err.status >= 400 &&
        err.status < 500 &&
        err.status !== 429
      ) {
        throw err;
      }
      lastErr = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, baseBackoffMs * Math.pow(2, attempt)));
        continue;
      }
      throw lastErr;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Voyage AI embedding request failed.');
}

export interface EmbedBatchOptions {
  texts: string[];
  apiKey: string;
  model?: string;
  dimension?: number;
  taskType?: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY';
  fetchImpl?: typeof fetch;
  maxRetries?: number;
  backoffMs?: number;
  timeoutMs?: number;
}

/**
 * Calls Gemini's batchEmbedContents endpoint (retained behind provider abstraction),
 * validates returned vector dimensions, and applies L2 normalization.
 * Never logs chunk text or API keys.
 */
export async function embedBatchWithGemini(opts: EmbedBatchOptions): Promise<number[][]> {
  const model = opts.model || DEFAULT_GEMINI_EMBEDDING_MODEL;
  const dimension = opts.dimension ?? SCHEMA_EMBEDDING_DIMENSION;
  const taskType = opts.taskType || 'RETRIEVAL_DOCUMENT';
  const fetchFn = opts.fetchImpl ?? fetch;
  const maxRetries = opts.maxRetries ?? 3;
  const baseBackoffMs = opts.backoffMs ?? 1_000;
  const timeoutMs = opts.timeoutMs ?? 30_000;

  if (!opts.apiKey || !opts.apiKey.trim()) {
    throw new EmbeddingApiError('GEMINI_API_KEY is required to generate Gemini embeddings.');
  }
  assertValidDimension(dimension);
  if (opts.texts.length === 0) return [];
  if (opts.texts.length > MAX_GEMINI_EMBED_BATCH_SIZE) {
    throw new Error(`Batch size ${opts.texts.length} exceeds Gemini limit ${MAX_GEMINI_EMBED_BATCH_SIZE}.`);
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:batchEmbedContents?key=${encodeURIComponent(opts.apiKey.trim())}`;

  const body = JSON.stringify({
    requests: opts.texts.map((text) => ({
      model: `models/${model}`,
      content: { parts: [{ text }] },
      taskType,
      outputDimensionality: dimension,
    })),
  });

  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: controller.signal,
      });

      if (res.status === 429) {
        const retryAfterMs = parseRetryAfterMs(
          res.headers.get('Retry-After'),
          baseBackoffMs * Math.pow(2, attempt)
        );
        lastErr = new EmbeddingApiError(
          'Gemini embedding rate limit (429)',
          429,
          Math.ceil(retryAfterMs / 1000)
        );
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, retryAfterMs));
          continue;
        }
        throw lastErr;
      }

      if (res.status >= 500) {
        lastErr = new EmbeddingApiError(`Gemini embedding server error (${res.status})`, res.status);
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, baseBackoffMs * Math.pow(2, attempt)));
          continue;
        }
        throw lastErr;
      }

      if (!res.ok) {
        throw new EmbeddingApiError(`Gemini embedding request failed (${res.status})`, res.status);
      }

      const payload = (await res.json()) as {
        embeddings?: Array<{ values?: unknown }>;
      };

      if (!Array.isArray(payload.embeddings) || payload.embeddings.length !== opts.texts.length) {
        throw new EmbeddingApiError(
          `Unexpected embedding response length: expected ${opts.texts.length}, got ${
            Array.isArray(payload.embeddings) ? payload.embeddings.length : 'invalid'
          }`
        );
      }

      return payload.embeddings.map((item, idx) => {
        if (!item || !Array.isArray(item.values) || item.values.length !== dimension) {
          throw new EmbeddingApiError(
            `Embedding vector dimension mismatch at index ${idx}: expected ${dimension}`
          );
        }
        return l2Normalize(item.values as number[]);
      });
    } catch (err) {
      if (
        err instanceof EmbeddingApiError &&
        err.status &&
        err.status >= 400 &&
        err.status < 500 &&
        err.status !== 429
      ) {
        throw err;
      }
      lastErr = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, baseBackoffMs * Math.pow(2, attempt)));
        continue;
      }
      throw lastErr;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Gemini embedding request failed.');
}

export interface UnifiedEmbedBatchOptions {
  provider: EmbeddingProvider;
  texts: string[];
  apiKey: string;
  model?: string;
  dimension?: number;
  kind?: 'document' | 'query';
  fetchImpl?: typeof fetch;
  maxRetries?: number;
  backoffMs?: number;
  timeoutMs?: number;
}

/**
 * Provider-agnostic batch embedding entry point.
 */
export async function embedBatch(opts: UnifiedEmbedBatchOptions): Promise<number[][]> {
  const kind = opts.kind || 'document';
  if (opts.provider === 'voyage') {
    return embedBatchWithVoyage({
      texts: opts.texts,
      apiKey: opts.apiKey,
      model: opts.model,
      dimension: opts.dimension,
      inputType: kind,
      fetchImpl: opts.fetchImpl,
      maxRetries: opts.maxRetries,
      backoffMs: opts.backoffMs,
      timeoutMs: opts.timeoutMs,
    });
  }
  return embedBatchWithGemini({
    texts: opts.texts,
    apiKey: opts.apiKey,
    model: opts.model,
    dimension: opts.dimension,
    taskType: kind === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT',
    fetchImpl: opts.fetchImpl,
    maxRetries: opts.maxRetries,
    backoffMs: opts.backoffMs,
    timeoutMs: opts.timeoutMs,
  });
}
