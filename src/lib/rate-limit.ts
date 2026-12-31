import { hashRateLimitKey } from './client-ip';

export const MINUTE_MS = 60 * 1000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export const RATE_LIMITS = {
  aiPerIp: { limit: 3, windowMs: DAY_MS },
  aiPerUser: { limit: 5, windowMs: DAY_MS },
  loginPerIp: { limit: 10, windowMs: 15 * MINUTE_MS },
  loginPerEmail: { limit: 5, windowMs: 15 * MINUTE_MS },
  registerPerIp: { limit: 5, windowMs: HOUR_MS },
  submitPerIp: { limit: 10, windowMs: DAY_MS },
  submitPerUser: { limit: 10, windowMs: DAY_MS },
  reportPerIp: { limit: 10, windowMs: DAY_MS },
  deletePerIp: { limit: 5, windowMs: DAY_MS },
} as const;

export interface RateLimitQueryRow {
  generations: number;
  lastResetAt: Date;
}

export interface AtomicRateLimitDb {
  $queryRaw: <T = RateLimitQueryRow[]>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ) => Promise<T>;
  $executeRaw?: (
    strings: TemplateStringsArray,
    ...values: unknown[]
  ) => Promise<number>;
}

export interface RateLimitResult {
  allowed: boolean;
  count?: number;
  retryAfterSeconds?: number;
}

/**
 * Atomically reserves one quota slot in PostgreSQL using the existing `IpRateLimit` table.
 *
 * Executed as a single row-locked upsert with a conditional WHERE guard:
 * ```sql
 * INSERT INTO "IpRateLimit" ("ip", "generations", "lastResetAt")
 * VALUES ($1, 1, $3)
 * ON CONFLICT ("ip") DO UPDATE SET
 *   "generations" = CASE
 *     WHEN "IpRateLimit"."lastResetAt" < $4 THEN 1
 *     ELSE "IpRateLimit"."generations" + 1
 *   END,
 *   "lastResetAt" = CASE
 *     WHEN "IpRateLimit"."lastResetAt" < $4 THEN $3
 *     ELSE "IpRateLimit"."lastResetAt"
 *   END
 * WHERE
 *   "IpRateLimit"."lastResetAt" < $4
 *   OR "IpRateLimit"."generations" < $2
 * RETURNING "generations", "lastResetAt";
 * ```
 * Under concurrency, PostgreSQL serializes conflicting updates on the primary key `"ip"`,
 * so at most `limit` concurrent calls receive a returned row; excess calls return `[]`.
 */
export async function consumeAtomicQuota(
  db: AtomicRateLimitDb,
  key: string,
  limit: number,
  windowMs: number,
  now: Date = new Date()
): Promise<RateLimitResult> {
  const windowStart = new Date(now.getTime() - windowMs);

  const rows = await db.$queryRaw<RateLimitQueryRow[]>`
    INSERT INTO "IpRateLimit" ("ip", "generations", "lastResetAt")
    VALUES (${key}, 1, ${now})
    ON CONFLICT ("ip") DO UPDATE SET
      "generations" = CASE
        WHEN "IpRateLimit"."lastResetAt" < ${windowStart} THEN 1
        ELSE "IpRateLimit"."generations" + 1
      END,
      "lastResetAt" = CASE
        WHEN "IpRateLimit"."lastResetAt" < ${windowStart} THEN ${now}
        ELSE "IpRateLimit"."lastResetAt"
      END
    WHERE
      "IpRateLimit"."lastResetAt" < ${windowStart}
      OR "IpRateLimit"."generations" < ${limit}
    RETURNING "generations", "lastResetAt"
  `;

  if (!rows || rows.length === 0) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil(windowMs / 1000)),
    };
  }

  return {
    allowed: true,
    count: Number(rows[0].generations),
  };
}

/**
 * Releases one previously reserved quota slot (e.g. when Gemini fails and a generic
 * fallback response is served instead of a generated response).
 */
export async function releaseAtomicQuota(
  db: AtomicRateLimitDb,
  key: string
): Promise<void> {
  if (!db.$executeRaw) return;
  try {
    await db.$executeRaw`
      UPDATE "IpRateLimit"
      SET "generations" = GREATEST("generations" - 1, 0)
      WHERE "ip" = ${key}
    `;
  } catch {
    // Best-effort refund; never break the user response.
  }
}

export function rateLimitKeys(
  namespace: string,
  identifier: string,
  hash = false
): string {
  const safeId = hash ? hashRateLimitKey(identifier) : identifier.slice(0, 80);
  return `${namespace}:${safeId}`;
}
