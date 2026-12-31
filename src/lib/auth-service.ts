import bcrypt from 'bcryptjs';
import { loginSchema, registerSchema, zodIssuesToFieldErrors } from './schemas';
import {
  consumeAtomicQuota,
  rateLimitKeys,
  RATE_LIMITS,
  type AtomicRateLimitDb,
} from './rate-limit';

export const GENERIC_LOGIN_ERROR = 'Invalid email or password.';

export interface AuthDbClient extends AtomicRateLimitDb {
  user: {
    findUnique: (args: {
      where: { email: string };
      select: { id: true; name: true; email: true; passwordHash: true };
    }) => Promise<{ id: string; name: string; email: string; passwordHash: string } | null>;
    create: (args: {
      data: { name: string; email: string; passwordHash: string };
      select: { id: true; name: true; email: true };
    }) => Promise<{ id: string; name: string; email: string }>;
  };
}

export type AuthResult =
  | {
      ok: true;
      status: 200 | 201;
      user: { id: string; name: string; email: string };
    }
  | {
      ok: false;
      status: 400 | 401 | 409 | 429 | 500;
      code: 'VALIDATION_ERROR' | 'UNAUTHORIZED' | 'CONFLICT' | 'RATE_LIMITED' | 'INTERNAL_ERROR';
      message: string;
      fieldErrors?: Record<string, string>;
      retryAfterSeconds?: number;
    };

// Precomputed dummy hash to keep login timing closer when user does not exist
const DUMMY_HASH_PROMISE = bcrypt.hash('dummy-timing-equalizer-password', 10);

export async function loginWithCredentials(
  db: AuthDbClient,
  rawBody: unknown,
  clientIp: string,
  now: Date = new Date()
): Promise<AuthResult> {
  const parsed = loginSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'Please provide a valid email and password.',
      fieldErrors: zodIssuesToFieldErrors(parsed.error),
    };
  }

  const { email, password } = parsed.data;

  try {
    const [ipQuota, emailQuota] = await Promise.all([
      consumeAtomicQuota(
        db,
        rateLimitKeys('login:ip', clientIp || 'unknown'),
        RATE_LIMITS.loginPerIp.limit,
        RATE_LIMITS.loginPerIp.windowMs,
        now
      ),
      consumeAtomicQuota(
        db,
        rateLimitKeys('login:email', email, true),
        RATE_LIMITS.loginPerEmail.limit,
        RATE_LIMITS.loginPerEmail.windowMs,
        now
      ),
    ]);

    if (!ipQuota.allowed || !emailQuota.allowed) {
      return {
        ok: false,
        status: 429,
        code: 'RATE_LIMITED',
        message: 'Too many sign-in attempts. Please wait a bit and try again.',
        retryAfterSeconds: Math.max(ipQuota.retryAfterSeconds ?? 0, emailQuota.retryAfterSeconds ?? 0) || 900,
      };
    }

    const user = await db.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, passwordHash: true },
    });

    if (!user) {
      await bcrypt.compare(password, await DUMMY_HASH_PROMISE);
      return {
        ok: false,
        status: 401,
        code: 'UNAUTHORIZED',
        message: GENERIC_LOGIN_ERROR,
      };
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return {
        ok: false,
        status: 401,
        code: 'UNAUTHORIZED',
        message: GENERIC_LOGIN_ERROR,
      };
    }

    return {
      ok: true,
      status: 200,
      user: { id: user.id, name: user.name, email: user.email },
    };
  } catch {
    return {
      ok: false,
      status: 500,
      code: 'INTERNAL_ERROR',
      message: 'Could not sign in right now. Please try again.',
    };
  }
}

export async function registerUserAccount(
  db: AuthDbClient,
  rawBody: unknown,
  clientIp: string,
  now: Date = new Date()
): Promise<AuthResult> {
  const parsed = registerSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message || 'Please check your registration details.',
      fieldErrors: zodIssuesToFieldErrors(parsed.error),
    };
  }

  const { name, email, password } = parsed.data;

  try {
    const quota = await consumeAtomicQuota(
      db,
      rateLimitKeys('register:ip', clientIp || 'unknown'),
      RATE_LIMITS.registerPerIp.limit,
      RATE_LIMITS.registerPerIp.windowMs,
      now
    );

    if (!quota.allowed) {
      return {
        ok: false,
        status: 429,
        code: 'RATE_LIMITED',
        message: 'Too many registration attempts from this network. Please try again later.',
        retryAfterSeconds: quota.retryAfterSeconds,
      };
    }

    const existing = await db.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, passwordHash: true },
    });

    if (existing) {
      return {
        ok: false,
        status: 409,
        code: 'CONFLICT',
        message: 'An account with this email already exists.',
      };
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const created = await db.user.create({
      data: { name, email, passwordHash },
      select: { id: true, name: true, email: true },
    });

    return {
      ok: true,
      status: 201,
      user: created,
    };
  } catch {
    return {
      ok: false,
      status: 500,
      code: 'INTERNAL_ERROR',
      message: 'Could not create your account right now. Please try again.',
    };
  }
}
