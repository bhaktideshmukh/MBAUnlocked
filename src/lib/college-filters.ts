import { getInterviewSeasonYear, getWorkExBucket, isMissingValue, WORK_EX_BUCKET_ORDER } from './format';
import { markdownToPlainText } from './markdown';

export interface CollegeWithStats {
  id: string;
  name: string;
  city: string;
  transcriptCount: number;
  latestSeason: number | null;
}

export type CollegeSortOption = 'count' | 'name' | 'season';

export function filterAndSortColleges(
  colleges: CollegeWithStats[],
  searchQuery: string,
  sortBy: CollegeSortOption = 'count'
): CollegeWithStats[] {
  const q = searchQuery.trim().toLowerCase();

  const filtered = q
    ? colleges.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.city.toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q)
      )
    : [...colleges];

  filtered.sort((a, b) => {
    if (sortBy === 'name') {
      return a.name.localeCompare(b.name);
    }
    if (sortBy === 'season') {
      const seasonA = a.latestSeason ?? -1;
      const seasonB = b.latestSeason ?? -1;
      if (seasonB !== seasonA) return seasonB - seasonA;
      if (b.transcriptCount !== a.transcriptCount) return b.transcriptCount - a.transcriptCount;
      return a.name.localeCompare(b.name);
    }
    // Default: transcript count descending, tie-break name A-Z
    if (b.transcriptCount !== a.transcriptCount) return b.transcriptCount - a.transcriptCount;
    return a.name.localeCompare(b.name);
  });

  return filtered;
}

export interface SerializedQuestion {
  id?: string;
  q: string;
  a: string;
}

export interface SerializedTranscript {
  id: string;
  collegeId: string;
  category: string;
  gradField: string;
  gender: string;
  catPercentile: string;
  workExperience: string;
  companyName: string | null;
  hasMasters: boolean;
  panelSize: number;
  date: string;
  createdAt: string | null;
  verdict: string;
  anonymous: boolean;
  contactInfo: string | null;
  fullText: string | null;
  sourceType?: string | null;
  interviewSeason?: string | null;
  interviewYear?: number | null;
  questions: SerializedQuestion[];
}

export interface TranscriptFilterState {
  keyword: string;
  season: string;
  verdict: string;
  gradField: string;
  workEx: string;
}

export interface AvailableTranscriptFilters {
  seasons: string[];
  verdicts: string[];
  gradFields: string[];
  workExBuckets: string[];
}

export function getTranscriptTitlePreview(t: Pick<SerializedTranscript, 'fullText' | 'questions'>): string {
  if (t.fullText) {
    const plain = markdownToPlainText(t.fullText);
    const firstLine = plain.split('\n').map((l) => l.trim()).find(Boolean);
    if (firstLine) {
      return firstLine.length > 100 ? firstLine.slice(0, 97) + '...' : firstLine;
    }
  }
  if (t.questions && t.questions.length > 0 && t.questions[0].q) {
    const q = t.questions[0].q.trim();
    return q.length > 100 ? q.slice(0, 97) + '...' : q;
  }
  return '';
}

export function computeAvailableTranscriptFilters(
  transcripts: SerializedTranscript[],
  now: Date = new Date()
): AvailableTranscriptFilters {
  const seasonsSet = new Set<string>();
  const verdictsSet = new Set<string>();
  const gradFieldsSet = new Set<string>();
  const workExSet = new Set<string>();

  for (const t of transcripts) {
    const seasonYear = getInterviewSeasonYear(t.date, now);
    if (seasonYear !== null) {
      seasonsSet.add(String(seasonYear));
    }
    if (!isMissingValue(t.verdict) && t.verdict.toLowerCase() !== 'unknown') {
      verdictsSet.add(t.verdict.trim());
    }
    if (!isMissingValue(t.gradField)) {
      gradFieldsSet.add(t.gradField.trim());
    }
    const bucket = getWorkExBucket(t.workExperience);
    if (bucket) {
      workExSet.add(bucket);
    }
  }

  return {
    seasons: Array.from(seasonsSet).sort((a, b) => Number(b) - Number(a)),
    verdicts: Array.from(verdictsSet).sort((a, b) => a.localeCompare(b)),
    gradFields: Array.from(gradFieldsSet).sort((a, b) => a.localeCompare(b)),
    workExBuckets: WORK_EX_BUCKET_ORDER.filter((b) => workExSet.has(b)),
  };
}

export function filterTranscripts<T extends SerializedTranscript>(
  transcripts: T[],
  filters: TranscriptFilterState,
  now: Date = new Date()
): T[] {
  const kw = filters.keyword.trim().toLowerCase();

  return transcripts.filter((t) => {
    if (filters.season) {
      const yr = getInterviewSeasonYear(t.date, now);
      if (yr === null || String(yr) !== filters.season) return false;
    }

    if (filters.verdict) {
      if (isMissingValue(t.verdict) || t.verdict.trim() !== filters.verdict) return false;
    }

    if (filters.gradField) {
      if (isMissingValue(t.gradField) || t.gradField.trim() !== filters.gradField) return false;
    }

    if (filters.workEx) {
      const bucket = getWorkExBucket(t.workExperience);
      if (bucket !== filters.workEx) return false;
    }

    if (kw) {
      const parts: string[] = [
        t.fullText || '',
        t.companyName || '',
        t.gradField || '',
        t.category || '',
        ...(t.questions || []).flatMap((qa) => [qa.q || '', qa.a || '']),
      ];
      const haystack = parts.join(' ').toLowerCase();
      if (!haystack.includes(kw)) return false;
    }

    return true;
  });
}
