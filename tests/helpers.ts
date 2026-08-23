import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GitHubClient } from "../src/github/client";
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
    labels: over.labels ?? [],
  };
}

export function seedRows(store: Store, feed: Feed, rows: PRSummary[]) {
  store.replaceFeed(feed, rows);
}

// A GitHubClient serving search results for `rows` and generic conversations,
// so the app's polling sweep keeps the seeded feed membership intact.
export function fakeGitHubClient(rows: PRSummary[], stack?: unknown): GitHubClient {
  return {
    graphql: async (query: string) => {
      if (query.includes("UnresolvedPullRequests")) return { search: { nodes: [] } };
      throw new Error("unexpected GraphQL query in fakeGitHubClient");
    },
    api: async (path: string) => {
      if (path.startsWith("/user/repos")) {
        return [...new Set(rows.map((row) => row.repo))].map((full_name) => ({ full_name }));
      }
      if (path.startsWith("/search/issues")) {
        return {
          items: rows.map((r) => ({
            number: r.number,
            title: r.title,
            user: { login: r.author },
            comments: r.comments,
            html_url: r.htmlUrl,
            created_at: r.createdAt,
            updated_at: r.updatedAt,
            repository_url: `https://api.github.com/repos/${r.repo}`,
            pull_request: {},
            labels: r.labels,
          })),
        };
      }
      // Review history is fetched through the paginated endpoint. Match the
      // resource path regardless of its `per_page`/`page` query string.
      if (path.includes("/reviews")) return [];
      if (path.includes("/pulls/") && path.includes("/comments")) return [];
      if (path.includes("/comments")) {
        const m = path.match(/\/issues\/(\d+)\//);
        return [
          {
            id: 2,
            user: { login: "finn" },
            body: `remark on #${m?.[1]}`,
            created_at: "2026-02-02T00:00:00Z",
          },
        ];
      }
      const m = path.match(/\/pulls\/(\d+)/);
      const num = Number(m?.[1] ?? 0);
      const row = rows.find((r) => r.number === num);
      return {
        user: { login: row?.author ?? "op" },
        body: `root body of #${num}`,
        created_at: row?.createdAt ?? "2026-01-01T00:00:00Z",
        updated_at: row?.updatedAt ?? "2026-01-02T00:00:00Z",
        stack,
      };
    },
    rateLimit: { remaining: 5000, resetEpochSec: Math.floor(Date.now() / 1000) + 3600 },
  } as unknown as GitHubClient;
}
