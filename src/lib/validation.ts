import { COLLEGES } from './data';

export const MIN_INTERVIEW_YEAR = 2015;
export const PANEL_SIZE_NOT_SURE = 0;
export const PANEL_SIZE_MIN = 1;
export const PANEL_SIZE_MAX = 10;
export const MIN_TRANSCRIPT_LENGTH = 20;

export const ALLOWED_VERDICTS = ['Converted', 'Waitlisted', 'Rejected', 'Unknown'] as const;
export type AllowedVerdict = (typeof ALLOWED_VERDICTS)[number];

export const REPORT_CATEGORIES = [
  'Wrong college',
  'Incorrect details',
  'Formatting issue',
  'Duplicate transcript',
  'Privacy / PII concern',
  'Other',
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export const REPORT_MESSAGE_MIN_LENGTH = 10;
export const REPORT_MESSAGE_MAX_LENGTH = 2000;
export const REPORT_EMAIL_MAX_LENGTH = 254;

export interface ValidationResult<T> {
  valid: boolean;
  data?: T;
  fieldErrors: Record<string, string>;
  formError?: string;
}

const DATE_ISO_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const IST_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Returns today's calendar date in Asia/Kolkata as `{ year, month, day, dateStr, utcMidnightMs }`.
 */
export function getTodayInIst(now: Date = new Date()): {
  year: number;
  month: number;
  day: number;
  dateStr: string;
  utcMidnightMs: number;
} {
  const parts = IST_DATE_FORMATTER.formatToParts(now);
  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  const day = Number(parts.find((p) => p.type === 'day')?.value);
  const dateStr = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return {
    year,
    month,
    day,
    dateStr,
    utcMidnightMs: Date.UTC(year, month - 1, day),
  };
}

export function isValidCollegeId(collegeId: unknown): collegeId is string {
  return typeof collegeId === 'string' && COLLEGES.some((c) => c.id === collegeId);
}

/**
 * Validates an interview date string (`YYYY-MM-DD`).
 * Rejects empty strings, invalid calendar dates (e.g. Feb 30), dates after
 * today in Asia/Kolkata, and dates before MIN_INTERVIEW_YEAR.
 */
export function validateInterviewDate(
  dateStr: unknown,
  now: Date = new Date()
): { valid: boolean; value?: Date; error?: string } {
  if (typeof dateStr !== 'string' || !dateStr.trim()) {
    return { valid: false, error: 'Please select your interview date.' };
  }

  const trimmed = dateStr.trim();
  const match = DATE_ISO_REGEX.exec(trimmed);
  if (!match) {
    return { valid: false, error: 'Enter a valid date in YYYY-MM-DD format.' };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return { valid: false, error: 'Enter a valid calendar date.' };
  }

  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return { valid: false, error: 'Enter a valid calendar date.' };
  }

  if (year < MIN_INTERVIEW_YEAR) {
    return {
      valid: false,
      error: `Interview date must be from ${MIN_INTERVIEW_YEAR} onwards.`,
    };
  }

  const todayIst = getTodayInIst(now);
  if (parsed.getTime() > todayIst.utcMidnightMs) {
    return {
      valid: false,
      error: 'Interview date cannot be in the future.',
    };
  }

  return { valid: true, value: parsed };
}

/**
 * Validates CAT percentile.
 * Blank or "NA" / "Not shared" / "Not sure" is accepted and normalized to "NA".
 * Numeric values must be finite and within [0, 100].
 */
export function validateCatPercentile(
  raw: unknown
): { valid: boolean; value?: string; error?: string } {
  if (raw === null || raw === undefined) {
    return { valid: true, value: 'NA' };
  }
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    return { valid: false, error: 'Enter a valid percentile between 0 and 100.' };
  }

  const trimmed = String(raw).trim();
  if (
    !trimmed ||
    ['na', 'n/a', 'not shared', 'not sure'].includes(trimmed.toLowerCase())
  ) {
    return { valid: true, value: 'NA' };
  }

  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
    return { valid: false, error: 'Enter a numeric percentile between 0 and 100.' };
  }

  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    return { valid: false, error: 'CAT percentile must be between 0 and 100.' };
  }

  return { valid: true, value: trimmed };
}

/**
 * Validates panel size.
 * Required: either an explicit integer 1..10 or "not-sure" / 0 (sentinel).
 */
