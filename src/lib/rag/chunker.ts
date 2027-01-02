import { createHash } from 'crypto';

export interface ChunkerOptions {
  /** Target chunk length in characters (~450 tokens at 4 chars/token). */
  targetChars?: number;
  /** Target overlap length carried from the previous chunk (~75 tokens). */
  overlapChars?: number;
  /** Strict upper bound per chunk in characters (~600 tokens). */
  maxChars?: number;
  /** Minimum meaningful chunk length in characters. */
  minChunkChars?: number;
}

export const DEFAULT_CHUNKER_OPTIONS: Required<ChunkerOptions> = {
  targetChars: 1800,
  overlapChars: 300,
  maxChars: 2400,
  minChunkChars: 40,
};

export interface TranscriptChunkInput {
  transcriptId: string;
  collegeId: string;
  fullText: string | null | undefined;
}

export interface TranscriptChunkCandidate {
  id: string;
  transcriptId: string;
  collegeId: string;
  position: number;
  chunkText: string;
  contentHash: string;
  topicTags: string[];
  strategy: 'qa' | 'paragraph' | 'line' | 'single';
}

const QA_LINE_RE =
  /^\s*(?:\*\*|__)?(?:P[1-5]|M[1-5]|F[1-5]|I[1-5]|Q\d*|A\d*|Me|Interviewer|Panelist\s*\d*|Panel|Candidate|Ans|Answer|Question|Prof\.?\s*[A-Za-z0-9]*|Male|Female)(?:\*\*|__)?\s*[:\-–]/i;

const QA_INLINE_RE =
  /(?:^|\n)\s*(?:\*\*|__)?(?:P[1-5]|M[1-5]|F[1-5]|I[1-5]|Q\d*|A\d*|Me|Interviewer|Panelist\s*\d*|Candidate|Ans|Question|Prof\.?)(?:\*\*|__)?\s*[:\-–]/gim;

const HEADING_LINE_RE =
  /^\s*(?:#{1,4}\s+|(?:\*\*|__)?(?:Profile|Panel|WAT|AWT|Extempore|PI|Interview|Questions|Verdict|Background|Round\s*\d+)(?:\*\*|__)?\s*[:\-–])/i;

const TOPIC_RULES: Array<{ tag: string; pattern: RegExp }> = [
  { tag: 'wat', pattern: /\b(?:wat|written ability test|essay topic)\b/i },
  { tag: 'awt', pattern: /\b(?:awt|analytical writing test)\b/i },
  { tag: 'extempore', pattern: /\bextempore\b/i },
  { tag: 'profile', pattern: /\b(?:profile|b\.?tech|b\.?com|cgpa|percentile|cat\s*\d{2})\b/i },
  { tag: 'why-mba', pattern: /\b(?:why mba|why pgp|why [a-z]+\s*now|short[- ]term goal|long[- ]term goal)\b/i },
  { tag: 'hr', pattern: /\b(?:strength|weakness|tell me about yourself|tmay|failure|conflict|teamwork|hobby|hobbies)\b/i },
  { tag: 'workex', pattern: /\b(?:work ?ex|company|manager|client|project|role|responsibilities|promotion)\b/i },
  { tag: 'academics', pattern: /\b(?:undergrad|subject|favorite subject|calculus|thermodynamics|statistics|probability|algorithms|accounting)\b/i },
  { tag: 'economics', pattern: /\b(?:gdp|inflation|repo rate|rbi|fiscal|monetary|demand|supply|elasticity|macroeconomics)\b/i },
  { tag: 'finance', pattern: /\b(?:balance sheet|ebitda|npv|irr|wacc|dcf|valuation|capm|pe ratio|equity|bond|gst)\b/i },
  { tag: 'gk', pattern: /\b(?:budget|election|geopolitics|tariff|prime minister|chief minister|governor|cabinet|current affairs|news)\b/i },
  { tag: 'ethics', pattern: /\b(?:ethic|dilemma|bribe|whistleblow|integrity|moral)\b/i },
];

export function computeStableChunkId(transcriptId: string, position: number): string {
  const digest = createHash('sha256').update(`${transcriptId}:${position}`).digest('hex');
  return `chk_${digest.slice(0, 20)}`;
}

export function computeChunkHash(chunkText: string): string {
  return createHash('sha256').update(chunkText.trim()).digest('hex');
}

export function extractTopicTags(text: string): string[] {
  const tags: string[] = [];
  for (const rule of TOPIC_RULES) {
    if (rule.pattern.test(text)) {
      tags.push(rule.tag);
    }
  }
  return tags;
}

function normalizeText(raw: string): string {
  return raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
}

function splitUnitsByStrategy(clean: string): {
  units: string[];
  strategy: 'qa' | 'paragraph' | 'line' | 'single';
} {
  const turnMatches = clean.match(QA_INLINE_RE) ?? [];
  if (turnMatches.length >= 4) {
    const lines = clean.split('\n');
    const units: string[] = [];
    let current = '';
    for (const line of lines) {
      const isBoundary = QA_LINE_RE.test(line) || HEADING_LINE_RE.test(line);
      if (isBoundary && current.trim()) {
        units.push(current.trim());
        current = line;
      } else {
        current = current ? `${current}\n${line}` : line;
      }
    }
    if (current.trim()) units.push(current.trim());
    if (units.length >= 2) return { units, strategy: 'qa' };
  }

  const paragraphs = clean
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paragraphs.length >= 2) {
    return { units: paragraphs, strategy: 'paragraph' };
  }

  const lines = clean
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length >= 2) {
    return { units: lines, strategy: 'line' };
  }

  return { units: [clean], strategy: 'single' };
}

