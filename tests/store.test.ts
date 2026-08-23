import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Store } from "../src/db/store";
import { SCHEMA_VERSION } from "../src/db/schema";
import { groupReviewThreads } from "../src/github/reviewThreads";
import type { Feed, PRSummary, TimelineEntry } from "../src/types";

let dir: string;
let dbPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "gw-"));
  dbPath = join(dir, "cache", "db.sqlite");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function pr(repo: string, number: number, updatedAt: string, extra: Partial<PRSummary> = {}): PRSummary {
  return {
    repo,
    number,
    title: `PR ${number}`,
    author: "alice",
    comments: 0,
    htmlUrl: `https://github.com/${repo}/pull/${number}`,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt,
    ...extra,
    labels: extra.labels ?? [],
  };
}

function entry(id: string, kind: TimelineEntry["kind"], submittedAt: string, text = `text ${id}`): TimelineEntry {
  return { id, kind, author: "bob", submittedAt, text };
}

describe("Store.replaceFeed deltas", () => {
  test("first call all-new, unchanged zeros, bump + new", () => {
    const s = Store.open(dbPath);
    const items = [pr("a/b", 1, "2026-01-01T00:00:00Z"), pr("a/b", 2, "2026-01-01T01:00:00Z")];

    const d1 = s.replaceFeed("mine", items);
    expect(d1.newCount).toBe(2);
    expect(d1.bumpedCount).toBe(0);

    const d2 = s.replaceFeed("mine", items);
    expect(d2.newCount).toBe(0);
    expect(d2.bumpedCount).toBe(0);

    const d3 = s.replaceFeed("mine", [
      pr("a/b", 1, "2026-01-02T00:00:00Z"),
      pr("a/b", 2, "2026-01-01T01:00:00Z"),
      pr("a/b", 3, "2026-01-03T00:00:00Z"),
    ]);
    expect(d3.newCount).toBe(1);
    expect(d3.bumpedCount).toBe(1);
    expect(d3.samples).toContain("a/b#1");
    expect(d3.samples).toContain("a/b#3");
    s.close();
  });
});

describe("Store membership replacement", () => {
  test("removed item leaves feed but row survives", () => {
    const s = Store.open(dbPath);
    s.replaceFeed("mine", [pr("a/b", 1, "2026-01-01T00:00:00Z"), pr("a/b", 2, "2026-01-01T01:00:00Z")]);
    s.replaceFeed("mine", [pr("a/b", 1, "2026-01-01T00:00:00Z")]);

    expect(s.feedPRs("mine").map((p) => p.number)).toEqual([1]);

    // removed item's pr row still usable: timeline save/read works
    s.saveTimeline("a/b", 2, "2026-01-05T00:00:00Z", [entry("c1", "comment", "2026-01-05T00:00:00Z")]);
    const ct = s.cachedTimeline("a/b", 2);
    expect(ct.fresh).toBe(true);
    expect(ct.entries).toHaveLength(1);
    s.close();
  });
});

describe("Store ordering and unread", () => {
  test("feedPRs ordered by updated_at DESC, unread lifecycle", () => {
    const s = Store.open(dbPath);
    s.replaceFeed("review_requested", [pr("a/b", 1, "2026-01-01T00:00:00Z"), pr("a/b", 2, "2026-01-03T00:00:00Z")]);

    let rows = s.feedPRs("review_requested");
    expect(rows.map((r) => r.number)).toEqual([2, 1]);
    expect(rows.every((r) => r.unread)).toBe(true);
    expect(rows[0].feeds).toContain("review_requested");
    expect(s.unreadCount("review_requested")).toBe(2);

    s.markSeen("a/b", 1);
    rows = s.feedPRs("review_requested");
    expect(rows.find((r) => r.number === 1)!.unread).toBe(false);
    expect(s.unreadCount("review_requested")).toBe(1);

    s.markUnread("a/b", 1);
    expect(s.feedPRs("review_requested").find((r) => r.number === 1)!.unread).toBe(true);
    s.markSeen("a/b", 1);

    // newer updated_at re-flags unread
    s.replaceFeed("review_requested", [pr("a/b", 1, "2026-01-04T00:00:00Z"), pr("a/b", 2, "2026-01-03T00:00:00Z")]);
    expect(s.feedPRs("review_requested").find((r) => r.number === 1)!.unread).toBe(true);
    s.close();
  });
});

