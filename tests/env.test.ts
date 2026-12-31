import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateEnv, getJwtSecretKey } from '../src/lib/env';

describe('env validation', () => {
  const validEnv = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
    JWT_SECRET: 'a-very-strong-secret-value-at-least-32-chars-long',
  };

  it('passes with valid required env vars', () => {
    const parsed = validateEnv(validEnv);
    assert.equal(parsed.DATABASE_URL, validEnv.DATABASE_URL);
    assert.equal(parsed.JWT_SECRET, validEnv.JWT_SECRET);
  });

  it('fails fast when JWT_SECRET is missing or shorter than 32 chars', () => {
    assert.throws(() => validateEnv({ ...validEnv, JWT_SECRET: undefined }), /JWT_SECRET/);
    assert.throws(() => validateEnv({ ...validEnv, JWT_SECRET: '' }), /JWT_SECRET/);
    assert.throws(() => validateEnv({ ...validEnv, JWT_SECRET: 'too-short' }), /JWT_SECRET/);
    assert.throws(() => getJwtSecretKey({}), /JWT_SECRET/);
  });

  it('fails fast when DATABASE_URL is missing or not postgres://', () => {
    assert.throws(() => validateEnv({ ...validEnv, DATABASE_URL: undefined }), /DATABASE_URL/);
    assert.throws(() => validateEnv({ ...validEnv, DATABASE_URL: 'mysql://host/db' }), /DATABASE_URL/);
  });
});
