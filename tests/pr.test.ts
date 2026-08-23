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

function mockFetch(handler: (url: string) => Response | Promise<Response>) {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    return await handler(url);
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

  test("includes inline review comments chronologically with defensive defaults", () => {
    const entries = mergeTimeline(
      { author: "a", body: "b", createdAt: "2026-03-01T00:00:00Z" },
      [],
      [review(20, "COMMENTED", { at: "2026-03-01T03:00:00Z" })],
      [
        reviewComment(10, "2026-03-01T02:00:00Z", "please rename this"),
        { id: 11, user: null, body: null, created_at: null },
      ],
    );

    expect(entries.map((e) => e.id)).toEqual(["body", "review-comment:10", "review:20", "review-comment:11"]);
    expect(entries.find((e) => e.id === "review-comment:10")).toMatchObject({
      kind: "comment",
      author: "review-commenter-10",
      submittedAt: "2026-03-01T02:00:00Z",
      text: "please rename this",
    });
    expect(entries.find((e) => e.id === "review-comment:11")).toMatchObject({
      kind: "comment",
      author: "unknown",
      submittedAt: "",
      text: "",
    });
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
  test("issues four parallel requests and assembles Conversation", async () => {
    mockFetch((url) => {
      if (url.endsWith("/comments") && url.includes("/pulls/42")) {
        return jsonResponse(200, [reviewComment(12, "2026-03-01T05:00:00Z", "inline note")]);
      }
      if (url.includes("/pulls/42")) {
        if (url.endsWith("/reviews")) return jsonResponse(200, [review(5, "APPROVED", { at: "2026-03-02T00:00:00Z", body: "lgtm" })]);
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
      "https://api.github.com/repos/o/r/issues/42/comments",
      "https://api.github.com/repos/o/r/pulls/42",
      "https://api.github.com/repos/o/r/pulls/42/comments",
      "https://api.github.com/repos/o/r/pulls/42/reviews",
    ]);
    expect(conversation.updatedAt).toBe("2026-03-03T00:00:00Z");
    expect(conversation.stack).toEqual({ number: 42, size: 3, position: 2, base: { ref: "main" } });
    expect(conversation.entries.map((e) => e.id)).toEqual(["body", "review-comment:12", "comment:9", "review:5"]);
    expect(conversation.entries.find((e) => e.id === "review-comment:12")?.text).toBe("inline note");
    expect(conversation.entries[0]).toEqual({
      id: "body",
      kind: "body",
      author: "alice",
      submittedAt: "2026-03-01T00:00:00Z",
      text: "PR body text",
    });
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
