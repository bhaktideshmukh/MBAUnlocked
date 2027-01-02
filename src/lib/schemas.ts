import { z } from 'zod';
import { COLLEGES } from './data';
import {
  ALLOWED_VERDICTS,
  MIN_TRANSCRIPT_LENGTH,
  REPORT_CATEGORIES,
  REPORT_EMAIL_MAX_LENGTH,
  REPORT_MESSAGE_MAX_LENGTH,
  REPORT_MESSAGE_MIN_LENGTH,
} from './validation';

const COLLEGE_ID_SET = new Set(COLLEGES.map((c) => c.id));

export const INPUT_LIMITS = {
  authBodyBytes: 4 * 1024,
  reportBodyBytes: 16 * 1024,
  accountDeleteBodyBytes: 4 * 1024,
  aiBodyBytes: 32 * 1024,
  nameMax: 100,
  emailMax: REPORT_EMAIL_MAX_LENGTH,
  passwordMin: 8,
  passwordMax: 72, // bcrypt silently truncates beyond 72 UTF-8 bytes
  shortFieldMax: 120,
  workExMax: 40,
  percentileMax: 20,
  familyBackgroundMax: 500,
  sopMax: 3000,
  cvTextMax: 8000,
  fullTextMax: 30000,
  contactInfoMax: 200,
} as const;

export const normalizedEmailSchema = z
  .string()
  .trim()
  .min(1, 'Email is required.')
  .max(INPUT_LIMITS.emailMax, 'Email is too long.')
  .email('Enter a valid email address.')
  .transform((val) => val.toLowerCase());

export const registerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Name is required.')
      .max(INPUT_LIMITS.nameMax, `Name must be ${INPUT_LIMITS.nameMax} characters or fewer.`),
    email: normalizedEmailSchema,
    password: z
      .string()
      .min(INPUT_LIMITS.passwordMin, `Password must be at least ${INPUT_LIMITS.passwordMin} characters long.`)
      .max(INPUT_LIMITS.passwordMax, `Password must be ${INPUT_LIMITS.passwordMax} characters or fewer.`)
      .refine((v) => new TextEncoder().encode(v).length <= INPUT_LIMITS.passwordMax, {
        message: 'Password must be 72 bytes or fewer.',
      })
      .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), {
        message: 'Password must include at least one letter and one number.',
      }),
  })
  .strict();

export const loginSchema = z
  .object({
    email: normalizedEmailSchema,
    password: z.string().min(1, 'Password is required.').max(INPUT_LIMITS.passwordMax),
  })
  .strict();

export const collegeIdSchema = z
  .string()
  .trim()
  .refine((id) => COLLEGE_ID_SET.has(id), 'Please select a valid college or admission route.');

const optionalShortString = z
  .string()
  .trim()
  .max(INPUT_LIMITS.shortFieldMax)
  .optional()
  .default('');

export const aiMockRequestSchema = z
  .object({
    collegeId: collegeIdSchema,
    targetCollege: z.string().trim().max(120).optional(),
    category: optionalShortString,
    gradField: optionalShortString,
    gender: optionalShortString,
    workEx: z.string().trim().max(INPUT_LIMITS.workExMax).optional().default(''),
    companyName: optionalShortString,
    location: optionalShortString,
    familyBackground: z
      .string()
      .trim()
      .max(INPUT_LIMITS.familyBackgroundMax, `Family background must be ${INPUT_LIMITS.familyBackgroundMax} characters or fewer.`)
      .optional()
      .default(''),
    catPercentile: z.string().trim().max(INPUT_LIMITS.percentileMax).optional().default(''),
    stream: optionalShortString,
    ugCollege: optionalShortString,
    academicScores: optionalShortString,
    sop: z
      .string()
      .trim()
      .max(INPUT_LIMITS.sopMax, `SOP text must be ${INPUT_LIMITS.sopMax} characters or fewer.`)
      .optional()
      .default(''),
    cvText: z
      .string()
      .trim()
      .max(INPUT_LIMITS.cvTextMax, `Resume/CV text must be ${INPUT_LIMITS.cvTextMax} characters or fewer.`)
      .optional()
      .default(''),
    consent: z.literal(true, {
      message: 'Please confirm consent to send your inputs to Google Gemini before generating questions.',
    }),
  })
  .strict();

