import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { GitHubClient } from "../src/github/client";
import { fetchUnresolved, unresolvedQuery } from "../src/github/unresolved";

const realFetch = globalThis.fetch;
type Call = { url: string; init?: RequestInit };
let calls: Call[] = [];

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
}

function pull(number: number, overrides: Record<string, unknown> = {}) {
  return {
    number,
    title: `PR ${number}`,
    author: { login: `author-${number}` },
    repository: {
      nameWithOwner: "octo/widget",
      owner: { login: "octo" },
      name: "widget",
    },
    comments: { totalCount: number },
    url: `https://github.com/octo/widget/pull/${number}`,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: `2026-02-${String((number % 9) + 1).padStart(2, "0")}T00:00:00Z`,
    labels: { nodes: [{ name: "bug", color: "b60205" }] },
    reviewThreads: {
      nodes: [{ isResolved: true }],
      pageInfo: { hasNextPage: false, endCursor: null },
    },
    commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
    ...overrides,
  };
}

function searchResponse(nodes: unknown[]): Response {
  return jsonResponse({ data: { search: { nodes } } });
}

function detailResponse(connection: unknown): Response {
  return jsonResponse({ data: { repository: { pullRequest: { reviewThreads: connection } } } });
}

function requestBody(init: RequestInit | undefined): { query: string; variables: Record<string, unknown> } {
  return JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> };
}

beforeEach(() => {
  calls = [];
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("unresolvedQuery", () => {
  test("uses the open, involving account qualifiers and repository allowlist", () => {
    expect(unresolvedQuery({ repos: ["octo/widget", "acme/portal"] })).toBe(
      "is:pr state:open involves:@me (repo:octo/widget OR repo:acme/portal) sort:updated-desc",
    );
    expect(unresolvedQuery()).toBe("is:pr state:open involves:@me sort:updated-desc");
  });
});

describe("fetchUnresolved", () => {
  test("keeps unresolved threads and failing aggregate CI, with reason metadata", async () => {
    mockFetch((_url, init) => {
      const body = requestBody(init);
      expect(body.query).toContain("reviewThreads(first: 100");
      expect(body.query).toContain("commits(last: 1)");
      expect(body.query).toContain("statusCheckRollup { state }");
      return searchResponse([
        null,
        pull(1, {
          reviewThreads: {
            nodes: [{ isResolved: false }],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        }),
        pull(2, { commits: { nodes: [{ commit: { statusCheckRollup: { state: "ERROR" } } }] } }),
        pull(3, { commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] } }),
        pull(4),
        pull(5, { commits: { nodes: [{ commit: { statusCheckRollup: { state: "PENDING" } } }] } }),
        pull(6, { commits: { nodes: [{ commit: { statusCheckRollup: null } }] } }),
      ]);
    });

    const result = await fetchUnresolved(new GitHubClient("token"));

    expect(result.map((row) => row.number)).toEqual([3, 2, 1]);
    expect(result.find((row) => row.number === 1)).toMatchObject({
      reasons: ["unresolved_thread"],
      unresolvedThreadCount: 1,
      statusCheckState: null,
      attention: { unresolvedThreads: 1, failingCI: false },
    });
    expect(result.find((row) => row.number === 2)).toMatchObject({
      reasons: ["failing_ci"],
      unresolvedThreadCount: 0,
      statusCheckState: "ERROR",
      attention: { unresolvedThreads: 0, failingCI: true },
    });
    expect(result.find((row) => row.number === 3)?.reasons).toEqual(["failing_ci"]);
    expect(calls).toHaveLength(1);
  });

  test("paginates review threads after the first 100 and catches later unresolved comments", async () => {
    mockFetch((_url, init) => {
      const body = requestBody(init);
      if (body.query.includes("UnresolvedPullRequests")) {
        return searchResponse([pull(8, {
          reviewThreads: {
            nodes: Array.from({ length: 100 }, () => ({ isResolved: true })),
            pageInfo: { hasNextPage: true, endCursor: "cursor-100" },
          },
        })]);
      }
      expect(body.variables).toMatchObject({ owner: "octo", name: "widget", number: 8, cursor: "cursor-100" });
      return detailResponse({
        nodes: [{ isResolved: false }],
        pageInfo: { hasNextPage: false, endCursor: null },
      });
    });

    const result = await fetchUnresolved(new GitHubClient("token"));

    expect(result[0]).toMatchObject({
      number: 8,
      unresolvedThreadCount: 1,
      reasons: ["unresolved_thread"],
    });
    expect(calls).toHaveLength(2);
    expect(calls[1]?.url).toBe("https://api.github.com/graphql");
  });

  test("includes the allowlist in GraphQL variables and filters an unexpected repository defensively", async () => {
    mockFetch((_url, init) => {
      const body = requestBody(init);
      expect(body.variables.query).toBe("is:pr state:open involves:@me (repo:octo/widget) sort:updated-desc");
      return searchResponse([
        pull(10, { commits: { nodes: [{ commit: { statusCheckRollup: { state: "ERROR" } } }] } }),
        pull(11, {
          repository: { nameWithOwner: "acme/other", owner: { login: "acme" }, name: "other" },
          commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] },
        }),
      ]);
    });

    const result = await fetchUnresolved(new GitHubClient("token"), { repos: ["octo/widget"] });

    expect(result.map((row) => row.repo)).toEqual(["octo/widget"]);
  });

  test("caps the combined allowlist search at 100 pull requests", async () => {
    mockFetch((_url, init) => {
      const body = requestBody(init);
      expect(body.variables.query).toContain("involves:@me");
      return searchResponse(Array.from({ length: 101 }, (_, i) => pull(i + 1, {
        commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] },
      })));
    });

    const result = await fetchUnresolved(new GitHubClient("token"));

    expect(result).toHaveLength(100);
  });
});
