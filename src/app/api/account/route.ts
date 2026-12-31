import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser, SESSION_COOKIE_NAME } from '@/lib/auth';
import { deleteUserAccount } from '@/lib/account-service';
import { extractClientIp } from '@/lib/client-ip';
import { apiError, createRequestId, logEvent, readJsonBody } from '@/lib/errors';
import { INPUT_LIMITS } from '@/lib/schemas';

export async function DELETE(req: Request) {
  const startedAt = Date.now();
  const requestId = createRequestId(req);
  const route = '/api/account';

  const bodyRes = await readJsonBody(req, INPUT_LIMITS.accountDeleteBodyBytes);
  if (!bodyRes.ok) {
    logEvent({
      level: 'warn',
      requestId,
      route,
      method: 'DELETE',
      status: bodyRes.status,
      latencyMs: Date.now() - startedAt,
      code: bodyRes.code,
    });
    return apiError(bodyRes.status, bodyRes.code, bodyRes.message, requestId);
  }

  const user = await getAuthenticatedUser();
  const clientIp = extractClientIp(req.headers);

  const result = await deleteUserAccount(prisma, user?.id ?? null, bodyRes.data, clientIp);

  if (!result.ok) {
    logEvent({
      level: result.status >= 500 ? 'error' : 'warn',
      requestId,
      route,
      method: 'DELETE',
      status: result.status,
      latencyMs: Date.now() - startedAt,
      code: result.code,
    });
    return apiError(
      result.status,
      result.code,
      result.error,
      requestId,
      undefined,
      result.retryAfterSeconds ? { 'Retry-After': String(result.retryAfterSeconds) } : undefined
    );
  }

  (await cookies()).delete(SESSION_COOKIE_NAME);

  logEvent({
    level: 'info',
    requestId,
    route,
    method: 'DELETE',
    status: 200,
    latencyMs: Date.now() - startedAt,
  });

  return NextResponse.json(
    {
      success: true,
      mode: result.mode,
      affectedTranscripts: result.affectedTranscripts,
      clearedReportEmails: result.clearedReportEmails,
    },
    { status: 200, headers: { 'x-request-id': requestId } }
  );
}
