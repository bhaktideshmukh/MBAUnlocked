import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createRequestId, logEvent, withTimeout } from '@/lib/errors';

export const dynamic = 'force-dynamic';
const HEALTH_DB_TIMEOUT_MS = 3_000;

export async function GET(req: Request) {
  const startedAt = Date.now();
  const requestId = createRequestId(req);
  const aiStatus: 'configured' | 'not_configured' =
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0
      ? 'configured'
      : 'not_configured';

  try {
    await withTimeout(prisma.$queryRaw`SELECT 1`, HEALTH_DB_TIMEOUT_MS, 'Health DB check');

    const latencyMs = Date.now() - startedAt;
    logEvent({
      level: 'info',
      requestId,
      route: '/api/health',
      method: 'GET',
      status: 200,
      latencyMs,
    });

    return NextResponse.json(
      {
        status: 'ok',
        checks: { db: 'ok', ai: aiStatus },
        timestamp: new Date().toISOString(),
      },
      { status: 200, headers: { 'x-request-id': requestId, 'Cache-Control': 'no-store' } }
    );
  } catch {
    const latencyMs = Date.now() - startedAt;
    logEvent({
      level: 'error',
      requestId,
      route: '/api/health',
      method: 'GET',
      status: 503,
      latencyMs,
      code: 'SERVICE_UNAVAILABLE',
    });

    return NextResponse.json(
      {
        status: 'degraded',
        checks: { db: 'error', ai: aiStatus },
        requestId,
        timestamp: new Date().toISOString(),
      },
      { status: 503, headers: { 'x-request-id': requestId, 'Cache-Control': 'no-store' } }
    );
  }
}
