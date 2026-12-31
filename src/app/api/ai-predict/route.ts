import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/auth';
import { COLLEGES } from '@/lib/data';
import { extractClientIp } from '@/lib/client-ip';
import {
  apiError,
  createRequestId,
  logEvent,
  readJsonBody,
  withTimeout,
} from '@/lib/errors';
import {
  consumeAtomicQuota,
  rateLimitKeys,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import {
  aiMockRequestSchema,
  INPUT_LIMITS,
  zodIssuesToFieldErrors,
} from '@/lib/schemas';
import {
  buildFallbackQuestions,
  DEFAULT_GEMINI_MODEL,
  generateQuestionsWithGemini,
} from '@/lib/gemini';

const AI_DB_TIMEOUT_MS = 5_000;

export async function POST(req: Request) {
  const startedAt = Date.now();
  const requestId = createRequestId(req);
  const route = '/api/ai-predict';

  const bodyRes = await readJsonBody(req, INPUT_LIMITS.aiBodyBytes);
  if (!bodyRes.ok) {
    logEvent({
      level: 'warn',
      requestId,
      route,
      method: 'POST',
      status: bodyRes.status,
      latencyMs: Date.now() - startedAt,
      code: bodyRes.code,
    });
    return apiError(bodyRes.status, bodyRes.code, bodyRes.message, requestId);
  }

  const parsed = aiMockRequestSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    const fieldErrors = zodIssuesToFieldErrors(parsed.error);
    const firstMsg = parsed.error.issues[0]?.message || 'Please check your input fields.';
    logEvent({
      level: 'warn',
      requestId,
      route,
      method: 'POST',
      status: 400,
      latencyMs: Date.now() - startedAt,
      code: 'VALIDATION_ERROR',
    });
    return apiError(400, 'VALIDATION_ERROR', firstMsg, requestId, fieldErrors);
  }

  const input = parsed.data;
  const college = COLLEGES.find((c) => c.id === input.collegeId)!;
  const targetCollege = college.name;
  const clientIp = extractClientIp(req.headers);

  try {
    const activeUser = await withTimeout(
      getAuthenticatedUser(),
      AI_DB_TIMEOUT_MS,
      'AI user lookup'
    );

    // Reserve quota atomically BEFORE calling Gemini so concurrent requests cannot exceed limits.
    const ipQuota = await withTimeout(
      consumeAtomicQuota(
        prisma,
        rateLimitKeys('ai:ip', clientIp),
        RATE_LIMITS.aiPerIp.limit,
        RATE_LIMITS.aiPerIp.windowMs
      ),
      AI_DB_TIMEOUT_MS,
      'AI IP quota reservation'
    );

    let userQuotaAllowed = true;
    if (activeUser) {
      const userQuota = await withTimeout(
        consumeAtomicQuota(
          prisma,
          rateLimitKeys('ai:user', activeUser.id),
          RATE_LIMITS.aiPerUser.limit,
          RATE_LIMITS.aiPerUser.windowMs
        ),
        AI_DB_TIMEOUT_MS,
        'AI user quota reservation'
      );
      userQuotaAllowed = userQuota.allowed;
    }

    if (!ipQuota.allowed || !userQuotaAllowed) {
      logEvent({
        level: 'warn',
        requestId,
        route,
        method: 'POST',
        status: 200,
        latencyMs: Date.now() - startedAt,
        event: 'ai_quota_reached',
      });
      return NextResponse.json(
        {
          limitReached: true,
          fallback: true,
          groundedInPastTranscripts: false,
          contextQuestionCount: 0,
          questions: buildFallbackQuestions(targetCollege, input.gradField),
        },
        { status: 200, headers: { 'x-request-id': requestId } }
      );
    }

    const previousTranscripts = await withTimeout(
      prisma.transcript.findMany({
        where: { collegeId: college.id },
        include: { questions: true },
        take: 5,
        orderBy: { date: 'desc' },
      }),
      AI_DB_TIMEOUT_MS,
      'AI context transcripts lookup'
    );

    const allQs = previousTranscripts.flatMap((t) => t.questions.map((q) => q.q));
    const selectedQs = allQs.sort(() => 0.5 - Math.random()).slice(0, 15);
    const groundedInPastTranscripts = selectedQs.length > 0;

    const profileString = [
      input.collegeId,
      input.category,
      input.catPercentile,
      input.ugCollege,
      input.gradField,
      input.stream,
      input.academicScores,
      input.gender,
      input.workEx,
      input.companyName,
      input.sop,
      input.cvText,
    ]
      .join('_')
      .toLowerCase()
      .replace(/\s+/g, '');
    const profileHash = crypto.createHash('sha256').update(profileString).digest('hex');

    const cached = await withTimeout(
      prisma.aiPredictionCache.findUnique({ where: { profileHash } }),
      AI_DB_TIMEOUT_MS,
      'AI cache lookup'
    );

    if (cached && Array.isArray(cached.questions)) {
      logEvent({
        level: 'info',
        requestId,
        route,
        method: 'POST',
        status: 200,
        latencyMs: Date.now() - startedAt,
        event: 'ai_cache_hit',
      });
      return NextResponse.json(
        {
          questions: cached.questions,
          cached: true,
          groundedInPastTranscripts,
          contextQuestionCount: selectedQs.length,
        },
        { status: 200, headers: { 'x-request-id': requestId } }
      );
    }

    const contextQuestions = groundedInPastTranscripts
      ? `Here are some actual past interview questions from ${targetCollege} for context:\n- ` +
        selectedQs.join('\n- ')
      : '';

    const systemPrompt = `You are a highly experienced MBA Interview Panelist for ${targetCollege}.
Your task is to generate 8-10 realistic, challenging mock interview questions tailored to the candidate's profile.

QUESTION MIX:
1. Candidate Resume / CV Deep-Dive (2-3 Qs)
2. Academic Deep-Dive (2 Qs) based on ${input.gradField || 'Not shared'} / ${input.stream || 'Not shared'}
3. Work Experience / Internships (2 Qs) based on ${input.workEx || 'Not shared'} / ${input.companyName || 'Not shared'}
4. SOP / Application Answers (1-2 Qs)
5. Current Affairs & Business Domain (1-2 Qs)
6. HR & Out-of-the-box (1 Q)

Candidate Profile:
- Target College: ${targetCollege}
- Category: ${input.category || 'Prefer not to say'}
- CAT Percentile: ${input.catPercentile || 'Not shared'}
- Undergrad College: ${input.ugCollege || 'Not shared'}
- Graduation Field / Stream: ${input.gradField || 'Not shared'} (${input.stream || 'Not shared'})
- Past Academic Scores (10th/12th/Grad): ${input.academicScores || 'Not shared'}
- Gender: ${input.gender || 'Prefer not to say'}
- Work Experience: ${input.workEx || 'Not shared'} (Company: ${input.companyName || 'Not shared'})
- Hometown/Location: ${input.location || 'Not shared'}
- Family Background: ${input.familyBackground || 'Not shared'}
- Statement of Purpose (SOP) snippets: ${input.sop || 'Not provided'}
- Candidate Resume / CV Content: ${input.cvText || 'Not provided'}

${contextQuestions ? `CONTEXT FROM PAST TRANSCRIPTS:\n${contextQuestions}` : 'No past Q&A rows were found for this college; base questions on the profile above.'}

Return ONLY a valid JSON array of strings, where each string is a question.`;

    const gen = await generateQuestionsWithGemini({
      apiKey: process.env.GEMINI_API_KEY,
      model: process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
      systemPrompt,
      targetCollege,
      gradField: input.gradField,
    });

    if (!gen.ok) {
      logEvent({
        level: 'warn',
        requestId,
        route,
        method: 'POST',
        status: 200,
        latencyMs: Date.now() - startedAt,
        event: `ai_fallback_${gen.reason}`,
      });
      return NextResponse.json(
        {
          fallback: true,
          fallbackReason: gen.reason,
          groundedInPastTranscripts: false,
          contextQuestionCount: 0,
          questions: gen.questions,
        },
        { status: 200, headers: { 'x-request-id': requestId } }
      );
    }

    // Best-effort cache write (never fail request if cache insert collides)
    await withTimeout(
      prisma.aiPredictionCache.create({
        data: { profileHash, collegeId: college.id, questions: gen.questions },
      }),
      AI_DB_TIMEOUT_MS,
      'AI cache write'
    ).catch(() => {});

    logEvent({
      level: 'info',
      requestId,
      route,
      method: 'POST',
      status: 200,
      latencyMs: Date.now() - startedAt,
      event: 'ai_generated',
    });

    return NextResponse.json(
      {
        questions: gen.questions,
        groundedInPastTranscripts,
        contextQuestionCount: selectedQs.length,
      },
      { status: 200, headers: { 'x-request-id': requestId } }
    );
  } catch {
    logEvent({
      level: 'error',
      requestId,
      route,
      method: 'POST',
      status: 500,
      latencyMs: Date.now() - startedAt,
      code: 'INTERNAL_ERROR',
    });
    return apiError(
      500,
      'INTERNAL_ERROR',
      'Could not generate mock questions right now. Please try again.',
      requestId
    );
  }
}