describe("Store.replaceFeed preservation", () => {
  test("persists labels and returns them on feed rows", () => {
    let s = Store.open(dbPath);
    const labels = [{ name: "bug", color: "b60205" }, { name: "urgent", color: "d93f0b" }];
    s.replaceFeed("mine", [pr("a/b", 1, "2026-01-01T00:00:00Z", { labels })]);
    expect(s.feedPRs("mine")[0]!.labels).toEqual(labels);
    s.close();

    s = Store.open(dbPath);
    expect(s.feedPRs("mine")[0]!.labels).toEqual(labels);
    s.close();
  });

  test("persists CI status and distinguishes no rollup from unknown", () => {
    const s = Store.open(dbPath);
    s.replaceFeed("mine", [pr("a/b", 1, "2026-01-01T00:00:00Z", { ciStatus: "SUCCESS" })]);
    expect(s.feedPRs("mine")[0]!.ciStatus).toBe("SUCCESS");

    // A refresh without enrichment retains the last known aggregate state.
    s.replaceFeed("mine", [pr("a/b", 1, "2026-01-02T00:00:00Z")]);
    expect(s.feedPRs("mine")[0]!.ciStatus).toBe("SUCCESS");

    // An explicit null means GitHub reported no status/check rollup.
    s.replaceFeed("mine", [pr("a/b", 1, "2026-01-03T00:00:00Z", { ciStatus: null })]);
    expect(s.feedPRs("mine")[0]!.ciStatus).toBeNull();
    s.close();
  });

  test("persists unresolved attention reasons without clearing them from other feed updates", () => {
    const s = Store.open(dbPath);
    const attention = { unresolvedThreads: 2, failingCI: true };
    s.replaceFeed("unresolved", [pr("a/b", 1, "2026-01-01T00:00:00Z", { attention })]);
    expect(s.feedPRs("unresolved")[0]!.attention).toEqual(attention);

    s.replaceFeed("mine", [pr("a/b", 1, "2026-01-02T00:00:00Z")]);
    expect(s.feedPRs("unresolved")[0]!.attention).toEqual(attention);
    s.close();
  });

  test("keeps body, seen_at, detail_updated_at on update", () => {
    const s = Store.open(dbPath);
    s.replaceFeed("mine", [pr("a/b", 1, "2026-01-01T00:00:00Z")]);
    s.markSeen("a/b", 1);
    s.saveTimeline("a/b", 1, "2026-01-01T00:00:00Z", [entry("b1", "body", "2026-01-01T00:00:00Z")], "the body");

    s.replaceFeed("mine", [pr("a/b", 1, "2026-01-01T00:00:00Z", { title: "New title" })]);

    const row = s.feedPRs("mine").find((p) => p.number === 1)!;
    expect(row.title).toBe("New title");
    expect(row.unread).toBe(false); // seen_at preserved

    const ct = s.cachedTimeline("a/b", 1);
    expect(ct.fresh).toBe(true); // detail_updated_at preserved
    expect(ct.entries).toHaveLength(1);

    const raw = new Database(dbPath, { readonly: true });
    try {
      const row = raw.query<{ body: string | null }, []>("SELECT body FROM prs WHERE repo='a/b' AND number=1").get();
      expect(row!.body).toBe("the body");
    } finally {
      raw.close();
    }
    s.close();
  });
});

