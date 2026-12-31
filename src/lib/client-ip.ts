import crypto from 'crypto';

// Simple strict check for IPv4 or IPv6 literals (rejects arbitrary garbage/header injection)
const IPV4_REGEX =
  /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const IPV6_REGEX = /^[0-9a-fA-F:]{2,45}$/;

export function isValidIp(candidate: string | null | undefined): candidate is string {
  if (!candidate || typeof candidate !== 'string') return false;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.length > 45) return false;
  if (IPV4_REGEX.test(trimmed)) return true;
  if (trimmed.includes(':') && IPV6_REGEX.test(trimmed)) return true;
  return false;
}

/**
 * Extracts client IP safely behind Vercel / trusted single reverse proxy.
 *
 * Precedence:
 * 1. On Vercel (`VERCEL === '1'`): `x-vercel-forwarded-for` (first valid IP), then `x-real-ip`,
 *    then leftmost valid IP in `x-forwarded-for`.
 * 2. When `VERCEL` is unset (non-Vercel / local / generic single proxy):
 *    ignores client-spoofable `x-vercel-forwarded-for`; checks `x-real-ip`, then takes the
 *    RIGHTMOST valid IP in `x-forwarded-for` (closest proxy hop). Falls back to `'unknown'`.
 */
export function extractClientIp(
  headers: Pick<Headers, 'get'>,
  env: Record<string, string | undefined> = process.env
): string {
  const isVercel = env.VERCEL === '1';

  if (isVercel) {
    const vercelForwarded = headers.get('x-vercel-forwarded-for');
    if (vercelForwarded) {
      const first = vercelForwarded.split(',')[0]?.trim();
      if (isValidIp(first)) return first;
    }
  }

  const realIp = headers.get('x-real-ip');
  if (isValidIp(realIp)) {
    return realIp.trim();
  }

  const xff = headers.get('x-forwarded-for');
  if (xff) {
    const parts = xff
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      const candidate = isVercel ? parts[0] : parts[parts.length - 1];
      if (isValidIp(candidate)) return candidate;
    }
  }

  return 'unknown';
}

/**
 * Hashes an email (or other PII identifier) for rate-limit keys using HMAC-SHA-256
 * keyed by JWT_SECRET so keys cannot be reversed via offline dictionary/rainbow attacks.
 */
export function hashRateLimitKey(
  raw: string,
  secret: string | undefined = process.env.JWT_SECRET
): string {
  const normalized = raw.trim().toLowerCase();
  if (!secret || secret.length < 32) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('JWT_SECRET must be set to compute HMAC rate-limit keys.');
    }
    // Non-production unit test fallback when JWT_SECRET isn't injected
    return crypto
      .createHmac('sha256', 'test-only-hmac-key-not-for-production-use')
      .update(normalized)
      .digest('hex')
      .slice(0, 32);
  }
  return crypto.createHmac('sha256', secret).update(normalized).digest('hex').slice(0, 32);
}
