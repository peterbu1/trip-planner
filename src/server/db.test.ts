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
  });
});

describe("connect", () => {
  it("uses PGlite when there is no URL", async () => {
    const connection = await connectInMemory();
    expect(connection.kind).toBe("pglite");
    await connection.close();
  });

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
