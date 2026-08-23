import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  ApiError,
  GitHubClient,
  NoAuthError,
  RateLimitError,
  setSleepFnForTests,
  type SleepFn,
} from "../src/github/client";

type Call = { url: string; init: RequestInit | undefined };

const realFetch = globalThis.fetch;
let calls: Call[] = [];

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function textResponse(status: number, body: string, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { "content-type": "text/plain", ...headers } });
}

function mockFetch(handler: (url: string, init: RequestInit | undefined) => Response | Promise<Response>) {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    return await handler(url, init);
  }) as typeof fetch;
}

const noopSleep: SleepFn = () => Promise.resolve();

beforeEach(() => {
  calls = [];
  setSleepFnForTests(noopSleep);
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("GitHubClient.resolveToken", () => {
  test("GH_TOKEN wins over GITHUB_TOKEN", async () => {
    const token = await GitHubClient.resolveToken(
      { GH_TOKEN: "from-gh", GITHUB_TOKEN: "from-github" },
      async () => {
        throw new Error("gh must not be called");
      },
    );
    expect(token).toBe("from-gh");
  });

  test("GITHUB_TOKEN used without invoking gh", async () => {
    const token = await GitHubClient.resolveToken({ GITHUB_TOKEN: "from-github" }, async () => {
      throw new Error("gh must not be called");
    });
    expect(token).toBe("from-github");
  });

  test("gh output used when no env vars", async () => {
    const token = await GitHubClient.resolveToken({}, async () => "  tok-from-gh\n");
    expect(token).toBe("tok-from-gh");
  });

  test("NoAuthError when gh fails and no env vars", async () => {
    expect(
      GitHubClient.resolveToken({}, async () => {
        throw new Error("gh not installed");
      }),
    ).rejects.toThrow(NoAuthError);
  });
});

describe("GitHubClient.api", () => {
  test("success returns parsed JSON and sends required headers", async () => {
    mockFetch(() => jsonResponse(200, { ok: true }));
    const client = new GitHubClient("tok123");

    const result = await client.api<{ ok: boolean }>("/repos/o/r/pulls/1");

    expect(result).toEqual({ ok: true });
    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe("https://api.github.com/repos/o/r/pulls/1");
    const h = new Headers(calls[0].init?.headers);
    expect(h.get("Authorization")).toBe("Bearer tok123");
    expect(h.get("Accept")).toBe("application/vnd.github+json");
    expect(h.get("X-GitHub-Api-Version")).toBe("2026-03-10");
    expect(h.get("User-Agent")).toBe("gitwatcher");
  });

  test("records rate limit from response headers", async () => {
    mockFetch(() =>
      jsonResponse(200, {}, { "x-ratelimit-remaining": "4998", "x-ratelimit-reset": "1755900000" }),
    );
    const client = new GitHubClient("t");
    expect(client.rateLimit).toBeNull();
    await client.api("/x");
    expect(client.rateLimit).toEqual({ remaining: 4998, resetEpochSec: 1755900000 });
  });

  test("text returns raw diff and requests the GitHub diff media type", async () => {
    mockFetch(() => textResponse(200, "diff --git a/a b/a\n"));
    const client = new GitHubClient("t");

    await expect(client.text("/repos/o/r/pulls/1")).resolves.toBe("diff --git a/a b/a\n");
    const h = new Headers(calls[0].init?.headers);
    expect(h.get("Accept")).toBe("application/vnd.github.diff");
  });

  test("text follows the same transient failure retry policy", async () => {
    const sleeps: number[] = [];
    setSleepFnForTests(async (ms) => {
      sleeps.push(ms);
    });
    mockFetch(() => (calls.length < 2 ? textResponse(503, "busy") : textResponse(200, "patch")));
    const client = new GitHubClient("t");

    await expect(client.text("/repos/o/r/pulls/1")).resolves.toBe("patch");
    expect(calls.length).toBe(2);
    expect(sleeps).toEqual([1000]);
  });

  test("404 throws ApiError immediately with exactly 1 fetch call", async () => {
    mockFetch(() => jsonResponse(404, { message: "Not Found" }));
    const client = new GitHubClient("t");

    const err = await client.api("/repos/o/nope/pulls/9").catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 404, path: "/repos/o/nope/pulls/9" });
    expect(calls.length).toBe(1);
  });

  test("401 error explains how to repair authentication", async () => {
    mockFetch(() => jsonResponse(401, { message: "Bad credentials" }));
    const client = new GitHubClient("expired");

    const err = await client.api("/user").catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect(String(err)).toContain("gh auth login");
    expect(String(err)).toContain("GH_TOKEN/GITHUB_TOKEN");
    expect(calls.length).toBe(1);
  });

  test("500 twice then 200 succeeds with backoff sleeps 1s then 2s", async () => {
    const sleeps: number[] = [];
    setSleepFnForTests(async (ms) => {
      sleeps.push(ms);
    });
    mockFetch(() =>
      calls.length < 3 ? jsonResponse(500, { message: "boom" }) : jsonResponse(200, { done: true }),
    );
    const client = new GitHubClient("t");

    const result = await client.api<{ done: boolean }>("/y");

    expect(result).toEqual({ done: true });
    expect(calls.length).toBe(3);
    expect(sleeps).toEqual([1000, 2000]);
  });

  test("exhausted 5xx retries give up after 4 calls and throw ApiError", async () => {
    mockFetch(() => jsonResponse(502, { message: "bad gateway" }));
    const client = new GitHubClient("t");

    const err = await client.api("/flaky").catch((e: unknown) => e);

    expect(err).toMatchObject({ status: 502 });
    expect(calls.length).toBe(4);
  });

  test("network rejection retried then succeeds", async () => {
    const sleeps: number[] = [];
    setSleepFnForTests(async (ms) => {
      sleeps.push(ms);
    });
    mockFetch(() => {
      if (calls.length < 3) throw new TypeError("fetch failed");
      return jsonResponse(200, { recovered: true });
    });

    const client = new GitHubClient("t");
    const result = await client.api<{ recovered: boolean }>("/z");
    expect(result).toEqual({ recovered: true });
    expect(calls.length).toBe(3);
    expect(sleeps).toEqual([1000, 2000]);
  });

  test("403 with retry-after: 1 waits ~1000ms once and retries successfully", async () => {
    const sleeps: number[] = [];
    setSleepFnForTests(async (ms) => {
      sleeps.push(ms);
    });
    mockFetch(() =>
      calls.length < 2
        ? jsonResponse(403, { message: "secondary rate limit" }, { "retry-after": "1" })
        : jsonResponse(200, { ok: true }),
    );
    const client = new GitHubClient("t");

    const result = await client.api("/throttled");

    expect(result).toEqual({ ok: true });
    expect(calls.length).toBe(2);
    expect(sleeps).toEqual([1000]);
  });

  test("403 without retry-after throws RateLimitError immediately", async () => {
    mockFetch(() => jsonResponse(403, { message: "forbidden" }));
    const client = new GitHubClient("t");

    const err = await client.api("/hard-limit").catch((e: unknown) => e);

    expect(err).toBeInstanceOf(RateLimitError);
    expect(err).toMatchObject({ retryAfterSec: null });
    expect(calls.length).toBe(1);
  });

  test("429 with retry-after > 30 throws RateLimitError carrying retryAfterSec", async () => {
    mockFetch(() => jsonResponse(429, {}, { "retry-after": "60" }));
    const client = new GitHubClient("t");

    const err = await client.api("/too-busy").catch((e: unknown) => e);

    expect(err).toBeInstanceOf(RateLimitError);
    expect(err).toMatchObject({ retryAfterSec: 60 });
    expect(calls.length).toBe(1);
  });
});

