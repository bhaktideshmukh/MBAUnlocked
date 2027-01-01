import { z } from 'zod';
import { COLLEGES } from './data';

const COLLEGE_ID_SET = new Set(COLLEGES.map((c) => c.id));

export const adminModerationActionSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('APPROVE'),
      transcriptId: z.string().trim().min(1).max(100),
      reason: z.string().trim().max(500).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('REJECT'),
      transcriptId: z.string().trim().min(1).max(100),
      reason: z.string().trim().min(3, 'A rejection reason is required.').max(500),
    })
    .strict(),
  z
    .object({
      action: z.literal('EDIT_APPROVE'),
      transcriptId: z.string().trim().min(1).max(100),
      reason: z.string().trim().max(500).optional(),
      updates: z
        .object({
          collegeId: z
            .string()
            .trim()
            .refine((id) => COLLEGE_ID_SET.has(id), 'Invalid collegeId.')
            .optional(),
          verdict: z.enum(['Converted', 'Waitlisted', 'Rejected', 'Unknown', 'NA']).optional(),
          catPercentile: z.string().trim().max(20).optional(),
          gradField: z.string().trim().max(120).optional(),
          fullText: z.string().trim().min(20).max(30000).optional(),
          piiRedactionStatus: z.enum(['NOT_CHECKED', 'CHECKED', 'REDACTED']).optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      action: z.literal('TAKEDOWN'),
      transcriptId: z.string().trim().min(1).max(100),
      reason: z.string().trim().min(3, 'A takedown reason is required.').max(500),
    })
    .strict(),
  z
    .object({
      action: z.literal('REPORT_RESOLVE'),
      reportId: z.string().trim().min(1).max(100),
      reason: z.string().trim().max(500).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('REPORT_DISMISS'),
      reportId: z.string().trim().min(1).max(100),
      reason: z.string().trim().max(500).optional(),
    })
    .strict(),
]);

export type AdminModerationActionInput = z.infer<typeof adminModerationActionSchema>;

export interface ModerationTxClient {
  transcript: {
    findUnique: (args: { where: { id: string }; select: { id: true; moderationStatus: true } }) => Promise<{ id: string; moderationStatus: string } | null>;
    update: (args: { where: { id: string }; data: Record<string, unknown> }) => Promise<unknown>;
  };
  report: {
    findUnique: (args: { where: { id: string }; select: { id: true; status: true } }) => Promise<{ id: string; status: string } | null>;
    update: (args: { where: { id: string }; data: Record<string, unknown> }) => Promise<unknown>;
  };
  moderationAuditLog: {
    create: (args: {
      data: {
        targetType: string;
        targetId: string;
        action: string;
        actorUserId: string;
        reason: string | null;
        metadata?: Record<string, unknown> | null;
      };
    }) => Promise<unknown>;
  };
}

export interface ModerationDbClient {
  $transaction: <T>(fn: (tx: ModerationTxClient) => Promise<T>) => Promise<T>;
}

export type ModerationActionResult =
  | { ok: true; status: 200; action: string; targetId: string }
  | { ok: false; status: 400 | 401 | 403 | 404 | 500; code: 'VALIDATION_ERROR' | 'UNAUTHORIZED' | 'FORBIDDEN' | 'NOT_FOUND' | 'INTERNAL_ERROR'; message: string };

/**
 * Applies an admin moderation action inside a DB transaction and records
 * an immutable ModerationAuditLog entry with actorUserId + timestamp.
 */
export async function executeModerationAction(
  db: ModerationDbClient,
  actor: { id: string; role: string } | null,
  rawBody: unknown,
  now: Date = new Date()
): Promise<ModerationActionResult> {
  if (!actor) {
    return { ok: false, status: 401, code: 'UNAUTHORIZED', message: 'Authentication required.' };
  }
  if (actor.role !== 'ADMIN') {
    return { ok: false, status: 403, code: 'FORBIDDEN', message: 'Admin access required.' };
  }

  const parsed = adminModerationActionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message || 'Invalid moderation request.',
    };
  }

  const input = parsed.data;

  try {
    return await db.$transaction(async (tx) => {
      if (input.action === 'REPORT_RESOLVE' || input.action === 'REPORT_DISMISS') {
        const existing = await tx.report.findUnique({
          where: { id: input.reportId },
          select: { id: true, status: true },
        });
        if (!existing) {
          return { ok: false, status: 404, code: 'NOT_FOUND', message: 'Report not found.' };
        }

        const nextStatus = input.action === 'REPORT_RESOLVE' ? 'RESOLVED' : 'DISMISSED';
        await tx.report.update({
          where: { id: input.reportId },
          data: {
            status: nextStatus,
            resolvedById: actor.id,
            resolvedAt: now,
            resolutionNote: input.reason ?? null,
          },
        });
        await tx.moderationAuditLog.create({
          data: {
            targetType: 'REPORT',
            targetId: input.reportId,
            action: input.action,
            actorUserId: actor.id,
            reason: input.reason ?? null,
            metadata: { previousStatus: existing.status, nextStatus },
          },
        });
        return { ok: true, status: 200, action: input.action, targetId: input.reportId };
      }

      const existing = await tx.transcript.findUnique({
        where: { id: input.transcriptId },
        select: { id: true, moderationStatus: true },
      });
      if (!existing) {
        return { ok: false, status: 404, code: 'NOT_FOUND', message: 'Transcript not found.' };
      }

      if (input.action === 'APPROVE') {
        await tx.transcript.update({
          where: { id: input.transcriptId },
          data: {
            moderationStatus: 'APPROVED',
            moderatedById: actor.id,
            moderatedAt: now,
            moderationReason: input.reason ?? null,
            takenDownAt: null,
            takenDownReason: null,
          },
        });
      } else if (input.action === 'REJECT') {
        await tx.transcript.update({
          where: { id: input.transcriptId },
          data: {
            moderationStatus: 'REJECTED',
            moderatedById: actor.id,
            moderatedAt: now,
            moderationReason: input.reason,
          },
        });
      } else if (input.action === 'EDIT_APPROVE') {
        await tx.transcript.update({
          where: { id: input.transcriptId },
          data: {
            ...input.updates,
            moderationStatus: 'APPROVED',
            moderatedById: actor.id,
            moderatedAt: now,
            moderationReason: input.reason ?? null,
            takenDownAt: null,
            takenDownReason: null,
          },
        });
      } else if (input.action === 'TAKEDOWN') {
        await tx.transcript.update({
          where: { id: input.transcriptId },
          data: {
            moderationStatus: 'TAKEN_DOWN',
            moderatedById: actor.id,
            moderatedAt: now,
            takenDownAt: now,
            takenDownReason: input.reason,
          },
        });
      }

      await tx.moderationAuditLog.create({
        data: {
          targetType: 'TRANSCRIPT',
          targetId: input.transcriptId,
          action: input.action,
          actorUserId: actor.id,
          reason: input.reason ?? null,
          metadata: {
            previousStatus: existing.moderationStatus,
            ...(input.action === 'EDIT_APPROVE' ? { updatedFields: Object.keys(input.updates) } : {}),
          },
        },
      });

      return { ok: true, status: 200, action: input.action, targetId: input.transcriptId };
    });
  } catch {
    return {
      ok: false,
      status: 500,
      code: 'INTERNAL_ERROR',
      message: 'Moderation action failed. Please try again.',
    };
  }
}
