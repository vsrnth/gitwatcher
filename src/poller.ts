import type { GitHubClient } from "./github/client";
import { fetchFeed } from "./github/search";
import { ciStatusKey, fetchLatestCIStatuses } from "./github/ciStatus";
import type { GitWatcherConfig } from "./config";
import type { Store } from "./db/store";
import { FEEDS, type Feed, type FeedDelta, type PRSummary } from "./types";
import { notifyDeltas } from "./notify";

export type FetchFeedFn = typeof fetchFeed;
export type FetchCIStatusesFn = typeof fetchLatestCIStatuses;

export type SweepResult = {
  deltas: Partial<Record<Feed, FeedDelta>>;
  errors: Partial<Record<Feed, string>>;
  notified: boolean;
};

export async function sweep(
  client: GitHubClient,
  store: Store,
  opts?: {
    suppressNotify?: boolean;
    fetchFeedImpl?: FetchFeedFn;
    fetchCIStatusesImpl?: FetchCIStatusesFn;
    config?: GitWatcherConfig;
  },
): Promise<SweepResult> {
  const impl = opts?.fetchFeedImpl ?? fetchFeed;
  const deltas: Partial<Record<Feed, FeedDelta>> = {};
  const errors: Partial<Record<Feed, string>> = {};
  const fetched = new Map<Feed, PRSummary[]>();

  await Promise.all(
    FEEDS.map(async (feed) => {
      try {
        const items = await impl(client, feed, opts?.config);
        fetched.set(feed, items);
      } catch (e) {
        errors[feed] = e instanceof Error ? e.message : String(e);
      }
    }),
  );

  // A custom feed implementation is normally a test seam and should not
  // unexpectedly make live GraphQL requests. Tests that exercise enrichment
  // opt in with fetchCIStatusesImpl.
  const fetchStatuses = opts?.fetchCIStatusesImpl ?? (opts?.fetchFeedImpl ? undefined : fetchLatestCIStatuses);
  if (fetchStatuses) {
    const unique = new Map<string, PRSummary>();
    for (const items of fetched.values()) {
      for (const item of items) {
        const key = ciStatusKey(item);
        const current = unique.get(key);
        if (!current || item.updatedAt > current.updatedAt) unique.set(key, item);
      }
    }
    const refs = [...unique.values()]
      .filter((item) => item.ciStatus === undefined)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(({ repo, number }) => ({ repo, number }));
    try {
      const statuses = await fetchStatuses(client, refs);
      for (const items of fetched.values()) {
        for (const item of items) {
          const key = ciStatusKey(item);
          if (statuses.has(key)) item.ciStatus = statuses.get(key)!;
        }
      }
    } catch {
      // Queue refreshes remain useful when CI enrichment is unavailable. The
      // store preserves the last known value for summaries without ciStatus.
    }
  }

  for (const feed of FEEDS) {
    const items = fetched.get(feed);
    if (!items) continue;
    deltas[feed] = store.replaceFeed(feed, items);
    store.setMeta(`poll:${feed}:at`, String(Date.now()));
  }

  const notified = opts?.suppressNotify ? false : await notifyDeltas(store, deltas);
  return { deltas, errors, notified };
}

export function autoPollDelayMs(client: GitHubClient): number {
  if (client.rateLimit === null || client.rateLimit.remaining >= 10) return 0;
  return Math.max(0, client.rateLimit.resetEpochSec * 1000 - Date.now());
}
