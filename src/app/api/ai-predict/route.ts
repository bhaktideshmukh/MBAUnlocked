import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/auth';
import { extractClientIp } from '@/lib/client-ip';
import {
  apiError,
  createRequestId,
  logEvent,
  readJsonBody,
  withTimeout,
} from '@/lib/errors';
import {
  aiMockRequestSchema,
  INPUT_LIMITS,
  zodIssuesToFieldErrors,
} from '@/lib/schemas';
import { handleAiMockGeneration } from '@/lib/ai-mock-service';
import { isRagEnabled } from '@/lib/env';
import { resolveEmbeddingConfig } from '@/lib/rag/embeddings';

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

  const clientIp = extractClientIp(req.headers);

  try {
    const activeUser = await withTimeout(
      getAuthenticatedUser(),
      AI_DB_TIMEOUT_MS,
      'AI user lookup'
    );

    const ragEnabled = isRagEnabled();
    const embedConfig = ragEnabled ? resolveEmbeddingConfig() : null;
    const rawTopK = Number(process.env.RAG_TOP_K);
    const rawMaxPerTranscript = Number(process.env.RAG_MAX_PER_TRANSCRIPT);

    const result = await handleAiMockGeneration({
      db: prisma,
      input: parsed.data,
      clientIp,
      activeUserId: activeUser?.id ?? null,
      apiKey: process.env.GEMINI_API_KEY,
      model: process.env.GEMINI_MODEL,
      ragEnabled,
      voyageApiKey: process.env.VOYAGE_API_KEY,
      embeddingProvider: embedConfig?.provider,
      embeddingModel: embedConfig?.model,
      embeddingDimension: embedConfig?.dimension,
      topK: Number.isInteger(rawTopK) && rawTopK >= 1 && rawTopK <= 20 ? rawTopK : undefined,
      maxPerTranscript:
        Number.isInteger(rawMaxPerTranscript) && rawMaxPerTranscript >= 1 && rawMaxPerTranscript <= 10
          ? rawMaxPerTranscript
          : undefined,
      requestId,
      log: ({ level, event, requestId: _ignoredReqId, ...metrics }) => {
        void _ignoredReqId;
        logEvent({
          level,
          requestId,
          route,
          method: 'POST',
          status: 200,
          latencyMs: Date.now() - startedAt,
          event,
          ...metrics,
        });
      },
    });

    return NextResponse.json(result, {
      status: 200,
      headers: { 'x-request-id': requestId },
    });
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
