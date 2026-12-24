import { afterEach, describe, expect, it, vi } from "vitest";
import { lastDevLink, sendSignInLink } from "./email.ts";

afterEach(() => vi.restoreAllMocks());

const noNetwork = vi.fn(async () => {
  throw new Error("no network in tests");
});

describe("sendSignInLink", () => {
  it("prints the link in development and remembers it", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await sendSignInLink(
      "Ann@Example.test",
      "http://localhost:3000/x",
      { NODE_ENV: "development" },
      noNetwork,
    );
    expect(log).toHaveBeenCalledWith(expect.stringContaining("/x"));
    expect(lastDevLink("ann@example.test")).toBe("http://localhost:3000/x");
    expect(noNetwork).not.toHaveBeenCalled();
  });

  it("never prints the link in production, and refuses without a key", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await expect(
      sendSignInLink(
        "bob@example.test",
        "http://x/secret",
        { NODE_ENV: "production" },
        noNetwork,
      ),
    ).rejects.toThrow();
    expect(log).not.toHaveBeenCalled();
    expect(lastDevLink("bob@example.test")).toBeUndefined();
  });

  it("posts to Resend when configured, and prints nothing", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const send = vi.fn(async () => new Response("{}", { status: 200 }));
    await sendSignInLink(
      "cy@example.test",
      "http://x/link",
      { NODE_ENV: "production", RESEND_API_KEY: "key", EMAIL_FROM: "a@b.test" },
      send as unknown as typeof fetch,
    );
    expect(send).toHaveBeenCalledTimes(1);
    const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(JSON.parse(String(init.body)).to).toEqual(["cy@example.test"]);
    expect(log).not.toHaveBeenCalled();
    expect(lastDevLink("cy@example.test")).toBeUndefined();
  });

  it("fails when Resend refuses", async () => {
    const send = vi.fn(async () => new Response("no", { status: 403 }));
    await expect(
      sendSignInLink(
        "di@example.test",
        "http://x/link",
        { RESEND_API_KEY: "key", EMAIL_FROM: "a@b.test" },
        send as unknown as typeof fetch,
      ),
    ).rejects.toThrow("403");
  });
});
