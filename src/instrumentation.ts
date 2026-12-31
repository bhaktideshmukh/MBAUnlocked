export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { validateEnv } = await import('./lib/env');
    // Fail fast at server startup if required env vars (DATABASE_URL, JWT_SECRET) are missing/invalid.
    const env = validateEnv();

    // Do NOT fail startup if GEMINI_API_KEY is unset (transcripts are core),
    // but log a loud warning in production so operators notice immediately.
    if (env.NODE_ENV === 'production' && !env.GEMINI_API_KEY) {
      console.warn(
        JSON.stringify({
          ts: new Date().toISOString(),
          level: 'warn',
          event: 'ai_not_configured',
          message:
            'GEMINI_API_KEY is not set in production. AI Mock Questions will serve labelled generic sample questions.',
        })
      );
    }
  }
}
