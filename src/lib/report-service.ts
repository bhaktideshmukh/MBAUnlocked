import { reportRequestSchema, zodIssuesToFieldErrors } from './schemas';
import { consumeAtomicQuota, rateLimitKeys, RATE_LIMITS, type AtomicRateLimitDb } from './rate-limit';

export const REPORT_DAILY_LIMIT = RATE_LIMITS.reportPerIp.limit;

export interface ReportDbClient extends AtomicRateLimitDb {
  transcript: {
    findUnique: (args: {
      where: { id: string };
      select: { id: true; collegeId: true };
    }) => Promise<{ id: string; collegeId: string } | null>;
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
      code: 'VALIDATION_ERROR' | 'NOT_FOUND' | 'RATE_LIMITED' | 'INTERNAL_ERROR';
      error: string;
      fieldErrors?: Record<string, string>;
      retryAfterSeconds?: number;
    };

/**
 * Validates via strict Zod schema, checks referenced transcriptId/collegeId,
 * atomically enforces per-IP daily quota, and persists a PENDING report.
 */
export async function submitReport(
  db: ReportDbClient,
  rawBody: unknown,
  clientIp: string,
  now: Date = new Date()
): Promise<SubmitReportResult> {
  const parsed = reportRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: 'Please fix the highlighted fields before submitting.',
      fieldErrors: zodIssuesToFieldErrors(parsed.error),
    };
  }

  const data = parsed.data;
  const transcriptId = data.transcriptId ? data.transcriptId.trim() || null : null;

  try {
    if (transcriptId) {
      const transcript = await db.transcript.findUnique({
        where: { id: transcriptId },
        select: { id: true, collegeId: true },
      });

      if (!transcript) {
        return {
          ok: false,
          status: 404,
          code: 'NOT_FOUND',
          error: 'The referenced transcript could not be found.',
          fieldErrors: { transcriptId: 'Referenced transcript does not exist.' },
        };
      }

      if (transcript.collegeId !== data.collegeId) {
        return {
          ok: false,
          status: 400,
          code: 'VALIDATION_ERROR',
          error: 'The referenced transcript does not belong to the selected college.',
          fieldErrors: { transcriptId: 'Transcript college mismatch.' },
        };
      }
    }

    const quota = await consumeAtomicQuota(
      db,
      rateLimitKeys('report', clientIp || 'unknown'),
      RATE_LIMITS.reportPerIp.limit,
      RATE_LIMITS.reportPerIp.windowMs,
      now
    );

    if (!quota.allowed) {
      return {
        ok: false,
        status: 429,
        code: 'RATE_LIMITED',
        error: 'You have reached the daily limit for reports. Please try again tomorrow.',
        retryAfterSeconds: quota.retryAfterSeconds,
      };
    }

    const created = await db.report.create({
      data: {
        transcriptId,
        collegeId: data.collegeId,
        category: data.category,
        message: data.message,
        reporterEmail: data.reporterEmail,
        status: 'PENDING',
      },
      select: { id: true, status: true },
    });

    return {
      ok: true,
      status: 201,
      id: created.id,
      reportStatus: created.status,
    };
  } catch {
    return {
      ok: false,
      status: 500,
      code: 'INTERNAL_ERROR',
      error: 'Could not save your report right now. Please try again.',
    };
  }
}
