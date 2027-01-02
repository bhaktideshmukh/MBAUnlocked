import {
  geminiQuestionsSchema,
  groundedQuestionsResponseSchema,
  type GroundedQuestionItem,
} from './schemas';
import { estimateTokens } from './rag/embeddings';

export const GEMINI_TIMEOUT_MS = 10_000;
export const GEMINI_RETRY_BACKOFF_MS = 400;
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash';

export function buildFallbackQuestions(targetCollege: string, gradField?: string): string[] {
  return [
    'Tell me about yourself and walk me through your profile.',
    `Why do you want to join ${targetCollege}?`,
    `How does your background in ${gradField || 'your field'} help you in an MBA?`,
    'Can you explain a time you faced a difficult challenge at work or in college?',
    'What are your strengths and weaknesses?',
    'Where do you see yourself in 5 years?',
    'Why MBA and why now?',
    'Tell me about a time you had to work with a difficult team member.',
    'What is your opinion on the recent economic policies in India?',
    'How do you plan to contribute to our alumni network?',
  ];
}

export type GeminiFailureReason =
  | 'missing_api_key'
  | 'rate_limited'
  | 'timeout'
  | 'provider_error'
  | 'invalid_output';

export type GeminiGenerationResult =
  | {
      ok: true;
      questions: string[];
      attempts: number;
    }
  | {
      ok: false;
      reason: GeminiFailureReason;
      questions: string[];
      attempts: number;
      retryAfterSeconds?: number;
    };

/**
 * Only retry server-side transient errors (5xx).
 * HTTP 429 is NOT retried — respect provider rate limits and Retry-After.
 */
function isTransientStatus(status: number): boolean {
  return status === 500 || status === 502 || status === 503 || status === 504;
}

export function parseRetryAfterSeconds(headerVal: string | null): number | undefined {
  if (!headerVal) return undefined;
  const trimmed = headerVal.trim();
  if (/^\d+$/.test(trimmed)) {
    const secs = Number(trimmed);
    return Number.isFinite(secs) && secs >= 0 ? secs : undefined;
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const diff = Math.ceil((dateMs - Date.now()) / 1000);
    return diff > 0 ? diff : 0;
  }
  return undefined;
}

function parseGeminiText(rawText: string): string[] | null {
  try {
    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
    const parsedJson: unknown = JSON.parse(cleaned);
    const validated = geminiQuestionsSchema.safeParse(parsedJson);
    return validated.success ? validated.data : null;
  } catch {
    return null;
  }
}

export interface ParsedGroundedOutput {
  items: GroundedQuestionItem[];
  invalidSourceIdsStripped: number;
}

/**
 * Parses and validates grounded Gemini JSON output and strips any hallucinated/invalid
 * sourceIds not present in `validMarkerSet`. When `validMarkerSet` is empty, forces
 * every item's `sourceIds` to `[]`.
 */
export function parseGroundedGeminiText(
  rawText: string,
  validMarkerSet: Set<string>
): ParsedGroundedOutput | null {
  try {
    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
    const parsedJson: unknown = JSON.parse(cleaned);
    const validated = groundedQuestionsResponseSchema.safeParse(parsedJson);
    if (!validated.success) return null;

    let invalidSourceIdsStripped = 0;
    const items: GroundedQuestionItem[] = validated.data.map((item) => {
      const seen = new Set<string>();
      const cleanIds: string[] = [];
      for (const sid of item.sourceIds ?? []) {
        if (validMarkerSet.has(sid) && !seen.has(sid)) {
          seen.add(sid);
          cleanIds.push(sid);
        } else if (!validMarkerSet.has(sid)) {
          invalidSourceIdsStripped += 1;
        }
      }
      return {
        question: item.question,
        whyAsked: item.whyAsked,
        sourceIds: cleanIds,
      };
    });

    return { items, invalidSourceIdsStripped };
  } catch {
    return null;
  }
}

export type GroundedGeminiGenerationResult =
  | {
      ok: true;
      items: GroundedQuestionItem[];
      invalidSourceIdsStripped: number;
      attempts: number;
      outputTokensEst: number;
    }
  | {
      ok: false;
      reason: GeminiFailureReason;
      questions: string[];
      attempts: number;
      retryAfterSeconds?: number;
    };

export interface GenerateGroundedWithGeminiOptions extends GenerateWithGeminiOptions {
  validMarkerIds: string[];
}

/**
 * Calls Google Gemini for structured grounded question output ({ question, whyAsked, sourceIds }).
 * Preserves PR 3 guarantees: explicit 10s timeout, at most 1 bounded retry on 5xx/timeout/invalid
 * JSON, and NO retry on HTTP 429 (respects Retry-After).
 */
