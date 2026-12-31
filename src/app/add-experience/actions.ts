'use server';

import { prisma } from '@/lib/prisma';
import { validateExperienceSubmission } from '@/lib/validation';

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

  const validation = validateExperienceSubmission(formDataRaw || {});
  if (!validation.valid || !validation.data) {
    return {
      error: validation.formError || 'Please fix the highlighted fields before submitting.',
      fieldErrors: validation.fieldErrors,
    };
  }

  try {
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
      },
    });

    return { success: true, id: newTranscript.id };
  } catch (error: unknown) {
    console.error('Error adding experience:', error);
    return {
      error: 'Could not save your experience right now. Please try again.',
    };
  }
}
