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

export interface ActiveUser {
  id: string;
  name: string;
  email: string;
  role: 'USER' | 'ADMIN';
  createdAt: Date;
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
      select: { id: true; name: true; email: true; role: true; createdAt: true };
    }) => Promise<ActiveUser | null>;
  };
}

/**
 * Resolves a session payload against the database so JWTs belonging to
 * deleted accounts are immediately rejected and role is always read from DB.
 */
export async function resolveActiveUser(
  session: SessionPayload | null,
  db: UserLookupDb = prisma
): Promise<ActiveUser | null> {
  if (!session || !session.id) return null;
  try {
    return await db.user.findUnique({
      where: { id: session.id },
      select: { id: true, name: true, email: true, role: true, createdAt: true },
    });
  } catch {
    return null;
  }
}

export async function getAuthenticatedUser(db: UserLookupDb = prisma): Promise<ActiveUser | null> {
  const session = await getSession();
  return resolveActiveUser(session, db);
}

export async function requireAdminUser(db: UserLookupDb = prisma): Promise<ActiveUser | null> {
  const user = await getAuthenticatedUser(db);
  if (!user || user.role !== 'ADMIN') return null;
  return user;
}
