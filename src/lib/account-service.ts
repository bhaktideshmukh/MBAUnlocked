import bcrypt from 'bcryptjs';
import { accountDeleteSchema } from './schemas';
import { consumeAtomicQuota, rateLimitKeys, RATE_LIMITS, type AtomicRateLimitDb } from './rate-limit';

export const ACCOUNT_DELETE_DAILY_LIMIT = RATE_LIMITS.deletePerIp.limit;

export type AccountDeletionMode = 'account-only' | 'account-and-transcripts';

export interface AccountTxClient {
  transcript: {
    updateMany: (args: {
      where: { userId: string };
      data: { userId: null; anonymous: true; contactInfo: null };
    }) => Promise<{ count: number }>;
    deleteMany: (args: { where: { userId: string } }) => Promise<{ count: number }>;
  };
  report: {
    updateMany: (args: {
      where: { reporterEmail: { equals: string; mode: 'insensitive' } };
      data: { reporterEmail: null };
    }) => Promise<{ count: number }>;
  };
  user: {
    delete: (args: { where: { id: string } }) => Promise<unknown>;
  };
}

export interface AccountDbClient extends AtomicRateLimitDb {
  user: {
    findUnique: (args: {
      where: { id: string };
      select: { id: true; email: true; passwordHash: true };
    }) => Promise<{ id: string; email: string; passwordHash: string } | null>;
  };
  $transaction: <T>(fn: (tx: AccountTxClient) => Promise<T>) => Promise<T>;
}

export type DeleteAccountResult =
  | {
      ok: true;
      status: 200;
      mode: AccountDeletionMode;
      affectedTranscripts: number;
      clearedReportEmails: number;
    }
  | {
      ok: false;
      status: 400 | 401 | 404 | 429 | 500;
      code: 'VALIDATION_ERROR' | 'UNAUTHORIZED' | 'NOT_FOUND' | 'RATE_LIMITED' | 'INTERNAL_ERROR';
      error: string;
      retryAfterSeconds?: number;
    };

/**
 * Deletes only the authenticated owner's account after strict Zod validation,
 * atomic IP rate limiting, explicit mode selection, and password re-entry.
 */
export async function deleteUserAccount(
  db: AccountDbClient,
  authenticatedUserId: string | null,
  rawBody: unknown,
  clientIp: string,
  now: Date = new Date()
): Promise<DeleteAccountResult> {
  if (!authenticatedUserId) {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHORIZED',
      error: 'Authentication required.',
    };
  }

  const parsed = accountDeleteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: parsed.error.issues[0]?.message || 'Invalid account deletion request.',
    };
  }

  const { mode, password } = parsed.data;

  try {
    const quota = await consumeAtomicQuota(
      db,
      rateLimitKeys('delete', clientIp || 'unknown'),
      RATE_LIMITS.deletePerIp.limit,
      RATE_LIMITS.deletePerIp.windowMs,
      now
    );

    if (!quota.allowed) {
      return {
        ok: false,
        status: 429,
        code: 'RATE_LIMITED',
        error: 'Too many account deletion attempts today. Please try again tomorrow.',
        retryAfterSeconds: quota.retryAfterSeconds,
      };
    }

    const user = await db.user.findUnique({
      where: { id: authenticatedUserId },
      select: { id: true, email: true, passwordHash: true },
    });

    if (!user) {
      return {
        ok: false,
        status: 404,
        code: 'NOT_FOUND',
        error: 'Account not found.',
      };
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatches) {
      return {
        ok: false,
        status: 401,
        code: 'UNAUTHORIZED',
        error: 'Incorrect password. Deletion cancelled.',
      };
    }

    const summary = await db.$transaction(async (tx) => {
      let affectedTranscripts = 0;
      if (mode === 'account-only') {
        const res = await tx.transcript.updateMany({
          where: { userId: user.id },
          data: { userId: null, anonymous: true, contactInfo: null },
        });
        affectedTranscripts = res.count;
      } else {
        const res = await tx.transcript.deleteMany({
          where: { userId: user.id },
        });
        affectedTranscripts = res.count;
      }

      const clearedReports = await tx.report.updateMany({
        where: { reporterEmail: { equals: user.email, mode: 'insensitive' } },
        data: { reporterEmail: null },
      });

      await tx.user.delete({ where: { id: user.id } });

      return {
        affectedTranscripts,
        clearedReportEmails: clearedReports.count,
      };
    });

    return {
      ok: true,
      status: 200,
      mode,
      affectedTranscripts: summary.affectedTranscripts,
      clearedReportEmails: summary.clearedReportEmails,
    };
  } catch {
    return {
      ok: false,
      status: 500,
      code: 'INTERNAL_ERROR',
      error: 'Could not delete your account right now. Please try again.',
    };
  }
}
