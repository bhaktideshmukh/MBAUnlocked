import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ingestTranscriptIdempotent,
  type IngestCandidate,
  type IngestionDbClient,
} from '../src/lib/ingestion';

function createInMemoryIngestionDb() {
  const transcripts = new Map<string, Record<string, unknown>>();
  const qnas: Array<{ q: string; a: string; position: number; transcriptId: string }> = [];
  let seq = 0;

  const keyOf = (sourceType: string, sourceId: string) => `${sourceType}:${sourceId}`;

  const db: IngestionDbClient = {
    transcript: {
      findUnique: async ({ where }) => {
        const row = transcripts.get(
          keyOf(where.sourceType_sourceId.sourceType, where.sourceType_sourceId.sourceId)
        );
        return row ? { id: String(row.id) } : null;
      },
      upsert: async ({ where, create }) => {
        const k = keyOf(where.sourceType_sourceId.sourceType, where.sourceType_sourceId.sourceId);
        const existing = transcripts.get(k);
        if (existing) {
          return { id: String(existing.id), createdAt: existing.createdAt as Date };
        }
        seq += 1;
        const id = `tr-${seq}`;
        const row = { ...create, id, createdAt: new Date() };
        transcripts.set(k, row);
        return { id, createdAt: row.createdAt };
      },
    },
    questionAnswer: {
      createMany: async ({ data }) => {
        qnas.push(...data);
        return { count: data.length };
      },
    },
  };

  return { db, transcripts, qnas };
}

describe('ingestion idempotency', () => {
  it('double-running the same Reddit batch creates zero duplicate transcripts or Q&As and enters rows as PENDING', async () => {
    const { db, transcripts, qnas } = createInMemoryIngestionDb();
    const batch: IngestCandidate[] = [
      {
        collegeId: 'iima',
        sourceType: 'REDDIT',
        sourceId: 'abc123',
        sourceUrl: 'https://www.reddit.com/r/CATpreparation/comments/abc123/',
        ingestionRunId: 'run-1',
        category: 'General',
        gradField: 'Engineer',
        gender: 'Male',
        catPercentile: '99.6',
        workExperience: '18',
        panelSize: 0,
        date: new Date('2026-02-15T00:00:00.000Z'),
        verdict: 'Converted',
        fullText: 'Full interview text for post abc123.',
        qna: [
          { q: 'First question?', a: 'First answer.' },
          { q: 'Second question?', a: 'Second answer.' },
        ],
      },
      {
        collegeId: 'iimb',
        sourceType: 'REDDIT',
        sourceId: 'def456',
        sourceUrl: 'https://www.reddit.com/r/CATpreparation/comments/def456/',
        ingestionRunId: 'run-1',
        category: 'OBC',
        gradField: 'Commerce',
        gender: 'Female',
        catPercentile: '97.2',
        workExperience: '0',
        panelSize: 0,
        date: new Date('2026-03-01T00:00:00.000Z'),
        verdict: 'NA',
        fullText: 'Full interview text for post def456.',
        qna: [{ q: 'Only question?', a: 'Only answer.' }],
      },
    ];

    // Run 1
    const run1 = await Promise.all(batch.map((c) => ingestTranscriptIdempotent(db, c)));
    assert.deepEqual(run1.map((r) => r.inserted), [true, true]);
    assert.equal(transcripts.size, 2);
    assert.equal(qnas.length, 3);

    // Every ingested row enters as PENDING and preserves explicit Q&A position
    for (const row of transcripts.values()) {
      assert.equal(row.moderationStatus, 'PENDING');
      assert.equal(row.contactInfo, null);
    }
    assert.deepEqual(
      qnas.filter((q) => q.transcriptId === run1[0].id).map((q) => q.position),
      [0, 1]
    );

    // Run 2 (same sourceIds, new ingestionRunId)
    const run2 = await Promise.all(
      batch.map((c) => ingestTranscriptIdempotent(db, { ...c, ingestionRunId: 'run-2' }))
    );
    assert.deepEqual(run2.map((r) => r.inserted), [false, false]);
    assert.equal(transcripts.size, 2);
    assert.equal(qnas.length, 3);
  });
});
