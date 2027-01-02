export const PRIVACY_LAST_UPDATED = '2 January 2027';
export const CONTACT_LINKEDIN_URL = 'https://www.linkedin.com/in/bhakti-deshmukh-a4502b217/';
export const GOOGLE_GEMINI_TERMS_URL = 'https://ai.google.dev/gemini-api/terms';
export const GOOGLE_PRIVACY_POLICY_URL = 'https://policies.google.com/privacy';
export const GOOGLE_TERMS_URL = 'https://policies.google.com/terms';
export const VOYAGE_PRIVACY_POLICY_URL = 'https://www.voyageai.com/privacy';
export const VOYAGE_TERMS_URL = 'https://www.voyageai.com/tos';

export const AI_SAMPLE_QUESTIONS: string[] = [
  'Walk me through your undergraduate major and explain one concept that still fascinates you.',
  'How does your work experience prepare you for the problem-solving pace of an MBA?',
  'Pick a recent business or economic development in India relevant to your industry and explain its trade-offs.',
  'Describe a disagreement on a team project and how you reached a decision.',
  'Why an MBA now, and how do your short-term goals connect to this program?',
];

export interface ContactPatternWarning {
  hasEmail: boolean;
  hasPhone: boolean;
  matches: string[];
}

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// Matches common Indian & international phone numbers (10 digits starting 6-9, or +CC formatted >= 10 digits)
const PHONE_PATTERN =
  /(?:(?:\+|0{0,2})\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?(?:\b[6-9]\d{4}[\s.-]?\d{5}\b|\b[6-9]\d{9}\b|\b\d{3}[\s.-]\d{3}[\s.-]\d{4}\b)/g;

/**
 * Detects potential email addresses or phone numbers in free-text input
 * so users can remove personal identifiers before submitting or calling AI.
 */
export function detectContactPatterns(text: string | null | undefined): ContactPatternWarning {
  if (!text || typeof text !== 'string') {
    return { hasEmail: false, hasPhone: false, matches: [] };
  }

  const emailMatches = text.match(EMAIL_PATTERN) ?? [];
  // Filter phone false positives like years or short numbers already guaranteed by regex
  const phoneMatches = (text.match(PHONE_PATTERN) ?? []).filter((candidate) => {
    const digits = candidate.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 15;
  });

  const uniqueMatches = Array.from(
    new Set([...emailMatches.slice(0, 3), ...phoneMatches.slice(0, 3)])
  );

  return {
    hasEmail: emailMatches.length > 0,
    hasPhone: phoneMatches.length > 0,
    matches: uniqueMatches,
  };
}

/**
 * Strictly checks explicit boolean consent.
 */
export function hasExplicitConsent(value: unknown): boolean {
  return value === true;
}

/**
 * Display label for Category / Gender dropdowns on AI Mock Questions forms.
 */
export function formatAiDropdownLabel(value: string): string {
  if (value === 'NA') return 'Prefer not to say';
  return value;
}
