/**
 * Shapes and pure helpers for GitHub's review-comment API.
 *
 * This deliberately lives outside the timeline model: a review comment is
 * attached to a particular diff hunk and replies belong to that hunk's
 * conversation, rather than to the PR's chronological activity feed.
 */

import { userDisplayName, type GitHubUserDto } from "./userNames";

export type DiffSide = "LEFT" | "RIGHT";
export type ReviewSubjectType = "line" | "file";

export type PullReviewCommentDto = {
  id: number;
  user?: GitHubUserDto | null;
  body?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  path?: string | null;
  diff_hunk?: string | null;
  line?: number | null;
  original_line?: number | null;
  start_line?: number | null;
  original_start_line?: number | null;
  side?: DiffSide | null;
  start_side?: DiffSide | null;
  in_reply_to_id?: number | null;
  position?: number | null;
  original_position?: number | null;
  commit_id?: string | null;
  pull_request_review_id?: number | null;
  subject_type?: ReviewSubjectType | null;
  author_association?: string | null;
  html_url?: string | null;
};

export type ReviewComment = {
  id: number;
  author: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  path: string | null;
  diffHunk: string | null;
  line: number | null;
  originalLine: number | null;
  startLine: number | null;
  originalStartLine: number | null;
  side: DiffSide | null;
  startSide: DiffSide | null;
  inReplyToId: number | null;
  position: number | null;
  originalPosition: number | null;
  commitId: string | null;
  pullRequestReviewId: number | null;
  subjectType: ReviewSubjectType | null;
  authorAssociation: string | null;
  htmlUrl: string | null;
};

export type ReviewThread = {
  /** The top-level comment, or the first surviving comment for an orphan. */
  rootId: number;
  path: string | null;
  diffHunk: string | null;
  comments: ReviewComment[];
  /** REST does not expose these; GraphQL enrichment can fill them later. */
  isResolved: boolean | null;
  isOutdated: boolean | null;
  /** True when a reply points at a comment that was not returned by GitHub. */
  orphaned: boolean;
};

