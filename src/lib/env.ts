import { z } from 'zod';

const postgresUrlSchema = z
  .string()
  .trim()
  .min(1, 'must be set')
  .refine(
    (val) => val.startsWith('postgres://') || val.startsWith('postgresql://'),
    'must be a valid postgres:// or postgresql:// connection URL'
  );

const optionalUrlSchema = z
  .string()
  .trim()
  .refine(
    (val) => val.startsWith('https://') || val.startsWith('http://'),
    'must be a valid http(s):// URL'
  )
  .optional();

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: postgresUrlSchema,
  DIRECT_URL: postgresUrlSchema.optional(),
  JWT_SECRET: z
    .string()
    .min(32, 'must be set and at least 32 characters long (generate with: openssl rand -base64 32)'),
  GEMINI_API_KEY: z.string().trim().min(1).optional(),
  GEMINI_MODEL: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._-]+$/, 'must be a valid Gemini model identifier')
    .optional(),
  SENTRY_DSN: optionalUrlSchema,
  NEXT_PUBLIC_SENTRY_DSN: optionalUrlSchema,
});

export type ValidatedEnv = z.infer<typeof envSchema>;

/**
 * Validates required environment variables using Zod without ever logging secret values.
 * Throws a clear error listing every missing/invalid variable name.
 */
export function validateEnv(source: Record<string, string | undefined> = process.env): ValidatedEnv {
  const normalized: Record<string, string | undefined> = { ...source };
  // Treat empty strings for optional vars as undefined
  if (normalized.DIRECT_URL === '') normalized.DIRECT_URL = undefined;
  if (normalized.GEMINI_API_KEY === '') normalized.GEMINI_API_KEY = undefined;
  if (normalized.GEMINI_MODEL === '') normalized.GEMINI_MODEL = undefined;
  if (normalized.SENTRY_DSN === '') normalized.SENTRY_DSN = undefined;
  if (normalized.NEXT_PUBLIC_SENTRY_DSN === '') normalized.NEXT_PUBLIC_SENTRY_DSN = undefined;

  const result = envSchema.safeParse(normalized);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  return result.data;
}

/**
 * Returns the validated JWT secret bytes.
 * Never falls back to a default/hardcoded string.
 */
export function getJwtSecretKey(
  source: Record<string, string | undefined> = process.env
): Uint8Array {
  const secret = source.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      'Invalid environment configuration:\n  - JWT_SECRET: must be set and at least 32 characters long (generate with: openssl rand -base64 32)'
    );
  }
  return new TextEncoder().encode(secret);
}
