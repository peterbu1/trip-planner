import { describe, expect, it } from "vitest";
import { chooseKind, connect, connectInMemory } from "./db.ts";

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