export type AiMockRequestInput = z.infer<typeof aiMockRequestSchema>;

export const reportRequestSchema = z
  .object({
    transcriptId: z.string().trim().max(100).nullable().optional(),
    collegeId: collegeIdSchema,
    category: z.enum(REPORT_CATEGORIES, {
      message: 'Please choose a valid reason category.',
    }),
    message: z
      .string()
      .trim()
      .min(REPORT_MESSAGE_MIN_LENGTH, `Please provide at least ${REPORT_MESSAGE_MIN_LENGTH} characters of detail.`)
      .max(REPORT_MESSAGE_MAX_LENGTH, `Message must be ${REPORT_MESSAGE_MAX_LENGTH} characters or fewer.`),
    reporterEmail: z
      .union([normalizedEmailSchema, z.literal(''), z.null()])
      .optional()
      .transform((val) => (val ? val : null)),
  })
  .strict();

export const accountDeleteSchema = z
  .object({
    mode: z.enum(['account-only', 'account-and-transcripts'], {
      message: 'Please explicitly choose what to delete before confirming.',
    }),
    password: z.string().min(1, 'Please re-enter your password to confirm account deletion.').max(INPUT_LIMITS.passwordMax),
  })
  .strict();

export const submissionSchema = z
  .object({
    name: z.string().trim().max(INPUT_LIMITS.nameMax).optional().default(''),
    collegeId: collegeIdSchema,
    category: optionalShortString,
    gradField: optionalShortString,
    gender: optionalShortString,
    catPercentile: z.string().trim().max(INPUT_LIMITS.percentileMax).optional().default(''),
    workExperience: z.string().trim().max(INPUT_LIMITS.workExMax).optional().default(''),
    companyName: optionalShortString,
    hasMasters: z.union([z.boolean(), z.literal('true'), z.literal('false')]).optional().default(false),
    panelSize: z.union([z.string().trim().max(20), z.number()]),
    date: z.string().trim().min(1).max(20),
    verdict: z.enum(ALLOWED_VERDICTS).optional().default('Unknown'),
    anonymous: z.union([z.boolean(), z.literal('yes'), z.literal('true'), z.literal('false')]).optional().default(false),
    contactInfo: z.string().trim().max(INPUT_LIMITS.contactInfoMax).optional().default(''),
    fullText: z
      .string()
      .trim()
      .min(MIN_TRANSCRIPT_LENGTH, `Transcript must be at least ${MIN_TRANSCRIPT_LENGTH} characters long.`)
      .max(INPUT_LIMITS.fullTextMax, `Transcript must be ${INPUT_LIMITS.fullTextMax} characters or fewer.`),
    consent: z.literal(true, {
      message:
        'Please confirm this is your own experience (or you have permission) and personal identifiers are removed.',
    }),
  })
  .strict();

/**
 * Strict schema for validating Gemini JSON output before returning to clients.
 */
export const geminiQuestionsSchema = z
  .array(z.string().trim().min(5).max(500))
  .min(3)
  .max(15);

/**
 * Strict schema for grounded RAG question output (PR 6b).
 */
export const groundedQuestionItemSchema = z.object({
  question: z.string().trim().min(5).max(500),
  whyAsked: z.string().trim().min(5).max(300),
  sourceIds: z
    .array(z.string().trim().regex(/^S\d+$/))
    .max(4)
    .optional()
    .default([]),
});

export const groundedQuestionsResponseSchema = z
  .array(groundedQuestionItemSchema)
  .min(3)
  .max(15);

export type GroundedQuestionItem = z.infer<typeof groundedQuestionItemSchema>;

/**
 * Converts Zod validation issues into a flat `{ field: message }` map for inline UI display.
 */
export function zodIssuesToFieldErrors(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || 'form';
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}
