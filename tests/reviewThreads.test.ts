import { describe, expect, test } from "bun:test";
import {
  commentTarget,
  groupReviewThreads,
  normalizeReviewComment,
  parseDiffHunk,
  parseCommentDiff,
  type PullReviewCommentDto,
  type ReviewComment,
} from "../src/github/reviewThreads";

function dto(id: number, extra: Partial<PullReviewCommentDto> = {}): PullReviewCommentDto {
  return {
    id,
    user: { login: `user-${id}` },
    body: `comment ${id}`,
    created_at: `2026-01-01T00:00:0${id}Z`,
    path: "src/a.ts",
    diff_hunk: "@@ -2,2 +2,3 @@ function a\n context\n+added\n context 2",
    line: 3,
    side: "RIGHT",
    ...extra,
  };
}

describe("normalizeReviewComment", () => {
  test("keeps line metadata and supplies safe defaults", () => {
    const result = normalizeReviewComment(dto(1, {
      user: null,
      body: null,
      created_at: null,
      original_line: 7,
      start_line: 3,
      original_start_line: 5,
      side: "LEFT",
      start_side: "LEFT",
      in_reply_to_id: 2,
      position: null,
      commit_id: "abc",
      subject_type: "line",
    }));
    expect(result).toMatchObject({
      author: "unknown",
      body: "",
      createdAt: "",
      originalLine: 7,
      startLine: 3,
      originalStartLine: 5,
      side: "LEFT",
      inReplyToId: 2,
      position: null,
      commitId: "abc",
    });
  });
});

describe("groupReviewThreads", () => {
  test("groups nested replies and sorts each thread chronologically", () => {
    const threads = groupReviewThreads([
      dto(3, { in_reply_to_id: 2, created_at: "2026-01-01T00:00:03Z" }),
      dto(1, { created_at: "2026-01-01T00:00:02Z" }),
      dto(2, { in_reply_to_id: 1, created_at: "2026-01-01T00:00:01Z" }),
    ]);
    expect(threads).toHaveLength(1);
    expect(threads[0]).toMatchObject({ rootId: 1, orphaned: false });
    expect(threads[0]!.comments.map((comment) => comment.id)).toEqual([2, 1, 3]);
  });

  test("keeps an orphan reply visible as its own thread", () => {
    const threads = groupReviewThreads([dto(9, { in_reply_to_id: 404 })]);
    expect(threads[0]).toMatchObject({ rootId: 9, orphaned: true });
  });

  test("breaks reply cycles deterministically", () => {
    const threads = groupReviewThreads([
      dto(8, { in_reply_to_id: 9 }),
      dto(9, { in_reply_to_id: 8 }),
    ]);
    expect(threads).toHaveLength(1);
    expect(threads[0]).toMatchObject({ rootId: 8, orphaned: true });
  });

  test("uses non-null path and hunk from a sparse reply", () => {
    const sparse = dto(2, { in_reply_to_id: 1, path: "src/reply.ts", diff_hunk: "@@ -1 +1 @@\n-old\n+new" });
    const threads = groupReviewThreads([dto(1, { path: null, diff_hunk: null }), sparse]);
    expect(threads[0]).toMatchObject({ path: "src/reply.ts", diffHunk: "@@ -1 +1 @@\n-old\n+new" });
  });
});

const hunk = [
  "@@ -10,4 +10,5 @@ function example()",
  " context",
  "-old line",
  "+new line",
  "+another new line",
  " context after",
  "\\ No newline at end of file",
].join("\n");

function reviewComment(overrides: Partial<ReviewComment>): ReviewComment {
  return { ...normalizeReviewComment(dto(1)), ...overrides };
}

describe("parseDiffHunk", () => {
  test("tracks old/new line numbers and marks right-side targets", () => {
    const parsed = parseDiffHunk(hunk, { side: "RIGHT", startLine: 11, endLine: 12 });
    expect(parsed.valid).toBe(true);
    expect(parsed.rows.map((row) => [row.kind, row.oldLine, row.newLine, row.target])).toEqual([
      ["context", 10, 10, false],
      ["deletion", 11, null, false],
      ["addition", null, 11, true],
      ["addition", null, 12, true],
      ["context", 12, 13, false],
      ["meta", null, null, false],
    ]);
  });

  test("marks left/deleted lines using original coordinates", () => {
    const parsed = parseCommentDiff(reviewComment({
      side: "LEFT",
      originalLine: 11,
      originalStartLine: 11,
      line: 11,
      diffHunk: hunk,
    }));
    expect(parsed.rows.find((row) => row.kind === "deletion")?.target).toBe(true);
    expect(parsed.rows.find((row) => row.kind === "addition")?.target).toBe(false);
  });

  test("supports one-line headers with omitted counts", () => {
    const parsed = parseDiffHunk("@@ -1 +1 @@\n-old\n+new");
    expect(parsed.valid).toBe(true);
    expect(parsed.rows.map((row) => [row.oldLine, row.newLine])).toEqual([[1, null], [null, 1]]);
  });

  test("returns a safe invalid result for missing or malformed hunks", () => {
    expect(parseDiffHunk(null)).toMatchObject({ valid: false, rows: [], error: "missing diff hunk" });
    expect(parseDiffHunk("not a hunk\n+line")).toMatchObject({ valid: false, rows: [], error: "invalid hunk header" });
    expect(parseDiffHunk("@@ -1 +1 @@\n? malformed")).toMatchObject({ valid: false, rows: [], error: "invalid hunk row" });
  });
});

describe("commentTarget", () => {
  test("uses original start/end range on left and falls back to current line", () => {
    expect(commentTarget(reviewComment({
      side: "LEFT",
      originalStartLine: 5,
      originalLine: 7,
    }))).toEqual({ side: "LEFT", startLine: 5, endLine: 7 });
    expect(commentTarget(reviewComment({ side: "RIGHT", line: 4 }))).toEqual({
      side: "RIGHT", startLine: 4, endLine: 4,
    });
  });

  test("does not assign a line target to a file comment", () => {
    expect(commentTarget(reviewComment({ subjectType: "file", line: 3 }))).toBeNull();
    expect(commentTarget(reviewComment({ line: null, originalLine: null }))).toBeNull();
  });
});
