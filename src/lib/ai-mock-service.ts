import crypto from 'crypto';
import { COLLEGES } from './data';
import {
  consumeAtomicQuota,
  rateLimitKeys,
  RATE_LIMITS,
  releaseAtomicQuota,
  type AtomicRateLimitDb,
} from './rate-limit';
import {
  buildFallbackQuestions,
  DEFAULT_GEMINI_MODEL,
  generateQuestionsWithGemini,
  type GeminiFailureReason,
} from './gemini';
import type { AiMockRequestInput } from './schemas';
import { withTimeout } from './errors';
import { maybePurgeExpiredRows, type PurgeDbClient } from './purge';

const AI_DB_TIMEOUT_MS = 5_000;

export interface AiMockDbClient extends Omit<AtomicRateLimitDb, '$executeRaw'>, PurgeDbClient {
  transcript: {
    findMany: (args: {
      where: { collegeId: string; moderationStatus: 'APPROVED' };
      include: { questions: { orderBy: { position: 'asc' } } };
      take: number;
      orderBy: { date: 'desc' };
    }) => Promise<Array<{ questions: Array<{ q: string }> }>>;
  };
  aiPredictionCache: {
    findUnique: (args: { where: { profileHash: string } }) => Promise<{ questions: unknown } | null>;
    create: (args: {
      data: { profileHash: string; collegeId: string; questions: string[] };
    }) => Promise<unknown>;
  };
}

export interface HandleAiMockOptions {
  db: AiMockDbClient;
  input: AiMockRequestInput;
  clientIp: string;
  activeUserId: string | null;
  apiKey: string | undefined;
  model?: string;
  requestId: string;
  fetchImpl?: typeof fetch;
  now?: Date;
  log?: (entry: {
    level: 'info' | 'warn' | 'error';
    event: string;
    requestId: string;
  }) => void;
}

export interface HandleAiMockResult {
  questions: string[];
  cached?: boolean;
  limitReached?: boolean;
  fallback?: boolean;
  fallbackReason?: GeminiFailureReason;
  retryAfterSeconds?: number;
  quotaType?: 'user' | 'ip';
  quotaLimit?: number;
  groundedInPastTranscripts: boolean;
  contextQuestionCount: number;
}

/**
 * Orchestrates AI Mock Questions generation with:
 * 1. Missing-key check BEFORE quota (logs `ai_not_configured`, consumes zero quota).
 * 2. Cache check BEFORE quota (cache hits consume zero quota).
 * 3. Atomic quota reservation: 5/24h per account when signed in, 3/24h per IP when signed out.
 * 4. Quota release on provider failure/timeout/429/invalid output so fallback responses never consume quota.
 * 5. Non-blocking throttled TTL purge of expired rate-limit and cache rows.
 */
