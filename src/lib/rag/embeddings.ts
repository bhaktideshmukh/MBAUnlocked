import {
  DEFAULT_EMBEDDING_MODEL,
  SCHEMA_EMBEDDING_DIMENSION,
} from '../env';

export const STANDARD_EMBED_COST_PER_1M_TOKENS = 0.15;
export const BATCH_EMBED_COST_PER_1M_TOKENS = 0.075;
export const MAX_GEMINI_EMBED_BATCH_SIZE = 100;

export interface EmbeddingConfig {
  model: string;
  dimension: number;
}

/**
 * Resolves and strictly validates embedding config against the DB vector(768) column.
 * Fails fast if EMBEDDING_DIMENSION is set to anything other than 768.
 */
export function resolveEmbeddingConfig(
  source: Record<string, string | undefined> = process.env
): EmbeddingConfig {
  const model = (source.EMBEDDING_MODEL?.trim() || DEFAULT_EMBEDDING_MODEL).trim();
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

  return { model, dimension };
}

/**
 * L2-normalizes an embedding vector so its Euclidean norm is 1.0.
 * Required for gemini-embedding-001 when outputDimensionality < 3072 (e.g. 768),
 * because truncated MRL vectors are NOT auto-normalized by the API.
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
  ratePer1M: number = STANDARD_EMBED_COST_PER_1M_TOKENS
): number {
  if (tokens <= 0) return 0;
  return (tokens / 1_000_000) * ratePer1M;
}

export function formatVectorLiteral(vector: number[], expectedDim: number = SCHEMA_EMBEDDING_DIMENSION): string {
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

/**
 * Calls Gemini's batchEmbedContents endpoint with outputDimensionality=768,
 * validates returned vector dimensions, and applies L2 normalization.
 * Never logs chunk text or API keys.
 */
export async function embedBatchWithGemini(opts: EmbedBatchOptions): Promise<number[][]> {
  const model = opts.model || DEFAULT_EMBEDDING_MODEL;
  const dimension = opts.dimension ?? SCHEMA_EMBEDDING_DIMENSION;
  const taskType = opts.taskType || 'RETRIEVAL_DOCUMENT';
  const fetchFn = opts.fetchImpl ?? fetch;
  const maxRetries = opts.maxRetries ?? 3;
  const baseBackoffMs = opts.backoffMs ?? 1_000;
  const timeoutMs = opts.timeoutMs ?? 30_000;

  if (!opts.apiKey || !opts.apiKey.trim()) {
    throw new EmbeddingApiError('GEMINI_API_KEY is required to generate embeddings.');
  }
  if (dimension !== SCHEMA_EMBEDDING_DIMENSION) {
    throw new Error(
      `Invalid EMBEDDING_DIMENSION (${dimension}): must equal ${SCHEMA_EMBEDDING_DIMENSION} to match schema vector(${SCHEMA_EMBEDDING_DIMENSION}).`
    );
  }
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
        const retryAfterMs = parseRetryAfterMs(res.headers.get('Retry-After'), baseBackoffMs * Math.pow(2, attempt));
        lastErr = new EmbeddingApiError('Gemini embedding rate limit (429)', 429, Math.ceil(retryAfterMs / 1000));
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
      if (err instanceof EmbeddingApiError && err.status && err.status >= 400 && err.status < 500 && err.status !== 429) {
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

  throw lastErr instanceof Error ? lastErr : new Error('Embedding request failed.');
}
