import "server-only";
import { buildPrompt, responseSchema } from "./prompt.ts";
import {
  type SuggestionProvider,
  type SuggestionRequest,
  SuggestionServiceError,
} from "./provider.ts";

// The Gemini API, called with plain fetch. The key is read from the
// environment at call time and is never logged, nor is the prompt.
export const geminiUrl =
  "https://generativelanguage.googleapis.com/v1beta/interactions";
export const apiRevision = "2026-05-20";
export const defaultModel = "gemini-3.5-flash-lite";

export const unexpectedAnswer =
  "The suggestion service gave an unexpected answer.";
export const serviceFailed = "The suggestion service could not be reached.";

type Env = Record<string, string | undefined>;

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function textOf(value: unknown): string[] {
  if (typeof value !== "object" || value === null) return [];
  const t = (value as { text?: unknown }).text;
  return typeof t === "string" ? [t] : [];
}

// The response shape is not verified, so look in the places it may be.
export function answerTexts(body: unknown): string[] {
  if (typeof body !== "object" || body === null) return [];
  const record = body as Record<string, unknown>;
  const found: string[] = [];
  for (const output of asArray(record.outputs)) found.push(...textOf(output));
  if (typeof record.output_text === "string") found.push(record.output_text);
  for (const candidate of asArray(record.candidates)) {
    const content = (candidate as { content?: { parts?: unknown } } | null)
      ?.content;
    for (const part of asArray(content?.parts)) found.push(...textOf(part));
  }
  return found;
}

export function parseAnswer(body: unknown): unknown {
  for (const text of answerTexts(body)) {
    try {
      return JSON.parse(text);
    } catch {
      // Try the next one.
    }
  }
  throw new SuggestionServiceError(unexpectedAnswer);
}

export function geminiProvider(env: Env = process.env): SuggestionProvider {
  return {
    async suggest(input: SuggestionRequest, signal: AbortSignal) {
      const key = (env.GEMINI_API_KEY ?? "").trim();
      if (key === "")
        throw new SuggestionServiceError("AI suggestions are not set up.");
      let response: Response;
      try {
        response = await fetch(geminiUrl, {
          method: "POST",
          headers: {
            "x-goog-api-key": key,
            "Content-Type": "application/json",
            "Api-Revision": apiRevision,
          },
          body: JSON.stringify({
            model: (env.GEMINI_MODEL ?? "").trim() || defaultModel,
            input: buildPrompt(input),
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: responseSchema,
            },
          }),
          signal,
        });
      } catch {
        throw new SuggestionServiceError(serviceFailed);
      }
      if (!response.ok) throw new SuggestionServiceError(serviceFailed);
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw new SuggestionServiceError(unexpectedAnswer);
      }
      return parseAnswer(body);
    },
  };
}
