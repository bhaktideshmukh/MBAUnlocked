/**
 * Pure helper for idempotent ingestion keyed on (sourceType, sourceId).
 * Replaces legacy contactInfo = 'reddit:<postId>' deduplication.
 * Every newly ingested transcript enters as moderationStatus = PENDING.
 */

import { deriveInterviewSeasonFields } from './moderation';

export interface IngestCandidate {
  collegeId: string;
  sourceType: 'REDDIT' | 'IMPORT';
  sourceId: string;
  sourceUrl: string | null;
  ingestionRunId: string;
  category: string;
  gradField: string;
  gender: string;
  catPercentile: string;
  workExperience: string;
  panelSize: number;
  date: Date;
  verdict: string;
  fullText: string;
  qna: Array<{ q: string; a: string }>;
}

export interface IngestionCreateData {
  collegeId: string;
  category: string;
  gradField: string;
  gender: string;
  catPercentile: string;
  workExperience: string;
  panelSize: number;
  date: Date;
  verdict: string;
  anonymous: boolean;
  contactInfo: null;
  fullText: string;
  sourceType: 'REDDIT' | 'IMPORT';
  sourceId: string;
  sourceUrl: string | null;
  ingestionRunId: string;
  moderationStatus: 'PENDING';
  piiRedactionStatus: 'NOT_CHECKED';
  interviewSeason: string | null;
  interviewYear: number | null;
}

export interface IngestionDbClient {
  transcript: {
    upsert: (args: {
      where: { sourceType_sourceId: { sourceType: 'REDDIT' | 'IMPORT'; sourceId: string } };
      create: IngestionCreateData;
      update: Record<string, never>;
      select: { id: true; createdAt: true };
    }) => Promise<{ id: string; createdAt: Date }>;
    findUnique: (args: {
      where: { sourceType_sourceId: { sourceType: 'REDDIT' | 'IMPORT'; sourceId: string } };
      select: { id: true };
    }) => Promise<{ id: string } | null>;
  };
  questionAnswer: {
    createMany: (args: {
      data: Array<{ q: string; a: string; position: number; transcriptId: string }>;
    }) => Promise<{ count: number }>;
  };
}

/**
 * Inserts a candidate transcript idempotently on `(sourceType, sourceId)`.
 * Re-running the same candidate creates zero duplicate transcripts and zero duplicate Q&As.
 * Newly ingested rows ALWAYS start with `moderationStatus: 'PENDING'`.
 */
export async function ingestTranscriptIdempotent(
  db: IngestionDbClient,
  candidate: IngestCandidate,
  now: Date = new Date()
): Promise<{ inserted: boolean; id: string }> {
  const existing = await db.transcript.findUnique({
    where: {
      sourceType_sourceId: {
        sourceType: candidate.sourceType,
        sourceId: candidate.sourceId,
      },
    },
    select: { id: true },
  });

  if (existing) {
    return { inserted: false, id: existing.id };
  }

  const { interviewSeason, interviewYear } = deriveInterviewSeasonFields(candidate.date, now);
  const validQna = candidate.qna.filter((pair) => pair.q?.trim() && pair.a?.trim());

  const created = await db.transcript.upsert({
    where: {
      sourceType_sourceId: {
        sourceType: candidate.sourceType,
        sourceId: candidate.sourceId,
      },
    },
    update: {},
    create: {
      collegeId: candidate.collegeId,
      category: candidate.category || 'NA',
      gradField: candidate.gradField || 'NA',
      gender: candidate.gender || 'NA',
      catPercentile: candidate.catPercentile || 'NA',
      workExperience: candidate.workExperience || 'NA',
      panelSize: candidate.panelSize,
      date: candidate.date,
      verdict: candidate.verdict || 'NA',
      anonymous: true,
      contactInfo: null,
      fullText: candidate.fullText,
      sourceType: candidate.sourceType,
      sourceId: candidate.sourceId,
      sourceUrl: candidate.sourceUrl,
      ingestionRunId: candidate.ingestionRunId,
      moderationStatus: 'PENDING',
      piiRedactionStatus: 'NOT_CHECKED',
      interviewSeason,
      interviewYear,
    },
    select: { id: true, createdAt: true },
  });

  if (validQna.length > 0) {
    await db.questionAnswer.createMany({
      data: validQna.map((pair, idx) => ({
        q: pair.q.trim(),
        a: pair.a.trim(),
        position: idx,
        transcriptId: created.id,
      })),
    });
  }

  return { inserted: true, id: created.id };
}
