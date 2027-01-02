import { createHash } from 'crypto';
import { withTimeout } from '../errors';
import {
  embedBatch,
  EmbeddingApiError,
  estimateEmbeddingCostUsd,
  estimateTokens,
  formatVectorLiteral,
  getProviderStandardCostPer1M,
  type EmbeddingProvider,
} from './embeddings';
import {
  DEFAULT_EMBEDDING_PROVIDER,
  DEFAULT_GEMINI_EMBEDDING_MODEL,
  DEFAULT_VOYAGE_EMBEDDING_MODEL,
  SCHEMA_EMBEDDING_DIMENSION,
} from '../env';

export const DEFAULT_TOP_K = 8;
export const DEFAULT_MAX_PER_TRANSCRIPT = 2;
export const VECTOR_POOL_SIZE = 24;
export const FTS_POOL_SIZE = 24;
export const RRF_K = 60;
export const MAX_RECENCY_BOOST = 0.1;
export const RECENCY_DECAY_YEARS = 4;
export const MAX_RETRIEVAL_QUERY_CHARS = 600;
export const MAX_CONTEXT_TOKENS = 3_600;
export const MAX_CONTEXT_CHARS = MAX_CONTEXT_TOKENS * 4;
export const MAX_SNIPPET_CHARS = 200;
export const EMBED_QUERY_TIMEOUT_MS = 3_000;
export const RETRIEVAL_DB_TIMEOUT_MS = 5_000;
export const VOYAGE_COOLDOWN_MS = 25_000;
export const QUERY_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export type RetrievalMode = 'hybrid' | 'vector' | 'fts' | 'sampled' | 'none';

export interface RetrievalSource {
  id: string; // 'S1'..'S8'
  transcriptId: string;
  collegeId: string;
  collegeName: string;
  year: number | null;
  snippet: string; // <= 200 chars
}

export interface VectorCandidateRow {
  chunkId: string;
  transcriptId: string;
  collegeId: string;
  position: number;
  topicTags: string[];
  chunkText: string;
  interviewYear: number | null;
  vectorScore: number;
}

export interface FtsCandidateRow {
  chunkId: string;
  transcriptId: string;
  collegeId: string;
  position: number;
  topicTags: string[];
  chunkText: string;
  interviewYear: number | null;
  ftsScore: number;
}

export interface RetrievedChunk {
  marker: string; // 'S1'..'SK'
  chunkId: string;
  transcriptId: string;
  collegeId: string;
  position: number;
  topicTags: string[];
  interviewYear: number | null;
  chunkText: string;
  vectorScore: number | null;
  ftsScore: number | null;
  rrfScore: number;
  finalScore: number;
}

export interface QueryProfileInput {
  collegeId: string;
  category?: string;
  gradField?: string;
  stream?: string;
  workEx?: string;
  companyName?: string;
  sop?: string;
  cvText?: string;
}

export interface RetrievalDbClient {
  $queryRaw: <T = unknown>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ) => Promise<T>;
  $executeRaw: (
    strings: TemplateStringsArray,
    ...values: unknown[]
  ) => Promise<number>;
}

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'at', 'by', 'for', 'with',
  'about', 'against', 'between', 'into', 'through', 'during', 'before', 'after', 'above', 'below',
  'to', 'from', 'up', 'down', 'in', 'out', 'on', 'off', 'over', 'under', 'again', 'further',
  'once', 'here', 'there', 'where', 'why', 'how', 'all', 'any', 'both', 'each', 'few', 'more',
  'most', 'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than', 'too',
  'very', 'can', 'will', 'just', 'should', 'now', 'is', 'am', 'are', 'was', 'were', 'be', 'been',
  'being', 'have', 'has', 'had', 'do', 'does', 'did', 'my', 'me', 'i', 'we', 'our', 'you', 'your',
  'their', 'they', 'them', 'this', 'that', 'these', 'those', 'of', 'as', 'it', 'its', 'also',
  'worked', 'working', 'experience', 'years', 'year', 'months', 'month', 'want', 'join', 'mba',
  'pgdm', 'pgp', 'interview', 'college', 'school', 'university', 'degree', 'not', 'shared',
]);

let voyageCooldownUntilMs = 0;

export function resetVoyageCooldown(): void {
  voyageCooldownUntilMs = 0;
}

export function getVoyageCooldownUntilMs(): number {
  return voyageCooldownUntilMs;
}

