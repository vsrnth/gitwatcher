import type { GitHubClient } from "./client";
import type { Feed, PRSummary } from "../types";

const PER_PAGE = 50;
const MAX_PAGES = 2;

const FEED_QUALIFIERS: Record<Feed, string> = {
  review_requested: "review-requested:@me",
  mentions: "mentions:@me",
  mine: "author:@me",
  involves: "involves:@me",
};

export function feedQuery(feed: Feed): string {
  return `is:pr state:open ${FEED_QUALIFIERS[feed]}`;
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
};

export async function fetchFeed(client: GitHubClient, feed: Feed): Promise<PRSummary[]> {
  const summaries: PRSummary[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const path =
      `/search/issues?q=${encodeURIComponent(feedQuery(feed))}` +
      `&sort=updated&order=desc&per_page=${PER_PAGE}&page=${page}`;
    const { items } = await client.api<{ items: SearchItem[] }>(path);
    for (const it of items) {
      if (!it.pull_request) continue; // defensive: search can surface non-PR issues
      summaries.push({
        repo: parseRepoFullName(it.repository_url),
        number: it.number,
        title: it.title,
        author: it.user?.login ?? "unknown",
        comments: it.comments ?? 0,
        htmlUrl: it.html_url,
        createdAt: it.created_at,
        updatedAt: it.updated_at,
      });
    }
    if (items.length < PER_PAGE) break;
  }
  return summaries;
}
