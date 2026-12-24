import { describe, expect, it } from "vitest";
import { findBoundaryViolations, readSources } from "../boundary-check.ts";

describe("server boundary", () => {
  it("keeps src/server out of browser code", () => {
    expect(findBoundaryViolations(readSources(process.cwd()))).toEqual([]);
  });

  it("marks every file in src/server as server-only", () => {
    const missing = [...readSources(process.cwd())]
      .filter(
        ([path, text]) =>
          path.startsWith("src/server/") &&
          // drizzle-kit loads the schema in plain Node, where server-only throws.
          // The stub is what Vitest swaps in for server-only.
          path !== "src/server/schema.ts" &&
          path !== "src/server/server-only-stub.ts" &&
          !/import\s+["']server-only["']/.test(text),
      )
      .map(([path]) => path);
    expect(missing).toEqual([]);
  });

  describe("the check itself", () => {
    const server = new Map([
      ["src/server/repo.ts", 'import "server-only";\nexport const x = 1;\n'],
      [
        "src/server/actions.ts",
        '"use server";\nexport async function f() {}\n',
      ],
    ]);

    it("catches a client file importing server code directly", () => {
      const sources = new Map(server).set(
        "src/app/bad.tsx",
        '"use client";\nimport { x } from "../server/repo.ts";\n',
      );
      expect(findBoundaryViolations(sources)).toEqual([
        "src/app/bad.tsx imports src/server/repo.ts",
      ]);
    });

    it("catches server code reached through another file", () => {
      const sources = new Map(server)
        .set("src/app/ui.tsx", '"use client";\nimport "../helper.ts";\n')
        .set("src/helper.ts", 'import { x } from "./server/repo.ts";\n');
      expect(findBoundaryViolations(sources)).toEqual([
        "src/helper.ts imports src/server/repo.ts",
      ]);
    });

    it("catches a dynamic import", () => {
      const sources = new Map(server).set(
        "src/app/bad.tsx",
        '"use client";\nconst m = () => import("../server/repo.ts");\n',
      );
      expect(findBoundaryViolations(sources)).toEqual([
        "src/app/bad.tsx imports src/server/repo.ts",
      ]);
    });

    it("exempts only the actions file, not any use-server file", () => {
      const sources = new Map(server)
        .set("src/server/other.ts", '"use server";\n')
        .set(
          "src/app/bad.tsx",
          '"use client";\nimport "../server/other.ts";\n',
        );
      expect(findBoundaryViolations(sources)).toEqual([
        "src/app/bad.tsx imports src/server/other.ts",
      ]);
    });

    it("allows server components and use-server actions", () => {
      const sources = new Map(server)
        .set("src/app/page.tsx", 'import { x } from "../server/repo.ts";\n')
        .set(
          "src/app/ui.tsx",
          '"use client";\nimport { f } from "../server/actions.ts";\n',
        );
      expect(findBoundaryViolations(sources)).toEqual([]);
    });
  });
});
