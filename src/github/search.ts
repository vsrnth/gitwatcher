import type { GitHubClient } from "./client";
import type { GitWatcherConfig } from "../config";
import type { Feed, PRLabel, PRSummary } from "../types";

const PER_PAGE = 50;
const MAX_PAGES = 2;
export const REPO_QUERY_CHUNK_SIZE = 12;

const FEED_QUALIFIERS: Record<Feed, string> = {
  review_requested: "review-requested:@me",
  mentions: "mentions:@me",
  mine: "author:@me",
  involves: "involves:@me",
  all: "",
};

export function feedQuery(feed: Feed, config?: GitWatcherConfig): string {
  const accountQualifier = FEED_QUALIFIERS[feed];
  // An All query must always carry repository qualifiers. fetchFeed discovers
  // the account's accessible repositories before constructing it.
  if (feed === "all" && !config?.repos.length) return "";
  const repoQualifier = config?.repos.length
    ? `(${config.repos.map((repo) => `repo:${repo}`).join(" OR ")})`
    : "";
  return ["is:pr", "state:open", accountQualifier, repoQualifier].filter(Boolean).join(" ");
}

export function parseRepoFullName(repositoryUrl: string): string {
  const match = /\/repos\/([^/]+)\/([^/]+)/.exec(repositoryUrl);
  if (!match) throw new Error(`cannot parse repo full name from ${repositoryUrl}`);
  return `${match[1]}/${match[2]}`;
}

type SearchItem = {
  number: number;
  title: string;
  user?: { login?: string };
  comments?: number;
  html_url: string;
  created_at: string;
  updated_at: string;
  repository_url: string;
  pull_request?: unknown;
  labels?: unknown;
};

type AccessibleRepo = { full_name?: string };

export async function fetchAccessibleRepos(client: GitHubClient): Promise<string[]> {
  const repos: string[] = [];
  for (let page = 1; ; page++) {
    const path =
      `/user/repos?affiliation=owner%2Ccollaborator%2Corganization_member` +
      `&per_page=100&page=${page}`;
    const pageRepos = await client.api<AccessibleRepo[]>(path);
    for (const repo of pageRepos) {
      if (repo.full_name && !repos.includes(repo.full_name)) repos.push(repo.full_name);
    }
    if (pageRepos.length < 100) break;
  }
  return repos;
}

function chunks<T>(values: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < values.length; i += size) result.push(values.slice(i, i + size));
  return result;
}

/** Parse the loose label objects returned by GitHub's issue search endpoint. */
export function parsePRLabels(input: unknown): PRLabel[] {
  if (!Array.isArray(input)) return [];
  return input.flatMap((value): PRLabel[] => {
    if (!value || typeof value !== "object") return [];
    const label = value as { name?: unknown; color?: unknown };
    if (typeof label.name !== "string" || typeof label.color !== "string") return [];
    return [{ name: label.name, color: label.color }];
  });
}

function toSummary(it: SearchItem): PRSummary | null {
  if (!it.pull_request) return null; // defensive: search can surface non-PR issues
  return {
    repo: parseRepoFullName(it.repository_url),
    number: it.number,
    title: it.title,
    author: it.user?.login ?? "unknown",
    comments: it.comments ?? 0,
    htmlUrl: it.html_url,
    createdAt: it.created_at,
    updatedAt: it.updated_at,
    labels: parsePRLabels(it.labels),
  };
}

export async function fetchFeed(client: GitHubClient, feed: Feed, config?: GitWatcherConfig): Promise<PRSummary[]> {
  const repos = feed === "all" ? config?.repos ?? (await fetchAccessibleRepos(client)) : config?.repos ?? [];
  if (feed === "all" && repos.length === 0) return [];
  const queryConfigs = repos.length
    ? chunks(repos, REPO_QUERY_CHUNK_SIZE).map((chunk) => ({ repos: chunk }))
    : [config];
  const summaries: PRSummary[] = [];
  for (const queryConfig of queryConfigs) {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const query = feedQuery(feed, queryConfig);
      const path =
        `/search/issues?q=${encodeURIComponent(query)}` +
        `&sort=updated&order=desc&per_page=${PER_PAGE}&page=${page}`;
      const { items } = await client.api<{ items: SearchItem[] }>(path);
      for (const it of items) {
        const summary = toSummary(it);
        if (summary) summaries.push(summary);
      }
      if (items.length < PER_PAGE) break;
    }
  }
  const deduped = new Map<string, PRSummary>();
  for (const summary of summaries) {
    const key = `${summary.repo}#${summary.number}`;
    const previous = deduped.get(key);
    if (!previous || summary.updatedAt > previous.updatedAt) deduped.set(key, summary);
  }
  const result = [...deduped.values()];
  return queryConfigs.length > 1 || feed === "all"
    ? result.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    : result;
}
