import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/db/store";
import { GitHubClient } from "../src/github/client";
import { FEEDS, type Feed, type FeedDelta, type PRSummary } from "../src/types";
import {
  collectDeltas,
  handleNotificationAction,
  notificationsEnabled,
  notifyDeltas,
  setSpawnImplForTests,
  setWriteBellForTests,
  toggleNotifications,
} from "../src/notify";
import { autoPollDelayMs, sweep, type FetchFeedFn } from "../src/poller";

let dir: string;
let dbPath: string;

const defaultWriteBell = () => {
  process.stdout.write("\x07");
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "gw-poller-"));
  dbPath = join(dir, "cache", "db.sqlite");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  setSpawnImplForTests(Bun.spawn);
  setWriteBellForTests(defaultWriteBell);
});

function pr(repo: string, number: number, updatedAt: string): PRSummary {
  return {
    repo,
    number,
    title: `PR ${number}`,
    author: "alice",
    comments: 0,
    htmlUrl: `https://github.com/${repo}/pull/${number}`,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt,
    labels: [],
  };
}

function fakeFetch(perFeed: Partial<Record<Feed, PRSummary[] | Error>>): FetchFeedFn {
  return async (_client, feed) => {
    const v = perFeed[feed];
    if (v instanceof Error) throw v;
    return v ?? [];
  };
}

function delta(newCount: number, bumpedCount: number, samples: string[]): FeedDelta {
  return { newCount, bumpedCount, samples };
}

