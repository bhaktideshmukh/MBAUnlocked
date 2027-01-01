import { getSentryEnvironment, isSentryEnabled, scrubSentryEvent } from './lib/sentry';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (isSentryEnabled(dsn)) {
  void import('@sentry/nextjs').then((Sentry) => {
    Sentry.init({
      dsn,
      environment: getSentryEnvironment(),
      tracesSampleRate: 0,
      beforeSend: (event) => scrubSentryEvent(event),
    });
  });
}
