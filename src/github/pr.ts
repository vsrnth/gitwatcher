import type { GitHubClient } from "./client";
import type { TimelineEntry, TimelineEntryKind } from "../types";
import { parsePRStack, type PRStack } from "./stack";
import {
  groupReviewThreads,
  type PullReviewCommentDto,
  type ReviewThread,
} from "./reviewThreads";
import { fetchUserDisplayNames, userDisplayName, type GitHubUserDto } from "./userNames";

export type IssueCommentDto = { id: number; user?: GitHubUserDto | null; body: string; created_at: string };

export type { PullReviewCommentDto } from "./reviewThreads";

export type PullReviewDto = {
  id: number;
  user?: GitHubUserDto | null;
  body: string | null;
  submitted_at?: string | null;
  state: string;
};

const PAGE_SIZE = 100;

type PullDto = {
  user?: GitHubUserDto;
  body: string | null;
  created_at: string;
  updated_at?: string;
  stack?: unknown | null;
};

export type Conversation = {
  entries: TimelineEntry[];
  reviewThreads: ReviewThread[];
  updatedAt: string;
  body: string | null;
  stack: PRStack | null;
};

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
): TimelineEntry[] {
  const entries: TimelineEntry[] = [
    { id: "body", kind: "body", author: pr.author, submittedAt: pr.createdAt, text: pr.body ?? "" },
    ...comments.map((c) => ({
      id: `comment:${c.id}`,
      kind: "comment" as const,
      author: userDisplayName(c.user),
      submittedAt: c.created_at,
      text: c.body,
    })),
    // GitHub creates a status-only COMMENTED review when inline comments are
    // submitted. Those comments are rendered in ReviewThreads, so keeping the
    // empty parent review here only duplicates them in Activity. A review-level
    // body is still unique conversation content and must remain visible.
    ...reviews.filter((r) => r.state !== "COMMENTED" || Boolean(r.body?.trim())).map((r) => ({
      id: `review:${r.id}`,
      kind: "review" as const,
      author: userDisplayName(r.user),
      submittedAt: r.submitted_at ?? "",
      text: r.body ? `[${r.state}] ${r.body}` : `[${r.state}]`,
    })),
  ];
  return entries.sort(compareEntries);
}

export async function fetchReviewComments(
  client: GitHubClient,
  repo: string,
  number: number,
): Promise<PullReviewCommentDto[]> {
  const comments: PullReviewCommentDto[] = [];
  for (let page = 1; ; page++) {
    const batch = await client.api<PullReviewCommentDto[]>(
      `/repos/${repo}/pulls/${number}/comments?per_page=100&page=${page}`,
    );
    comments.push(...batch);
    if (batch.length < 100) return comments;
  }
}

async function fetchPaginated<T>(client: GitHubClient, path: string): Promise<T[]> {
  const values: T[] = [];
  for (let page = 1; ; page++) {
    const batch = await client.api<T[]>(`${path}?per_page=${PAGE_SIZE}&page=${page}`);
    values.push(...batch);
    if (batch.length < PAGE_SIZE) return values;
  }
}

type GraphQLReviewThread = {
  isResolved: boolean;
  isOutdated: boolean;
  comments: { nodes: Array<{ databaseId: number | null }> };
};

type GraphQLReviewThreadsPage = {
  repository: {
    pullRequest: {
      reviewThreads: {
        nodes: GraphQLReviewThread[];
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
      };
    } | null;
  } | null;
};

const REVIEW_THREADS_QUERY = `
  query ReviewThreads($owner: String!, $name: String!, $number: Int!, $cursor: String) {
    repository(owner: $owner, name: $name) {
      pullRequest(number: $number) {
        reviewThreads(first: 100, after: $cursor) {
          nodes {
            isResolved
            isOutdated
            comments(first: 100) { nodes { databaseId } }
          }
          pageInfo { hasNextPage endCursor }
        }
      }
    }
  }
`;

function splitRepo(repo: string): { owner: string; name: string } | null {
  const slash = repo.indexOf("/");
  if (slash <= 0 || slash === repo.length - 1) return null;
  return { owner: repo.slice(0, slash), name: repo.slice(slash + 1) };
}