export function bucketWorkEx(workEx?: string): string {
  const raw = (workEx || '').trim().toLowerCase();
  if (!raw || raw === 'na' || raw === 'not shared') return '';
  if (raw.includes('fresh') || raw === '0') return 'fresher';
  const match = raw.match(/\d+/);
  if (!match) return '';
  const months = Number(match[0]);
  if (!Number.isFinite(months) || months <= 0) return 'fresher';
  if (months <= 12) return '0-12m';
  if (months <= 36) return '12-36m';
  return '36m+';
}

function extractCompactKeywords(text: string, maxChars: number): string {
  if (!text || !text.trim() || maxChars <= 0) return '';
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 3 && !STOPWORDS.has(tok) && !/^\d+$/.test(tok));

  const seen = new Set<string>();
  const unique: string[] = [];
  let len = 0;
  for (const tok of tokens) {
    if (seen.has(tok)) continue;
    const addLen = tok.length + (unique.length > 0 ? 1 : 0);
    if (len + addLen > maxChars) break;
    seen.add(tok);
    unique.push(tok);
    len += addLen;
  }
  return unique.join(' ');
}

/**
 * Builds a compact, normalized retrieval query from structured profile facets plus
 * stopword-stripped keywords from SOP/CV. Capped at 600 chars (~150 tokens) to keep
 * Voyage TPM usage small and maximize query-embedding cache reuse.
 */
export function buildRetrievalQuery(collegeName: string, input: QueryProfileInput): string {
  const parts: string[] = [];
  const cleanField = (val?: string) => {
    const trimmed = (val || '').trim().toLowerCase();
    if (!trimmed || trimmed === 'na' || trimmed === 'not shared' || trimmed === 'prefer not to say') {
      return '';
    }
    return trimmed.replace(/\s+/g, ' ');
  };

  parts.push(cleanField(collegeName) || cleanField(input.collegeId));
  const grad = cleanField(input.gradField);
  if (grad) parts.push(grad);
  const stream = cleanField(input.stream);
  if (stream && stream !== grad) parts.push(stream);
  const wx = bucketWorkEx(input.workEx);
  if (wx) parts.push(`workex ${wx}`);
  const company = cleanField(input.companyName);
  if (company) parts.push(company.slice(0, 60));

  const base = parts.filter(Boolean).join(' ').slice(0, MAX_RETRIEVAL_QUERY_CHARS);
  const remaining = MAX_RETRIEVAL_QUERY_CHARS - base.length - 1;
  const extraKw = extractCompactKeywords(
    [input.sop || '', input.cvText || ''].join(' '),
    Math.min(400, Math.max(0, remaining))
  );

  const combined = extraKw ? `${base} ${extraKw}` : base;
  return combined.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, MAX_RETRIEVAL_QUERY_CHARS);
}

/**
 * SHA-256 cache key scoped to provider, model, embedding dimension, and normalized query.
 * Stores NO raw query or profile text in QueryEmbeddingCache.
 */
export function computeQueryCacheKey(
  provider: EmbeddingProvider,
  model: string,
  dimension: number,
  normalizedQuery: string
): string {
  const payload = `${provider}|${model}|${dimension}|${normalizedQuery}`;
  return createHash('sha256').update(payload).digest('hex');
}

/**
 * Produces a safe OR-joined Postgres to_tsquery('english', ...) expression from
 * normalized query text so multi-facet profiles do not return zero hits due to strict AND.
 */
export function buildFtsQueryTerms(query: string, maxTerms = 16): string {
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !STOPWORDS.has(tok) && !/^\d{1,3}$/.test(tok));

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const tok of tokens) {
    if (seen.has(tok)) continue;
    seen.add(tok);
    unique.push(tok);
    if (unique.length >= maxTerms) break;
  }

  return unique.join(' | ');
}

/**
 * Mild recency boost (max +10% for current season, decaying linearly to 0% over 4 years).
 * Breaks near-ties toward recent panels without letting irrelevant recent chunks override relevance.
 */
export function computeRecencyBoost(interviewYear: number | null, currentYear: number): number {
  if (!interviewYear || !Number.isFinite(interviewYear)) return 0;
  const ageYears = Math.max(0, currentYear - interviewYear);
  const factor = Math.max(0, 1 - ageYears / RECENCY_DECAY_YEARS);
  return MAX_RECENCY_BOOST * factor;
}

export interface FuseOptions {
  topK?: number;
  maxPerTranscript?: number;
  currentYear?: number;
  rrfK?: number;
  vectorWeight?: number;
  ftsWeight?: number;
}

