import type { GitHubClient } from "./client";
import type { TimelineEntry, TimelineEntryKind } from "../types";
import { parsePRStack, type PRStack } from "./stack";

export type IssueCommentDto = { id: number; user: { login: string }; body: string; created_at: string };

export type PullReviewCommentDto = {
  id: number;
  user?: { login?: string | null } | null;
  body?: string | null;
  created_at?: string | null;
};

export type PullReviewDto = {
  id: number;
  user: { login: string };
  body: string | null;
  submitted_at?: string | null;
  state: string;
};

type PullDto = {
  user?: { login?: string };
  body: string | null;
  created_at: string;
  updated_at?: string;
  stack?: unknown | null;
};

export type Conversation = { entries: TimelineEntry[]; updatedAt: string; body: string | null; stack: PRStack | null };

// Timeline PK is (repo, number, id), so plain "body" is unique per conversation.
const KIND_RANK: Record<TimelineEntryKind, number> = { body: 0, comment: 1, review: 1 };

function compareEntries(a: TimelineEntry, b: TimelineEntry): number {
  if (a.submittedAt === "" || b.submittedAt === "") {
    if (a.submittedAt !== "") return -1; // empty submittedAt (undated reviews) sorts last
    if (b.submittedAt !== "") return 1;
  } else if (a.submittedAt !== b.submittedAt) {
    return a.submittedAt < b.submittedAt ? -1 : 1;
  }
  if (KIND_RANK[a.kind] !== KIND_RANK[b.kind]) return KIND_RANK[a.kind] - KIND_RANK[b.kind];
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function mergeTimeline(
  pr: { author: string; body: string | null; createdAt: string },
  comments: IssueCommentDto[],
  reviews: PullReviewDto[],
  reviewComments: PullReviewCommentDto[] = [],
): TimelineEntry[] {
  const entries: TimelineEntry[] = [
    { id: "body", kind: "body", author: pr.author, submittedAt: pr.createdAt, text: pr.body ?? "" },
    ...comments.map((c) => ({
      id: `comment:${c.id}`,
      kind: "comment" as const,
      author: c.user.login,
      submittedAt: c.created_at,
      text: c.body,
    })),
    ...reviews.map((r) => ({
      id: `review:${r.id}`,
      kind: "review" as const,
      author: r.user.login,
      submittedAt: r.submitted_at ?? "",
      text: r.body ? `[${r.state}] ${r.body}` : `[${r.state}]`,
    })),
    ...reviewComments.map((c, index) => ({
      id: `review-comment:${c.id ?? index}`,
      kind: "comment" as const,
      author: c.user?.login ?? "unknown",
      submittedAt: c.created_at ?? "",
      text: c.body ?? "",
    })),
  ];
  return entries.sort(compareEntries);
}

export async function fetchConversation(client: GitHubClient, repo: string, number: number): Promise<Conversation> {
  const [pull, comments, reviews, reviewComments] = await Promise.all([
    client.api<PullDto>(`/repos/${repo}/pulls/${number}`),
    client.api<IssueCommentDto[]>(`/repos/${repo}/issues/${number}/comments`),
    client.api<PullReviewDto[]>(`/repos/${repo}/pulls/${number}/reviews`),
    client.api<PullReviewCommentDto[]>(`/repos/${repo}/pulls/${number}/comments`),
  ]);
  return {
    entries: mergeTimeline(
      { author: pull.user?.login ?? "unknown", body: pull.body, createdAt: pull.created_at },
      comments,
      reviews,
      reviewComments,
    ),
    updatedAt: pull.updated_at ?? pull.created_at,
    body: pull.body,
    stack: parsePRStack(pull.stack),
  };
}

/** Refresh only native stack membership for a conversation already cached locally. */
export async function fetchPullStack(client: GitHubClient, repo: string, number: number): Promise<PRStack | null> {
  const pull = await client.api<Pick<PullDto, "stack">>(`/repos/${repo}/pulls/${number}`);
  return parsePRStack(pull.stack);
}
