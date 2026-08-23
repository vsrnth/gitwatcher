import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { GitHubClient } from "../src/github/client";
import { postGeneralComment, replyToReviewThread } from "../src/github/comments";

const realFetch = globalThis.fetch;
let calls: Array<{ url: string; init: RequestInit | undefined }> = [];

function mockFetch(body: unknown): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    return new Response(JSON.stringify(body), {
      status: 201,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
}

beforeEach(() => {
  calls = [];
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("pull request comments", () => {
  test("posts a general pull request comment through the issue comments endpoint", async () => {
    mockFetch({ id: 101, body: "Looks good" });

    await expect(postGeneralComment(new GitHubClient("token"), "octo/repo", 17, "Looks good")).resolves.toEqual({
      id: 101,
      body: "Looks good",
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.github.com/repos/octo/repo/issues/17/comments");
    expect(calls[0].init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ body: "Looks good" });
  });

  test("replies to the top-level review comment endpoint", async () => {
    mockFetch({ id: 102, body: "I pushed a fix" });

    await expect(replyToReviewThread(new GitHubClient("token"), "octo/repo", 17, 9001, "I pushed a fix")).resolves.toEqual({
      id: 102,
      body: "I pushed a fix",
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.github.com/repos/octo/repo/pulls/17/comments/9001/replies");
    expect(calls[0].init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ body: "I pushed a fix" });
  });
});
