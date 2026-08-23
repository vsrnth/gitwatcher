import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { GitHubClient } from "../src/github/client";
import { fetchFeed, feedQuery, parsePRLabels, parseRepoFullName, REPO_QUERY_CHUNK_SIZE } from "../src/github/search";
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
    labels: [],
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
      all: "",
    };
    for (const feed of Object.keys(expected) as Feed[]) {
      expect(feedQuery(feed)).toBe(expected[feed]);
    }
  });

  test("scopes every feed at the GitHub query level when repos are configured", () => {
    const config = { repos: ["octo/widget", "acme/portal"] };
    expect(feedQuery("all", config)).toBe("is:pr state:open (repo:octo/widget OR repo:acme/portal)");
    expect(feedQuery("mentions", config)).toBe(
      "is:pr state:open mentions:@me (repo:octo/widget OR repo:acme/portal)",
    );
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

describe("parsePRLabels", () => {
  test("keeps valid GitHub label names and colors and ignores malformed values", () => {
    expect(parsePRLabels([
      { name: "bug", color: "b60205" },
      { name: "needs review", color: "0e8a16" },
      { name: "missing color" },
      "not a label",
      null,
    ])).toEqual([
      { name: "bug", color: "b60205" },
      { name: "needs review", color: "0e8a16" },
    ]);
  });

  test("defaults absent or non-array labels to an empty list", () => {
    expect(parsePRLabels(undefined)).toEqual([]);
    expect(parsePRLabels({ name: "bug", color: "b60205" })).toEqual([]);
  });
});

describe("fetchFeed", () => {
  test("maps fields, fills login/comments defaults, filters non-PR items", async () => {
    mockFetch(() =>
      searchResponse([
        item(1, { labels: [{ name: "bug", color: "b60205" }] }),
        { ...item(2), pull_request: undefined },
        { ...item(3), user: {} },
        { ...item(4), comments: undefined },
      ]),
    );
    const client = new GitHubClient("t");

    const summaries = await fetchFeed(client, "mentions");

    expect(summaries).toEqual([
      { ...summary(1, "user-1", 1), labels: [{ name: "bug", color: "b60205" }] },
      summary(3, "unknown", 3),
      summary(4, "user-4", 0),
    ]);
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

  test("sends the repository allowlist in the search request", async () => {
    mockFetch(() => searchResponse([item(1)]));
    const client = new GitHubClient("t");

    await fetchFeed(client, "all", { repos: ["octo/widget", "acme/portal"] });

    expect(calls[0]!.url).toContain(
      encodeURIComponent("is:pr state:open (repo:octo/widget OR repo:acme/portal)"),
    );
  });

  test("discovers accessible repositories before querying an unconfigured All feed", async () => {
    mockFetch((url) => {
      if (url.includes("/user/repos?")) {
        return new Response(JSON.stringify([{ full_name: "octo/widget" }]), { status: 200 });
      }
      return searchResponse([item(1)]);
    });
    const client = new GitHubClient("t");

    expect(await fetchFeed(client, "all")).toEqual([summary(1, "user-1", 1)]);
    expect(calls[0]!.url).toContain("/user/repos?");
    expect(calls[1]!.url).toContain(encodeURIComponent("is:pr state:open (repo:octo/widget)"));
  });

  test("returns empty All when the account has no accessible repositories", async () => {
    mockFetch(() => new Response(JSON.stringify([]), { status: 200 }));
    const client = new GitHubClient("t");

    expect(await fetchFeed(client, "all")).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  test("chunks All queries and merges duplicate PRs by repository and number", async () => {
    const repos = Array.from({ length: 13 }, (_, i) => `owner/repo-${i}`);
    mockFetch((url) => {
      if (url.includes("/user/repos?")) {
        return new Response(JSON.stringify(repos.map((full_name) => ({ full_name }))), { status: 200 });
      }
      const pageItems = url.includes("repo-0")
        ? [item(1, { updated_at: "2026-03-03T00:00:00Z" })]
        : [item(1, { updated_at: "2026-03-02T00:00:00Z" }), item(2, { updated_at: "2026-03-01T00:00:00Z" })];
      return searchResponse(pageItems);
    });
    const client = new GitHubClient("t");

    const result = await fetchFeed(client, "all");

    expect(calls.filter((call) => call.url.includes("/search/issues")).length).toBe(2);
    expect(result.map((pr) => `${pr.repo}#${pr.number}`)).toEqual(["octo/widget#1", "octo/widget#2"]);
    expect(result[0]!.updatedAt).toBe("2026-03-03T00:00:00Z");
  });

  test("chunks configured repository scopes for account-specific feeds", async () => {
    const repos = Array.from({ length: REPO_QUERY_CHUNK_SIZE + 1 }, (_, i) => `owner/repo-${i}`);
    mockFetch(() => searchResponse([]));
    const client = new GitHubClient("t");

    await fetchFeed(client, "mentions", { repos });

    expect(calls).toHaveLength(2);
    expect(calls.every((call) => call.url.includes(encodeURIComponent("mentions:@me")))).toBe(true);
    expect(calls[0]!.url).toContain(encodeURIComponent("repo:owner/repo-0"));
    expect(calls[1]!.url).toContain(encodeURIComponent(`repo:owner/repo-${REPO_QUERY_CHUNK_SIZE}`));
  });
});
