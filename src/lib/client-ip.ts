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
 * 1. `x-vercel-forwarded-for`: set by Vercel's edge (takes first valid IP).
 * 2. `x-real-ip`: single IP set by reverse proxy / Vercel.
 * 3. `x-forwarded-for`:
 *    - On Vercel (`VERCEL === '1'`), the edge sets/overwrites the client IP at index 0.
 *    - Otherwise, take the RIGHTMOST valid IP (closest hop added by the trusted proxy)
 *      so an attacker cannot spoof arbitrary leftmost `X-Forwarded-For` values.
 * 4. Fallback: `'unknown'`.
 */
export function extractClientIp(
  headers: Pick<Headers, 'get'>,
  env: Record<string, string | undefined> = process.env
): string {
  const vercelForwarded = headers.get('x-vercel-forwarded-for');
  if (vercelForwarded) {
    const first = vercelForwarded.split(',')[0]?.trim();
    if (isValidIp(first)) return first;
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
      const candidate = env.VERCEL === '1' ? parts[0] : parts[parts.length - 1];
      if (isValidIp(candidate)) return candidate;
    }
  }

  return 'unknown';
}

export function hashRateLimitKey(raw: string): string {
  return crypto.createHash('sha256').update(raw.trim().toLowerCase()).digest('hex').slice(0, 32);
}
