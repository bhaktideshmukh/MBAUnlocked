import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { prisma } from './prisma';
import { getJwtSecretKey } from './env';

export const SESSION_COOKIE_NAME = 'session';
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

export interface SessionPayload {
  id: string;
  email: string;
  name: string;
}

export function getSessionCookieOptions(isProd = process.env.NODE_ENV === 'production') {
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  };
}

export async function encrypt(payload: SessionPayload) {
  const key = getJwtSecretKey();
  return await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(key);
}

export async function decrypt(input: string): Promise<SessionPayload> {
  const key = getJwtSecretKey();
  const { payload } = await jwtVerify(input, key, {
    algorithms: ['HS256'],
    requiredClaims: ['exp', 'iat'],
  });
  return {
    id: String(payload.id || ''),
    email: String(payload.email || ''),
    name: String(payload.name || ''),
  };
}

export async function getSession(): Promise<SessionPayload | null> {
  const session = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!session) return null;
  try {
    const parsed = await decrypt(session);
    if (!parsed.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface UserLookupDb {
  user: {
    findUnique: (args: {
      where: { id: string };
      select: { id: true; name: true; email: true; createdAt: true };
    }) => Promise<{ id: string; name: string; email: string; createdAt: Date } | null>;
  };
}

/**
 * Resolves a session payload against the database so JWTs belonging to
 * deleted accounts are immediately rejected.
 */
export async function resolveActiveUser(
  session: SessionPayload | null,
  db: UserLookupDb = prisma
) {
  if (!session || !session.id) return null;
  try {
    return await db.user.findUnique({
      where: { id: session.id },
      select: { id: true, name: true, email: true, createdAt: true },
    });
  } catch {
    return null;
  }
}

export async function getAuthenticatedUser(db: UserLookupDb = prisma) {
  const session = await getSession();
  return resolveActiveUser(session, db);
}
