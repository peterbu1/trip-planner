import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  chooseKind,
  connect,
  connectInMemory,
  getDb,
  postgresOptions,
} from "./db.ts";

describe("production database", () => {
  it("refuses to fall back to PGlite without a DATABASE_URL", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", "");
    await expect(getDb()).rejects.toThrow(/DATABASE_URL/);
    vi.unstubAllEnvs();
  });
});

describe("postgresOptions", () => {
  it("turns off prepared statements for a pooled address", () => {
    const pooled = postgresOptions(
      "postgres://u:p@ep-x-pooler.eu.example.test/trips",
    );
    expect(pooled.prepare).toBe(false);
    expect(pooled.max).toBe(5);
  });

  it("leaves a direct address on the defaults", () => {
    const direct = postgresOptions("postgres://u:p@ep-x.eu.example.test/trips");
    expect(direct.prepare).toBeUndefined();
    expect(direct.max).toBeUndefined();
    expect(postgresOptions("not a url").prepare).toBeUndefined();
  });
});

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
