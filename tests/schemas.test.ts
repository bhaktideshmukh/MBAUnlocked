import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  aiMockRequestSchema,
  INPUT_LIMITS,
  loginSchema,
  registerSchema,
  reportRequestSchema,
  submissionSchema,
  geminiQuestionsSchema,
} from '../src/lib/schemas';
import { readJsonBody } from '../src/lib/errors';

describe('Zod input schemas', () => {
  it('normalizes email and enforces password policy on register', () => {
    const ok = registerSchema.safeParse({
      name: 'Alice',
      email: '  Alice@Example.COM ',
      password: 'Password1',
    });
    assert.equal(ok.success, true);
    if (ok.success) assert.equal(ok.data.email, 'alice@example.com');

    assert.equal(
      registerSchema.safeParse({ name: 'Alice', email: 'a@b.com', password: 'short' }).success,
      false
    );
    assert.equal(
      registerSchema.safeParse({ name: 'Alice', email: 'a@b.com', password: 'onlyletters' }).success,
      false
    );
    assert.equal(
      registerSchema.safeParse({ name: 'Alice', email: 'a@b.com', password: '1234567890' }).success,
      false
    );
    // bcrypt 72-byte cap (ASCII and multi-byte UTF-8)
    assert.equal(
      registerSchema.safeParse({ name: 'Alice', email: 'a@b.com', password: 'A1' + 'x'.repeat(71) }).success,
      false
    );
    assert.equal(
      registerSchema.safeParse({ name: 'Alice', email: 'a@b.com', password: 'A1' + 'é'.repeat(36) }).success,
      false
    );
    assert.equal(
      registerSchema.safeParse({ name: 'Alice', email: 'a@b.com', password: 'A1' + 'x'.repeat(70) }).success,
      true
    );
    // Reject unexpected extra keys (.strict())
    assert.equal(
      loginSchema.safeParse({ email: 'a@b.com', password: 'Password1', admin: true }).success,
      false
    );
  });

  it('rejects oversized SOP/CV/profile text and unknown fields on AI mock requests', () => {
    assert.equal(
      aiMockRequestSchema.safeParse({
        collegeId: 'iima',
        sop: 'x'.repeat(INPUT_LIMITS.sopMax + 1),
        consent: true,
      }).success,
      false
    );
    assert.equal(
      aiMockRequestSchema.safeParse({
        collegeId: 'iima',
        cvText: 'x'.repeat(INPUT_LIMITS.cvTextMax + 1),
        consent: true,
      }).success,
      false
    );
    assert.equal(
      aiMockRequestSchema.safeParse({
        collegeId: 'iima',
        consent: true,
        injectedField: 'evil',
      }).success,
      false
    );
    assert.equal(
      aiMockRequestSchema.safeParse({
        collegeId: 'not-a-college',
        consent: true,
      }).success,
      false
    );
  });

  it('rejects oversized reports and transcript submissions', () => {
    assert.equal(
      reportRequestSchema.safeParse({
        collegeId: 'iima',
        category: 'Other',
        message: 'a'.repeat(2001),
      }).success,
      false
    );
    assert.equal(
      submissionSchema.safeParse({
        collegeId: 'iima',
        date: '2025-02-15',
        panelSize: '2',
        fullText: 'a'.repeat(INPUT_LIMITS.fullTextMax + 1),
        consent: true,
      }).success,
      false
    );
  });

  it('validates strict LLM output array schema', () => {
    assert.equal(geminiQuestionsSchema.safeParse(['Question 1?', 'Question 2?', 'Question 3?']).success, true);
    assert.equal(geminiQuestionsSchema.safeParse(['Only one?']).success, false);
    assert.equal(geminiQuestionsSchema.safeParse({ questions: ['a', 'b', 'c'] }).success, false);
    assert.equal(geminiQuestionsSchema.safeParse([123, 'Question 2?', 'Question 3?']).success, false);
  });

  it('readJsonBody rejects oversized payloads (413) and malformed JSON (400)', async () => {
    const big = new Request('http://localhost/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: 'x'.repeat(2000) }),
    });
    const bigRes = await readJsonBody(big, 512);
    assert.equal(bigRes.ok, false);
    if (!bigRes.ok) assert.equal(bigRes.status, 413);

    const bad = new Request('http://localhost/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not-json',
    });
    const badRes = await readJsonBody(bad, 512);
    assert.equal(badRes.ok, false);
    if (!badRes.ok) assert.equal(badRes.status, 400);
  });
});
