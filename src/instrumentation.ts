export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { validateEnv } = await import('./lib/env');
    // Fail fast at server startup if required env vars (DATABASE_URL, JWT_SECRET) are missing/invalid.
    validateEnv();
  }
}
