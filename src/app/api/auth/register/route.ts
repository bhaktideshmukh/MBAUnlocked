import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { encrypt, getSessionCookieOptions, SESSION_COOKIE_NAME } from '@/lib/auth';
import { registerUserAccount } from '@/lib/auth-service';
import { extractClientIp } from '@/lib/client-ip';
import { apiError, createRequestId, logEvent, readJsonBody } from '@/lib/errors';
import { INPUT_LIMITS } from '@/lib/schemas';

export async function POST(req: Request) {
  const startedAt = Date.now();
  const requestId = createRequestId(req);
  const route = '/api/auth/register';

  const bodyRes = await readJsonBody(req, INPUT_LIMITS.authBodyBytes);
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
  const result = await registerUserAccount(prisma, bodyRes.data, clientIp);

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
      result.message,
      requestId,
      result.fieldErrors,
      result.retryAfterSeconds ? { 'Retry-After': String(result.retryAfterSeconds) } : undefined
    );
  }

  try {
    const session = await encrypt(result.user);
    (await cookies()).set(SESSION_COOKIE_NAME, session, getSessionCookieOptions());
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
    return apiError(500, 'INTERNAL_ERROR', 'Could not create session. Please try again.', requestId);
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
    { user: result.user },
    { status: 201, headers: { 'x-request-id': requestId } }
  );
}
