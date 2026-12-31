import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { prisma } from './prisma';

const secretKey = process.env.JWT_SECRET || 'fallback_secret_key_change_in_production';
const key = new TextEncoder().encode(secretKey);

export interface SessionPayload {
  id: string;
  email: string;
  name: string;
}

export async function encrypt(payload: SessionPayload) {
  return await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(key);
}

export async function decrypt(input: string): Promise<SessionPayload> {
  const { payload } = await jwtVerify(input, key, {
    algorithms: ['HS256'],
  });
  return {
    id: String(payload.id || ''),
    email: String(payload.email || ''),
    name: String(payload.name || ''),
  };
}

export async function getSession(): Promise<SessionPayload | null> {
  const session = (await cookies()).get('session')?.value;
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
