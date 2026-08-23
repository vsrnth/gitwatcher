import { Database, type Statement } from "bun:sqlite";
import { mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { applySchema, SchemaMismatchError } from "./schema";
import { FEEDS, type CIStatus, type Feed, type FeedDelta, type PRAttention, type PRLabel, type PRRow, type PRSummary, type TimelineEntry } from "../types";
import { parsePRStack, type PRStack } from "../github/stack";
import type { ReviewThread } from "../github/reviewThreads";

const TIMELINE_FORMAT_VERSION = "4";

function parseStoredLabels(raw: string | null): PRLabel[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((value): PRLabel[] => {
      if (!value || typeof value !== "object") return [];
      const label = value as { name?: unknown; color?: unknown };
      return typeof label.name === "string" && typeof label.color === "string"
        ? [{ name: label.name, color: label.color }]
        : [];
    });
  } catch {
    return [];
  }
}

function parseStoredAttention(raw: string | null): PRAttention | undefined {
  if (!raw) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return undefined;
    const attention = value as { unresolvedThreads?: unknown; failingCI?: unknown };
    if (!Number.isInteger(attention.unresolvedThreads) || Number(attention.unresolvedThreads) < 0 || typeof attention.failingCI !== "boolean") {
      return undefined;
    }
    return { unresolvedThreads: Number(attention.unresolvedThreads), failingCI: attention.failingCI };
  } catch {
    return undefined;
  }
}

const NO_CI_ROLLUP = "NONE";

function storedCIStatus(status: CIStatus | undefined): string | null {
  return status === undefined ? null : status === null ? NO_CI_ROLLUP : status;
}

function parseStoredCIStatus(raw: string | null): CIStatus | undefined {
  if (raw === null) return undefined;
  if (raw === NO_CI_ROLLUP) return null;
  return raw === "ERROR" || raw === "EXPECTED" || raw === "FAILURE" || raw === "PENDING" || raw === "SUCCESS"
    ? raw
    : undefined;
}

type PrRecord = {
  repo: string;
  number: number;
  title: string;
  author: string;
  body: string | null;
  comments: number;
  html_url: string;
  created_at: string;
  updated_at: string;
  labels_json: string | null;
  attention_json: string | null;
  ci_status: string | null;
  seen_at: string | null;
  detail_updated_at: string | null;
};

type TimelineRecord = {
  id: string;
  kind: TimelineEntry["kind"];
  author: string;
  submitted_at: string;
  text: string;
};

export class Store {
  private db: Database;