describe("sweep", () => {
  test("writes rows, memberships, and poll timestamps for each feed", async () => {
    const store = Store.open(dbPath);
    const client = new GitHubClient("t");
    const impl = fakeFetch({
      review_requested: [pr("a/b", 1, "2026-01-01T00:00:00Z")],
      mentions: [pr("c/d", 2, "2026-01-02T00:00:00Z")],
      mine: [pr("e/f", 3, "2026-01-03T00:00:00Z")],
      involves: [pr("g/h", 4, "2026-01-04T00:00:00Z")],
      unresolved: [pr("i/j", 5, "2026-01-05T00:00:00Z")],
    });

    const result = await sweep(client, store, { suppressNotify: true, fetchFeedImpl: impl });

    expect(result.errors).toEqual({});
    for (const feed of FEEDS) {
      const rows = store.feedPRs(feed);
      expect(rows).toHaveLength(1);
      const stamp = store.getMeta(`poll:${feed}:at`);
      expect(stamp).not.toBeNull();
      expect(Number(stamp)).toBeLessThanOrEqual(Date.now());
    }
    store.close();
  });

  test("feed failure lands in errors, other feeds still populate", async () => {
    const store = Store.open(dbPath);
    const client = new GitHubClient("t");
    const impl = fakeFetch({
      mentions: new Error("boom"),
      mine: [pr("e/f", 3, "2026-01-03T00:00:00Z")],
    });

    const result = await sweep(client, store, { suppressNotify: true, fetchFeedImpl: impl });

    expect(result.errors.mentions).toBe("boom");
    expect(result.errors.review_requested).toBeUndefined();
    expect(store.feedPRs("mine")).toHaveLength(1);
    expect(store.getMeta("poll:mine:at")).not.toBeNull();
    expect(store.getMeta("poll:mentions:at")).toBeNull();
    store.close();
  });

  test("enriches deduplicated queue rows with latest CI status", async () => {
    const store = Store.open(dbPath);
    const client = new GitHubClient("t");
    const shared = pr("a/b", 1, "2026-01-02T00:00:00Z");
    const refs: string[] = [];

    await sweep(client, store, {
      suppressNotify: true,
      fetchFeedImpl: fakeFetch({ mine: [shared], involves: [shared] }),
      fetchCIStatusesImpl: async (_client, pulls) => {
        refs.push(...pulls.map((pull) => `${pull.repo}#${pull.number}`));
        return new Map([["a/b#1", "SUCCESS" as const]]);
      },
    });

    expect(refs).toEqual(["a/b#1"]);
    expect(store.feedPRs("mine")[0]!.ciStatus).toBe("SUCCESS");
    expect(store.feedPRs("involves")[0]!.ciStatus).toBe("SUCCESS");
    store.close();
  });

  test("keeps the last CI status when enrichment fails", async () => {
    const store = Store.open(dbPath);
    const client = new GitHubClient("t");
    store.replaceFeed("mine", [pr("a/b", 1, "2026-01-01T00:00:00Z")]);
    store.replaceFeed("mine", [{ ...pr("a/b", 1, "2026-01-01T00:00:00Z"), ciStatus: "SUCCESS" }]);

    const result = await sweep(client, store, {
      suppressNotify: true,
      fetchFeedImpl: fakeFetch({ mine: [pr("a/b", 1, "2026-01-02T00:00:00Z")] }),
      fetchCIStatusesImpl: async () => { throw new Error("checks unavailable"); },
    });

    expect(result.errors).toEqual({});
    expect(store.feedPRs("mine")[0]!.ciStatus).toBe("SUCCESS");
    store.close();
  });

  test("first sweep with suppressNotify never notifies even with deltas", async () => {
    const store = Store.open(dbPath);
    const client = new GitHubClient("t");
    let spawned = 0;
    let bells = 0;
    setSpawnImplForTests((() => {
      spawned++;
      return {} as never;
    }) as typeof Bun.spawn);
    setWriteBellForTests(() => {
      bells++;
    });

    const result = await sweep(client, store, {
      suppressNotify: true,
      fetchFeedImpl: fakeFetch({ mine: [pr("a/b", 1, "2026-01-01T00:00:00Z")] }),
    });

    expect(result.notified).toBe(false);
    expect(spawned).toBe(0);
    expect(bells).toBe(0);
    store.close();
  });

  test("second sweep creates actionable notifications for up to 3 changed PRs; muted does not", async () => {
    const store = Store.open(dbPath);
    const client = new GitHubClient("t");
    const spawnedArgs: string[][] = [];
    let spawned = 0;
    setSpawnImplForTests(((args: string[]) => {
      spawned++;
      spawnedArgs.push(args as string[]);
      return {} as never;
    }) as unknown as typeof Bun.spawn);
    let bells = 0;
    setWriteBellForTests(() => {
      bells++;
    });

    // first sweep: seed baseline
    await sweep(client, store, {
      suppressNotify: true,
      fetchFeedImpl: fakeFetch({
        review_requested: [pr("a/b", 1, "2026-01-01T00:00:00Z")],
        mentions: [pr("a/b", 2, "2026-01-01T00:00:00Z")],
        mine: [pr("a/b", 3, "2026-01-01T00:00:00Z")],
        involves: [pr("a/b", 4, "2026-01-01T00:00:00Z")],
      }),
    });
    expect(spawned).toBe(0);

    // second sweep: bumps on 5 PRs across two feeds -> 4 sample keys, capped at 3 lines
    const result = await sweep(client, store, {
      fetchFeedImpl: fakeFetch({
        review_requested: [
          pr("a/b", 1, "2026-01-02T00:00:00Z"),
          pr("a/b", 2, "2026-01-02T00:00:00Z"),
        ],
        mentions: [
          pr("a/b", 3, "2026-01-02T00:00:00Z"),
          pr("a/b", 4, "2026-01-02T00:00:00Z"),
          pr("a/b", 5, "2026-01-02T00:00:00Z"),
        ],
      }),
    });

    expect(result.notified).toBe(true);
    expect(spawned).toBe(3);
    expect(bells).toBe(1);
    expect(spawnedArgs.map((args) => args.slice(0, 7))).toEqual([
      ["notify-send", "-a", "gitwatcher", "-A", "default=Open on GitHub", "gitwatcher", "a/b#1 updated"],
      ["notify-send", "-a", "gitwatcher", "-A", "default=Open on GitHub", "gitwatcher", "a/b#2 updated"],
      ["notify-send", "-a", "gitwatcher", "-A", "default=Open on GitHub", "gitwatcher", "a/b#3 updated · 2 more"],
    ]);

    // muted: no notify
    expect(await toggleNotifications(store)).toBe(false);
    expect(notificationsEnabled(store)).toBe(false);
    const muted = await sweep(client, store, {
      fetchFeedImpl: fakeFetch({ mine: [pr("a/b", 3, "2026-01-03T00:00:00Z")] }),
    });
    expect(muted.notified).toBe(false);
    expect(spawned).toBe(3);
    expect(spawnedArgs).toHaveLength(3);
    expect(bells).toBe(1);
    store.close();
  });
});

