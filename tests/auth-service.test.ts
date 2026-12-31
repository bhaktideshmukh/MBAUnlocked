import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import {
  GENERIC_LOGIN_ERROR,
  loginWithCredentials,
  registerUserAccount,
  type AuthDbClient,
} from '../src/lib/auth-service';

function createMockAuthDb(existing?: { id: string; name: string; email: string; passwordHash: string }, quotaAllow = true): AuthDbClient {
  return {
    user: {
      findUnique: async ({ where }) =>
        existing && existing.email === where.email ? existing : null,
      create: async ({ data }) => ({
        id: 'new-user-id',
        name: data.name,
        email: data.email,
      }),
    },
    $queryRaw: async <T,>() =>
      (quotaAllow ? [{ generations: 1, lastResetAt: new Date() }] : []) as unknown as T,
  };
}

describe('auth-service hardening', () => {
  it('returns identical generic error for unknown email and wrong password', async () => {
    const hash = await bcrypt.hash('CorrectPass1', 4);
    const db = createMockAuthDb({
      id: 'u1',
      name: 'Alice',
      email: 'alice@example.com',
      passwordHash: hash,
    });

    const unknownEmail = await loginWithCredentials(
      db,
      { email: 'nobody@example.com', password: 'WrongPassword1' },
      '1.2.3.4'
    );
    const wrongPass = await loginWithCredentials(
      db,
      { email: '  ALICE@Example.com  ', password: 'WrongPassword1' },
      '1.2.3.4'
    );

    assert.equal(unknownEmail.ok, false);
    assert.equal(wrongPass.ok, false);
    if (!unknownEmail.ok && !wrongPass.ok) {
      assert.equal(unknownEmail.status, 401);
      assert.equal(wrongPass.status, 401);
      assert.equal(unknownEmail.message, GENERIC_LOGIN_ERROR);
      assert.equal(wrongPass.message, GENERIC_LOGIN_ERROR);
    }
  });

  it('enforces normalized email login and password policy on register', async () => {
    const hash = await bcrypt.hash('CorrectPass1', 4);
    const db = createMockAuthDb({
      id: 'u1',
      name: 'Alice',
      email: 'alice@example.com',
      passwordHash: hash,
    });

    const okLogin = await loginWithCredentials(
      db,
      { email: '  ALICE@Example.com ', password: 'CorrectPass1' },
      '1.2.3.4'
    );
    assert.equal(okLogin.ok, true);

    const weakPwd = await registerUserAccount(
      db,
      { name: 'Bob', email: 'bob@example.com', password: 'weak' },
      '1.2.3.4'
    );
    assert.equal(weakPwd.ok, false);
    if (!weakPwd.ok) assert.equal(weakPwd.status, 400);

    const rateLimited = await loginWithCredentials(
      createMockAuthDb(undefined, false),
      { email: 'a@b.com', password: 'Password1' },
      '1.2.3.4'
    );
    assert.equal(rateLimited.ok, false);
    if (!rateLimited.ok) assert.equal(rateLimited.status, 429);
  });
});
