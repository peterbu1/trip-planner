// Where to go after signing in. Only a path on this site is accepted, so a
// crafted link cannot send someone to another site.
export function safeNextPath(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  if (!raw.startsWith("/") || raw.startsWith("//")) return undefined;
  // Backslashes and control characters are read as slashes by some browsers.
  for (const char of raw) {
    const code = char.codePointAt(0) ?? 0;
    if (char === "\\" || code < 0x20 || code === 0x7f) return undefined;
  }
  return raw;
}

export const signInPath = "/sign-in";

// The sign-in page, set to come back to `next` afterwards.
export function signInUrl(next?: string): string {
  const safe = safeNextPath(next);
  // The home page is where sign-in goes anyway.
  return safe && safe !== "/"
    ? `${signInPath}?next=${encodeURIComponent(safe)}`
    : signInPath;
}