export function validatePanelSize(
  raw: unknown
): { valid: boolean; value?: number; error?: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { valid: false, error: 'Please select a panel size or choose "Not sure".' };
  }

  const normalized = String(raw).trim().toLowerCase();
  if (normalized === 'not-sure' || normalized === 'not sure' || normalized === '0') {
    return { valid: true, value: PANEL_SIZE_NOT_SURE };
  }

  if (!/^\d+$/.test(normalized)) {
    return {
      valid: false,
      error: `Panel size must be a whole number between ${PANEL_SIZE_MIN} and ${PANEL_SIZE_MAX}, or "Not sure".`,
    };
  }

  const num = Number(normalized);
  if (!Number.isInteger(num) || num < PANEL_SIZE_MIN || num > PANEL_SIZE_MAX) {
    return {
      valid: false,
      error: `Panel size must be between ${PANEL_SIZE_MIN} and ${PANEL_SIZE_MAX}, or "Not sure".`,
    };
  }

  return { valid: true, value: num };
}

export function validateWorkExperience(
  raw: unknown
): { valid: boolean; value?: string; error?: string } {
  if (raw === null || raw === undefined) {
    return { valid: true, value: 'NA' };
  }
  const trimmed = String(raw).trim();
  if (
    !trimmed ||
    ['na', 'n/a', 'not shared', 'not sure'].includes(trimmed.toLowerCase())
  ) {
    return { valid: true, value: 'NA' };
  }
  if (!/^\d+$/.test(trimmed)) {
    return {
      valid: false,
      error: 'Enter work experience in whole months (0 for fresher).',
    };
  }
  const months = Number(trimmed);
  if (months < 0 || months > 600) {
    return { valid: false, error: 'Work experience must be between 0 and 600 months.' };
  }
  return { valid: true, value: String(months) };
}

export interface ValidatedExperience {
  collegeId: string;
  category: string;
  gradField: string;
  gender: string;
  catPercentile: string;
  workExperience: string;
  companyName: string | null;
  hasMasters: boolean;
  panelSize: number;
  date: Date;
  verdict: AllowedVerdict;
  anonymous: boolean;
  contactInfo: string | null;
  fullText: string;
}

export function validateExperienceSubmission(
  raw: Record<string, unknown>,
  now: Date = new Date()
): ValidationResult<ValidatedExperience> {
  const fieldErrors: Record<string, string> = {};

  const collegeId = typeof raw.collegeId === 'string' ? raw.collegeId.trim() : '';
  if (!collegeId) {
    fieldErrors.collegeId = 'Please select a college.';
  } else if (!isValidCollegeId(collegeId)) {
    fieldErrors.collegeId = 'Please select a valid college from the list.';
  }

  const dateRes = validateInterviewDate(raw.date, now);
  if (!dateRes.valid) {
    fieldErrors.date = dateRes.error!;
  }

  const panelRes = validatePanelSize(raw.panelSize);
  if (!panelRes.valid) {
    fieldErrors.panelSize = panelRes.error!;
  }

  const pctRes = validateCatPercentile(raw.catPercentile);
  if (!pctRes.valid) {
    fieldErrors.catPercentile = pctRes.error!;
  }

  const workExRes = validateWorkExperience(raw.workExperience);
  if (!workExRes.valid) {
    fieldErrors.workExperience = workExRes.error!;
  }

  const verdictRaw = typeof raw.verdict === 'string' ? raw.verdict.trim() : 'Unknown';
  const verdict = (ALLOWED_VERDICTS as readonly string[]).includes(verdictRaw)
    ? (verdictRaw as AllowedVerdict)
    : null;
  if (!verdict) {
    fieldErrors.verdict = 'Please select a valid verdict.';
  }

  const fullText = typeof raw.fullText === 'string' ? raw.fullText.trim() : '';
  if (!fullText) {
    fieldErrors.fullText = 'Please share your interview transcript.';
  } else if (fullText.length < MIN_TRANSCRIPT_LENGTH) {
    fieldErrors.fullText = `Transcript must be at least ${MIN_TRANSCRIPT_LENGTH} characters long.`;
  }

  if (raw.consent !== true) {
    fieldErrors.consent =
      'Please confirm this is your own experience (or you have permission) and personal identifiers are removed.';
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      valid: false,
      fieldErrors,
      formError: 'Please fix the highlighted fields before submitting.',
    };
  }

  const cleanOptional = (val: unknown) => {
    if (typeof val !== 'string') return 'NA';
    const trimmed = val.trim();
    if (!trimmed || ['na', 'n/a', 'not shared'].includes(trimmed.toLowerCase())) return 'NA';
    return trimmed;
  };

  const cleanNullable = (val: unknown) => {
    if (typeof val !== 'string') return null;
    const trimmed = val.trim();
    if (!trimmed || ['na', 'n/a', 'not shared'].includes(trimmed.toLowerCase())) return null;
    return trimmed;
  };

  const anonymous = raw.anonymous === 'yes' || raw.anonymous === true || raw.anonymous === 'true';

  return {
    valid: true,
    fieldErrors: {},
    data: {
      collegeId,
      category: cleanOptional(raw.category),
      gradField: cleanOptional(raw.gradField),
      gender: cleanOptional(raw.gender),
      catPercentile: pctRes.value!,
      workExperience: workExRes.value!,
      companyName: cleanNullable(raw.companyName),
      hasMasters: raw.hasMasters === true || raw.hasMasters === 'true',
      panelSize: panelRes.value!,
      date: dateRes.value!,
      verdict: verdict!,
      anonymous,
      contactInfo: anonymous ? null : cleanNullable(raw.contactInfo),
      fullText,
    },
  };
}