function nullableNumber(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function nullableString(value: string | null | undefined): string | null {
  return typeof value === "string" ? value : null;
}

export function normalizeReviewComment(dto: PullReviewCommentDto): ReviewComment {
  return {
    id: dto.id,
    author: userDisplayName(dto.user),
    body: dto.body ?? "",
    createdAt: dto.created_at ?? "",
    updatedAt: dto.updated_at ?? dto.created_at ?? "",
    path: nullableString(dto.path),
    diffHunk: nullableString(dto.diff_hunk),
    line: nullableNumber(dto.line),
    originalLine: nullableNumber(dto.original_line),
    startLine: nullableNumber(dto.start_line),
    originalStartLine: nullableNumber(dto.original_start_line),
    side: dto.side === "LEFT" || dto.side === "RIGHT" ? dto.side : null,
    startSide: dto.start_side === "LEFT" || dto.start_side === "RIGHT" ? dto.start_side : null,
    inReplyToId: nullableNumber(dto.in_reply_to_id),
    position: nullableNumber(dto.position),
    originalPosition: nullableNumber(dto.original_position),
    commitId: nullableString(dto.commit_id),
    pullRequestReviewId: nullableNumber(dto.pull_request_review_id),
    subjectType: dto.subject_type === "line" || dto.subject_type === "file" ? dto.subject_type : null,
    authorAssociation: nullableString(dto.author_association),
    htmlUrl: nullableString(dto.html_url),
  };
}

function compareComments(a: ReviewComment, b: ReviewComment): number {
  if (a.createdAt !== b.createdAt) {
    // Empty dates are intentionally last, and never sort before real data.
    if (!a.createdAt) return 1;
    if (!b.createdAt) return -1;
    return a.createdAt < b.createdAt ? -1 : 1;
  }
  return a.id - b.id;
}

/**
 * Groups the REST response into independent inline conversations.
 *
 * GitHub normally returns every ancestor, but this function also handles
 * partial pages and unusual reply chains. Missing-parent replies become an
 * orphan thread; cycles are broken deterministically at the lowest id.
 */
export function groupReviewThreads(input: PullReviewCommentDto[] | ReviewComment[]): ReviewThread[] {
  const byId = new Map<number, ReviewComment>();
  for (const item of input) {
    const comment = "createdAt" in item ? item : normalizeReviewComment(item);
    if (!byId.has(comment.id)) byId.set(comment.id, comment);
  }
  const comments = [...byId.values()];
  const resolved = new Map<number, { rootId: number; orphaned: boolean }>();

  function resolve(id: number): { rootId: number; orphaned: boolean } {
    const known = resolved.get(id);
    if (known) return known;
    const chain: number[] = [];
    const seen = new Map<number, number>();
    let current = id;
    let orphaned = false;
    let rootId = id;
    while (true) {
      const cached = resolved.get(current);
      if (cached) {
        rootId = cached.rootId;
        orphaned ||= cached.orphaned;
        break;
      }
      const cycleAt = seen.get(current);
      if (cycleAt !== undefined) {
        // A cycle has no genuine root. Pick a stable synthetic root from it.
        rootId = Math.min(...chain.slice(cycleAt));
        orphaned = true;
        break;
      }
      seen.set(current, chain.length);
      chain.push(current);
      const comment = byId.get(current);
      const parentId = comment?.inReplyToId ?? null;
      if (parentId === null) {
        rootId = current;
        break;
      }
      if (!byId.has(parentId)) {
        rootId = id;
        orphaned = true;
        break;
      }
      current = parentId;
    }
    const result = { rootId, orphaned };
    for (const memberId of chain) resolved.set(memberId, result);
    return result;
  }

  const groups = new Map<number, ReviewThread>();
  for (const comment of comments) {
    const membership = resolve(comment.id);
    let thread = groups.get(membership.rootId);
    if (!thread) {
      thread = {
        rootId: membership.rootId,
        path: comment.path,
        diffHunk: comment.diffHunk,
        comments: [],
        isResolved: null,
        isOutdated: null,
        orphaned: membership.orphaned,
      };
      groups.set(membership.rootId, thread);
    }
    thread.orphaned ||= membership.orphaned;
    // Replies commonly repeat path/diff_hunk, while sparse API fixtures may
    // omit them. Use the first non-null value for a useful thread header.
    if (thread.path === null && comment.path !== null) thread.path = comment.path;
    if (thread.diffHunk === null && comment.diffHunk !== null) thread.diffHunk = comment.diffHunk;
    thread.comments.push(comment);
  }

  const threads = [...groups.values()];
  for (const thread of threads) thread.comments.sort(compareComments);
  threads.sort((a, b) => compareComments(a.comments[0]!, b.comments[0]!));
  return threads;
}

export type DiffRowKind = "context" | "addition" | "deletion" | "meta";

export type DiffRow = {
  kind: DiffRowKind;
  marker: " " | "+" | "-" | "";
  text: string;
  oldLine: number | null;
  newLine: number | null;
  target: boolean;
};

export type ParsedDiffHunk = {
  header: string | null;
  rows: DiffRow[];
  rawLines: string[];
  valid: boolean;
  error: string | null;
};

export type CommentTarget = {
  side: DiffSide;
  startLine: number;
  endLine: number;
};

/** Selects the current-side line range, falling back to original coordinates. */
export function commentTarget(comment: ReviewComment): CommentTarget | null {
  if (comment.subjectType === "file") return null;
  const side = comment.side ?? comment.startSide ??
    (comment.originalLine !== null || comment.originalStartLine !== null ? "LEFT" : "RIGHT");
  const endLine = side === "LEFT" ? comment.originalLine ?? comment.line : comment.line ?? comment.originalLine;
  const startLine = side === "LEFT"
    ? comment.originalStartLine ?? comment.startLine ?? endLine
    : comment.startLine ?? comment.originalStartLine ?? endLine;
  if (endLine === null || startLine === null) return null;
  return { side, startLine: Math.min(startLine, endLine), endLine: Math.max(startLine, endLine) };
}

const HUNK_HEADER = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@(?:\s.*)?$/;

/** Parses a GitHub `diff_hunk` and marks rows covered by a comment target. */
export function parseDiffHunk(hunk: string | null | undefined, target: CommentTarget | null = null): ParsedDiffHunk {
  const rawLines = hunk?.split(/\r?\n/) ?? [];
  const header = rawLines[0] ?? null;
  const match = header?.match(HUNK_HEADER);
  if (!match) {
    return { header, rows: [], rawLines, valid: false, error: hunk ? "invalid hunk header" : "missing diff hunk" };
  }
  let oldLine = Number(match[1]);
  let newLine = Number(match[3]);
  const rows: DiffRow[] = [];
  for (const line of rawLines.slice(1)) {
    if (line.startsWith("\\")) {
      rows.push({ kind: "meta", marker: "", text: line, oldLine: null, newLine: null, target: false });
      continue;
    }
    const marker = line[0] as " " | "+" | "-" | undefined;
    if (marker !== " " && marker !== "+" && marker !== "-") {
      return { header, rows: [], rawLines, valid: false, error: "invalid hunk row" };
    }
    const row: DiffRow = {
      kind: marker === "+" ? "addition" : marker === "-" ? "deletion" : "context",
      marker,
      text: line.slice(1),
      oldLine: marker === "+" ? null : oldLine,
      newLine: marker === "-" ? null : newLine,
      target: false,
    };
    if (target) {
      const number = target.side === "LEFT" ? row.oldLine : row.newLine;
      row.target = number !== null && number >= target.startLine && number <= target.endLine;
    }
    rows.push(row);
    if (marker !== "+") oldLine += 1;
    if (marker !== "-") newLine += 1;
  }
  return { header, rows, rawLines, valid: true, error: null };
}

export function parseCommentDiff(comment: ReviewComment): ParsedDiffHunk {
  return parseDiffHunk(comment.diffHunk, commentTarget(comment));
}
