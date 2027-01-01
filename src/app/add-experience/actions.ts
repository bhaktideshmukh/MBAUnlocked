'use server';

import { headers } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/auth';
import { extractClientIp } from '@/lib/client-ip';
import { consumeAtomicQuota, rateLimitKeys, RATE_LIMITS } from '@/lib/rate-limit';
import { submissionSchema, zodIssuesToFieldErrors } from '@/lib/schemas';
import { validateExperienceSubmission } from '@/lib/validation';
import { createRequestId, logEvent } from '@/lib/errors';
import { deriveInterviewSeasonFields } from '@/lib/moderation';

export interface AddExperienceResult {
  success?: boolean;
  id?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
}

export async function addExperienceAction(
  formDataRaw: Record<string, unknown>,
  _unused?: unknown
): Promise<AddExperienceResult> {
  void _unused;
  const startedAt = Date.now();
  const requestId = createRequestId();

  const schemaCheck = submissionSchema.safeParse(formDataRaw || {});
  if (!schemaCheck.success) {
    return {
      error: schemaCheck.error.issues[0]?.message || 'Please fix the highlighted fields before submitting.',
      fieldErrors: zodIssuesToFieldErrors(schemaCheck.error),
    };
  }

  const validation = validateExperienceSubmission(schemaCheck.data);
  if (!validation.valid || !validation.data) {
    return {
      error: validation.formError || 'Please fix the highlighted fields before submitting.',
      fieldErrors: validation.fieldErrors,
    };
  }

  try {
    let clientIp = 'unknown';
    try {
      const hdrs = await headers();
      clientIp = extractClientIp(hdrs);
    } catch {
      clientIp = 'unknown';
    }

    const activeUser = await getAuthenticatedUser();

    const ipQuota = await consumeAtomicQuota(
      prisma,
      rateLimitKeys('submit:ip', clientIp),
      RATE_LIMITS.submitPerIp.limit,
      RATE_LIMITS.submitPerIp.windowMs
    );
    if (!ipQuota.allowed) {
      logEvent({
        level: 'warn',
        requestId,
        route: 'action:addExperience',
        method: 'POST',
        status: 429,
        latencyMs: Date.now() - startedAt,
        code: 'RATE_LIMITED',
      });
      return { error: 'Daily submission limit reached. Please try again tomorrow.' };
    }

    if (activeUser) {
      const userQuota = await consumeAtomicQuota(
        prisma,
        rateLimitKeys('submit:user', activeUser.id),
        RATE_LIMITS.submitPerUser.limit,
        RATE_LIMITS.submitPerUser.windowMs
      );
      if (!userQuota.allowed) {
        return { error: 'Daily submission limit reached for your account. Please try again tomorrow.' };
      }
    }

    const linkUser = !validation.data.anonymous && activeUser ? activeUser.id : null;
    const { interviewSeason, interviewYear } = deriveInterviewSeasonFields(validation.data.date);

    // New community submissions ALWAYS enter as PENDING and are hidden until approved.
    const newTranscript = await prisma.transcript.create({
      data: {
        collegeId: validation.data.collegeId,
        category: validation.data.category,
        gradField: validation.data.gradField,
        gender: validation.data.gender,
        catPercentile: validation.data.catPercentile,
        workExperience: validation.data.workExperience,
        companyName: validation.data.companyName,
        hasMasters: validation.data.hasMasters,
        panelSize: validation.data.panelSize,
        date: validation.data.date,
        verdict: validation.data.verdict,
        anonymous: validation.data.anonymous,
        contactInfo: validation.data.contactInfo,
        fullText: validation.data.fullText,
        sourceType: 'COMMUNITY',
        moderationStatus: 'PENDING',
        piiRedactionStatus: 'NOT_CHECKED',
        interviewSeason,
        interviewYear,
        userId: linkUser,
      },
    });

    logEvent({
      level: 'info',
      requestId,
      route: 'action:addExperience',
      method: 'POST',
      status: 201,
      latencyMs: Date.now() - startedAt,
    });

    return { success: true, id: newTranscript.id };
  } catch {
    logEvent({
      level: 'error',
      requestId,
      route: 'action:addExperience',
      method: 'POST',
      status: 500,
      latencyMs: Date.now() - startedAt,
      code: 'INTERNAL_ERROR',
    });
    return {
      error: 'Could not save your experience right now. Please try again.',
    };
  }
}