/**
 * Combines vector and FTS candidate pools using Reciprocal Rank Fusion (k=60),
 * applies the mild recency boost, enforces per-transcript diversity cap (max 2),
 * limits to topK (default 8), and assigns sequential citation markers [S1..SK].
 */
export function fuseAndRankCandidates(
  vectorRows: VectorCandidateRow[],
  ftsRows: FtsCandidateRow[],
  opts?: FuseOptions
): RetrievedChunk[] {
  const topK = Math.max(1, opts?.topK ?? DEFAULT_TOP_K);
  const maxPerTranscript = Math.max(1, opts?.maxPerTranscript ?? DEFAULT_MAX_PER_TRANSCRIPT);
  const currentYear = opts?.currentYear ?? new Date().getUTCFullYear();
  const rrfK = opts?.rrfK ?? RRF_K;
  const wV = opts?.vectorWeight ?? 1.0;
  const wF = opts?.ftsWeight ?? 1.0;

  interface Merged {
    chunkId: string;
    transcriptId: string;
    collegeId: string;
    position: number;
    topicTags: string[];
    chunkText: string;
    interviewYear: number | null;
    vectorScore: number | null;
    ftsScore: number | null;
    rrfScore: number;
    finalScore: number;
  }

  const mergedMap = new Map<string, Merged>();

  vectorRows.forEach((row, idx) => {
    const rank = idx + 1;
    const contrib = wV / (rrfK + rank);
    const existing = mergedMap.get(row.chunkId);
    if (existing) {
      existing.vectorScore = row.vectorScore;
      existing.rrfScore += contrib;
    } else {
      mergedMap.set(row.chunkId, {
        chunkId: row.chunkId,
        transcriptId: row.transcriptId,
        collegeId: row.collegeId,
        position: row.position,
        topicTags: Array.isArray(row.topicTags) ? row.topicTags : [],
        chunkText: row.chunkText,
        interviewYear: row.interviewYear ?? null,
        vectorScore: row.vectorScore,
        ftsScore: null,
        rrfScore: contrib,
        finalScore: 0,
      });
    }
  });

  ftsRows.forEach((row, idx) => {
    const rank = idx + 1;
    const contrib = wF / (rrfK + rank);
    const existing = mergedMap.get(row.chunkId);
    if (existing) {
      existing.ftsScore = row.ftsScore;
      existing.rrfScore += contrib;
    } else {
      mergedMap.set(row.chunkId, {
        chunkId: row.chunkId,
        transcriptId: row.transcriptId,
        collegeId: row.collegeId,
        position: row.position,
        topicTags: Array.isArray(row.topicTags) ? row.topicTags : [],
        chunkText: row.chunkText,
        interviewYear: row.interviewYear ?? null,
        vectorScore: null,
        ftsScore: row.ftsScore,
        rrfScore: contrib,
        finalScore: 0,
      });
    }
  });

  const ranked = Array.from(mergedMap.values()).map((item) => {
    const boost = computeRecencyBoost(item.interviewYear, currentYear);
    return { ...item, finalScore: item.rrfScore * (1 + boost) };
  });

  ranked.sort((a, b) => {
    if (b.finalScore !== a.finalScore) return b.finalScore - a.finalScore;
    if ((b.interviewYear ?? 0) !== (a.interviewYear ?? 0)) {
      return (b.interviewYear ?? 0) - (a.interviewYear ?? 0);
    }
    return a.chunkId.localeCompare(b.chunkId);
  });

  const perTranscript = new Map<string, number>();
  const selected: RetrievedChunk[] = [];
  for (const item of ranked) {
    const used = perTranscript.get(item.transcriptId) ?? 0;
    if (used >= maxPerTranscript) continue;
    perTranscript.set(item.transcriptId, used + 1);
    selected.push({
      marker: `S${selected.length + 1}`,
      ...item,
    });
    if (selected.length >= topK) break;
  }

  return selected;
}

/**
 * Enforces the total context token budget (default 3,600 est. tokens / 14,400 chars)
 * across selected chunks. Trims the tail chunk cleanly at a word boundary if needed.
 */
