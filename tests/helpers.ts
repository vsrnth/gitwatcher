import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/db/store";
import type { Feed, PRSummary } from "../src/types";

export function tmpStore(): Store {
  return Store.open(join(mkdtempSync(join(tmpdir(), "gw-test-")), "test.db"));
}

export function pr(over: Partial<PRSummary>): PRSummary {
  return {
    repo: "o/r",
    number: 1,
    title: "t",
    author: "a",
    comments: 0,
    htmlUrl: "https://x/1",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...over,
  };
}

export function seedRows(store: Store, feed: Feed, rows: PRSummary[]) {
  store.replaceFeed(feed, rows);
}
