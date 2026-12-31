import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/auth';
import { deleteUserAccount } from '@/lib/account-service';

export async function DELETE(req: Request) {
  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const user = await getAuthenticatedUser();
  const forwarded = req.headers.get('x-forwarded-for');
  const clientIp = forwarded
    ? forwarded.split(',')[0].trim()
    : req.headers.get('x-real-ip') || 'unknown';

  const result = await deleteUserAccount(prisma, user?.id ?? null, body, clientIp);

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  (await cookies()).delete('session');

  return NextResponse.json({
    success: true,
    mode: result.mode,
    affectedTranscripts: result.affectedTranscripts,
    clearedReportEmails: result.clearedReportEmails,
  });
}