export function applyContextTokenBudget(
  chunks: RetrievedChunk[],
  maxTokens: number = MAX_CONTEXT_TOKENS
): RetrievedChunk[] {
  const maxChars = Math.max(0, maxTokens * 4);
  const kept: RetrievedChunk[] = [];
  let usedChars = 0;

  for (const chunk of chunks) {
    if (usedChars >= maxChars) break;
    const remaining = maxChars - usedChars;
    if (chunk.chunkText.length <= remaining) {
      kept.push({ ...chunk, marker: `S${kept.length + 1}` });
      usedChars += chunk.chunkText.length;
    } else if (remaining >= 40) {
      const slice = chunk.chunkText.slice(0, remaining);
      const lastSpace = slice.lastIndexOf(' ');
      const trimmed = (lastSpace > 40 ? slice.slice(0, lastSpace) : slice).trim();
      if (trimmed.length >= 40) {
        kept.push({ ...chunk, chunkText: trimmed, marker: `S${kept.length + 1}` });
      }
      break;
    } else {
      break;
    }
  }

  return kept;
}

/**
 * Builds a clean <=200 char display snippet (no raw markdown "**" markers).
 */
export function buildSourceSnippet(chunkText: string, maxLen: number = MAX_SNIPPET_CHARS): string {
  const cleaned = chunkText
    .replace(/\*\*|__/g, '')
    .replace(/#+\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  const hard = cleaned.slice(0, Math.max(1, maxLen - 1));
  const lastSpace = hard.lastIndexOf(' ');
  const cut = lastSpace > Math.floor(maxLen * 0.6) ? hard.slice(0, lastSpace) : hard;
  return `${cut.trimEnd()}…`;
}

export function toRetrievalSources(
  chunks: RetrievedChunk[],
  resolveCollegeName: (collegeId: string) => string
): RetrievalSource[] {
  return chunks.map((chunk) => ({
    id: chunk.marker,
    transcriptId: chunk.transcriptId,
    collegeId: chunk.collegeId,
    collegeName: resolveCollegeName(chunk.collegeId),
    year: chunk.interviewYear,
    snippet: buildSourceSnippet(chunk.chunkText, MAX_SNIPPET_CHARS),
  }));
}

export function parseVectorLiteral(raw: unknown, expectedDim: number = SCHEMA_EMBEDDING_DIMENSION): number[] | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return null;
  const body = trimmed.slice(1, -1).trim();
  if (!body) return null;
  const parts = body.split(',');
  if (parts.length !== expectedDim) return null;
  const nums: number[] = new Array(expectedDim);
  for (let i = 0; i < expectedDim; i += 1) {
    const n = Number(parts[i]);
    if (!Number.isFinite(n)) return null;
    nums[i] = n;
  }
  return nums;
}

export interface RetrieveChunksOptions {
  db: RetrievalDbClient;
  collegeId: string;
  collegeName: string;
  input: QueryProfileInput;
  provider?: EmbeddingProvider;
  embeddingModel?: string;
  embeddingDimension?: number;
  embeddingApiKey?: string | undefined;
  topK?: number;
  maxPerTranscript?: number;
  maxContextTokens?: number;
  vectorPoolSize?: number;
  ftsPoolSize?: number;
  fetchImpl?: typeof fetch;
  now?: Date;
}

export interface RetrievalResult {
  retrievalMode: Exclude<RetrievalMode, 'sampled'>;
  chunks: RetrievedChunk[];
  sources: RetrievalSource[];
  embedCacheHit: boolean;
  vectorHits: number;
  ftsHits: number;
  vectorFallbackReason?: 'missing_api_key' | 'cooldown' | 'rate_limited' | 'timeout' | 'provider_error' | 'cache_only';
  embeddingModel: string;
  queryTokensEst: number;
  estEmbedCostUsd: number;
  retrievalLatencyMs: number;
}

/**
 * Runs hybrid retrieval (Voyage vector HNSW + Postgres GIN FTS + RRF + mild recency boost
 * + per-transcript diversity cap) with a 7-day hash+vector cache and instant graceful fallbacks.
 * Never throws into caller requests.
 */
