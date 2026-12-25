import { beforeEach, describe, expect, it, vi } from "vitest";
import { connect } from "./db.ts";

// No database and no network: the driver and the migrator only record calls.
const calls = vi.hoisted(() => [] as string[]);
const migrate = vi.hoisted(() => vi.fn());

vi.mock("postgres", () => ({
  default: (url: string) => {
    calls.push(`open ${url}`);
    const query = async (strings: TemplateStringsArray) => {
      calls.push(strings[0]?.includes("unlock") ? "unlock" : "lock");
    };
    return Object.assign(query, {
      end: async () => {
        calls.push("end");
      },
    });
  },
}));
vi.mock("drizzle-orm/postgres-js", () => ({ drizzle: () => ({}) }));
vi.mock("drizzle-orm/postgres-js/migrator", () => ({ migrate }));

const pooled = "postgres://u:p@ep-x-pooler.example.test/trips";
const direct = "postgres://u:p@ep-x.example.test/trips";

describe("migrations on PostgreSQL", () => {
  beforeEach(() => {
    calls.length = 0;
    migrate.mockReset();
    migrate.mockImplementation(async () => {
      calls.push("migrate");
    });
  });

  it("locks, migrates and unlocks on the direct address", async () => {
    await connect({ url: pooled, migrationUrl: direct });
    expect(calls).toEqual([
      `open ${direct}`,
      "lock",
      "migrate",
      "unlock",
      "end",
      `open ${pooled}`,
    ]);
  });

  it("unlocks and closes when a migration fails", async () => {
    migrate.mockRejectedValue(new Error("bad migration"));
    await expect(connect({ url: direct })).rejects.toThrow("bad migration");
    expect(calls).toEqual([`open ${direct}`, "lock", "unlock", "end"]);
  });

  it("will not lock through a pooler", async () => {
    await expect(connect({ url: pooled })).rejects.toThrow(
      /DATABASE_URL_UNPOOLED/,
    );
    expect(calls).toEqual([]);
  });
});
