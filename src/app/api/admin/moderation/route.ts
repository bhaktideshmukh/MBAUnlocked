import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/auth';
import { findDuplicateCandidateIds } from '@/lib/moderation';
import { executeModerationAction } from '@/lib/moderation-service';
import { apiError, createRequestId, logEvent, readJsonBody } from '@/lib/errors';

const MODERATION_BODY_MAX_BYTES = 64 * 1024;

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const startedAt = Date.now();
  const requestId = createRequestId(req);
  const route = '/api/admin/moderation';

  const user = await getAuthenticatedUser();
  if (!user) {
    return apiError(401, 'UNAUTHORIZED', 'Authentication required.', requestId);
  }
  if (user.role !== 'ADMIN') {
    logEvent({
      level: 'warn',
      requestId,
      route,
      method: 'GET',
      status: 403,
      latencyMs: Date.now() - startedAt,
      code: 'FORBIDDEN',
    });
    return apiError(403, 'FORBIDDEN', 'Admin access required.', requestId);
  }

  try {
    const [pendingTranscripts, allTranscriptsForDup, openReports, recentLogs] = await Promise.all([
      prisma.transcript.findMany({
        where: { moderationStatus: 'PENDING' },
        include: { questions: { orderBy: { position: 'asc' } } },
        orderBy: { createdAt: 'asc' },
        take: 100,
      }),
      prisma.transcript.findMany({
        select: { id: true, collegeId: true, interviewYear: true, fullText: true },
      }),
      prisma.report.findMany({
        where: { status: 'PENDING' },
        orderBy: { createdAt: 'asc' },
        take: 100,
      }),
      prisma.moderationAuditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
    ]);

    const enrichedPending = pendingTranscripts.map((t) => ({
      ...t,
      date: t.date.toISOString(),
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
      duplicateCandidateIds: findDuplicateCandidateIds(t, allTranscriptsForDup),
    }));

    logEvent({
      level: 'info',
      requestId,
      route,
      method: 'GET',
      status: 200,
      latencyMs: Date.now() - startedAt,
    });

    return NextResponse.json(
      {
        pendingTranscripts: enrichedPending,
        openReports,
        recentLogs,
      },
      { status: 200, headers: { 'x-request-id': requestId, 'Cache-Control': 'no-store' } }
    );
  } catch {
    logEvent({
      level: 'error',
      requestId,
      route,
      method: 'GET',
      status: 500,
      latencyMs: Date.now() - startedAt,
      code: 'INTERNAL_ERROR',
    });
    return apiError(500, 'INTERNAL_ERROR', 'Could not load moderation queue.', requestId);
  }
}

export async function POST(req: Request) {
  const startedAt = Date.now();
  const requestId = createRequestId(req);
  const route = '/api/admin/moderation';

  const user = await getAuthenticatedUser();
  if (!user) {
    return apiError(401, 'UNAUTHORIZED', 'Authentication required.', requestId);
  }
  if (user.role !== 'ADMIN') {
    logEvent({
      level: 'warn',
      requestId,
      route,
      method: 'POST',
      status: 403,
      latencyMs: Date.now() - startedAt,
      code: 'FORBIDDEN',
    });
    return apiError(403, 'FORBIDDEN', 'Admin access required.', requestId);
  }

  const bodyRes = await readJsonBody(req, MODERATION_BODY_MAX_BYTES);
  if (!bodyRes.ok) {
    return apiError(bodyRes.status, bodyRes.code, bodyRes.message, requestId);
  }

  const result = await executeModerationAction(
    prisma as unknown as Parameters<typeof executeModerationAction>[0],
    user,
    bodyRes.data
  );

  if (!result.ok) {
    logEvent({
      level: result.status >= 500 ? 'error' : 'warn',
      requestId,
      route,
      method: 'POST',
      status: result.status,
      latencyMs: Date.now() - startedAt,
      code: result.code,
    });
    return apiError(result.status, result.code, result.message, requestId);
  }

  logEvent({
    level: 'info',
    requestId,
    route,
    method: 'POST',
    status: 200,
    latencyMs: Date.now() - startedAt,
    event: `moderation_${result.action.toLowerCase()}`,
  });

  return NextResponse.json(
    { success: true, action: result.action, targetId: result.targetId },
    { status: 200, headers: { 'x-request-id': requestId } }
  );
}
