import { validateReportInput } from './validation';

export const REPORT_DAILY_LIMIT = 10;

export interface ReportDbClient {
  transcript: {
    findUnique: (args: {
      where: { id: string };
      select: { id: true; collegeId: true };
    }) => Promise<{ id: string; collegeId: string } | null>;
  };
  ipRateLimit: {
    upsert: (args: {
      where: { ip: string };
      update: Record<string, never>;
      create: { ip: string };
    }) => Promise<{ ip: string; generations: number; lastResetAt: Date }>;
    update: (args: {
      where: { ip: string };
      data: { generations: number; lastResetAt?: Date };
    }) => Promise<unknown>;
  };
  report: {
    create: (args: {
      data: {
        transcriptId: string | null;
        collegeId: string;
        category: string;
        message: string;
        reporterEmail: string | null;
        status: string;
      };
      select: { id: true; status: true };
    }) => Promise<{ id: string; status: string }>;
  };
}

export type SubmitReportResult =
  | { ok: true; status: 201; id: string; reportStatus: string }
  | {
      ok: false;
      status: 400 | 404 | 429 | 500;
      error: string;
      fieldErrors?: Record<string, string>;
    };

/**
 * Validates, rate-limits (via existing IpRateLimit table with a `report:` key prefix),
 * verifies any provided `transcriptId` exists and matches `collegeId`,
 * and persists a transcript report as PENDING.
 * Returns success ONLY after the DB insert succeeds.
 */
export async function submitReport(
  db: ReportDbClient,
  rawBody: Record<string, unknown>,
  clientIp: string,
  now: Date = new Date()
): Promise<SubmitReportResult> {
  const validation = validateReportInput(rawBody);
  if (!validation.valid || !validation.data) {
    return {
      ok: false,
      status: 400,
      error: validation.formError || 'Invalid report submission.',
      fieldErrors: validation.fieldErrors,
    };
  }

  const rateLimitKey = `report:${clientIp || 'unknown'}`;

  try {
    if (validation.data.transcriptId) {
      const transcript = await db.transcript.findUnique({
        where: { id: validation.data.transcriptId },
        select: { id: true, collegeId: true },
      });

      if (!transcript) {
        return {
          ok: false,
          status: 404,
          error: 'The referenced transcript could not be found.',
          fieldErrors: { transcriptId: 'Referenced transcript does not exist.' },
        };
      }

      if (transcript.collegeId !== validation.data.collegeId) {
        return {
          ok: false,
          status: 400,
          error: 'The referenced transcript does not belong to the selected college.',
          fieldErrors: { transcriptId: 'Transcript college mismatch.' },
        };
      }
    }

    const rateLimit = await db.ipRateLimit.upsert({
      where: { ip: rateLimitKey },
      update: {},
      create: { ip: rateLimitKey },
    });

    const isSameDay = now.toDateString() === new Date(rateLimit.lastResetAt).toDateString();
    const currentCount = isSameDay ? rateLimit.generations : 0;

    if (currentCount >= REPORT_DAILY_LIMIT) {
      return {
        ok: false,
        status: 429,
        error: 'You have reached the daily limit for reports. Please try again tomorrow.',
      };
    }

    const created = await db.report.create({
      data: {
        transcriptId: validation.data.transcriptId,
        collegeId: validation.data.collegeId,
        category: validation.data.category,
        message: validation.data.message,
        reporterEmail: validation.data.reporterEmail,
        status: 'PENDING',
      },
      select: { id: true, status: true },
    });

    await db.ipRateLimit.update({
      where: { ip: rateLimitKey },
      data: {
        generations: currentCount + 1,
        lastResetAt: isSameDay ? undefined : now,
      },
    });

    return {
      ok: true,
      status: 201,
      id: created.id,
      reportStatus: created.status,
    };
  } catch (err) {
    console.error('Failed to persist report:', err);
    return {
      ok: false,
      status: 500,
      error: 'Could not save your report right now. Please try again.',
    };
  }
}
