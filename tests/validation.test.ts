import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateInterviewDate,
  validateCatPercentile,
  validatePanelSize,
  validateWorkExperience,
  validateExperienceSubmission,
  validateReportInput,
  PANEL_SIZE_NOT_SURE,
} from '../src/lib/validation';

const FIXED_NOW = new Date('2026-12-31T10:00:00.000Z');

describe('validateInterviewDate', () => {
  it('rejects empty and non-string dates', () => {
    assert.equal(validateInterviewDate('', FIXED_NOW).valid, false);
    assert.equal(validateInterviewDate('   ', FIXED_NOW).valid, false);
    assert.equal(validateInterviewDate(null, FIXED_NOW).valid, false);
  });

  it('rejects malformed and impossible calendar dates', () => {
    assert.equal(validateInterviewDate('15-02-2025', FIXED_NOW).valid, false);
    assert.equal(validateInterviewDate('2025-02-30', FIXED_NOW).valid, false);
    assert.equal(validateInterviewDate('2025-13-01', FIXED_NOW).valid, false);
    assert.equal(validateInterviewDate('not-a-date', FIXED_NOW).valid, false);
  });

  it('rejects future dates and dates before 2015', () => {
    assert.equal(validateInterviewDate('2027-01-01', FIXED_NOW).valid, false);
    assert.equal(validateInterviewDate('2028-03-27', FIXED_NOW).valid, false);
    assert.equal(validateInterviewDate('2014-12-31', FIXED_NOW).valid, false);
  });

  it('accepts plausible past dates and today', () => {
    const past = validateInterviewDate('2025-02-15', FIXED_NOW);
    assert.equal(past.valid, true);
    assert.equal(past.value?.toISOString(), '2025-02-15T00:00:00.000Z');

    const today = validateInterviewDate('2026-12-31', FIXED_NOW);
    assert.equal(today.valid, true);

    const earliest = validateInterviewDate('2015-01-01', FIXED_NOW);
    assert.equal(earliest.valid, true);
  });

  it('allows today in Asia/Kolkata even when UTC is still the previous day', () => {
    // 2026-12-30T19:00:00Z === 2026-12-31 00:30 IST
    const earlyMorningIst = new Date('2026-12-30T19:00:00.000Z');
    assert.equal(validateInterviewDate('2026-12-31', earlyMorningIst).valid, true);
    assert.equal(validateInterviewDate('2027-01-01', earlyMorningIst).valid, false);
  });
});

describe('validateCatPercentile', () => {
  it('accepts blank and missing-value markers normalized to NA', () => {
    for (const v of ['', '  ', 'NA', 'na', 'N/A', 'Not shared', 'Not sure', null, undefined]) {
      const res = validateCatPercentile(v);
      assert.equal(res.valid, true);
      assert.equal(res.value, 'NA');
    }
  });

  it('accepts numeric percentiles in [0, 100]', () => {
    assert.equal(validateCatPercentile('0').valid, true);
    assert.equal(validateCatPercentile('99.85').valid, true);
    assert.equal(validateCatPercentile('100').valid, true);
    assert.equal(validateCatPercentile(94.5).valid, true);
  });

  it('rejects out-of-range or non-numeric percentiles', () => {
    assert.equal(validateCatPercentile('-0.1').valid, false);
    assert.equal(validateCatPercentile('100.01').valid, false);
    assert.equal(validateCatPercentile('120').valid, false);
    assert.equal(validateCatPercentile('abc').valid, false);
    assert.equal(validateCatPercentile('99%').valid, false);
    assert.equal(validateCatPercentile('NaN').valid, false);
  });
});

describe('validatePanelSize', () => {
  it('rejects empty panel size (no default 2)', () => {
    assert.equal(validatePanelSize('').valid, false);
    assert.equal(validatePanelSize(null).valid, false);
    assert.equal(validatePanelSize(undefined).valid, false);
  });

  it('accepts "not-sure" / 0 as explicit sentinel', () => {
    assert.equal(validatePanelSize('not-sure').value, PANEL_SIZE_NOT_SURE);
    assert.equal(validatePanelSize('Not sure').value, PANEL_SIZE_NOT_SURE);
    assert.equal(validatePanelSize(0).value, PANEL_SIZE_NOT_SURE);
  });

  it('accepts integers 1..10 and rejects invalid numbers', () => {
    assert.equal(validatePanelSize('1').value, 1);
    assert.equal(validatePanelSize('10').value, 10);
    assert.equal(validatePanelSize('11').valid, false);
    assert.equal(validatePanelSize('-1').valid, false);
    assert.equal(validatePanelSize('2.5').valid, false);
    assert.equal(validatePanelSize('two').valid, false);
  });
});

