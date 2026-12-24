import { readdirSync, readFileSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";

// Browser code must not import src/server. The one exception is the actions
// file: it starts with "use server", so Next turns it into remote calls.

export type Sources = Map<string, string>;

// Matches `from "x"`, `import "x"` and `import("x")`.
const importPattern = /(?:from|import)\s*(?:\(\s*)?["'`]([^"'`]+)["'`]/g;
const actionsFile = "src/server/actions.ts";

function isClientFile(source: string): boolean {
  return /^\s*(?:\/\/[^\n]*\n\s*)*["']use client["']/.test(source);
}

function isUseServerFile(source: string): boolean {
  return /^\s*(?:\/\/[^\n]*\n\s*)*["']use server["']/.test(source);
}

function resolveImport(
  from: string,
  specifier: string,
  sources: Sources,
): string | undefined {
  if (!specifier.startsWith(".")) return undefined;
  const target = posix.normalize(posix.join(posix.dirname(from), specifier));
  return [target, `${target}.ts`, `${target}.tsx`, `${target}/index.ts`].find(
    (candidate) => sources.has(candidate),
  );
}

// Paths use "/" and start at the repository root, like "src/app/page.tsx".
export function findBoundaryViolations(sources: Sources): string[] {
  const inServer = (path: string) => path.startsWith("src/server/");
  const seen = new Set<string>();
  const queue = [...sources]
    .filter(([path, text]) => !inServer(path) && isClientFile(text))
    .map(([path]) => path);
  const violations: string[] = [];

  while (queue.length > 0) {
    const path = queue.pop() as string;
    if (seen.has(path)) continue;
    seen.add(path);
    for (const match of (sources.get(path) ?? "").matchAll(importPattern)) {
      const target = resolveImport(path, match[1], sources);
      if (target === undefined) continue;
      if (!inServer(target)) {
        queue.push(target);
      } else if (
        target !== actionsFile ||
        !isUseServerFile(sources.get(target) ?? "")
      ) {
        violations.push(`${path} imports ${target}`);
      }
    }
  }
  return violations;
}

// Reads every source file under src/, except tests.
export function readSources(root: string): Sources {
  const sources: Sources = new Map();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".test.ts")) {
        sources.set(
          relative(root, full).split(sep).join("/"),
          readFileSync(full, "utf8"),
        );
      }
    }
  };
  walk(join(root, "src"));
  return sources;
}
