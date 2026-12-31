import bcrypt from 'bcryptjs';

export const ACCOUNT_DELETE_DAILY_LIMIT = 5;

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

export interface AccountDbClient {
  user: {
    findUnique: (args: {
      where: { id: string };
      select: { id: true; email: true; passwordHash: true };
    }) => Promise<{ id: string; email: string; passwordHash: string } | null>;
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
      error: string;
    };

/**
 * Deletes only the authenticated owner's account after rate limiting,
 * explicit mode selection (no destructive default), and password re-entry.
 *
 * Table handling:
 * - User: deleted in both modes.
 * - Transcript (+ QuestionAnswer):
 *   - 'account-only': unlinked (userId = null), anonymous = true, contactInfo = null.
 *   - 'account-and-transcripts': deleted (QuestionAnswer cascades via FK).
 * - Report: reporterEmail cleared where it matches the deleted user's email;
 *   report record itself is retained for moderation integrity.
 * - AiPredictionCache: contains SHA-256 profileHash only (no userId/email); unchanged.
 * - IpRateLimit: keyed by IP only (may be shared across NAT); unchanged except delete quota.
 */
export async function deleteUserAccount(
  db: AccountDbClient,
  authenticatedUserId: string | null,
  rawBody: Record<string, unknown>,
  clientIp: string,
  now: Date = new Date()
): Promise<DeleteAccountResult> {
  if (!authenticatedUserId) {
    return { ok: false, status: 401, error: 'Authentication required.' };
  }

  const mode = rawBody.mode;
  if (mode !== 'account-only' && mode !== 'account-and-transcripts') {
    return {
      ok: false,
      status: 400,
      error: 'Please explicitly choose what to delete before confirming.',
    };
  }

  const password = typeof rawBody.password === 'string' ? rawBody.password : '';
  if (!password) {
    return {
      ok: false,
      status: 400,
      error: 'Please re-enter your password to confirm account deletion.',
    };
  }

  const rateLimitKey = `delete:${clientIp || 'unknown'}`;

  try {
    const rateLimit = await db.ipRateLimit.upsert({
      where: { ip: rateLimitKey },
      update: {},
      create: { ip: rateLimitKey },
    });

    const isSameDay = now.toDateString() === new Date(rateLimit.lastResetAt).toDateString();
    const currentCount = isSameDay ? rateLimit.generations : 0;

    if (currentCount >= ACCOUNT_DELETE_DAILY_LIMIT) {
      return {
        ok: false,
        status: 429,
        error: 'Too many account deletion attempts today. Please try again tomorrow.',
      };
    }

    await db.ipRateLimit.update({
      where: { ip: rateLimitKey },
      data: {
        generations: currentCount + 1,
        lastResetAt: isSameDay ? undefined : now,
      },
    });

    const user = await db.user.findUnique({
      where: { id: authenticatedUserId },
      select: { id: true, email: true, passwordHash: true },
    });

    if (!user) {
      return { ok: false, status: 404, error: 'Account not found.' };
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatches) {
      return { ok: false, status: 401, error: 'Incorrect password. Deletion cancelled.' };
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
  } catch (err) {
    console.error('Account deletion failed:', err);
    return {
      ok: false,
      status: 500,
      error: 'Could not delete your account right now. Please try again.',
    };
  }
}
