import type { GitHubClient } from "./github/client";
import { fetchFeed } from "./github/search";
import type { GitWatcherConfig } from "./config";
import type { Store } from "./db/store";
import { FEEDS, type Feed, type FeedDelta } from "./types";
import { notifyDeltas } from "./notify";

export type FetchFeedFn = typeof fetchFeed;

export type SweepResult = {
  deltas: Partial<Record<Feed, FeedDelta>>;
  errors: Partial<Record<Feed, string>>;
  notified: boolean;
};

export async function sweep(
  client: GitHubClient,
  store: Store,
  opts?: { suppressNotify?: boolean; fetchFeedImpl?: FetchFeedFn; config?: GitWatcherConfig },
): Promise<SweepResult> {
  const impl = opts?.fetchFeedImpl ?? fetchFeed;
  const deltas: Partial<Record<Feed, FeedDelta>> = {};
  const errors: Partial<Record<Feed, string>> = {};

  await Promise.all(
    FEEDS.map(async (feed) => {
      try {
        const items = await impl(client, feed, opts?.config);
        deltas[feed] = store.replaceFeed(feed, items);
        store.setMeta(`poll:${feed}:at`, String(Date.now()));
      } catch (e) {
        errors[feed] = e instanceof Error ? e.message : String(e);
      }
    }),
  );

  const notified = opts?.suppressNotify ? false : await notifyDeltas(store, deltas);
  return { deltas, errors, notified };
}

export function autoPollDelayMs(client: GitHubClient): number {
  if (client.rateLimit === null || client.rateLimit.remaining >= 10) return 0;
  return Math.max(0, client.rateLimit.resetEpochSec * 1000 - Date.now());
}
