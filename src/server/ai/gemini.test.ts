import { afterEach, describe, expect, it, vi } from "vitest";
import {
  apiRevision,
  defaultModel,
  geminiProvider,
  geminiUrl,
  serviceFailed,
  unexpectedAnswer,
} from "./gemini.ts";
import type { SuggestionRequest } from "./provider.ts";

const request: SuggestionRequest = {
  startDate: "2027-06-01",
  endDate: "2027-06-05",
  cities: ["Boston", "Denver"],
  interests: ["food", "hiking"],
  count: 3,
};
const answer = { suggestions: [{ destination: "Lisbon" }] };
const env = { GEMINI_API_KEY: "test-key-not-real" };

function stubFetch(response: Response | (() => Promise<Response>)) {
  const fn = vi.fn(async (_url: string, _init: RequestInit) =>
    typeof response === "function" ? response() : response,
  );
  vi.stubGlobal("fetch", fn);
  return fn;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

afterEach(() => vi.unstubAllGlobals());

describe("the Gemini provider", () => {
  it("sends the documented request and nothing else", async () => {
    const fetchMock = stubFetch(
      json({ outputs: [{ text: JSON.stringify(answer) }] }),
    );
    const signal = new AbortController().signal;
    expect(await geminiProvider(env).suggest(request, signal)).toEqual(answer);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(geminiUrl);
    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/interactions",
    );
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({
      "x-goog-api-key": "test-key-not-real",
      "Content-Type": "application/json",
      "Api-Revision": apiRevision,
    });
    expect(init?.signal).toBe(signal);

    const body = JSON.parse(String(init?.body));
    expect(Object.keys(body).sort()).toEqual([
      "input",
      "model",
      "response_format",
    ]);
    expect(body.model).toBe(defaultModel);
    expect(body.response_format).toMatchObject({
      type: "text",
      mime_type: "application/json",
    });
    expect(body.response_format.schema.required).toEqual(["suggestions"]);
    // The prompt holds the dates, cities and interests, and no more.
    expect(body.input).toContain("2027-06-01 to 2027-06-05");
    expect(body.input).toContain("Boston; Denver");
    expect(body.input).toContain("food; hiking");
    // The key travels only in its header.
    expect(String(init?.body)).not.toContain("test-key-not-real");
  });

  it("uses GEMINI_MODEL when set", async () => {
    const fetchMock = stubFetch(json({ output_text: JSON.stringify(answer) }));
    await geminiProvider({ ...env, GEMINI_MODEL: "other-model" }).suggest(
      request,
      new AbortController().signal,
    );
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.model).toBe("other-model");
  });

  it("reads each of the three answer shapes", async () => {
    const text = JSON.stringify(answer);
    const shapes = [
      { outputs: [{ type: "thought" }, { text }] },
      { output_text: text },
      { candidates: [{ content: { parts: [{ text }] } }] },
    ];
    for (const shape of shapes) {
      stubFetch(json(shape));
      expect(
        await geminiProvider(env).suggest(
          request,
          new AbortController().signal,
        ),
      ).toEqual(answer);
    }
  });

  it("fails cleanly on an answer it does not understand", async () => {
    const bad = [
      {},
      [],
      null,
      "text",
      { outputs: "nope" },
      { outputs: [{ text: "not json" }] },
      { candidates: [null, { content: null }] },
    ];
    for (const body of bad) {
      stubFetch(json(body));
      await expect(
        geminiProvider(env).suggest(request, new AbortController().signal),
      ).rejects.toThrow(unexpectedAnswer);
    }
    stubFetch(new Response("<html>", { status: 200 }));
    await expect(
      geminiProvider(env).suggest(request, new AbortController().signal),
    ).rejects.toThrow(unexpectedAnswer);
  });

  it("fails cleanly on an error status or a network failure", async () => {
    stubFetch(json({ error: { message: "secret detail" } }, 500));
    await expect(
      geminiProvider(env).suggest(request, new AbortController().signal),
    ).rejects.toThrow(serviceFailed);
    stubFetch(async () => {
      throw new TypeError("network down");
    });
    await expect(
      geminiProvider(env).suggest(request, new AbortController().signal),
    ).rejects.toThrow(serviceFailed);
  });

  it("makes no request without a key", async () => {
    const fetchMock = stubFetch(json({}));
    await expect(
      geminiProvider({}).suggest(request, new AbortController().signal),
    ).rejects.toThrow("not set up");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