function applyReviewThreadStatuses(threads: ReviewThread[], nodes: GraphQLReviewThread[]): void {
  const byCommentId = new Map<number, { isResolved: boolean; isOutdated: boolean }>();
  for (const node of nodes) {
    for (const comment of node.comments.nodes) {
      if (typeof comment.databaseId === "number") {
        byCommentId.set(comment.databaseId, node);
      }
    }
  }
  for (const thread of threads) {
    // The root comment is the authoritative stable join key. Falling back to
    // a reply keeps partial REST pages useful when an ancestor is missing.
    const status = byCommentId.get(thread.rootId)
      ?? thread.comments.map((comment) => byCommentId.get(comment.id)).find(Boolean);
    if (status) {
      thread.isResolved = status.isResolved;
      thread.isOutdated = status.isOutdated;
    }
  }
}

async function enrichReviewThreads(
  client: GitHubClient,
  repo: string,
  number: number,
  threads: ReviewThread[],
): Promise<void> {
  const parts = splitRepo(repo);
  if (!parts || threads.length === 0) return;
  const nodes: GraphQLReviewThread[] = [];
  let cursor: string | null = null;
  for (;;) {
    const page: GraphQLReviewThreadsPage = await client.graphql<GraphQLReviewThreadsPage>(REVIEW_THREADS_QUERY, {
      owner: parts.owner,
      name: parts.name,
      number,
      cursor,
    });
    const connection: GraphQLReviewThreadsPage["repository"] extends infer R
      ? R extends { pullRequest: infer P } ? P extends { reviewThreads: infer C } ? C | null : null : null
      : null = page.repository?.pullRequest?.reviewThreads ?? null;
    if (!connection) return;
    nodes.push(...connection.nodes);
    if (!connection.pageInfo.hasNextPage) break;
    if (!connection.pageInfo.endCursor) return;
    cursor = connection.pageInfo.endCursor;
  }
  applyReviewThreadStatuses(threads, nodes);
}

export function fetchIssueComments(client: GitHubClient, repo: string, number: number): Promise<IssueCommentDto[]> {
  return fetchPaginated<IssueCommentDto>(client, `/repos/${repo}/issues/${number}/comments`);
}

export function fetchPullReviews(client: GitHubClient, repo: string, number: number): Promise<PullReviewDto[]> {
  return fetchPaginated<PullReviewDto>(client, `/repos/${repo}/pulls/${number}/reviews`);
}

export async function fetchConversation(client: GitHubClient, repo: string, number: number): Promise<Conversation> {
  const [pull, comments, reviews, reviewComments] = await Promise.all([
    client.api<PullDto>(`/repos/${repo}/pulls/${number}`),
    fetchIssueComments(client, repo, number),
    fetchPullReviews(client, repo, number),
    fetchReviewComments(client, repo, number),
  ]);
  const threads = groupReviewThreads(reviewComments);
  const authorUsers = [
    pull.user,
    ...comments.map((comment) => comment.user),
    ...reviews.map((review) => review.user),
    ...reviewComments.map((comment) => comment.user),
  ];
  const [names] = await Promise.all([
    fetchUserDisplayNames(client, authorUsers),
    enrichReviewThreads(client, repo, number, threads).catch(() => {
      // Thread state is optional enrichment. REST data remains usable for
      // tokens/scopes where the GraphQL connection is unavailable.
    }),
  ]);
  for (const user of authorUsers) {
    const login = user?.login?.trim();
    const name = login ? names.get(login) : undefined;
    if (user && name) user.name = name;
  }
  const entries = mergeTimeline(
    { author: userDisplayName(pull.user), body: pull.body, createdAt: pull.created_at },
    comments,
    reviews,
  );
  const reviewCommentsById = new Map(reviewComments.map((comment) => [comment.id, comment]));
  for (const thread of threads) {
    for (const comment of thread.comments) {
      comment.author = userDisplayName(reviewCommentsById.get(comment.id)?.user);
    }
  }
  return {
    entries,
    reviewThreads: threads,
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
