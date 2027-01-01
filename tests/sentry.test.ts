import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ErrorEvent } from '@sentry/nextjs';
import {
  getSentryEnvironment,
  getSentryIngestOrigin,
  isSentryEnabled,
  scrubSentryEvent,
} from '../src/lib/sentry';

describe('sentry helpers & PII scrubbing', () => {
  it('stays disabled when DSN is unset or blank', () => {
    assert.equal(isSentryEnabled(undefined), false);
    assert.equal(isSentryEnabled(null), false);
    assert.equal(isSentryEnabled(''), false);
    assert.equal(isSentryEnabled('   '), false);
    assert.equal(isSentryEnabled('https://abc@o123.ingest.sentry.io/456'), true);
  });

  it('extracts ingest origin safely for CSP', () => {
    assert.equal(getSentryIngestOrigin(undefined), null);
    assert.equal(getSentryIngestOrigin('not-a-url'), null);
    assert.equal(
      getSentryIngestOrigin('https://publicKey@o12345.ingest.us.sentry.io/67890'),
      'https://o12345.ingest.us.sentry.io'
    );
  });

  it('tags environment from VERCEL_ENV, falling back to NODE_ENV', () => {
    assert.equal(getSentryEnvironment({ VERCEL_ENV: 'preview', NODE_ENV: 'production' }), 'preview');
    assert.equal(getSentryEnvironment({ NODE_ENV: 'production' }), 'production');
    assert.equal(getSentryEnvironment({}), 'development');
  });

  it('scrubs request bodies, cookies, sensitive headers, user PII, SOP/CV/contactInfo, and preserves requestId', () => {
    const rawEvent: ErrorEvent = {
      type: undefined,
      message: 'Failed for aspirant@example.com phone 9876543210',
      exception: {
        values: [
          {
            type: 'Error',
            value: 'Bad input from user@domain.co.in (+91 98765 43210)',
          },
        ],
      },
      request: {
        url: 'https://mba-unlocked.vercel.app/api/ai-predict?email=secret@example.com',
        method: 'POST',
        data: { sop: 'Confidential SOP text', email: 'secret@example.com' },
        cookies: { session: 'jwt-cookie-value' },
        query_string: 'email=secret@example.com',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer secret-token',
          cookie: 'mbaunlocked_session=secret',
          'x-forwarded-for': '203.0.113.10',
          'x-request-id': 'req-12345678',
        },
      },
      user: {
        id: 'user-42',
        email: 'user@example.com',
        username: 'bhakti',
        ip_address: '203.0.113.10',
      },
      extra: {
        sop: 'My confidential Statement of Purpose',
        cvText: 'Resume text with employer secrets',
        contactInfo: 'linkedin.com/in/private',
        collegeId: 'iima',
      },
      breadcrumbs: [
        {
          message: 'Submitted contact email test@example.com',
          data: { body: 'secret', route: '/api/report' },
        },
      ],
    };

    const scrubbed = scrubSentryEvent(rawEvent);

    // Preserves requestId tag & safe metadata
    assert.equal(scrubbed.tags?.requestId, 'req-12345678');
    assert.equal(scrubbed.user?.id, 'user-42');
    assert.equal(scrubbed.extra?.collegeId, 'iima');
    assert.equal(scrubbed.request?.headers?.['content-type'], 'application/json');
    assert.equal(scrubbed.request?.headers?.['x-request-id'], 'req-12345678');

    // Strips bodies, cookies, query string, sensitive headers, user PII
    assert.equal(scrubbed.request?.data, undefined);
    assert.equal(scrubbed.request?.cookies, undefined);
    assert.equal(scrubbed.request?.query_string, undefined);
    assert.equal(scrubbed.request?.headers?.authorization, undefined);
    assert.equal(scrubbed.request?.headers?.cookie, undefined);
    assert.equal(scrubbed.request?.headers?.['x-forwarded-for'], undefined);
    assert.equal(scrubbed.user?.email, undefined);
    assert.equal(scrubbed.user?.username, undefined);
    assert.equal(scrubbed.user?.ip_address, undefined);

    // Redacts PII keys and inline email/phone patterns
    assert.equal(scrubbed.extra?.sop, '[redacted]');
    assert.equal(scrubbed.extra?.cvText, '[redacted]');
    assert.equal(scrubbed.extra?.contactInfo, '[redacted]');
    assert.equal(scrubbed.breadcrumbs?.[0]?.data?.body, '[redacted]');
    assert.equal(scrubbed.breadcrumbs?.[0]?.data?.route, '/api/report');

    const serialized = JSON.stringify(scrubbed);
    for (const secret of [
      'aspirant@example.com',
      'user@domain.co.in',
      'secret@example.com',
      'test@example.com',
      '9876543210',
      '98765 43210',
      'Confidential SOP text',
      'Statement of Purpose',
      'Resume text',
      'linkedin.com/in/private',
      'Bearer secret-token',
      'mbaunlocked_session=secret',
      '203.0.113.10',
    ]) {
      assert.ok(!serialized.includes(secret), `Found leaked PII "${secret}" in scrubbed Sentry event`);
    }
  });
});
