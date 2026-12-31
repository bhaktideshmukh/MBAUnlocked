import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractClientIp, hashRateLimitKey } from '../src/lib/client-ip';

function hdrs(map: Record<string, string>) {
  return {
    get: (name: string) => map[name.toLowerCase()] ?? null,
  };
}

describe('extractClientIp', () => {
  it('prefers x-vercel-forwarded-for only when VERCEL=1', () => {
    const onVercel = extractClientIp(
      hdrs({
        'x-vercel-forwarded-for': '203.0.113.10, 10.0.0.1',
        'x-forwarded-for': '1.2.3.4',
      }),
      { VERCEL: '1' }
    );
    assert.equal(onVercel, '203.0.113.10');

    // Outside Vercel, spoofed x-vercel-forwarded-for must be ignored
    const offVercel = extractClientIp(
      hdrs({
        'x-vercel-forwarded-for': '203.0.113.10',
        'x-forwarded-for': '9.9.9.9, 198.51.100.7',
      }),
      {}
    );
    assert.equal(offVercel, '198.51.100.7');
  });

  it('uses rightmost X-Forwarded-For hop outside Vercel to resist spoofing', () => {
    const ip = extractClientIp(
      hdrs({ 'x-forwarded-for': '9.9.9.9, 198.51.100.7' }),
      {}
    );
    assert.equal(ip, '198.51.100.7');
  });

  it('uses leftmost X-Forwarded-For hop when running on Vercel', () => {
    const ip = extractClientIp(
      hdrs({ 'x-forwarded-for': '198.51.100.7, 10.0.0.2' }),
      { VERCEL: '1' }
    );
    assert.equal(ip, '198.51.100.7');
  });

  it('rejects malformed or injected header values', () => {
    const ip = extractClientIp(hdrs({ 'x-forwarded-for': 'not-an-ip; DROP TABLE' }), {});
    assert.equal(ip, 'unknown');
  });

  it('uses HMAC-SHA-256 keyed by secret for email rate-limit keys', () => {
    const a = hashRateLimitKey('Alice@Example.com', 'secret-one-must-be-at-least-32-chars!');
    const aNorm = hashRateLimitKey('  alice@example.com  ', 'secret-one-must-be-at-least-32-chars!');
    const b = hashRateLimitKey('Alice@Example.com', 'secret-two-must-be-at-least-32-chars!');
    assert.equal(a, aNorm);
    assert.notEqual(a, b);
    assert.equal(a.length, 32);
  });
});
