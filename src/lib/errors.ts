import crypto from 'crypto';
import { NextResponse } from 'next/server';

export type ErrorCode =
  | 'BAD_REQUEST'
  | 'PAYLOAD_TOO_LARGE'
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR'
  | 'SERVICE_UNAVAILABLE';

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    requestId: string;
    fieldErrors?: Record<string, string>;
  };
}

const SAFE_REQUEST_ID_REGEX = /^[A-Za-z0-9._:-]{8,128}$/;

export function createRequestId(req?: Request): string {
  const fromHeader =
    req?.headers.get('x-vercel-id') || req?.headers.get('x-request-id') || '';
  if (fromHeader && SAFE_REQUEST_ID_REGEX.test(fromHeader.trim())) {
    return fromHeader.trim();
  }
  return crypto.randomUUID();
}

export function apiError(
  status: number,
  code: ErrorCode,
  message: string,
  requestId: string,
  fieldErrors?: Record<string, string>,
  extraHeaders?: Record<string, string>
): NextResponse<ApiErrorBody> {
  const body: ApiErrorBody = {
    error: {
      code,
      message,
      requestId,
      ...(fieldErrors && Object.keys(fieldErrors).length > 0 ? { fieldErrors } : {}),
    },
  };

  return NextResponse.json(body, {
    status,
    headers: {
      'x-request-id': requestId,
      ...extraHeaders,
    },
  });
}

export interface LogEntry {
  level: 'info' | 'warn' | 'error';
  requestId: string;
  route: string;
  method: string;
  status: number;
  latencyMs: number;
  code?: string;
  event?: string;
  // Safe numeric / enum telemetry for RAG & AI (never user content or text)
  retrievalMode?: 'hybrid' | 'vector' | 'fts' | 'sampled' | 'none';
  embedCacheHit?: boolean;
  vectorHits?: number;
  ftsHits?: number;
  selectedChunks?: number;
  promptTokensEst?: number;
  outputTokensEst?: number;
  embeddingModel?: string;
  llmModel?: string;
  invalidSourceIdsStripped?: number;
  estCostUsd?: number;
}

/**
 * Emits single-line structured JSON logs with NO user content, emails, passwords, or secrets.
 */
export function logEvent(entry: LogEntry): void {
  const payload = JSON.stringify({
    ts: new Date().toISOString(),
    ...entry,
  });
  if (entry.level === 'error') {
    console.error(payload);
  } else if (entry.level === 'warn') {
    console.warn(payload);
  } else {
    console.log(payload);
  }
}

export type ReadJsonResult =
  | { ok: true; data: unknown }
  | { ok: false; status: 400 | 413; code: 'BAD_REQUEST' | 'PAYLOAD_TOO_LARGE'; message: string };

/**
 * Reads and parses a JSON request body while strictly enforcing a byte size cap.
 * Rejects oversized Content-Length immediately and also bounds streamed/chunked bodies.
 */
export async function readJsonBody(
  req: Request,
  maxBytes: number
): Promise<ReadJsonResult> {
  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload is too large.',
      };
    }
  }

  let rawText: string;
  try {
    if (!req.body) {
      rawText = '';
    } else {
      const reader = req.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return {
            ok: false,
            status: 413,
            code: 'PAYLOAD_TOO_LARGE',
            message: 'Request payload is too large.',
          };
        }
        chunks.push(value);
      }
      const merged = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      rawText = new TextDecoder('utf-8').decode(merged);
    }
  } catch {
    return {
      ok: false,
      status: 400,
      code: 'BAD_REQUEST',
      message: 'Could not read request body.',
    };
  }

  if (!rawText.trim()) {
    return {
      ok: false,
      status: 400,
      code: 'BAD_REQUEST',
      message: 'Request body must be valid JSON.',
    };
  }

  try {
    return { ok: true, data: JSON.parse(rawText) };
  } catch {
    return {
      ok: false,
      status: 400,
      code: 'BAD_REQUEST',
      message: 'Request body must be valid JSON.',
    };
  }
}

export class TimeoutError extends Error {
  constructor(label: string, ms: number) {
    super(`${label} timed out after ${ms}ms`);
    this.name = 'TimeoutError';
  }
}

export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(label, ms)), ms);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Helper for client components to extract a safe message from either the new
 * `{ error: { code, message, requestId } }` shape or a legacy `{ error: string }` shape.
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