export async function retrieveChunksForProfile(
  opts: RetrieveChunksOptions
): Promise<RetrievalResult> {
  const startedAt = Date.now();
  const now = opts.now ?? new Date();
  const provider: EmbeddingProvider = opts.provider ?? DEFAULT_EMBEDDING_PROVIDER;
  const model =
    opts.embeddingModel?.trim() ||
    (provider === 'voyage' ? DEFAULT_VOYAGE_EMBEDDING_MODEL : DEFAULT_GEMINI_EMBEDDING_MODEL);
  const dimension = opts.embeddingDimension ?? SCHEMA_EMBEDDING_DIMENSION;
  const topK = opts.topK ?? DEFAULT_TOP_K;
  const maxPerTranscript = opts.maxPerTranscript ?? DEFAULT_MAX_PER_TRANSCRIPT;
  const maxContextTokens = opts.maxContextTokens ?? MAX_CONTEXT_TOKENS;
  const vectorPoolSize = opts.vectorPoolSize ?? VECTOR_POOL_SIZE;
  const ftsPoolSize = opts.ftsPoolSize ?? FTS_POOL_SIZE;

  const normalizedQuery = buildRetrievalQuery(opts.collegeName, opts.input);
  const queryTokensEst = estimateTokens(normalizedQuery);
  const queryHash = computeQueryCacheKey(provider, model, dimension, normalizedQuery);
  const ftsTerms = buildFtsQueryTerms(normalizedQuery);

  let queryVector: number[] | null = null;
  let embedCacheHit = false;
  let vectorFallbackReason: RetrievalResult['vectorFallbackReason'];
  let estEmbedCostUsd = 0;

  // 1. Check QueryEmbeddingCache first (only unexpired rows for matching model)
  try {
    const cachedRows = await withTimeout(
      opts.db.$queryRaw<Array<{ embedding: string; embeddingModel: string }>>`
        SELECT "embedding"::text AS "embedding", "embeddingModel"
        FROM "QueryEmbeddingCache"
        WHERE "queryHash" = ${queryHash}
          AND "embeddingModel" = ${model}
          AND "expiresAt" > ${now}
        LIMIT 1
      `,
      RETRIEVAL_DB_TIMEOUT_MS,
      'Query embedding cache lookup'
    );
    if (Array.isArray(cachedRows) && cachedRows.length > 0) {
      const parsed = parseVectorLiteral(cachedRows[0].embedding, dimension);
      if (parsed) {
        queryVector = parsed;
        embedCacheHit = true;
      }
    }
  } catch {
    // Cache lookup failure (e.g., pre-migration table absent) degrades cleanly
  }

  // 2. If cache miss, embed query online with maxRetries=0 and short timeout
  if (!queryVector && normalizedQuery) {
    if (!opts.embeddingApiKey || !opts.embeddingApiKey.trim()) {
      vectorFallbackReason = 'missing_api_key';
    } else if (provider === 'voyage' && now.getTime() < voyageCooldownUntilMs) {
      vectorFallbackReason = 'cooldown';
    } else {
      try {
        const vectors = await embedBatch({
          provider,
          texts: [normalizedQuery],
          apiKey: opts.embeddingApiKey,
          model,
          dimension,
          kind: 'query',
          fetchImpl: opts.fetchImpl,
          maxRetries: 0,
          timeoutMs: EMBED_QUERY_TIMEOUT_MS,
        });
        if (vectors.length === 1) {
          queryVector = vectors[0];
          estEmbedCostUsd = estimateEmbeddingCostUsd(
            queryTokensEst,
            getProviderStandardCostPer1M(provider)
          );
          // Best-effort upsert (overwrites expired rows) — hash + vector ONLY, zero raw query text
          const vecLiteral = formatVectorLiteral(queryVector, dimension);
          const expiresAt = new Date(now.getTime() + QUERY_CACHE_TTL_MS);
          void withTimeout(
            opts.db.$executeRaw`
              INSERT INTO "QueryEmbeddingCache" ("queryHash", "embedding", "embeddingModel", "createdAt", "expiresAt")
              VALUES (${queryHash}, ${vecLiteral}::vector, ${model}, ${now}, ${expiresAt})
              ON CONFLICT ("queryHash") DO UPDATE
              SET "embedding" = EXCLUDED."embedding",
                  "embeddingModel" = EXCLUDED."embeddingModel",
                  "createdAt" = EXCLUDED."createdAt",
                  "expiresAt" = EXCLUDED."expiresAt"
            `,
            RETRIEVAL_DB_TIMEOUT_MS,
            'Query embedding cache write'
          ).catch(() => {});
        }
      } catch (err) {
        if (err instanceof EmbeddingApiError && err.status === 429) {
          if (provider === 'voyage') {
            voyageCooldownUntilMs = now.getTime() + VOYAGE_COOLDOWN_MS;
          }
          vectorFallbackReason = 'rate_limited';
        } else if (err instanceof Error && err.name === 'AbortError') {
          vectorFallbackReason = 'timeout';
        } else {
          vectorFallbackReason = 'provider_error';
        }
      }
    }
  }

  // 3. Execute vector HNSW & FTS GIN branches in parallel (strictly collegeId + APPROVED only)
  const vectorPromise: Promise<VectorCandidateRow[]> = queryVector
    ? (() => {
        const vecLiteral = formatVectorLiteral(queryVector, dimension);
        return withTimeout(
          opts.db.$queryRaw<VectorCandidateRow[]>`
            SELECT
              c."id" AS "chunkId",
              c."transcriptId",
              c."collegeId",
              c."position",
              c."topicTags",
              c."chunkText",
              COALESCE(t."interviewYear", EXTRACT(YEAR FROM t."date")::int) AS "interviewYear",
              (1 - (c."embedding" <=> ${vecLiteral}::vector))::float8 AS "vectorScore"
            FROM "TranscriptChunk" c
            JOIN "Transcript" t ON t."id" = c."transcriptId"
            WHERE c."collegeId" = ${opts.collegeId}
              AND t."moderationStatus" = 'APPROVED'::"ModerationStatus"
              AND c."embedding" IS NOT NULL
            ORDER BY c."embedding" <=> ${vecLiteral}::vector ASC
            LIMIT ${vectorPoolSize}
          `,
          RETRIEVAL_DB_TIMEOUT_MS,
          'RAG vector retrieval'
        );
      })()
    : Promise.resolve([]);

  const ftsPromise: Promise<FtsCandidateRow[]> = ftsTerms
    ? withTimeout(
        opts.db.$queryRaw<FtsCandidateRow[]>`
          SELECT
            c."id" AS "chunkId",
            c."transcriptId",
            c."collegeId",
            c."position",
            c."topicTags",
            c."chunkText",
            COALESCE(t."interviewYear", EXTRACT(YEAR FROM t."date")::int) AS "interviewYear",
            ts_rank_cd(to_tsvector('english', c."chunkText"), to_tsquery('english', ${ftsTerms}))::float8 AS "ftsScore"
          FROM "TranscriptChunk" c
          JOIN "Transcript" t ON t."id" = c."transcriptId"
          WHERE c."collegeId" = ${opts.collegeId}
            AND t."moderationStatus" = 'APPROVED'::"ModerationStatus"
            AND to_tsvector('english', c."chunkText") @@ to_tsquery('english', ${ftsTerms})
          ORDER BY "ftsScore" DESC
          LIMIT ${ftsPoolSize}
        `,
        RETRIEVAL_DB_TIMEOUT_MS,
        'RAG FTS retrieval'
      )
    : Promise.resolve([]);

  const [vectorSettled, ftsSettled] = await Promise.allSettled([vectorPromise, ftsPromise]);
  const vectorRows = vectorSettled.status === 'fulfilled' && Array.isArray(vectorSettled.value)
    ? vectorSettled.value
    : [];
  const ftsRows = ftsSettled.status === 'fulfilled' && Array.isArray(ftsSettled.value)
    ? ftsSettled.value
    : [];

  if (vectorRows.length === 0 && ftsRows.length === 0) {
    return {
      retrievalMode: 'none',
      chunks: [],
      sources: [],
      embedCacheHit,
      vectorHits: 0,
      ftsHits: 0,
      vectorFallbackReason,
      embeddingModel: model,
      queryTokensEst,
      estEmbedCostUsd,
      retrievalLatencyMs: Date.now() - startedAt,
    };
  }

  let retrievalMode: Exclude<RetrievalMode, 'sampled' | 'none'>;
  if (vectorRows.length > 0 && ftsRows.length > 0) {
    retrievalMode = 'hybrid';
  } else if (vectorRows.length > 0) {
    retrievalMode = 'vector';
  } else {
    retrievalMode = 'fts';
  }

  const fused = fuseAndRankCandidates(vectorRows, ftsRows, {
    topK,
    maxPerTranscript,
    currentYear: now.getUTCFullYear(),
    vectorWeight: vectorRows.length > 0 ? 1.0 : 0,
    ftsWeight: ftsRows.length > 0 ? 1.0 : 0,
  });
  const budgeted = applyContextTokenBudget(fused, maxContextTokens);
  const sources = toRetrievalSources(budgeted, () => opts.collegeName);

  return {
    retrievalMode,
    chunks: budgeted,
    sources,
    embedCacheHit,
    vectorHits: vectorRows.length,
    ftsHits: ftsRows.length,
    vectorFallbackReason,
    embeddingModel: model,
    queryTokensEst,
    estEmbedCostUsd,
    retrievalLatencyMs: Date.now() - startedAt,
  };
}
