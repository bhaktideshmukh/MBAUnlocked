import type { ErrorEvent } from '@sentry/nextjs';

const EMAIL_REGEX = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_REGEX =
  /(?:(?:\+|0{0,2})\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?(?:\b[6-9]\d{4}[\s.-]?\d{5}\b|\b[6-9]\d{9}\b|\b\d{3}[\s.-]\d{3}[\s.-]\d{4}\b)/g;

const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-forwarded-for',
  'x-real-ip',
  'x-vercel-forwarded-for',
]);

const SENSITIVE_EXTRA_KEY_PATTERN =
  /(body|data|sop|cv|resume|profile|transcript|fulltext|text|email|phone|contact|password|hash|secret|token|cookie|ip|message)/i;

export function isSentryEnabled(dsn: string | undefined | null): boolean {
  return Boolean(dsn && dsn.trim().length > 0);
}

export function getSentryEnvironment(
  source: Record<string, string | undefined> = process.env
): string {
  return (source.VERCEL_ENV || source.NEXT_PUBLIC_VERCEL_ENV || source.NODE_ENV || 'development').trim();
}

export function getSentryIngestOrigin(dsn: string | undefined | null): string | null {
  if (!isSentryEnabled(dsn)) return null;
  try {
    const parsed = new URL(dsn!.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function redactPiiText(value: string): string {
  return value
    .replace(EMAIL_REGEX, '[redacted-email]')
    .replace(PHONE_REGEX, (match) => {
      const digits = match.replace(/\D/g, '');
      return digits.length >= 10 && digits.length <= 15 ? '[redacted-phone]' : match;
    });
}

function scrubRecord(input: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!input) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (SENSITIVE_EXTRA_KEY_PATTERN.test(key)) {
      out[key] = '[redacted]';
    } else if (typeof value === 'string') {
      out[key] = redactPiiText(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Strips all PII and sensitive user content from Sentry events before transmission:
 * - request body, cookies, query string, and IP/auth headers
 * - user email, username, and IP address
 * - extra/context keys resembling SOP, CV, profile, transcript, contactInfo, or secrets
 * - inline email/phone patterns in messages and exception strings
 * Preserves requestId correlation tag and environment tag.
 */
export function scrubSentryEvent<T extends ErrorEvent>(event: T): T {
  const scrubbed: T = { ...event };

  if (scrubbed.request) {
    const reqHeaders = scrubbed.request.headers;
    const safeHeaders: Record<string, string> = {};
    let headerRequestId: string | undefined;

    if (reqHeaders) {
      for (const [key, val] of Object.entries(reqHeaders)) {
        const lower = key.toLowerCase();
        if (lower === 'x-request-id' || lower === 'x-vercel-id') {
          if (typeof val === 'string' && val.trim()) {
            headerRequestId = headerRequestId || val.trim();
          }
          safeHeaders[key] = String(val);
        } else if (!SENSITIVE_HEADER_KEYS.has(lower)) {
          safeHeaders[key] = typeof val === 'string' ? redactPiiText(val) : String(val);
        }
      }
    }

    let safeUrl = scrubbed.request.url;
    if (typeof safeUrl === 'string') {
      try {
        const parsed = new URL(safeUrl);
        parsed.search = '';
        parsed.hash = '';
        safeUrl = parsed.toString();
      } catch {
        safeUrl = redactPiiText(safeUrl.split('?')[0].split('#')[0]);
      }
    }

    scrubbed.request = {
      ...scrubbed.request,
      url: safeUrl,
      headers: safeHeaders,
      data: undefined,
      cookies: undefined,
      query_string: undefined,
    };

    if (headerRequestId) {
      scrubbed.tags = { ...scrubbed.tags, requestId: headerRequestId };
    }
  }

  if (scrubbed.user) {
    scrubbed.user = {
      ...(scrubbed.user.id ? { id: String(scrubbed.user.id) } : {}),
    };
  }

  if (scrubbed.extra) {
    scrubbed.extra = scrubRecord(scrubbed.extra as Record<string, unknown>);
  }

  if (typeof scrubbed.message === 'string') {
    scrubbed.message = redactPiiText(scrubbed.message);
  }

  if (scrubbed.exception?.values) {
    scrubbed.exception = {
      ...scrubbed.exception,
      values: scrubbed.exception.values.map((ex) => ({
        ...ex,
        value: typeof ex.value === 'string' ? redactPiiText(ex.value) : ex.value,
      })),
    };
  }

  if (scrubbed.breadcrumbs) {
    scrubbed.breadcrumbs = scrubbed.breadcrumbs.map((bc) => ({
      ...bc,
      message: typeof bc.message === 'string' ? redactPiiText(bc.message) : bc.message,
      data: bc.data ? scrubRecord(bc.data as Record<string, unknown>) : bc.data,
    }));
  }

  return scrubbed;
}
