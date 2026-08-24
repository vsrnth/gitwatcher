import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { GitHubClient } from "../src/github/client";
import {
  fetchConversation,
  mergeTimeline,
  type IssueCommentDto,
  type PullReviewCommentDto,
  type PullReviewDto,
} from "../src/github/pr";
import { parsePRStack } from "../src/github/stack";

type Call = { url: string; init: RequestInit | undefined };

const realFetch = globalThis.fetch;
let calls: Call[] = [];

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    return await handler(url, init);
  }) as typeof fetch;
}

function comment(id: number, submittedAt: string, body = `comment ${id}`): IssueCommentDto {
  return { id, user: { login: ` commenter-${id}`.trim() }, body, created_at: submittedAt };
}

function review(id: number, state = "APPROVED", opts: { body?: string | null; at?: string | null } = {}): PullReviewDto {
  return { id, user: { login: `reviewer-${id}` }, body: opts.body ?? null, submitted_at: opts.at ?? null, state };
}

function reviewComment(
  id: number,
  submittedAt: string | null,
  body: string | null = `inline comment ${id}`,
): PullReviewCommentDto {
  return { id, user: { login: `review-commenter-${id}` }, body, created_at: submittedAt };
}

beforeEach(() => {
  calls = [];
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("mergeTimeline", () => {
  test("body entry first on timestamp tie", () => {
    const entries = mergeTimeline(
      { author: "alice", body: "the PR", createdAt: "2026-03-01T00:00:00Z" },
      [comment(1, "2026-03-01T00:00:00Z")],
      [],
    );

    expect(entries[0]).toEqual({
      id: "body",
      kind: "body",
      author: "alice",
      submittedAt: "2026-03-01T00:00:00Z",
      text: "the PR",
    });
    expect(entries[1]?.kind).toBe("comment");
  });

  test("interleaves kinds by submittedAt", () => {
    const entries = mergeTimeline(
      { author: "alice", body: "b", createdAt: "2026-03-01T01:00:00Z" },
      [comment(10, "2026-03-01T02:00:00Z")],
      [review(20, "CHANGES_REQUESTED", { at: "2026-03-01T03:00:00Z", body: "please fix" })],
    );

    expect(entries.map((e) => e.id)).toEqual(["body", "comment:10", "review:20"]);
  });

  test("null-body review renders [state] alone", () => {
    const entries = mergeTimeline({ author: "a", body: null, createdAt: "t0" }, [], [review(7)]);

    const r = entries.find((e) => e.kind === "review");
    expect(r?.text).toBe("[APPROVED]");
    expect(r?.author).toBe("reviewer-7");
    expect(r?.submittedAt).toBe("");
  });

  test("non-null review body prefixed with [state]", () => {
    const entries = mergeTimeline({ author: "a", body: null, createdAt: "t0" }, [], [
      review(8, "COMMENTED", { at: "2026-03-02T00:00:00Z", body: "nit here" }),
    ]);

    expect(entries.find((e) => e.id === "review:8")?.text).toBe("[COMMENTED] nit here");
  });

  test("review without submittedAt sorts last", () => {
    const entries = mergeTimeline(
      { author: "a", body: "b", createdAt: "2026-03-01T05:00:00Z" },
      [comment(1, "2026-03-01T09:00:00Z")],
      [review(2, "APPROVED", { at: null })],
    );

    expect(entries.map((e) => e.id)).toEqual(["body", "comment:1", "review:2"]);
  });

  test("same-timestamp non-body entries tiebreak lexicographically by id", () => {
    const entries = mergeTimeline(
      { author: "a", body: "b", createdAt: "2026-03-01T00:00:00Z" },
      [comment(30, "2026-03-01T01:00:00Z"), comment(4, "2026-03-01T01:00:00Z")],
      [],
    );

    expect(entries.map((e) => e.id)).toEqual(["body", "comment:30", "comment:4"]);
  });

  test("omits status-only COMMENTED review summaries represented by inline review threads", () => {
    const entries = mergeTimeline(
      { author: "a", body: "b", createdAt: "2026-03-01T00:00:00Z" },
      [],
      [review(20, "COMMENTED", { at: "2026-03-01T03:00:00Z" })],
    );

    expect(entries.map((e) => e.id)).toEqual(["body"]);
  });
});

describe("parsePRStack", () => {
  test("accepts only complete native stack metadata", () => {
    expect(parsePRStack({ number: 42, size: 3, position: 2, base: { ref: "main" } })).toEqual({
      number: 42,
      size: 3,
      position: 2,
      base: { ref: "main" },
    });
    expect(parsePRStack({ number: 42, size: 3, position: 4, base: { ref: "main" } })).toBeNull();
    expect(parsePRStack({ number: 42, size: 3, position: 2, base: { ref: "" } })).toBeNull();
    expect(parsePRStack(null)).toBeNull();
  });
});

describe("fetchConversation", () => {
  test("uses public profile names across the PR conversation", async () => {
    mockFetch((url, init) => {
      if (url.endsWith("/graphql")) {
        const body = JSON.parse(String(init?.body)) as { query: string; variables?: { ids?: string[] } };
        if (body.query.includes("ProfileNames")) {
          const names: Record<string, string> = {
            U_AUTHOR: "bob",
            U_COMMENT: "Robert Commenter",
            U_REVIEW: "Carol Reviewer",
            U_INLINE: "Dana Inline",
          };
          return jsonResponse(200, {
            data: { nodes: body.variables?.ids?.map((id) => ({ id, name: names[id], login: id })) ?? [] },
          });
        }
        return jsonResponse(200, {
          data: {
            repository: {
              pullRequest: {
                reviewThreads: {
                  nodes: [{ isResolved: false, isOutdated: false, comments: { nodes: [{ databaseId: 12 }] } }],
                  pageInfo: { hasNextPage: false, endCursor: null },
                },
              },
            },
          },
        });
      }
      if (url.includes("/pulls/42/comments?")) {
        return jsonResponse(200, [{
          ...reviewComment(12, "2026-03-01T05:00:00Z"),
          user: { login: "dana", node_id: "U_INLINE" },
        }]);
      }
      if (url.includes("/pulls/42/reviews?")) {
        return jsonResponse(200, [{
          ...review(5, "APPROVED", { at: "2026-03-02T00:00:00Z", body: "lgtm" }),
          user: { login: "carol", node_id: "U_REVIEW" },
        }]);
      }
      if (url.endsWith("/pulls/42")) {
        return jsonResponse(200, {
          user: { login: "alice", node_id: "U_AUTHOR" },
          body: "PR body",
          created_at: "2026-03-01T00:00:00Z",
        });
      }
      return jsonResponse(200, [{
        ...comment(9, "2026-03-01T06:00:00Z"),
        user: { login: "bob", node_id: "U_COMMENT" },
      }]);
    });

    const conversation = await fetchConversation(new GitHubClient("t"), "o/r", 42);

    expect(conversation.entries.map((entry) => entry.author)).toEqual([
      "bob",
      "Robert Commenter",
      "Carol Reviewer",
    ]);
    expect(conversation.reviewThreads[0]!.comments[0]!.author).toBe("Dana Inline");
  });

  test("issues four parallel requests and assembles Conversation", async () => {
    mockFetch((url) => {
      if (url.endsWith("/graphql")) {
        return jsonResponse(200, {
          data: {
            repository: {
              pullRequest: {
                reviewThreads: {
                  nodes: [{ isResolved: true, isOutdated: false, comments: { nodes: [{ databaseId: 12 }] } }],
                  pageInfo: { hasNextPage: false, endCursor: null },
                },
              },
            },
          },
        });
      }
      if (url.includes("/pulls/42/comments?")) {
        return jsonResponse(200, [
          {
            ...reviewComment(12, "2026-03-01T05:00:00Z", "inline note"),
            path: "src/widget.ts",
            diff_hunk: "@@ -1 +1 @@\n-old\n+new",
            line: 1,
            side: "RIGHT",
          },
        ]);
      }
      if (url.includes("/pulls/42")) {
        if (url.includes("/reviews?")) return jsonResponse(200, [review(5, "APPROVED", { at: "2026-03-02T00:00:00Z", body: "lgtm" })]);
        return jsonResponse(200, {
          number: 42,
          user: { login: "alice" },
          title: "Add thing",
          body: "PR body text",
          created_at: "2026-03-01T00:00:00Z",
          updated_at: "2026-03-03T00:00:00Z",
          html_url: "https://github.com/o/r/pull/42",
          stack: { number: 42, size: 3, position: 2, base: { ref: "main" } },
        });
      }
      return jsonResponse(200, [comment(9, "2026-03-01T06:00:00Z")]);
    });
    const client = new GitHubClient("t");

    const conversation = await fetchConversation(client, "o/r", 42);

    const urls = calls.map((c) => c.url).sort();
    expect(urls).toEqual([
      "https://api.github.com/graphql",
      "https://api.github.com/repos/o/r/issues/42/comments?per_page=100&page=1",
      "https://api.github.com/repos/o/r/pulls/42",
      "https://api.github.com/repos/o/r/pulls/42/comments?per_page=100&page=1",
      "https://api.github.com/repos/o/r/pulls/42/reviews?per_page=100&page=1",
    ]);
    expect(conversation.updatedAt).toBe("2026-03-03T00:00:00Z");
    expect(conversation.stack).toEqual({ number: 42, size: 3, position: 2, base: { ref: "main" } });
    expect(conversation.entries.map((e) => e.id)).toEqual(["body", "comment:9", "review:5"]);
    expect(conversation.reviewThreads).toHaveLength(1);
    expect(conversation.reviewThreads[0]).toMatchObject({
      path: "src/widget.ts",
      rootId: 12,
      isResolved: true,
      isOutdated: false,
    });
    expect(conversation.reviewThreads[0]!.comments[0]!.body).toBe("inline note");
    expect(conversation.entries[0]).toEqual({
      id: "body",
      kind: "body",
      author: "alice",
      submittedAt: "2026-03-01T00:00:00Z",
      text: "PR body text",
    });
  });

  test("continues through full issue-comment and review pages", async () => {
    const commentsPage = Array.from({ length: 100 }, (_, i) => comment(i + 1, `2026-03-01T00:${String(i).padStart(2, "0")}:00Z`));
    const reviewsPage = Array.from({ length: 100 }, (_, i) => review(i + 1, "APPROVED", { at: `2026-03-02T00:${String(i).padStart(2, "0")}:00Z` }));
    mockFetch((url) => {
      const page = new URL(url).searchParams.get("page");
      if (url.endsWith("/pulls/8")) {
        return jsonResponse(200, { user: { login: "a" }, body: "x", created_at: "2026-04-01T00:00:00Z" });
      }
      if (url.includes("/issues/8/comments")) {
        return page === "1" ? jsonResponse(200, commentsPage) : jsonResponse(200, [comment(101, "2026-03-03T00:00:00Z")]);
      }
      if (url.includes("/pulls/8/reviews")) {
        return page === "1" ? jsonResponse(200, reviewsPage) : jsonResponse(200, [review(101, "APPROVED", { at: "2026-03-03T00:00:00Z" })]);
      }
      if (url.endsWith("/graphql")) {
        return jsonResponse(200, { errors: [{ message: "GraphQL unavailable" }] });
      }
      return jsonResponse(200, []);
    });
    const client = new GitHubClient("t");

    const conversation = await fetchConversation(client, "o/r", 8);

    expect(conversation.entries.filter((entry) => entry.kind === "comment")).toHaveLength(101);
    expect(conversation.entries.filter((entry) => entry.kind === "review")).toHaveLength(101);
    expect(calls.filter(({ url }) => url.includes("/issues/8/comments")).map(({ url }) => url)).toEqual([
      "https://api.github.com/repos/o/r/issues/8/comments?per_page=100&page=1",
      "https://api.github.com/repos/o/r/issues/8/comments?per_page=100&page=2",
    ]);
    expect(calls.filter(({ url }) => url.includes("/pulls/8/reviews")).map(({ url }) => url)).toEqual([
      "https://api.github.com/repos/o/r/pulls/8/reviews?per_page=100&page=1",
      "https://api.github.com/repos/o/r/pulls/8/reviews?per_page=100&page=2",
    ]);
  });

  test("paginates GraphQL review threads and joins status by REST root id", async () => {
    mockFetch((url, init) => {
      if (url.includes("/pulls/9/comments?")) return jsonResponse(200, [reviewComment(77, "2026-04-01T01:00:00Z")]);
      if (url.includes("/pulls/9/reviews?")) return jsonResponse(200, []);
      if (url.endsWith("/pulls/9")) {
        return jsonResponse(200, { user: { login: "a" }, body: "x", created_at: "2026-04-01T00:00:00Z" });
      }
      if (url.endsWith("/graphql")) {
        const body = JSON.parse(String(init?.body)) as { variables: { cursor: string | null } };
        const first = body.variables.cursor === null;
        return jsonResponse(200, {
          data: {
            repository: {
              pullRequest: {
                reviewThreads: {
                  nodes: [{
                    isResolved: first,
                    isOutdated: !first,
                    comments: { nodes: [{ databaseId: first ? 77 : 99 }] },
                  }],
                  pageInfo: first
                    ? { hasNextPage: true, endCursor: "cursor-1" }
                    : { hasNextPage: false, endCursor: null },
                },
              },
            },
          },
        });
      }
      return jsonResponse(200, []);
    });
    const conversation = await fetchConversation(new GitHubClient("t"), "o/r", 9);

    expect(conversation.reviewThreads[0]).toMatchObject({ rootId: 77, isResolved: true, isOutdated: false });
    expect(calls.filter(({ url }) => url.endsWith("/graphql"))).toHaveLength(2);
  });

  test("keeps REST review threads when GraphQL enrichment is unavailable", async () => {
    mockFetch((url) => {
      if (url.includes("/pulls/10/comments?")) return jsonResponse(200, [reviewComment(88, "2026-04-01T01:00:00Z")]);
      if (url.endsWith("/pulls/10")) {
        return jsonResponse(200, { user: { login: "a" }, body: "x", created_at: "2026-04-01T00:00:00Z" });
      }
      if (url.endsWith("/graphql")) return jsonResponse(200, { errors: [{ message: "forbidden" }] });
      return jsonResponse(200, []);
    });
    const conversation = await fetchConversation(new GitHubClient("t"), "o/r", 10);

    expect(conversation.reviewThreads).toHaveLength(1);
    expect(conversation.reviewThreads[0]).toMatchObject({ rootId: 88, isResolved: null, isOutdated: null });
  });

  test("missing pull updated_at falls back to created_at", async () => {
    mockFetch((url) => {
      if (url.endsWith("/pulls/7")) {
        return jsonResponse(200, { user: { login: "a" }, body: "x", created_at: "2026-04-01T00:00:00Z" });
      }
      return jsonResponse(200, []);
    });
    const client = new GitHubClient("t");

    const conversation = await fetchConversation(client, "o/r", 7);

    expect(conversation.updatedAt).toBe("2026-04-01T00:00:00Z");
    expect(conversation.body).toBe("x");
    expect(conversation.stack).toBeNull();
  });
});
