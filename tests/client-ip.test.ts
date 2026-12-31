import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractClientIp } from '../src/lib/client-ip';

function hdrs(map: Record<string, string>) {
  return {
    get: (name: string) => map[name.toLowerCase()] ?? null,
  };
}

describe('extractClientIp', () => {
  it('prefers x-vercel-forwarded-for when present', () => {
    const ip = extractClientIp(
      hdrs({
        'x-vercel-forwarded-for': '203.0.113.10, 10.0.0.1',
        'x-forwarded-for': '1.2.3.4',
      })
    );
    assert.equal(ip, '203.0.113.10');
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
});
