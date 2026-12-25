import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Links are stored and shown, never fetched by the server. This catches the
// usual ways of making a request from code the app owns. Tests are skipped
// because they may mention these names.
const requestPatterns: [string, RegExp][] = [
  ["fetch()", /\bfetch\s*\(/],
  ["node:http or node:https", /["']node:https?["']|from\s+["']https?["']/],
  ["XMLHttpRequest", /XMLHttpRequest/],
  ["http.get / https.request", /\bhttps?\.(get|request)\s*\(/],
  ["node:net or node:tls", /["']node:(net|tls|dns)["']/],
  ["axios, got or node-fetch", /["'](axios|got|node-fetch|undici)["']/],
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)
      ? [path]
      : [];
  });
}

describe("stored links", () => {
  it("are never fetched by server code", () => {
    const found: string[] = [];
    for (const file of sourceFiles(join(process.cwd(), "src", "server"))) {
      const text = readFileSync(file, "utf8");
      for (const [name, pattern] of requestPatterns) {
        if (pattern.test(text)) found.push(`${file}: ${name}`);
      }
    }
    expect(found).toEqual([]);
  });

  it("are never fetched by the option, stay or plan code either", () => {
    const found: string[] = [];
    for (const file of sourceFiles(join(process.cwd(), "src"))) {
      if (file.includes(`${join("src", "server")}`)) continue;
      if (file.includes(`${join("src", "claude-agent")}`)) continue;
      const text = readFileSync(file, "utf8");
      for (const [name, pattern] of requestPatterns) {
        if (pattern.test(text)) found.push(`${file}: ${name}`);
      }
    }
    expect(found).toEqual([]);
  });

  it("are only rendered as safe links with rel=noopener noreferrer", () => {
    const page = readFileSync(
      join(process.cwd(), "src", "app", "options.tsx"),
      "utf8",
    );
    const anchors = page.match(/<a\b[^>]*>/g) ?? [];
    expect(anchors.length).toBeGreaterThan(0);
    // The only link goes through safeLink, so it is http or https.
    expect(anchors).toHaveLength(1);
    expect(anchors[0]).toContain("href={safe}");
    expect(page).toContain("const safe = safeLink(href)");
    expect(anchors[0]).toContain('rel="noopener noreferrer"');
  });
});