export async function handleAiMockGeneration(
  opts: HandleAiMockOptions
): Promise<HandleAiMockResult> {
  const college = COLLEGES.find((c) => c.id === opts.input.collegeId)!;
  const targetCollege = college.name;
  const now = opts.now ?? new Date();
  const emitLog = opts.log ?? (() => {});

  // Kick off opportunistic batched purge without blocking user response
  void maybePurgeExpiredRows(opts.db, now).catch(() => {});

  // 1. Check cache FIRST so exact repeats do not burn quota
  const profileString = [
    opts.input.collegeId,
    opts.input.category,
    opts.input.catPercentile,
    opts.input.ugCollege,
    opts.input.gradField,
    opts.input.stream,
    opts.input.academicScores,
    opts.input.gender,
    opts.input.workEx,
    opts.input.companyName,
    opts.input.sop,
    opts.input.cvText,
  ]
    .join('_')
    .toLowerCase()
    .replace(/\s+/g, '');
  const profileHash = crypto.createHash('sha256').update(profileString).digest('hex');

  const cached = await withTimeout(
    opts.db.aiPredictionCache.findUnique({ where: { profileHash } }),
    AI_DB_TIMEOUT_MS,
    'AI cache lookup'
  );

  if (cached && Array.isArray(cached.questions)) {
    emitLog({ level: 'info', event: 'ai_cache_hit', requestId: opts.requestId });
    return {
      questions: cached.questions as string[],
      cached: true,
      groundedInPastTranscripts: false,
      contextQuestionCount: 0,
    };
  }

  // 2. Check GEMINI_API_KEY BEFORE reserving quota (never consume quota when AI is unconfigured)
  if (!opts.apiKey || !opts.apiKey.trim()) {
    emitLog({ level: 'error', event: 'ai_not_configured', requestId: opts.requestId });
    return {
      fallback: true,
      fallbackReason: 'missing_api_key',
      groundedInPastTranscripts: false,
      contextQuestionCount: 0,
      questions: buildFallbackQuestions(targetCollege, opts.input.gradField),
    };
  }

  // 3. Reserve quota atomically: signed-in users get 5/24h per account; signed-out visitors get 3/24h per IP
  const quotaType: 'user' | 'ip' = opts.activeUserId ? 'user' : 'ip';
  const quotaConfig = opts.activeUserId ? RATE_LIMITS.aiPerUser : RATE_LIMITS.aiPerIp;
  const quotaKey = opts.activeUserId
    ? rateLimitKeys('ai:user', opts.activeUserId)
    : rateLimitKeys('ai:ip', opts.clientIp || 'unknown');

  const quota = await withTimeout(
    consumeAtomicQuota(opts.db, quotaKey, quotaConfig.limit, quotaConfig.windowMs, now),
    AI_DB_TIMEOUT_MS,
    'AI quota reservation'
  );

  if (!quota.allowed) {
    emitLog({ level: 'warn', event: 'ai_quota_reached', requestId: opts.requestId });
    return {
      limitReached: true,
      fallback: true,
      quotaType,
      quotaLimit: quotaConfig.limit,
      retryAfterSeconds: quota.retryAfterSeconds,
      groundedInPastTranscripts: false,
      contextQuestionCount: 0,
      questions: buildFallbackQuestions(targetCollege, opts.input.gradField),
    };
  }

  // 4. Fetch grounding questions from APPROVED past transcripts only (if available)
  const previousTranscripts = await withTimeout(
    opts.db.transcript.findMany({
      where: { collegeId: college.id, moderationStatus: 'APPROVED' },
      include: { questions: { orderBy: { position: 'asc' } } },
      take: 5,
      orderBy: { date: 'desc' },
    }),
    AI_DB_TIMEOUT_MS,
    'AI context transcripts lookup'
  );

  const allQs = previousTranscripts.flatMap((t) => t.questions.map((q) => q.q));
  const selectedQs = allQs.sort(() => 0.5 - Math.random()).slice(0, 15);
  const groundedInPastTranscripts = selectedQs.length > 0;

  const contextQuestions = groundedInPastTranscripts
    ? `Here are some actual past interview questions from ${targetCollege} for context:\n- ` +
      selectedQs.join('\n- ')
    : '';

  const systemPrompt = `You are a highly experienced MBA Interview Panelist for ${targetCollege}.
Your task is to generate 8-10 realistic, challenging mock interview questions tailored to the candidate's profile.

QUESTION MIX:
1. Candidate Resume / CV Deep-Dive (2-3 Qs)
2. Academic Deep-Dive (2 Qs) based on ${opts.input.gradField || 'Not shared'} / ${opts.input.stream || 'Not shared'}
3. Work Experience / Internships (2 Qs) based on ${opts.input.workEx || 'Not shared'} / ${opts.input.companyName || 'Not shared'}
4. SOP / Application Answers (1-2 Qs)
5. Current Affairs & Business Domain (1-2 Qs)
6. HR & Out-of-the-box (1 Q)

Candidate Profile:
- Target College: ${targetCollege}
- Category: ${opts.input.category || 'Prefer not to say'}
- CAT Percentile: ${opts.input.catPercentile || 'Not shared'}
- Undergrad College: ${opts.input.ugCollege || 'Not shared'}
- Graduation Field / Stream: ${opts.input.gradField || 'Not shared'} (${opts.input.stream || 'Not shared'})
- Past Academic Scores (10th/12th/Grad): ${opts.input.academicScores || 'Not shared'}
- Gender: ${opts.input.gender || 'Prefer not to say'}
- Work Experience: ${opts.input.workEx || 'Not shared'} (Company: ${opts.input.companyName || 'Not shared'})
- Hometown/Location: ${opts.input.location || 'Not shared'}
- Family Background: ${opts.input.familyBackground || 'Not shared'}
- Statement of Purpose (SOP) snippets: ${opts.input.sop || 'Not provided'}
- Candidate Resume / CV Content: ${opts.input.cvText || 'Not provided'}

${contextQuestions ? `CONTEXT FROM PAST TRANSCRIPTS:\n${contextQuestions}` : 'No past Q&A rows were found for this college; base questions on the profile above.'}

Return ONLY a valid JSON array of strings, where each string is a question.`;

  // 5. Call Gemini (refund reserved quota slot if fallback is returned)
  const gen = await generateQuestionsWithGemini({
    apiKey: opts.apiKey,
    model: opts.model || DEFAULT_GEMINI_MODEL,
    systemPrompt,
    targetCollege,
    gradField: opts.input.gradField,
    fetchImpl: opts.fetchImpl,
  });

  if (!gen.ok) {
    await releaseAtomicQuota(opts.db, quotaKey);
    emitLog({ level: 'warn', event: `ai_fallback_${gen.reason}`, requestId: opts.requestId });
    return {
      fallback: true,
      fallbackReason: gen.reason,
      retryAfterSeconds: gen.retryAfterSeconds,
      groundedInPastTranscripts: false,
      contextQuestionCount: 0,
      questions: gen.questions,
    };
  }

  // Best-effort cache write
  await withTimeout(
    opts.db.aiPredictionCache.create({
      data: { profileHash, collegeId: college.id, questions: gen.questions },
    }),
    AI_DB_TIMEOUT_MS,
    'AI cache write'
  ).catch(() => {});

  emitLog({ level: 'info', event: 'ai_generated', requestId: opts.requestId });
  return {
    questions: gen.questions,
    quotaType,
    quotaLimit: quotaConfig.limit,
    groundedInPastTranscripts,
    contextQuestionCount: selectedQs.length,
  };
}
