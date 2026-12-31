import { getTodayInIst, MIN_INTERVIEW_YEAR, PANEL_SIZE_NOT_SURE } from './validation';

export const NOT_SHARED = 'Not shared';

const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export function isMissingValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim().toLowerCase();
  return (
    trimmed === '' ||
    trimmed === 'na' ||
    trimmed === 'n/a' ||
    trimmed === 'n.a.' ||
    trimmed === 'not available' ||
    trimmed === 'none'
  );
}

export function formatNotShared(value: unknown): string {
  if (isMissingValue(value)) return NOT_SHARED;
  return String(value).trim();
}

export function formatPercentile(value: unknown): string {
  if (isMissingValue(value)) return NOT_SHARED;
  const str = String(value).trim().replace(/%ile$/i, '').replace(/%$/, '').trim();
  if (!str || isMissingValue(str)) return NOT_SHARED;
  return `${str}%ile`;
}

export function formatWorkEx(value: unknown): string {
  if (isMissingValue(value)) return NOT_SHARED;
  const str = String(value).trim();
  if (str === '0') return 'Fresher';
  if (/^\d+$/.test(str)) {
    const months = Number(str);
    return months === 1 ? '1 month' : `${months} months`;
  }
  return str;
}

export function formatPanelSize(size: unknown): string {
  if (size === null || size === undefined || size === '') return NOT_SHARED;
  const num = Number(size);
  if (!Number.isFinite(num) || num <= PANEL_SIZE_NOT_SURE) return 'Not sure';
  return `${Math.round(num)}`;
}

export function formatVerdict(verdict: unknown): string {
  if (isMissingValue(verdict)) return NOT_SHARED;
  const str = String(verdict).trim();
  if (str.toLowerCase() === 'unknown') return NOT_SHARED;
  return str;
}

export function formatCategoryOptionLabel(value: string): string {
  if (value === 'NA') return NOT_SHARED;
  return value;
}

function parseValidDate(input: Date | string | null | undefined): Date | null {
  if (!input) return null;
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

/**
 * Formats a date in UTC as "15 Feb 2025" so SSR and client rendering stay consistent.
 */
export function formatDateDisplay(input: Date | string | null | undefined): string | null {
  const d = parseValidDate(input);
  if (!d) return null;
  const day = String(d.getUTCDate()).padStart(2, '0');
  const month = MONTHS_SHORT[d.getUTCMonth()];
  const year = d.getUTCFullYear();
  return `${day} ${month} ${year}`;
}

/**
 * Extracts a plausible interview season year from a date.
 * Returns null if the date is missing, invalid, before MIN_INTERVIEW_YEAR, or in a future year.
 * Never guesses.
 */
export function getInterviewSeasonYear(
  input: Date | string | null | undefined,
  now: Date = new Date()
): number | null {
  const d = parseValidDate(input);
  if (!d) return null;
  const year = d.getUTCFullYear();
  const todayIst = getTodayInIst(now);
  if (year < MIN_INTERVIEW_YEAR || year > todayIst.year) {
    return null;
  }
  // Reject calendar dates after today in Asia/Kolkata
  const dateUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  if (dateUtc > todayIst.utcMidnightMs) {
    return null;
  }
  return year;
}

export interface DateLabels {
  seasonYear: number | null;
  interviewDateLabel: string | null;
  submittedDateLabel: string | null;
  hasDistinctDates: boolean;
}

/**
 * Builds distinct labels for interview date/season vs submission date.
 * Only returns labels for data that actually exists and is plausible.
 */
export function getDateLabels(
  interviewDate: Date | string | null | undefined,
  createdAt: Date | string | null | undefined,
  now: Date = new Date()
): DateLabels {
  const validInterview = parseValidDate(interviewDate);
  const validCreated = parseValidDate(createdAt);
  const seasonYear = validInterview ? getInterviewSeasonYear(validInterview, now) : null;
  const interviewDateLabel = seasonYear !== null ? formatDateDisplay(validInterview) : null;
  const submittedDateLabel = validCreated ? formatDateDisplay(validCreated) : null;
  const hasDistinctDates = Boolean(interviewDateLabel && submittedDateLabel);

  return {
    seasonYear,
    interviewDateLabel,
    submittedDateLabel,
    hasDistinctDates,
  };
}

/**
 * Returns a safe http/https href or null if the input is unsafe or invalid.
 */
export function getSafeExternalHref(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) {
    return null;
  }

  let candidate = trimmed;
  if (trimmed.includes('@') && !trimmed.includes('/') && !lower.startsWith('mailto:')) {
    candidate = `mailto:${trimmed}`;
  } else if (!lower.startsWith('http://') && !lower.startsWith('https://') && !lower.startsWith('mailto:')) {
    candidate = `https://${trimmed}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Formats a work-experience string (months) into a filter bucket label.
 * Returns null when work experience is missing/NA or non-numeric.
 */
export function getWorkExBucket(value: unknown): string | null {
  if (isMissingValue(value)) return null;
  const str = String(value).trim();
  if (!/^\d+$/.test(str)) return null;
  const months = Number(str);
  if (months === 0) return 'Fresher';
  if (months <= 12) return '1–12 months';
  if (months <= 24) return '13–24 months';
  if (months <= 36) return '25–36 months';
  return '36+ months';
}

export const WORK_EX_BUCKET_ORDER = [
  'Fresher',
  '1–12 months',
  '13–24 months',
  '25–36 months',
  '36+ months',
];