/**
 * Splits a single oversized unit cleanly at sentence boundaries where possible,
 * guaranteeing every emitted piece has length <= maxChars.
 */
function splitOversizedUnit(unit: string, targetChars: number, overlapChars: number, maxChars: number): string[] {
  const pieces: string[] = [];
  const step = Math.max(100, Math.min(targetChars, maxChars) - Math.min(overlapChars, Math.floor(maxChars / 3)));
  let start = 0;

  while (start < unit.length) {
    const hardEnd = Math.min(start + maxChars, unit.length);
    if (hardEnd === unit.length) {
      const tail = unit.slice(start).trim();
      if (tail) pieces.push(tail);
      break;
    }

    const softEnd = Math.min(start + targetChars, hardEnd);
    let end = softEnd;
    // Prefer breaking at a sentence end or whitespace between softEnd and hardEnd (or just before softEnd)
    const lookBack = unit.slice(start, softEnd);
    const lastSentence = Math.max(
      lookBack.lastIndexOf('. '),
      lookBack.lastIndexOf('? '),
      lookBack.lastIndexOf('! '),
      lookBack.lastIndexOf('\n')
    );
    if (lastSentence > Math.floor(targetChars * 0.4)) {
      end = start + lastSentence + 1;
    } else {
      const lastSpace = lookBack.lastIndexOf(' ');
      if (lastSpace > Math.floor(targetChars * 0.4)) {
        end = start + lastSpace;
      }
    }

    if (end - start > maxChars) {
      end = hardEnd;
    }
    const slice = unit.slice(start, end).trim();
    if (slice) pieces.push(slice);

    const nextStart = Math.max(start + 1, end - Math.min(overlapChars, Math.floor((end - start) / 2)));
    start = nextStart > start ? Math.min(nextStart, start + step) : start + step;
  }

  return pieces;
}

/**
 * Pure, deterministic transcript chunker.
 * Guarantees:
 * - Empty or tiny (< minChunkChars) inputs return []
 * - Every returned chunk has length <= maxChars (overlap dropped whenever it would breach maxChars)
 * - Stable IDs and sequential positions starting at 0
 * - contentHash changes whenever chunkText changes
 */
export function chunkTranscript(
  input: TranscriptChunkInput,
  options: ChunkerOptions = {}
): TranscriptChunkCandidate[] {
  const cfg = { ...DEFAULT_CHUNKER_OPTIONS, ...options };
  if (cfg.maxChars < 100) {
    throw new Error('Chunker maxChars must be at least 100.');
  }

  const clean = normalizeText(input.fullText ?? '');
  if (!clean || clean.length < cfg.minChunkChars) {
    return [];
  }

  const { units, strategy } = splitUnitsByStrategy(clean);
  const sep = strategy === 'line' ? '\n' : '\n\n';
  const sepLen = sep.length;

  // Pre-expand any single unit longer than maxChars so packing never violates maxChars
  const safeUnits: string[] = [];
  for (const unit of units) {
    if (unit.length > cfg.maxChars) {
      safeUnits.push(...splitOversizedUnit(unit, cfg.targetChars, cfg.overlapChars, cfg.maxChars));
    } else {
      safeUnits.push(unit);
    }
  }

  const rawChunks: string[] = [];
  let buf: string[] = [];
  let bufLen = 0;

  const joinedLength = (arr: string[]): number =>
    arr.reduce((sum, u, i) => sum + u.length + (i > 0 ? sepLen : 0), 0);

  const flush = (nextUnitLength: number | null) => {
    if (buf.length === 0) return;
    const text = buf.join(sep).trim();
    if (text.length >= cfg.minChunkChars) {
      rawChunks.push(text);
    }

    if (nextUnitLength === null || cfg.overlapChars <= 0) {
      buf = [];
      bufLen = 0;
      return;
    }

    // Carry trailing units up to overlapChars ONLY if carrying them won't exceed maxChars with nextUnit
    const carry: string[] = [];
    for (let i = buf.length - 1; i >= 0; i -= 1) {
      const candidate = [buf[i], ...carry];
      const carryLen = joinedLength(candidate);
      if (carryLen > cfg.overlapChars && carry.length > 0) break;
      if (carryLen > cfg.overlapChars) break;
      if (carryLen + sepLen + nextUnitLength > cfg.maxChars) break;
      carry.unshift(buf[i]);
    }

    buf = carry;
    bufLen = joinedLength(buf);
  };

  for (const unit of safeUnits) {
    const projected = bufLen === 0 ? unit.length : bufLen + sepLen + unit.length;
    if (bufLen > 0 && (projected > cfg.targetChars || projected > cfg.maxChars)) {
      flush(unit.length);
    }

    // Safety guard in case overlap + unit still exceeded maxChars
    if (bufLen > 0 && bufLen + sepLen + unit.length > cfg.maxChars) {
      flush(null);
    }

    buf.push(unit);
    bufLen = joinedLength(buf);
  }
  flush(null);

  return rawChunks.map((chunkText, position) => ({
    id: computeStableChunkId(input.transcriptId, position),
    transcriptId: input.transcriptId,
    collegeId: input.collegeId,
    position,
    chunkText,
    contentHash: computeChunkHash(chunkText),
    topicTags: extractTopicTags(chunkText),
    strategy,
  }));
}
