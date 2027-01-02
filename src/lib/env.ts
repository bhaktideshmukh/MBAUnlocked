import { z } from 'zod';

/**
 * Locked to the pgvector column definition vector(1024) in prisma/schema.prisma.
 * Changing this requires a new SQL migration (never allow a silent mismatch).
 */
export const SCHEMA_EMBEDDING_DIMENSION = 1024;
export const DEFAULT_EMBEDDING_PROVIDER = 'voyage' as const;
export const DEFAULT_VOYAGE_EMBEDDING_MODEL = 'voyage-4-large';
export const DEFAULT_GEMINI_EMBEDDING_MODEL = 'gemini-embedding-001';
export const DEFAULT_EMBEDDING_MODEL = DEFAULT_VOYAGE_EMBEDDING_MODEL;

export type EmbeddingProvider = 'voyage' | 'gemini';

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

const embeddingDimensionSchema = z
  .string()
  .trim()
  .regex(/^\d+$/, 'must be a positive integer')
  .transform((val) => Number(val))
  .refine(
    (num) => num === SCHEMA_EMBEDDING_DIMENSION,
    `must equal ${SCHEMA_EMBEDDING_DIMENSION} to match TranscriptChunk vector(${SCHEMA_EMBEDDING_DIMENSION}); changing dimension requires a schema migration`
  )
  .optional();

const optionalBoundedIntSchema = (min: number, max: number) =>
  z
    .string()
    .trim()
    .regex(/^\d+$/, 'must be a positive integer')
    .transform((val) => Number(val))
    .refine((num) => num >= min && num <= max, `must be between ${min} and ${max}`)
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
  VOYAGE_API_KEY: z.string().trim().min(1).optional(),
  EMBEDDING_PROVIDER: z.enum(['voyage', 'gemini']).optional(),
  EMBEDDING_MODEL: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._-]+$/, 'must be a valid embedding model identifier')
    .optional(),
  EMBEDDING_DIMENSION: embeddingDimensionSchema,
  RAG_ENABLED: z.enum(['true', 'false']).optional(),
  RAG_TOP_K: optionalBoundedIntSchema(1, 20),
  RAG_MAX_PER_TRANSCRIPT: optionalBoundedIntSchema(1, 10),
  SENTRY_DSN: optionalUrlSchema,
  NEXT_PUBLIC_SENTRY_DSN: optionalUrlSchema,
});

export type ValidatedEnv = z.infer<typeof envSchema>;

/**
 * Feature flag for PR 6b hybrid RAG retrieval + grounded generation.
 * Defaults to false (exact legacy behaviour) unless explicitly set to "true".
 */
export function isRagEnabled(
  source: Record<string, string | undefined> = process.env
): boolean {
  return source.RAG_ENABLED?.trim().toLowerCase() === 'true';
}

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
  if (normalized.VOYAGE_API_KEY === '') normalized.VOYAGE_API_KEY = undefined;
  if (normalized.EMBEDDING_PROVIDER === '') normalized.EMBEDDING_PROVIDER = undefined;
  if (normalized.EMBEDDING_MODEL === '') normalized.EMBEDDING_MODEL = undefined;
  if (normalized.EMBEDDING_DIMENSION === '') normalized.EMBEDDING_DIMENSION = undefined;
  if (normalized.RAG_ENABLED === '') normalized.RAG_ENABLED = undefined;
  if (normalized.RAG_TOP_K === '') normalized.RAG_TOP_K = undefined;
  if (normalized.RAG_MAX_PER_TRANSCRIPT === '') normalized.RAG_MAX_PER_TRANSCRIPT = undefined;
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
