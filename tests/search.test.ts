import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { GitHubClient } from "../src/github/client";
import { fetchFeed, feedQuery, parseRepoFullName } from "../src/github/search";
import type { Feed } from "../src/types";

type Call = { url: string };

const realFetch = globalThis.fetch;
let calls: Call[] = [];

function mockFetch(handler: (url: string) => Response | Promise<Response>) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url });
    return await handler(url);
  }) as typeof fetch;
}

function searchResponse(items: unknown[]): Response {
  return new Response(JSON.stringify({ total_count: items.length, incomplete_results: false, items }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function updatedAt(n: number): string {
  return `2026-02-${String((n % 9) + 1).padStart(2, "0")}T00:00:00Z`;
}

function item(n: number, extra: Record<string, unknown> = {}) {
  return {
    number: n,
    title: `PR ${n}`,
    user: { login: `user-${n}` },
    comments: n,
    html_url: `https://github.com/o/r/pull/${n}`,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: updatedAt(n),
    repository_url: "https://api.github.com/repos/octo/widget",
    pull_request: { diff_url: "x" },
    ...extra,
  };
}

function summary(n: number, author: string, comments: number) {
  return {
    repo: "octo/widget",
    number: n,
    title: `PR ${n}`,
    author,
    comments,
    htmlUrl: `https://github.com/o/r/pull/${n}`,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: updatedAt(n),
  };
}

beforeEach(() => {
  calls = [];
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("feedQuery", () => {
  test("exact query per feed", () => {
    const expected: Record<Feed, string> = {
      review_requested: "is:pr state:open review-requested:@me",
      mentions: "is:pr state:open mentions:@me",
      mine: "is:pr state:open author:@me",
      involves: "is:pr state:open involves:@me",
    };
    for (const feed of Object.keys(expected) as Feed[]) {
      expect(feedQuery(feed)).toBe(expected[feed]);
    }
  });
});

describe("parseRepoFullName", () => {
  test("extracts owner/name from repository_url", () => {
    expect(parseRepoFullName("https://api.github.com/repos/octo/widget")).toBe("octo/widget");
  });

  test("throws on URLs without a repos segment", () => {
    expect(() => parseRepoFullName("https://github.com/octo")).toThrow();
    expect(() => parseRepoFullName("https://example.com/nothing/here")).toThrow();
  });
});

describe("fetchFeed", () => {
  test("maps fields, fills login/comments defaults, filters non-PR items", async () => {
    mockFetch(() =>
      searchResponse([
        item(1),
        { ...item(2), pull_request: undefined },
        { ...item(3), user: {} },
        { ...item(4), comments: undefined },
      ]),
    );
    const client = new GitHubClient("t");

    const summaries = await fetchFeed(client, "mentions");

    expect(summaries).toEqual([summary(1, "user-1", 1), summary(3, "unknown", 3), summary(4, "user-4", 0)]);
    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe(
      "https://api.github.com/search/issues?q=" +
        encodeURIComponent("is:pr state:open mentions:@me") +
        "&sort=updated&order=desc&per_page=50&page=1",
    );
  });

  test("requests page 2 only when page 1 returned exactly 50 items", async () => {
    mockFetch((url) =>
      searchResponse(url.includes("page=1") ? Array.from({ length: 50 }, (_, i) => item(i + 1)) : [item(51)]),
    );
    const client = new GitHubClient("t");

    const summaries = await fetchFeed(client, "mine");

    expect(summaries.map((s) => s.number)).toEqual([...Array.from({ length: 50 }, (_, i) => i + 1), 51]);
    expect(calls.length).toBe(2);
    expect(calls[1].url.endsWith("&per_page=50&page=2")).toBe(true);
  });

  test("stops after a short first page with one call", async () => {
    mockFetch(() => searchResponse([item(1), item(2)]));
    const client = new GitHubClient("t");

    const summaries = await fetchFeed(client, "involves");

    expect(summaries.length).toBe(2);
    expect(calls.length).toBe(1);
  });
});
