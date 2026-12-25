// Limits and checks for message board posts. Posts are plain text: they are
// stored as typed and shown as text, never as HTML.
export const maxMessageLength = 1000;
// One member may post this many messages in the window, so the board cannot
// be flooded.
export const messageRateLimit = { count: 5, windowSeconds: 60 };
// The board shows this many of the newest messages.
export const maxMessagesShown = 200;

export const tooManyMessagesMessage =
  "You are posting too fast. Wait a moment and try again.";

export type ParsedMessage =
  | { ok: true; body: string }
  | {
      ok: false;
      error: string;
    };

// Control characters other than a line break are dropped. Line breaks are
// normalised, and the text is trimmed.
export function parseMessage(raw: unknown): ParsedMessage {
  if (typeof raw !== "string") {
    return { ok: false, error: "Write a message first." };
  }
  const body = raw
    .replace(/\r\n?/g, "\n")
    // biome-ignore lint/suspicious/noControlCharactersInRegex: this strips them
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g, "")
    .trim();
  if (body.length === 0) return { ok: false, error: "Write a message first." };
  if (body.length > maxMessageLength) {
    return {
      ok: false,
      error: `A message can be at most ${maxMessageLength} characters.`,
    };
  }
  return { ok: true, body };
}
