import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { submitReport } from '@/lib/report-service';

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json(
        { error: 'Invalid JSON body.' },
        { status: 400 }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON body.' },
      { status: 400 }
    );
  }

  const forwarded = req.headers.get('x-forwarded-for');
  const clientIp = forwarded
    ? forwarded.split(',')[0].trim()
    : req.headers.get('x-real-ip') || 'unknown';

  const result = await submitReport(prisma, body, clientIp);

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, fieldErrors: result.fieldErrors },
      { status: result.status }
    );
  }

  return NextResponse.json(
    {
      success: true,
      id: result.id,
      status: result.reportStatus,
    },
    { status: 201 }
  );
}