export interface ValidatedReport {
  transcriptId: string | null;
  collegeId: string;
  category: ReportCategory;
  message: string;
  reporterEmail: string | null;
}

export function validateReportInput(
  raw: Record<string, unknown>
): ValidationResult<ValidatedReport> {
  const fieldErrors: Record<string, string> = {};

  const collegeId = typeof raw.collegeId === 'string' ? raw.collegeId.trim() : '';
  if (!collegeId || !isValidCollegeId(collegeId)) {
    fieldErrors.collegeId = 'A valid college is required.';
  }

  let transcriptId: string | null = null;
  if (raw.transcriptId !== undefined && raw.transcriptId !== null && raw.transcriptId !== '') {
    if (typeof raw.transcriptId !== 'string' || raw.transcriptId.trim().length > 100) {
      fieldErrors.transcriptId = 'Invalid transcript reference.';
    } else {
      transcriptId = raw.transcriptId.trim();
    }
  }

  const category = typeof raw.category === 'string' ? raw.category.trim() : '';
  if (!category) {
    fieldErrors.category = 'Please choose a reason category.';
  } else if (!(REPORT_CATEGORIES as readonly string[]).includes(category)) {
    fieldErrors.category = 'Please choose a valid reason category.';
  }

  const message = typeof raw.message === 'string' ? raw.message.trim() : '';
  if (!message) {
    fieldErrors.message = 'Please describe the issue or suggested correction.';
  } else if (message.length < REPORT_MESSAGE_MIN_LENGTH) {
    fieldErrors.message = `Please provide at least ${REPORT_MESSAGE_MIN_LENGTH} characters of detail.`;
  } else if (message.length > REPORT_MESSAGE_MAX_LENGTH) {
    fieldErrors.message = `Message must be ${REPORT_MESSAGE_MAX_LENGTH} characters or fewer.`;
  }

  let reporterEmail: string | null = null;
  if (raw.reporterEmail !== undefined && raw.reporterEmail !== null && raw.reporterEmail !== '') {
    if (typeof raw.reporterEmail !== 'string') {
      fieldErrors.reporterEmail = 'Enter a valid email address.';
    } else {
      const trimmedEmail = raw.reporterEmail.trim();
      if (trimmedEmail) {
        if (trimmedEmail.length > REPORT_EMAIL_MAX_LENGTH || !EMAIL_REGEX.test(trimmedEmail)) {
          fieldErrors.reporterEmail = 'Enter a valid email address.';
        } else {
          reporterEmail = trimmedEmail.toLowerCase();
        }
      }
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      valid: false,
      fieldErrors,
      formError: 'Please fix the highlighted fields before submitting.',
    };
  }

  return {
    valid: true,
    fieldErrors: {},
    data: {
      transcriptId,
      collegeId,
      category: category as ReportCategory,
      message,
      reporterEmail,
    },
  };
}
