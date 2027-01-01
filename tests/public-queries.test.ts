import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { handleAiMockGeneration, type AiMockDbClient } from '../src/lib/ai-mock-service';
import { resetPurgeThrottle } from '../src/lib/purge';

describe('public queries exclude non-APPROVED transcripts', () => {
  it('AI grounding query only requests and sees APPROVED transcripts', async () => {
    resetPurgeThrottle();
    const corpus = [
      {
        id: 't-app-1',
        moderationStatus: 'APPROVED',
        questions: [{ q: 'Approved grounding question 1?' }],
      },
      {
        id: 't-pend-1',
        moderationStatus: 'PENDING',
        questions: [{ q: 'SECRET_PENDING_TEXT' }],
      },
      {
        id: 't-rej-1',
        moderationStatus: 'REJECTED',
        questions: [{ q: 'SECRET_REJECTED_TEXT' }],
      },
      {
        id: 't-td-1',
        moderationStatus: 'TAKEN_DOWN',
        questions: [{ q: 'SECRET_TAKEDOWN_TEXT' }],
      },
    ];

    let capturedFilter: Record<string, unknown> | undefined;
    let capturedPrompt = '';

    const db: AiMockDbClient = {
      transcript: {
        findMany: async ({ where }) => {
          capturedFilter = where;
          return corpus
            .filter((row) => row.moderationStatus === where.moderationStatus)
            .map((row) => ({ questions: row.questions }));
        },
      },
      aiPredictionCache: {
        findUnique: async () => null,
        create: async () => ({}),
      },
      $queryRaw: async <T,>() => [{ generations: 1, lastResetAt: new Date() }] as unknown as T,
      $executeRaw: async () => 1,
    };

    const res = await handleAiMockGeneration({
      db,
      input: {
        collegeId: 'iima',
        category: '',
        gradField: 'Engineer',
        gender: '',
        workEx: '12',
        companyName: '',
        location: '',
        familyBackground: '',
        catPercentile: '99.5',
        stream: '',
        ugCollege: '',
        academicScores: '',
        sop: '',
        cvText: '',
        consent: true,
      },
      clientIp: '1.2.3.4',
      activeUserId: null,
      apiKey: 'test-key',
      requestId: 'req-public-1',
      fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
        capturedPrompt = String(init?.body ?? '');
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify([
                        'Mock question one?',
                        'Mock question two?',
                        'Mock question three?',
                      ]),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }) as typeof fetch,
    });

    assert.equal(capturedFilter?.moderationStatus, 'APPROVED');
    assert.equal(Boolean(res.fallback), false);
    assert.equal(res.groundedInPastTranscripts, true);
    assert.equal(res.contextQuestionCount, 1);
    assert.ok(capturedPrompt.includes('Approved grounding question 1?'));
    assert.ok(!capturedPrompt.includes('SECRET_PENDING_TEXT'));
    assert.ok(!capturedPrompt.includes('SECRET_REJECTED_TEXT'));
    assert.ok(!capturedPrompt.includes('SECRET_TAKEDOWN_TEXT'));
  });

  it('every public college page/layout querying prisma.transcript filters moderationStatus = APPROVED', () => {
    const publicFiles = [
      'src/app/colleges/page.tsx',
      'src/app/colleges/[collegeId]/page.tsx',
      'src/app/colleges/[collegeId]/transcripts/page.tsx',
      'src/app/colleges/[collegeId]/explore/layout.tsx',
      'src/app/colleges/[collegeId]/ai-mock/layout.tsx',
    ];

    for (const relPath of publicFiles) {
      const fullPath = path.join(process.cwd(), relPath);
      const src = fs.readFileSync(fullPath, 'utf8');
      const queryMatches = src.match(/prisma\.transcript\.(findMany|findFirst|count|groupBy|aggregate)\(/g) ?? [];
      assert.ok(queryMatches.length > 0, `Expected at least one transcript query in ${relPath}`);
      const approvedMatches = src.match(/moderationStatus:\s*'APPROVED'/g) ?? [];
      assert.ok(
        approvedMatches.length >= queryMatches.length,
        `${relPath} has ${queryMatches.length} transcript queries but only ${approvedMatches.length} moderationStatus: 'APPROVED' filters`
      );
    }
  });
});
