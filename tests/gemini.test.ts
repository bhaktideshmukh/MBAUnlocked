import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateQuestionsWithGemini } from '../src/lib/gemini';

describe('generateQuestionsWithGemini', () => {
  it('returns labelled fallback without fetching when API key is missing', async () => {
    let called = false;
    const res = await generateQuestionsWithGemini({
      apiKey: undefined,
      systemPrompt: 'prompt',
      targetCollege: 'IIM Ahmedabad',
      fetchImpl: (async () => {
        called = true;
        throw new Error('should not be called');
      }) as typeof fetch,
    });
    assert.equal(called, false);
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.reason, 'missing_api_key');
    assert.ok(res.questions.length >= 3);
  });

  it('retries once on malformed output and falls back safely', async () => {
    let calls = 0;
    const res = await generateQuestionsWithGemini({
      apiKey: 'test-key',
      systemPrompt: 'prompt',
      targetCollege: 'IIM Bangalore',
      backoffMs: 1,
      fetchImpl: (async () => {
        calls += 1;
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'not valid json at all' }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch,
    });
    assert.equal(calls, 2);
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.reason, 'invalid_output');
    assert.ok(res.questions.length >= 3);
  });

  it('does NOT retry HTTP 429 and surfaces Retry-After seconds', async () => {
    let calls = 0;
    const res = await generateQuestionsWithGemini({
      apiKey: 'test-key',
      systemPrompt: 'prompt',
      targetCollege: 'IIM Calcutta',
      backoffMs: 1,
      fetchImpl: (async () => {
        calls += 1;
        return new Response('rate limited', {
          status: 429,
          headers: { 'Retry-After': '120' },
        });
      }) as typeof fetch,
    });
    assert.equal(calls, 1, 'Expected HTTP 429 not to be retried');
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.reason, 'rate_limited');
      assert.equal(res.retryAfterSeconds, 120);
    }
    assert.ok(res.questions.length >= 3);
  });

  it('retries once on transient 503 and returns validated output on success', async () => {
    let calls = 0;
    const res = await generateQuestionsWithGemini({
      apiKey: 'test-key',
      systemPrompt: 'prompt',
      targetCollege: 'FMS Delhi',
      backoffMs: 1,
      fetchImpl: (async () => {
        calls += 1;
        if (calls === 1) {
          return new Response('temporary outage', { status: 503 });
        }
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify([
                        'Why FMS Delhi?',
                        'Explain your undergrad project.',
                        'Walk through your work experience.',
                      ]),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch,
    });
    assert.equal(calls, 2);
    assert.equal(res.ok, true);
    assert.equal(res.questions.length, 3);
  });

  it('falls back safely on forced provider error / network failure', async () => {
    let calls = 0;
    const res = await generateQuestionsWithGemini({
      apiKey: 'test-key',
      systemPrompt: 'prompt',
      targetCollege: 'XLRI Jamshedpur',
      backoffMs: 1,
      fetchImpl: (async () => {
        calls += 1;
        throw new Error('ECONNRESET');
      }) as typeof fetch,
    });
    assert.equal(calls, 2);
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.reason, 'provider_error');
    assert.ok(res.questions.length >= 3);
  });
});