describe('validateWorkExperience', () => {
  it('normalizes empty/NA to NA and accepts whole months', () => {
    assert.equal(validateWorkExperience('').value, 'NA');
    assert.equal(validateWorkExperience('0').value, '0');
    assert.equal(validateWorkExperience('24').value, '24');
    assert.equal(validateWorkExperience('-5').valid, false);
    assert.equal(validateWorkExperience('2 years').valid, false);
  });
});

describe('validateExperienceSubmission', () => {
  it('cannot pass when date, panelSize, or consent are omitted', () => {
    const res = validateExperienceSubmission(
      {
        collegeId: 'iima',
        date: '',
        panelSize: '',
        fullText: 'This is a valid transcript with more than twenty characters.',
      },
      FIXED_NOW
    );
    assert.equal(res.valid, false);
    assert.ok(res.fieldErrors.date);
    assert.ok(res.fieldErrors.panelSize);
    assert.ok(res.fieldErrors.consent);
  });

  it('rejects invalid college, percentile, and short transcript', () => {
    const res = validateExperienceSubmission(
      {
        collegeId: 'unknown-school',
        date: '2025-02-15',
        panelSize: '3',
        catPercentile: '105',
        fullText: 'Too short',
        consent: true,
      },
      FIXED_NOW
    );
    assert.equal(res.valid, false);
    assert.ok(res.fieldErrors.collegeId);
    assert.ok(res.fieldErrors.catPercentile);
    assert.ok(res.fieldErrors.fullText);
  });

  it('accepts valid complete submission with "not-sure" panel size and explicit consent', () => {
    const res = validateExperienceSubmission(
      {
        collegeId: 'dms',
        date: '2026-03-10',
        panelSize: 'not-sure',
        catPercentile: '98.4',
        workExperience: '18',
        verdict: 'Converted',
        fullText: 'Panel asked about my undergrad projects, economics, and why MBA now.',
        consent: true,
      },
      FIXED_NOW
    );
    assert.equal(res.valid, true);
    assert.equal(res.data?.collegeId, 'dms');
    assert.equal(res.data?.panelSize, 0);
    assert.equal(res.data?.catPercentile, '98.4');
    assert.equal(res.data?.verdict, 'Converted');
  });
});

describe('validateReportInput', () => {
  it('accepts valid report with and without optional email', () => {
    const withoutEmail = validateReportInput({
      collegeId: 'iima',
      transcriptId: 't-123',
      category: 'Formatting issue',
      message: 'This transcript has broken markdown formatting near the bottom.',
    });
    assert.equal(withoutEmail.valid, true);
    assert.equal(withoutEmail.data?.reporterEmail, null);

    const withEmail = validateReportInput({
      collegeId: 'iimb',
      category: 'Incorrect details',
      message: 'The CAT percentile listed here should be 99.4 instead of 94.9.',
      reporterEmail: '  User@Example.COM  ',
    });
    assert.equal(withEmail.valid, true);
    assert.equal(withEmail.data?.reporterEmail, 'user@example.com');
  });

  it('rejects invalid category, short/long message, bad email, and bad collegeId', () => {
    const res = validateReportInput({
      collegeId: 'fake',
      category: 'Spamming',
      message: 'short',
      reporterEmail: 'not-an-email',
    });
    assert.equal(res.valid, false);
    assert.ok(res.fieldErrors.collegeId);
    assert.ok(res.fieldErrors.category);
    assert.ok(res.fieldErrors.message);
    assert.ok(res.fieldErrors.reporterEmail);

    const tooLong = validateReportInput({
      collegeId: 'iima',
      category: 'Other',
      message: 'a'.repeat(2001),
    });
    assert.equal(tooLong.valid, false);
    assert.ok(tooLong.fieldErrors.message);
  });
});