export async function generateGroundedQuestionsWithGemini(
  options: GenerateGroundedWithGeminiOptions
): Promise<GroundedGeminiGenerationResult> {
  const fallback = buildFallbackQuestions(options.targetCollege, options.gradField);

  if (!options.apiKey || !options.apiKey.trim()) {
    return { ok: false, reason: 'missing_api_key', questions: fallback, attempts: 0 };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? GEMINI_TIMEOUT_MS;
  const backoffMs = options.backoffMs ?? GEMINI_RETRY_BACKOFF_MS;
  const model = options.model || DEFAULT_GEMINI_MODEL;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(options.apiKey)}`;
  const validMarkerSet = new Set(options.validMarkerIds);

  let lastReason: 'timeout' | 'provider_error' | 'invalid_output' = 'provider_error';
  const maxAttempts = 2;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          system_instruction: { parts: [{ text: options.systemPrompt }] },
          contents: [
            {
              role: 'user',
              parts: [{ text: 'Generate the grounded mock interview questions as a JSON array.' }],
            },
          ],
          generationConfig: {
            temperature: 0.7,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (response.status === 429) {
        return {
          ok: false,
          reason: 'rate_limited',
          questions: fallback,
          attempts: attempt,
          retryAfterSeconds: parseRetryAfterSeconds(response.headers.get('retry-after')),
        };
      }

      if (!response.ok) {
        lastReason = 'provider_error';
        if (attempt < maxAttempts && isTransientStatus(response.status)) {
          await new Promise((r) => setTimeout(r, backoffMs));
          continue;
        }
        return { ok: false, reason: lastReason, questions: fallback, attempts: attempt };
      }

      const data = (await response.json().catch(() => null)) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      } | null;
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;

      if (typeof text !== 'string' || !text.trim()) {
        lastReason = 'invalid_output';
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, backoffMs));
          continue;
        }
        return { ok: false, reason: lastReason, questions: fallback, attempts: attempt };
      }

      const parsed = parseGroundedGeminiText(text, validMarkerSet);
      if (parsed) {
        return {
          ok: true,
          items: parsed.items,
          invalidSourceIdsStripped: parsed.invalidSourceIdsStripped,
          attempts: attempt,
          outputTokensEst: estimateTokens(text),
        };
      }

      lastReason = 'invalid_output';
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, backoffMs));
        continue;
      }
      return { ok: false, reason: lastReason, questions: fallback, attempts: attempt };
    } catch (err: unknown) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      lastReason = isAbort ? 'timeout' : 'provider_error';
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, backoffMs));
        continue;
      }
      return { ok: false, reason: lastReason, questions: fallback, attempts: attempt };
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: false, reason: lastReason, questions: fallback, attempts: maxAttempts };
}

export interface GenerateWithGeminiOptions {
  apiKey: string | undefined;
  model?: string;
  systemPrompt: string;
  targetCollege: string;
  gradField?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  backoffMs?: number;
}

/**
 * Calls Google Gemini with an explicit timeout, strict Zod output validation,
 * and at most ONE bounded retry on 5xx/timeout/network/malformed output.
 * Never retries HTTP 429 (respects Retry-After).
 */
export async function generateQuestionsWithGemini(
  options: GenerateWithGeminiOptions
): Promise<GeminiGenerationResult> {
  const fallback = buildFallbackQuestions(options.targetCollege, options.gradField);

  if (!options.apiKey || !options.apiKey.trim()) {
    return { ok: false, reason: 'missing_api_key', questions: fallback, attempts: 0 };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? GEMINI_TIMEOUT_MS;
  const backoffMs = options.backoffMs ?? GEMINI_RETRY_BACKOFF_MS;
  const model = options.model || DEFAULT_GEMINI_MODEL;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(options.apiKey)}`;

  let lastReason: 'timeout' | 'provider_error' | 'invalid_output' = 'provider_error';
  const maxAttempts = 2; // 1 initial + 1 bounded retry

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          system_instruction: { parts: [{ text: options.systemPrompt }] },
          contents: [
            {
              role: 'user',
              parts: [{ text: 'Generate the mock interview questions based on the profile.' }],
            },
          ],
          generationConfig: {
            temperature: 0.7,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (response.status === 429) {
        return {
          ok: false,
          reason: 'rate_limited',
          questions: fallback,
          attempts: attempt,
          retryAfterSeconds: parseRetryAfterSeconds(response.headers.get('retry-after')),
        };
      }

      if (!response.ok) {
        lastReason = 'provider_error';
        if (attempt < maxAttempts && isTransientStatus(response.status)) {
          await new Promise((r) => setTimeout(r, backoffMs));
          continue;
        }
        return { ok: false, reason: lastReason, questions: fallback, attempts: attempt };
      }

      const data = (await response.json().catch(() => null)) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      } | null;
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;

      if (typeof text !== 'string' || !text.trim()) {
        lastReason = 'invalid_output';
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, backoffMs));
          continue;
        }
        return { ok: false, reason: lastReason, questions: fallback, attempts: attempt };
      }

      const validatedQuestions = parseGeminiText(text);
      if (validatedQuestions) {
        return { ok: true, questions: validatedQuestions, attempts: attempt };
      }

      lastReason = 'invalid_output';
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, backoffMs));
        continue;
      }
      return { ok: false, reason: lastReason, questions: fallback, attempts: attempt };
    } catch (err: unknown) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      lastReason = isAbort ? 'timeout' : 'provider_error';
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, backoffMs));
        continue;
      }
      return { ok: false, reason: lastReason, questions: fallback, attempts: attempt };
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: false, reason: lastReason, questions: fallback, attempts: maxAttempts };
}
