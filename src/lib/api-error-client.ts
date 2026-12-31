/**
 * Pure, client-safe helper to extract a user-facing message from the unified
 * `{ error: { code, message, requestId } }` envelope or legacy `{ error: string }`.
 */
export function extractApiErrorMessage(
  data: unknown,
  fallback = 'Something went wrong. Please try again.'
): string {
  if (!data || typeof data !== 'object') return fallback;
  const err = (data as Record<string, unknown>).error;
  if (typeof err === 'string' && err.trim()) return err;
  if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    if (typeof obj.message === 'string' && obj.message.trim()) {
      return obj.message;
    }
  }
  return fallback;
}
