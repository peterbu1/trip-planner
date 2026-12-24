import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseKind, connect, connectInMemory, getDb } from "./db.ts";

afterEach(() => vi.unstubAllEnvs());

describe("getDb", () => {
  it("tries again after a failed connection", async () => {
    // Nothing listens on port 1, so this connection is refused.
    vi.stubEnv("DATABASE_URL", "postgres://u:p@127.0.0.1:1/trips");
    await expect(getDb()).rejects.toThrow();
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("PGLITE_DATA_DIR", "memory://");
    await expect(getDb()).resolves.toBeDefined();
    // Starting PGlite can pass the default 5 seconds while other tests run.
  }, 30_000);
});

describe("connect", () => {
  it("uses PGlite when there is no URL", async () => {
    const connection = await connectInMemory();
    expect(connection.kind).toBe("pglite");
    await connection.close();
  });

  it("creates the data folder and any missing parents", async () => {
    const root = await mkdtemp(join(tmpdir(), "trip-planner-db-"));
    try {
      const connection = await connect({
        dataDir: join(root, "missing", "pglite"),
      });
      await connection.close();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
    // A database on disk is slow to create while other tests run.
  }, 30_000);

  it("uses PGlite when the URL is empty", async () => {
    const connection = await connect({ url: "", dataDir: "memory://" });
    expect(connection.kind).toBe("pglite");
    await connection.close();
  });

  it("picks PostgreSQL only when given a URL, without connecting", () => {
    expect(chooseKind({ url: "postgres://u:p@db.example/trips" })).toBe(
      "postgres",
    );
    expect(chooseKind({ url: "" })).toBe("pglite");
    expect(chooseKind({})).toBe("pglite");
  });
});
