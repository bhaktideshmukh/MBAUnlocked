import { HOUR_MS, DAY_MS } from './rate-limit';

export const RATE_LIMIT_TTL_MS = 48 * HOUR_MS; // 48 hours
export const AI_CACHE_TTL_MS = 14 * DAY_MS; // 14 days
export const QUERY_EMBEDDING_CACHE_TTL_MS = 7 * DAY_MS; // 7 days
export const PURGE_BATCH_LIMIT = 500;
export const PURGE_THROTTLE_MS = HOUR_MS; // at most once per hour per instance

export interface PurgeDbClient {
  $executeRaw: (
    strings: TemplateStringsArray,
    ...values: unknown[]
  ) => Promise<number>;
}

export interface PurgeResult {
  ran: boolean;
  deletedRateLimits: number;
  deletedAiCache: number;
  deletedQueryCache: number;
  failed?: boolean;
}

let lastPurgeAtMs = 0;

/**
 * Resets the in-process throttle (used in unit tests).
 */
export function resetPurgeThrottle(): void {
  lastPurgeAtMs = 0;
}

/**
 * Best-effort batched purge of expired rate-limit rows (> 48h old),
 * AI cache rows (> 14d old), and expired query-embedding cache rows (expiresAt < now).
 * Uses SQL subselect with LIMIT so a large backlog cannot stall requests.
 * Logs ONLY deleted counts (no user content/IPs/hashes). Never throws into user requests.
 */
export async function maybePurgeExpiredRows(
  db: PurgeDbClient,
  now: Date = new Date(),
  options?: { force?: boolean; batchLimit?: number }
): Promise<PurgeResult> {
  const nowMs = now.getTime();
  if (!options?.force && lastPurgeAtMs > 0 && nowMs - lastPurgeAtMs < PURGE_THROTTLE_MS) {
    return { ran: false, deletedRateLimits: 0, deletedAiCache: 0, deletedQueryCache: 0 };
  }

  lastPurgeAtMs = nowMs;
  const batchLimit = options?.batchLimit ?? PURGE_BATCH_LIMIT;
  const rateLimitCutoff = new Date(nowMs - RATE_LIMIT_TTL_MS);
  const aiCacheCutoff = new Date(nowMs - AI_CACHE_TTL_MS);

  try {
    const deletedRateLimits = await db.$executeRaw`
      DELETE FROM "IpRateLimit"
      WHERE "ip" IN (
        SELECT "ip" FROM "IpRateLimit"
        WHERE "lastResetAt" < ${rateLimitCutoff}
        LIMIT ${batchLimit}
      )
    `;

    const deletedAiCache = await db.$executeRaw`
      DELETE FROM "AiPredictionCache"
      WHERE "id" IN (
        SELECT "id" FROM "AiPredictionCache"
        WHERE "createdAt" < ${aiCacheCutoff}
        LIMIT ${batchLimit}
      )
    `;

    // Isolated so pre-migration environments (with RAG_ENABLED=false) never abort other purges
    let deletedQueryCache = 0;
    try {
      deletedQueryCache = await db.$executeRaw`
        DELETE FROM "QueryEmbeddingCache"
        WHERE "queryHash" IN (
          SELECT "queryHash" FROM "QueryEmbeddingCache"
          WHERE "expiresAt" < ${now}
          LIMIT ${batchLimit}
        )
      `;
    } catch {
      deletedQueryCache = 0;
    }

    console.log(
      JSON.stringify({
        ts: now.toISOString(),
        level: 'info',
        event: 'ttl_purge_completed',
        deletedRateLimits,
        deletedAiCache,
        deletedQueryCache,
      })
    );

    return { ran: true, deletedRateLimits, deletedAiCache, deletedQueryCache };
  } catch {
    console.warn(
      JSON.stringify({
        ts: now.toISOString(),
        level: 'warn',
        event: 'ttl_purge_failed',
      })
    );
    return { ran: true, deletedRateLimits: 0, deletedAiCache: 0, deletedQueryCache: 0, failed: true };
  }
}