  private constructor(db: Database) {
    this.db = db;
    this.upsertPr = db.query(`
      INSERT INTO prs (repo, number, title, author, comments, html_url, created_at, updated_at, labels_json, attention_json, ci_status)
      VALUES ($repo, $number, $title, $author, $comments, $htmlUrl, $createdAt, $updatedAt, $labelsJson, $attentionJson, $ciStatus)
      ON CONFLICT(repo, number) DO UPDATE SET
        title = $title, author = $author, comments = $comments,
        html_url = $htmlUrl, created_at = $createdAt, updated_at = $updatedAt,
        labels_json = $labelsJson,
        attention_json = COALESCE($attentionJson, attention_json),
        ci_status = COALESCE($ciStatus, ci_status)
    `);
    this.insertFeedMembership = db.query("INSERT OR IGNORE INTO pr_feeds (feed, repo, number) VALUES (?, ?, ?)");
    this.clearFeedMemberships = db.query("DELETE FROM pr_feeds WHERE feed = ?");
    this.feedPrRows = db.query(`
      SELECT p.* FROM prs p
      JOIN pr_feeds f ON f.repo = p.repo AND f.number = p.number
      WHERE f.feed = ?
      ORDER BY p.updated_at DESC
    `);
    this.prFeeds = db.query("SELECT feed FROM pr_feeds WHERE repo = ? AND number = ?");
    this.unreadCountStmt = db.query(`
      SELECT COUNT(*) AS n FROM prs p
      JOIN pr_feeds f ON f.repo = p.repo AND f.number = p.number
      WHERE f.feed = ? AND (p.seen_at IS NULL OR p.updated_at > p.seen_at)
    `);
    this.markSeenStmt = db.query("UPDATE prs SET seen_at = updated_at WHERE repo = ? AND number = ?");
    this.markUnreadStmt = db.query("UPDATE prs SET seen_at = NULL WHERE repo = ? AND number = ?");
    this.prTimestamps = db.query("SELECT updated_at, detail_updated_at FROM prs WHERE repo = ? AND number = ?");
    this.timelineEntries = db.query(
      "SELECT id, kind, author, submitted_at, text FROM timeline_entries WHERE repo = ? AND number = ? ORDER BY submitted_at ASC",
    );
    this.insertTimelineEntry = db.query(`
      INSERT INTO timeline_entries (id, repo, number, kind, author, submitted_at, text)
      VALUES ($id, $repo, $number, $kind, $author, $submittedAt, $text)
    `);
    this.deleteTimelineEntries = db.query("DELETE FROM timeline_entries WHERE repo = ? AND number = ?");
    this.setDetailUpdatedAt = db.query("UPDATE prs SET detail_updated_at = ? WHERE repo = ? AND number = ?");
    this.setBody = db.query("UPDATE prs SET body = ? WHERE repo = ? AND number = ?");
    this.getMetaStmt = db.query("SELECT value FROM meta WHERE key = ?");
    this.setMetaStmt = db.query(
      "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    );
  }

  private readonly upsertPr: Statement;
  private readonly insertFeedMembership: Statement;
  private readonly clearFeedMemberships: Statement;
  private readonly feedPrRows: Statement<PrRecord, [string]>;
  private readonly prFeeds: Statement<{ feed: string }, [string, number]>;
  private readonly unreadCountStmt: Statement<{ n: number }, [string]>;
  private readonly markSeenStmt: Statement;
  private readonly markUnreadStmt: Statement;
  private readonly prTimestamps: Statement<Pick<PrRecord, "updated_at" | "detail_updated_at">, [string, number]>;
  private readonly timelineEntries: Statement<TimelineRecord, [string, number]>;
  private readonly insertTimelineEntry: Statement;
  private readonly deleteTimelineEntries: Statement;
  private readonly setDetailUpdatedAt: Statement;
  private readonly setBody: Statement;
  private readonly getMetaStmt: Statement<{ value: string }, [string]>;
  private readonly setMetaStmt: Statement;

  private ensureTimelineFormat(): void {
    if (this.getMeta("timeline_format_version") === TIMELINE_FORMAT_VERSION) return;

    const invalidate = this.db.transaction(() => {
      this.db.run("DELETE FROM timeline_entries");
      this.db.run("DELETE FROM meta WHERE key LIKE 'review_threads:%'");
      this.db.run("UPDATE prs SET detail_updated_at = NULL");
      this.setMetaStmt.run("timeline_format_version", TIMELINE_FORMAT_VERSION);
    });
    invalidate();
  }

  static open(path: string): Store {
    mkdirSync(dirname(path), { recursive: true });
    const attempt = (): Store => {
      const db = new Database(path);
      try {
        applySchema(db);
      } catch (e) {
        db.close();
        throw e;
      }
      const store = new Store(db);
      store.ensureTimelineFormat();
      return store;
    };
    try {
      return attempt();
    } catch (e) {
      const recoverable =
        e instanceof SchemaMismatchError ||
        /file is not a database|malformed|database disk image/i.test(e instanceof Error ? e.message : String(e));
      if (!recoverable) throw e;
      rmSync(path, { force: true });
      rmSync(`${path}-wal`, { force: true });
      rmSync(`${path}-shm`, { force: true });
      return attempt();
    }
  }

  close(): void {
    this.db.close();
  }

  replaceFeed(feed: Feed, items: PRSummary[]): FeedDelta {
    const tx = this.db.transaction((feed: Feed, items: PRSummary[]): FeedDelta => {
      const existing = new Map<string, string>();
      for (const r of this.db
        .query<{ repo: string; number: number; updated_at: string }, [string]>(
          "SELECT f.repo, f.number, p.updated_at FROM pr_feeds f JOIN prs p USING (repo, number) WHERE f.feed = ?",
        )
        .all(feed)) {
        existing.set(`${r.repo}#${r.number}`, r.updated_at);
      }

      let newCount = 0;
      let bumpedCount = 0;
      const samples: string[] = [];
      for (const item of items) {
        const prev = existing.get(`${item.repo}#${item.number}`);
        if (prev === undefined) {
          newCount++;
          samples.push(`${item.repo}#${item.number}`);
        } else if (item.updatedAt > prev) {
          bumpedCount++;
          samples.push(`${item.repo}#${item.number}`);
        }
        this.upsertPr.run({
          $repo: item.repo,
          $number: item.number,
          $title: item.title,
          $author: item.author,
          $comments: item.comments,
          $htmlUrl: item.htmlUrl,
          $createdAt: item.createdAt,
          $updatedAt: item.updatedAt,
          $labelsJson: JSON.stringify(item.labels),
          $attentionJson: item.attention === undefined ? null : JSON.stringify(item.attention),
          $ciStatus: storedCIStatus(item.ciStatus),
        });
        if (item.stack !== undefined) {
          this.setMetaStmt.run(this.stackMetaKey(item.repo, item.number), item.stack === null ? "" : JSON.stringify(item.stack));
        }
      }

      this.clearFeedMemberships.run(feed);
      for (const item of items) this.insertFeedMembership.run(feed, item.repo, item.number);

      return { newCount, bumpedCount, samples };
    });
    return tx(feed, items);
  }

  feedPRs(feed: Feed): PRRow[] {
    return this.feedPrRows.all(feed).map((r) => ({
      repo: r.repo,
      number: r.number,
      title: r.title,
      author: r.author,
      comments: r.comments,
      htmlUrl: r.html_url,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      labels: parseStoredLabels(r.labels_json),
      attention: parseStoredAttention(r.attention_json),
      ciStatus: parseStoredCIStatus(r.ci_status),
      unread: r.seen_at === null || r.updated_at > r.seen_at,
      feeds: this.prFeeds.all(r.repo, r.number).map((f) => f.feed as Feed),
      stack: this.cachedStack(r.repo, r.number),
    }));
  }

  unreadCount(feed: Feed): number {
    return this.unreadCountStmt.get(feed)!.n;
  }

  markSeen(repo: string, number: number): void {
    this.markSeenStmt.run(repo, number);
  }

  markUnread(repo: string, number: number): void {
    this.markUnreadStmt.run(repo, number);
  }

  cachedTimeline(repo: string, number: number, includeStale = false): {
    entries: TimelineEntry[];
    reviewThreads: ReviewThread[];
    fresh: boolean;
  } {
    const row = this.prTimestamps.get(repo, number);
    const fresh = row !== null && row.detail_updated_at !== null && row.updated_at <= row.detail_updated_at;
    if (!row || row.detail_updated_at === null || (!fresh && !includeStale)) {
      return { entries: [], reviewThreads: [], fresh: false };
    }
    const entries: TimelineEntry[] = this.timelineEntries.all(repo, number).map((e) => ({
      id: e.id,
      kind: e.kind,
      author: e.author,
      submittedAt: e.submitted_at,
      text: e.text,
    }));
    return { entries, reviewThreads: this.cachedReviewThreads(repo, number), fresh };
  }

  cachedStack(repo: string, number: number): PRStack | null {
    return this.cachedStackInfo(repo, number).value;
  }

  cachedStackInfo(repo: string, number: number): { known: boolean; value: PRStack | null } {
    const raw = this.getMeta(this.stackMetaKey(repo, number));
    if (raw === null) return { known: false, value: null };
    if (!raw) return { known: true, value: null };
    try {
      return { known: true, value: parsePRStack(JSON.parse(raw)) };
    } catch {
      return { known: true, value: null };
    }
  }

  saveStack(repo: string, number: number, stack: PRStack | null): void {
    this.setMetaStmt.run(this.stackMetaKey(repo, number), stack === null ? "" : JSON.stringify(stack));
  }

  saveTimeline(
    repo: string,
    number: number,
    updatedAt: string,
    entries: TimelineEntry[],
    body?: string | null,
    stack?: PRStack | null,
    reviewThreads?: ReviewThread[],
  ): void {
    const tx = this.db.transaction(
      (
        repo: string,
        number: number,
        updatedAt: string,
        entries: TimelineEntry[],
        body?: string | null,
        stack?: PRStack | null,
        reviewThreads?: ReviewThread[],
      ) => {
        this.deleteTimelineEntries.run(repo, number);
        this.setDetailUpdatedAt.run(updatedAt, repo, number);
        if (body !== undefined && body !== null) this.setBody.run(body, repo, number);
        if (stack !== undefined) {
          this.setMetaStmt.run(this.stackMetaKey(repo, number), stack === null ? "" : JSON.stringify(stack));
        }
        if (reviewThreads !== undefined) {
          this.setMetaStmt.run(this.reviewThreadsMetaKey(repo, number), JSON.stringify(reviewThreads));
        }
        for (const e of entries)
          this.insertTimelineEntry.run({
            $id: e.id,
            $kind: e.kind,
            $author: e.author,
            $submittedAt: e.submittedAt,
            $text: e.text,
            $repo: repo,
            $number: number,
          });
      },
    );
    tx(repo, number, updatedAt, entries, body, stack, reviewThreads);
  }

  private cachedReviewThreads(repo: string, number: number): ReviewThread[] {
    const raw = this.getMeta(this.reviewThreadsMetaKey(repo, number));
    if (raw === null) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed as ReviewThread[] : [];
    } catch {
      return [];
    }
  }

  private stackMetaKey(repo: string, number: number): string {
    return `pr_stack:${repo}#${number}`;
  }

  private reviewThreadsMetaKey(repo: string, number: number): string {
    return `review_threads:${repo}#${number}`;
  }

  getMeta(key: string): string | null {
    return this.getMetaStmt.get(key)?.value ?? null;
  }

  setMeta(key: string, value: string): void {
    this.setMetaStmt.run(key, value);
  }

  /** Most recent point at which every queue had completed successfully. */
  lastCompletePollAt(): number | null {
    const timestamps = FEEDS.map((feed) => Number(this.getMeta(`poll:${feed}:at`)));
    if (timestamps.some((value) => !Number.isFinite(value) || value <= 0)) return null;
    return Math.min(...timestamps);
  }
}
