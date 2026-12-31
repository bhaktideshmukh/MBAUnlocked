import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { submitReport } from '@/lib/report-service';
import { extractClientIp } from '@/lib/client-ip';
import { apiError, createRequestId, logEvent, readJsonBody } from '@/lib/errors';
import { INPUT_LIMITS } from '@/lib/schemas';
import { maybePurgeExpiredRows } from '@/lib/purge';

export async function POST(req: Request) {
  const startedAt = Date.now();
  const requestId = createRequestId(req);
  const route = '/api/report';

  const bodyRes = await readJsonBody(req, INPUT_LIMITS.reportBodyBytes);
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

  const clientIp = extractClientIp(req.headers);
  void maybePurgeExpiredRows(prisma).catch(() => {});
  const result = await submitReport(prisma, bodyRes.data, clientIp);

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
    return apiError(
      result.status,
      result.code,
      result.error,
      requestId,
      result.fieldErrors,
      result.retryAfterSeconds ? { 'Retry-After': String(result.retryAfterSeconds) } : undefined
    );
  }

  logEvent({
    level: 'info',
    requestId,
    route,
    method: 'POST',
    status: 201,
    latencyMs: Date.now() - startedAt,
  });

  return NextResponse.json(
    {
      success: true,
      id: result.id,
      status: result.reportStatus,
    },
    { status: 201, headers: { 'x-request-id': requestId } }
  );
}
