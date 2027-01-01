import type { Instrumentation } from 'next';
import { getSentryEnvironment, isSentryEnabled, scrubSentryEvent } from './lib/sentry';

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { validateEnv } = await import('./lib/env');
    // Fail fast at server startup if required env vars (DATABASE_URL, JWT_SECRET) are missing/invalid.
    const env = validateEnv();

    // Initialize Sentry only when SENTRY_DSN is explicitly configured.
    if (isSentryEnabled(env.SENTRY_DSN)) {
      const Sentry = await import('@sentry/nextjs');
      Sentry.init({
        dsn: env.SENTRY_DSN,
        environment: getSentryEnvironment(),
        tracesSampleRate: 0,
        beforeSend: (event) => scrubSentryEvent(event),
      });
    }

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

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (!isSentryEnabled(process.env.SENTRY_DSN)) return;

  const Sentry = await import('@sentry/nextjs');
  const rawId = request.headers['x-request-id'] ?? request.headers['x-vercel-id'];
  const requestId = Array.isArray(rawId) ? rawId[0] : rawId;

  Sentry.withScope((scope) => {
    if (requestId) scope.setTag('requestId', requestId);
    scope.setTag('routePath', context.routePath);
    scope.setTag('routeType', context.routeType);
    scope.setTag('routerKind', context.routerKind);
    Sentry.captureRequestError(err, request, context);
  });
};
