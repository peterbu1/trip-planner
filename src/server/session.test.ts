import { beforeEach, describe, expect, it, vi } from "vitest";

const current = vi.hoisted(() => ({
  session: null as null | { user: { id: string; name: string; email: string } },
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("./auth.ts", () => ({
  getAuth: async () => ({ api: { getSession: async () => current.session } }),
}));

const { getUser, requireUser } = await import("./session.ts");

beforeEach(() => {
  current.session = null;
});

describe("session", () => {
  it("requireUser redirects to sign-in when there is no session", async () => {
    await expect(requireUser()).rejects.toThrow("redirect:/sign-in");
    expect(await getUser()).toBeUndefined();
  });

  it("returns only the id, name and email of the signed-in user", async () => {
    current.session = {
      user: { id: "u1", name: "Ann", email: "ann@example.test" },
    };
    expect(await requireUser()).toEqual({
      id: "u1",
      name: "Ann",
      email: "ann@example.test",
    });
  });
});
