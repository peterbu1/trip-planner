import "server-only";

// Settings for AI suggestions, read from the environment. No secret is kept
// here: the key is read where it is used.

export interface AiSettings {
  // The off switch: AI_SUGGESTIONS_ENABLED=false (or 0, off, no).
  enabled: boolean;
  hasKey: boolean;
  // Test-only: use the built-in fake instead of Gemini. Ignored in production.
  fake: boolean;
  // Limits apply only in production.
  production: boolean;
  groupPerDay: number;
  groupTotal: number;
  appPerDay: number;
  timeoutMs: number;
}

export const defaultGroupPerDay = 3;
export const defaultGroupTotal = 10;
export const defaultAppPerDay = 50;
export const defaultTimeoutMs = 20_000;

type Env = Record<string, string | undefined>;

function positive(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return value !== undefined && Number.isInteger(n) && n > 0 ? n : fallback;
}

export function readAiSettings(env: Env = process.env): AiSettings {
  const production = env.NODE_ENV === "production";
  const off = ["false", "0", "off", "no"].includes(
    (env.AI_SUGGESTIONS_ENABLED ?? "").trim().toLowerCase(),
  );
  return {
    enabled: !off,
    hasKey: (env.GEMINI_API_KEY ?? "").trim() !== "",
    fake: !production && env.AI_SUGGESTIONS_FAKE === "1",
    production,
    groupPerDay: positive(env.AI_GROUP_DAILY_LIMIT, defaultGroupPerDay),
    groupTotal: positive(env.AI_GROUP_TOTAL_LIMIT, defaultGroupTotal),
    appPerDay: positive(env.AI_APP_DAILY_LIMIT, defaultAppPerDay),
    timeoutMs: positive(env.AI_TIMEOUT_MS, defaultTimeoutMs),
  };
}

export const offMessage =
  "AI suggestions are turned off for this site. You can still add destinations yourself.";
export const noKeyMessage =
  "AI suggestions are not set up on this site yet. You can still add destinations yourself.";

// Null when suggestions can be used, otherwise the reason to show.
export function unavailableReason(settings: AiSettings): string | null {
  if (!settings.enabled) return offMessage;
  if (!settings.hasKey && !settings.fake) return noKeyMessage;
  return null;
}