describe("Store.cachedTimeline", () => {
  test("no row, fresh, stale, ordering", () => {
    const s = Store.open(dbPath);
    s.replaceFeed("mine", [pr("a/b", 1, "2026-01-02T00:00:00Z")]);

    expect(s.cachedTimeline("a/b", 1)).toEqual({ entries: [], reviewThreads: [], fresh: false });

    const entries = [
      entry("c2", "comment", "2026-01-02T02:00:00Z"),
      entry("b1", "body", "2026-01-02T01:00:00Z"),
      entry("r1", "review", "2026-01-02T03:00:00Z"),
    ];
    s.saveTimeline("a/b", 1, "2026-01-02T04:00:00Z", entries);

    let ct = s.cachedTimeline("a/b", 1);
    expect(ct.fresh).toBe(true); // updated_at 02:00 <= T 04:00
    expect(ct.entries.map((e) => e.id)).toEqual(["b1", "c2", "r1"]);

    // bump updated_at past T -> stale, empty entries
    s.replaceFeed("mine", [pr("a/b", 1, "2026-01-03T00:00:00Z")]);
    ct = s.cachedTimeline("a/b", 1);
    expect(ct.fresh).toBe(false);
    expect(ct.entries).toEqual([]);
    s.close();
  });

  test("saveTimeline without body does not clobber stored body", () => {
    const s = Store.open(dbPath);
    s.replaceFeed("mine", [pr("a/b", 1, "2026-01-02T00:00:00Z")]);
    s.saveTimeline("a/b", 1, "2026-01-02T04:00:00Z", [entry("b1", "body", "2026-01-02T01:00:00Z")], "keep me");
    s.saveTimeline("a/b", 1, "2026-01-02T04:00:00Z", [entry("b1", "body", "2026-01-02T01:00:00Z")]);

    const raw = new Database(dbPath, { readonly: true });
    try {
      const row = raw.query<{ body: string | null }, []>("SELECT body FROM prs WHERE repo='a/b' AND number=1").get();
      expect(row!.body).toBe("keep me");
    } finally {
      raw.close();
    }
    s.close();
  });

  test("persists validated stack metadata across reopen and clears it when absent", () => {
    let s = Store.open(dbPath);
    s.replaceFeed("mine", [pr("a/b", 1, "2026-01-02T00:00:00Z")]);
    const stack = { number: 1, size: 2, position: 1, base: { ref: "main" } };
    s.saveTimeline("a/b", 1, "2026-01-02T04:00:00Z", [], null, stack);
    expect(s.cachedStack("a/b", 1)).toEqual(stack);
    s.close();

    s = Store.open(dbPath);
    expect(s.cachedStack("a/b", 1)).toEqual(stack);
    s.saveTimeline("a/b", 1, "2026-01-02T04:00:00Z", [], null, null);
    expect(s.cachedStack("a/b", 1)).toBeNull();
    s.close();
  });

  test("distinguishes missing stack metadata from a known non-stack PR", () => {
    const s = Store.open(dbPath);
    s.replaceFeed("mine", [pr("a/b", 1, "2026-01-02T00:00:00Z")]);
    expect(s.cachedStackInfo("a/b", 1)).toEqual({ known: false, value: null });
    s.saveStack("a/b", 1, null);
    expect(s.cachedStackInfo("a/b", 1)).toEqual({ known: true, value: null });
    s.close();
  });

  test("persists review threads with the cached conversation", () => {
    let s = Store.open(dbPath);
    s.replaceFeed("mine", [pr("a/b", 1, "2026-01-02T00:00:00Z")]);
    const threads = groupReviewThreads([{
      id: 9,
      user: { login: "reviewer" },
      body: "please rename this",
      created_at: "2026-01-02T01:00:00Z",
      path: "src/a.ts",
      diff_hunk: "@@ -1 +1 @@\n-old\n+new",
      line: 1,
      side: "RIGHT",
    }]);
    s.saveTimeline("a/b", 1, "2026-01-02T04:00:00Z", [], null, null, threads);
    s.close();

    s = Store.open(dbPath);
    expect(s.cachedTimeline("a/b", 1).reviewThreads).toEqual(threads);
    s.close();
  });
});