describe("GitHubClient.graphql", () => {
  test("posts a typed query to GitHub GraphQL and unwraps data", async () => {
    mockFetch((_url, init) => {
      expect(init?.method).toBe("POST");
      expect(JSON.parse(String(init?.body))).toEqual({ query: "query Test { viewer { login } }", variables: { n: 1 } });
      return jsonResponse(200, { data: { viewer: { login: "octocat" } } });
    });
    const client = new GitHubClient("tok123");

    await expect(client.graphql<{ viewer: { login: string } }>("query Test { viewer { login } }", { n: 1 }))
      .resolves.toEqual({ viewer: { login: "octocat" } });
    expect(calls[0]!.url).toBe("https://api.github.com/graphql");
    const headers = new Headers(calls[0]!.init?.headers);
    expect(headers.get("Authorization")).toBe("Bearer tok123");
    expect(headers.get("Content-Type")).toBe("application/json");
  });

  test("rejects GraphQL error payloads", async () => {
    mockFetch(() => jsonResponse(200, { errors: [{ message: "forbidden" }] }));
    await expect(new GitHubClient("t").graphql("query Test { viewer { login } }")).rejects.toThrow("GraphQL query failed");
  });
});

describe("GitHubClient.post", () => {
  test("sends a JSON POST with required headers and returns parsed JSON", async () => {
    mockFetch(() => jsonResponse(201, { id: 42, body: "hello" }));
    const client = new GitHubClient("tok123");

    const result = await client.post<{ id: number; body: string }>("/repos/o/r/issues/1/comments", {
      body: "hello",
    });

    expect(result).toEqual({ id: 42, body: "hello" });
    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe("https://api.github.com/repos/o/r/issues/1/comments");
    expect(calls[0].init?.method).toBe("POST");
    expect(calls[0].init?.body).toBe(JSON.stringify({ body: "hello" }));
    const h = new Headers(calls[0].init?.headers);
    expect(h.get("Authorization")).toBe("Bearer tok123");
    expect(h.get("Accept")).toBe("application/vnd.github+json");
    expect(h.get("Content-Type")).toBe("application/json");
    expect(h.get("X-GitHub-Api-Version")).toBe("2026-03-10");
    expect(h.get("User-Agent")).toBe("gitwatcher");
  });

  test("does not retry a 5xx response", async () => {
    mockFetch(() => jsonResponse(502, { message: "bad gateway" }));
    const client = new GitHubClient("t");

    const err = await client.post("/repos/o/r/issues/1/comments", { body: "hello" }).catch((e: unknown) => e);

    expect(err).toMatchObject({ status: 502, path: "/repos/o/r/issues/1/comments" });
    expect(calls.length).toBe(1);
  });

  test("does not retry a network rejection", async () => {
    mockFetch(() => {
      throw new TypeError("fetch failed");
    });
    const client = new GitHubClient("t");

    await expect(client.post("/repos/o/r/issues/1/comments", { body: "hello" })).rejects.toThrow("fetch failed");
    expect(calls.length).toBe(1);
  });

  test("propagates a non-success response without retrying", async () => {
    mockFetch(() => jsonResponse(422, { message: "Validation Failed" }));
    const client = new GitHubClient("t");

    const err = await client.post("/repos/o/r/issues/1/comments", { body: "" }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 422, path: "/repos/o/r/issues/1/comments" });
    expect(calls.length).toBe(1);
  });
});
