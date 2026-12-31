import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectContactPatterns,
  hasExplicitConsent,
  formatAiDropdownLabel,
} from '../src/lib/privacy';

describe('detectContactPatterns', () => {
  it('detects email addresses', () => {
    const res = detectContactPatterns('Reach me at candidate.name+mba@example.com for notes.');
    assert.equal(res.hasEmail, true);
    assert.equal(res.hasPhone, false);
  });

  it('detects Indian and formatted phone numbers', () => {
    assert.equal(detectContactPatterns('My number is 9876543210').hasPhone, true);
    assert.equal(detectContactPatterns('Call +91 98765 43210 anytime').hasPhone, true);
    assert.equal(detectContactPatterns('Contact: +91-98765-43210').hasPhone, true);
    assert.equal(detectContactPatterns('Office: 415-555-0199').hasPhone, true);
  });

  it('detects both email and phone together', () => {
    const res = detectContactPatterns('Email: a@b.in | Phone: 9123456789');
    assert.equal(res.hasEmail, true);
    assert.equal(res.hasPhone, true);
  });

  it('does not trigger false positives on percentiles, years, or normal prose', () => {
    const res = detectContactPatterns(
      'Interview on 15 Feb 2025. CAT 99.84 percentile, 10th 95%, 12th 92%, 24 months work ex at a fintech firm.'
    );
    assert.equal(res.hasEmail, false);
    assert.equal(res.hasPhone, false);
  });
});

describe('hasExplicitConsent', () => {
  it('requires literal boolean true', () => {
    assert.equal(hasExplicitConsent(true), true);
    assert.equal(hasExplicitConsent(false), false);
    assert.equal(hasExplicitConsent('true'), false);
    assert.equal(hasExplicitConsent(1), false);
    assert.equal(hasExplicitConsent(undefined), false);
    assert.equal(hasExplicitConsent(null), false);
  });
});

describe('formatAiDropdownLabel', () => {
  it('maps NA to Prefer not to say', () => {
    assert.equal(formatAiDropdownLabel('NA'), 'Prefer not to say');
    assert.equal(formatAiDropdownLabel('General'), 'General');
  });
});