describe("collectDeltas", () => {
  test("dedupes samples across feeds and caps at 3", () => {
    const { count, lines } = collectDeltas({
      review_requested: delta(1, 1, ["a/b#1", "a/b#2"]),
      mentions: delta(0, 2, ["a/b#2", "c/d#9"]),
    });
    expect(count).toBe(4);
    expect(lines).toEqual(["a/b#1", "a/b#2", "c/d#9"]);
  });

  test("empty map yields zero", () => {
    expect(collectDeltas({})).toEqual({ count: 0, lines: [] });
  });
});

describe("autoPollDelayMs", () => {
  test("0 when remaining >= 10 or null", () => {
    const client = new GitHubClient("t");
    expect(autoPollDelayMs(client)).toBe(0);
    client.rateLimit = { remaining: 10, resetEpochSec: 0 };
    expect(autoPollDelayMs(client)).toBe(0);
  });

  test("positive from reset when remaining < 10", () => {
    const client = new GitHubClient("t");
    client.rateLimit = {
      remaining: 0,
      resetEpochSec: Math.floor(Date.now() / 1000) + 30,
    };
    const delay = autoPollDelayMs(client);
    expect(delay).toBeGreaterThan(0);
    expect(delay).toBeLessThanOrEqual(30_000);
  });
});

describe("notificationsEnabled / toggleNotifications", () => {
  test("absent meta means enabled; toggle flips and returns new state", async () => {
    const store = Store.open(dbPath);
    expect(notificationsEnabled(store)).toBe(true);
    expect(await toggleNotifications(store)).toBe(false);
    expect(notificationsEnabled(store)).toBe(false);
    expect(store.getMeta("notifications_enabled")).toBe("0");
    expect(await toggleNotifications(store)).toBe(true);
    expect(notificationsEnabled(store)).toBe(true);
    store.close();
  });
});

describe("notification activation", () => {
  test("routes a clicked notification through to its matching PR URL", async () => {
    const store = Store.open(dbPath);
    const spawnedArgs: string[][] = [];
    setWriteBellForTests(() => {});
    setSpawnImplForTests(((args: string[]) => {
      spawnedArgs.push(args);
      if (args[0] === "notify-send") {
        return { stdout: new Response("default\n").body } as never;
      }
      return {} as never;
    }) as unknown as typeof Bun.spawn);

    expect(await notifyDeltas(store, { mine: delta(1, 0, ["octo/repo#42"]) })).toBe(true);
    for (let attempt = 0; attempt < 10 && spawnedArgs.length < 2; attempt++) await Bun.sleep(0);

    expect(spawnedArgs[0]).toContain("octo/repo#42 updated");
    expect(spawnedArgs[1]).toEqual([
      process.platform === "darwin" ? "open" : "xdg-open",
      "https://github.com/octo/repo/pull/42",
    ]);
    store.close();
  });

  test("opens the PR URL for the desktop notification's default action", () => {
    const spawnedArgs: string[][] = [];
    setSpawnImplForTests(((args: string[]) => {
      spawnedArgs.push(args);
      return {} as never;
    }) as unknown as typeof Bun.spawn);

    expect(handleNotificationAction("default\n", "https://github.com/a/b/pull/42")).toBe(true);
    expect(spawnedArgs).toEqual([[
      process.platform === "darwin" ? "open" : "xdg-open",
      "https://github.com/a/b/pull/42",
    ]]);
  });

  test("does not open a URL when the notification is dismissed", () => {
    let spawned = false;
    setSpawnImplForTests((() => {
      spawned = true;
      return {} as never;
    }) as typeof Bun.spawn);

    expect(handleNotificationAction("", "https://github.com/a/b/pull/42")).toBe(false);
    expect(spawned).toBe(false);
  });
});