describe("Store meta", () => {
  test("round-trip and missing key", () => {
    const s = Store.open(dbPath);
    expect(s.getMeta("nope")).toBeNull();
    s.setMeta("k", "v1");
    expect(s.getMeta("k")).toBe("v1");
    s.setMeta("k", "v2");
    expect(s.getMeta("k")).toBe("v2");
    s.close();
  });
});

test("timeline format upgrade invalidates cached conversations once", () => {
  let s = Store.open(dbPath);
  s.replaceFeed("mine", [pr("a/b", 1, "2026-01-01T00:00:00Z")]);
  s.saveTimeline("a/b", 1, "2026-01-01T00:00:00Z", [entry("old", "comment", "2026-01-01T00:00:00Z")]);
  s.setMeta("timeline_format_version", "1");
  s.close();

  s = Store.open(dbPath);
  expect(s.getMeta("timeline_format_version")).toBe("4");
  expect(s.cachedTimeline("a/b", 1)).toEqual({ entries: [], reviewThreads: [], fresh: false });
  s.saveTimeline("a/b", 1, "2026-01-01T00:00:00Z", [entry("new", "comment", "2026-01-01T00:00:00Z")]);
  s.close();

  s = Store.open(dbPath);
  expect(s.cachedTimeline("a/b", 1).entries.map((e) => e.id)).toEqual(["new"]);
  s.close();
});

describe("Store reopen persistence", () => {
  test("reports the oldest timestamp from the last complete queue refresh", () => {
    const s = Store.open(dbPath);
    expect(s.lastCompletePollAt()).toBeNull();
    s.setMeta("poll:review_requested:at", "1000");
    s.setMeta("poll:mentions:at", "2000");
    s.setMeta("poll:mine:at", "3000");
    expect(s.lastCompletePollAt()).toBeNull();
    s.setMeta("poll:involves:at", "4000");
    s.setMeta("poll:unresolved:at", "5000");
    expect(s.lastCompletePollAt()).toBe(1000);
    s.close();
  });

  test("data survives close/open", () => {
    let s = Store.open(dbPath);
    s.replaceFeed("mine", [pr("a/b", 1, "2026-01-01T00:00:00Z")]);
    s.markSeen("a/b", 1);
    s.setMeta("last_poll", "2026-01-01T00:00:00Z");
    s.close();

    s = Store.open(dbPath);
    const rows = s.feedPRs("mine");
    expect(rows).toHaveLength(1);
    expect(rows[0].unread).toBe(false);
    expect(s.getMeta("last_poll")).toBe("2026-01-01T00:00:00Z");
    s.close();
  });

  test("adds compatible PR metadata columns to an existing schema-v1 database", () => {
    let s = Store.open(dbPath);
    s.replaceFeed("mine", [pr("a/b", 1, "2026-01-01T00:00:00Z")]);
    s.close();

    const legacy = new Database(dbPath);
    legacy.run("ALTER TABLE prs DROP COLUMN labels_json");
    legacy.run("ALTER TABLE prs DROP COLUMN attention_json");
    legacy.run("ALTER TABLE prs DROP COLUMN ci_status");
    legacy.close();

    s = Store.open(dbPath);
    expect(s.feedPRs("mine")[0]!.labels).toEqual([]);
    expect(s.feedPRs("mine")[0]!.attention).toBeUndefined();
    expect(s.feedPRs("mine")[0]!.ciStatus).toBeUndefined();
    s.close();
  });
});

describe("Store recovery", () => {
  test("corrupt file is recreated", () => {
    mkdirSync(dirname(dbPath), { recursive: true });
    writeFileSync(dbPath, Buffer.from("definitely not a sqlite database, just garbage bytes"));
    const s = Store.open(dbPath);
    s.setMeta("k", "v");
    expect(s.getMeta("k")).toBe("v");
    s.close();
  });

  test("foreign schema version is recreated", () => {
    let s = Store.open(dbPath);
    s.setMeta("schema_version", String(SCHEMA_VERSION + 5));
    s.close();

    s = Store.open(dbPath);
    expect(s.getMeta("schema_version")).toBe(String(SCHEMA_VERSION));
    s.close();
  });
});
