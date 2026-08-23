import type { GitWatcherConfig } from "../config";
import type { GitHubClient } from "./client";
import type { PRLabel, PRSummary } from "../types";
import { normalizeCIStatus } from "./ciStatus";

/** Why a pull request appears in the unresolved queue. */
export type UnresolvedReason = "unresolved_thread" | "failing_ci";

/** A PR summary plus the facts explaining its unresolved-queue membership. */
export type UnresolvedPRSummary = PRSummary & {
  reasons: UnresolvedReason[];
  unresolvedThreadCount: number;
  statusCheckState: "ERROR" | "FAILURE" | null;
};

const MAX_RESULTS = 100;
const REPO_QUERY_CHUNK_SIZE = 12;

type GraphQLReviewThread = { isResolved: boolean | null };
type ReviewThreadsConnection = {
  nodes: GraphQLReviewThread[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
};
type GraphQLPullRequest = {
  number: number;
  title: string;
  author: { login: string } | null;
  repository: { nameWithOwner: string; owner: { login: string }; name: string } | null;
  comments: { totalCount: number };
  url: string;
  createdAt: string;
  updatedAt: string;
  labels: { nodes: Array<{ name: string; color: string }> };
  reviewThreads: ReviewThreadsConnection;
  commits: { nodes: Array<{ commit: { statusCheckRollup: { state: string | null } | null } }> };
};
type SearchPage = { search: { nodes: Array<GraphQLPullRequest | null> } };
type ReviewThreadsPage = {
  repository: { pullRequest: { reviewThreads: ReviewThreadsConnection } | null } | null;
};

/** Build GitHub's account-scoped search query for the unresolved queue. */
export function unresolvedQuery(config?: GitWatcherConfig): string {
  const repoQualifier = config?.repos.length
    ? `(${config.repos.map((repo) => `repo:${repo}`).join(" OR ")})`
    : "";
  return ["is:pr", "state:open", "involves:@me", repoQualifier, "sort:updated-desc"].filter(Boolean).join(" ");
}

function chunks<T>(values: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < values.length; i += size) result.push(values.slice(i, i + size));
  return result;
}

function configuredSearchQueries(config?: GitWatcherConfig): string[] {
  const repos = config?.repos ?? [];
  if (repos.length === 0) return [unresolvedQuery(config)];
  return chunks(repos, REPO_QUERY_CHUNK_SIZE).map((repoChunk) => unresolvedQuery({ repos: repoChunk }));
}

const SEARCH_QUERY = `
  query UnresolvedPullRequests($query: String!) {
    search(query: $query, type: ISSUE, first: 100) {
      nodes {
        ... on PullRequest {
          number
          title
          author { login }
          repository { nameWithOwner owner { login } name }
          comments { totalCount }
          url
          createdAt
          updatedAt
          labels(first: 100) { nodes { name color } }
          reviewThreads(first: 100) {
            nodes { isResolved }
            pageInfo { hasNextPage endCursor }
          }
          commits(last: 1) {
            nodes { commit { statusCheckRollup { state } } }
          }
        }
      }
    }
  }
`;

const REVIEW_THREADS_QUERY = `
  query UnresolvedReviewThreads($owner: String!, $name: String!, $number: Int!, $cursor: String) {
    repository(owner: $owner, name: $name) {
      pullRequest(number: $number) {
        reviewThreads(first: 100, after: $cursor) {
          nodes { isResolved }
          pageInfo { hasNextPage endCursor }
        }
      }
    }
  }
`;

function validLabels(input: GraphQLPullRequest["labels"]): PRLabel[] {
  return input.nodes.flatMap((label) =>
    typeof label.name === "string" && typeof label.color === "string"
      ? [{ name: label.name, color: label.color }]
      : [],
  );
}

function splitRepo(repo: string): { owner: string; name: string } | null {
  const slash = repo.indexOf("/");
  if (slash <= 0 || slash === repo.length - 1) return null;
  return { owner: repo.slice(0, slash), name: repo.slice(slash + 1) };
}

function isAllowedRepo(repo: string, config?: GitWatcherConfig): boolean {
  return !config?.repos.length || config.repos.includes(repo);
}

function unresolvedCount(connection: ReviewThreadsConnection | null | undefined): number {
  return connection?.nodes.reduce((count, thread) => count + (thread.isResolved === false ? 1 : 0), 0) ?? 0;
}

async function countReviewThreads(
  client: GitHubClient,
  repo: string,
  number: number,
  initial: ReviewThreadsConnection | null | undefined,
): Promise<number> {
  let count = unresolvedCount(initial);
  let pageInfo = initial?.pageInfo;
  if (!pageInfo) return count;
  const parts = splitRepo(repo);
  if (!parts) return count;
  let cursor = pageInfo.endCursor;
  while (pageInfo.hasNextPage) {
    if (!cursor) break;
    const page = await client.graphql<ReviewThreadsPage>(REVIEW_THREADS_QUERY, {
      owner: parts.owner,
      name: parts.name,
      number,
      cursor,
    });
    const connection = page.repository?.pullRequest?.reviewThreads;
    if (!connection) break;
    count += unresolvedCount(connection);
    pageInfo = connection.pageInfo;
    cursor = pageInfo.endCursor;
  }
  return count;
}

function toSummary(pr: GraphQLPullRequest): PRSummary | null {
  const repo = pr.repository?.nameWithOwner;
  if (!repo || typeof pr.number !== "number") return null;
  return {
    repo,
    number: pr.number,
    title: pr.title,
    author: pr.author?.login ?? "unknown",
    comments: pr.comments?.totalCount ?? 0,
    htmlUrl: pr.url,
    createdAt: pr.createdAt,
    updatedAt: pr.updatedAt,
    labels: validLabels(pr.labels ?? { nodes: [] }),
  };
}

/** Fetch up to 100 open PRs involving @me with unresolved threads or failing CI. */
export async function fetchUnresolved(
  client: GitHubClient,
  config?: GitWatcherConfig,
): Promise<UnresolvedPRSummary[]> {
  const results = new Map<string, UnresolvedPRSummary>();
  for (const query of configuredSearchQueries(config)) {
    if (results.size >= MAX_RESULTS) break;
    const page = await client.graphql<SearchPage>(SEARCH_QUERY, { query });
    for (const pr of page.search.nodes) {
      if (results.size >= MAX_RESULTS) break;
      if (!pr) continue;
      const summary = toSummary(pr);
      if (!summary || !isAllowedRepo(summary.repo, config)) continue;
      const unresolvedThreadCount = await countReviewThreads(client, summary.repo, summary.number, pr.reviewThreads);
      const ciStatus = normalizeCIStatus(pr.commits.nodes[0]?.commit.statusCheckRollup?.state);
      const statusCheckState = ciStatus === "ERROR" || ciStatus === "FAILURE" ? ciStatus : null;
      const reasons: UnresolvedReason[] = [];
      if (unresolvedThreadCount > 0) reasons.push("unresolved_thread");
      if (statusCheckState !== null) reasons.push("failing_ci");
      if (reasons.length === 0) continue;
      results.set(`${summary.repo}#${summary.number}`, {
        ...summary,
        reasons,
        unresolvedThreadCount,
        statusCheckState,
        ciStatus,
        attention: { unresolvedThreads: unresolvedThreadCount, failingCI: statusCheckState !== null },
      });
    }
  }
  return [...results.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export const fetchUnresolvedFeed = fetchUnresolved;
export const fetchUnresolvedPRs = fetchUnresolved;
export const unresolvedQueries = { search: SEARCH_QUERY, reviewThreads: REVIEW_THREADS_QUERY } as const;
