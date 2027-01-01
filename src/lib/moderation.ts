import { getInterviewSeasonYear } from './format';

export type SourceTypeValue = 'COMMUNITY' | 'REDDIT' | 'IMPORT' | 'ADMIN';
export type ModerationStatusValue = 'PENDING' | 'APPROVED' | 'REJECTED' | 'TAKEN_DOWN';

/**
 * Plain-language public label for transcript provenance.
 * Never exposes internal enum names, sourceIds, or ingestionRunIds.
 */
export function formatSourceLabel(sourceType: string | null | undefined): string {
  switch (sourceType) {
    case 'REDDIT':
      return 'Sourced from public post';
    case 'IMPORT':
      return 'Imported submission';
    case 'ADMIN':
      return 'Added by maintainer';
    case 'COMMUNITY':
    default:
      return 'Community submission';
  }
}

export function deriveInterviewSeasonFields(
  interviewDate: Date | string | null | undefined,
  now: Date = new Date()
): { interviewSeason: string | null; interviewYear: number | null } {
  const year = getInterviewSeasonYear(interviewDate, now);
  if (year === null) {
    return { interviewSeason: null, interviewYear: null };
  }
  return {
    interviewSeason: String(year),
    interviewYear: year,
  };
}

/**
 * Idempotently determines backfill source provenance.
 * Preserves existing sourceType='REDDIT' + sourceId once contactInfo has been cleared.
 */
export function resolveBackfillSource(row: {
  contactInfo?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
}): { sourceType: 'REDDIT' | 'COMMUNITY'; sourceId: string | null; clearContactInfo: boolean } {
  if (row.contactInfo && row.contactInfo.startsWith('reddit:')) {
    return {
      sourceType: 'REDDIT',
      sourceId: row.contactInfo.slice('reddit:'.length).trim(),
      clearContactInfo: true,
    };
  }
  if (row.sourceType === 'REDDIT' && row.sourceId) {
    return {
      sourceType: 'REDDIT',
      sourceId: row.sourceId,
      clearContactInfo: false,
    };
  }
  return {
    sourceType: 'COMMUNITY',
    sourceId: null,
    clearContactInfo: false,
  };
}

/**
 * Normalized text prefix used for duplicate-candidate detection in reports & moderation queue.
 */
export function normalizeDuplicateSignature(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^a-z0-9 ]/g, '')
    .trim()
    .slice(0, 140);
}

export interface DuplicateCandidateInput {
  id: string;
  collegeId: string;
  interviewYear?: number | null;
  fullText?: string | null;
}

/**
 * Returns IDs of other transcripts in the same college (and same year when known)
 * whose normalized opening text matches.
 */
export function findDuplicateCandidateIds(
  target: DuplicateCandidateInput,
  pool: DuplicateCandidateInput[]
): string[] {
  const targetSig = normalizeDuplicateSignature(target.fullText);
  if (targetSig.length < 40) return [];

  return pool
    .filter((other) => {
      if (other.id === target.id) return false;
      if (other.collegeId !== target.collegeId) return false;
      if (
        target.interviewYear &&
        other.interviewYear &&
        target.interviewYear !== other.interviewYear
      ) {
        return false;
      }
      return normalizeDuplicateSignature(other.fullText) === targetSig;
    })
    .map((other) => other.id);
}

/**
 * Identifies duplicate-candidate IDs for backfill: for each group of matching
 * (collegeId + normalized text prefix), holds ALL members of the colliding group
 * as PENDING so an admin reviews them explicitly.
 */
export function findAllDuplicateGroupIds(rows: DuplicateCandidateInput[]): Set<string> {
  const groups = new Map<string, string[]>();
  for (const row of rows) {
    const sig = normalizeDuplicateSignature(row.fullText);
    if (sig.length < 40) continue;
    const key = `${row.collegeId}:${sig}`;
    const list = groups.get(key) ?? [];
    list.push(row.id);
    groups.set(key, list);
  }

  const flagged = new Set<string>();
  for (const ids of groups.values()) {
    if (ids.length > 1) {
      // Hold duplicate entries beyond the first original row for moderation review
      // Wait: sort deterministically so re-runs always flag the exact same rows
      const sorted = [...ids].sort();
      for (let i = 1; i < sorted.length; i += 1) {
        flagged.add(sorted[i]);
      }
    }
  }
  return flagged;
}
