# gitwatcher Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Bun + OpenTUI React terminal app tracking five GitHub PR feeds with a SQLite cache, 5-minute polling, desktop notifications, and an in-terminal review reader.

**Architecture:** Data layer (`bun:sqlite` store) is the source of truth for the UI; a poller writes search results into it; components read from the store and re-query on a version counter. GitHub access goes through one client module with retry/backoff. All key handling is one global `useKeyboard`.

**Tech Stack:** Bun 1.4.0, TypeScript strict, `@opentui/core@0.5.6`, `@opentui/react@0.5.6`, `react@^19.2`, `bun:sqlite`. No other runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-08-22-gitwatcher-design.md`

## Global Constraints

- Bun `>= 1.4.0` (installed at `~/.bun/bin/bun`; ensure PATH includes `~/.bun/bin`).
- Runtime deps exactly: `@opentui/core@0.5.6`, `@opentui/react@0.5.6`, `react@^19.2.0`. Dev deps only `@types/react`, `typescript`.
- tsconfig: `"jsx": "react-jsx"`, `"jsxImportSource": "@opentui/react"`, `"strict": true`, `"moduleResolution": "bundler"`, `"module": "ESNext"`, `"target": "ESNext"`, `"lib": ["ESNext", "DOM"]`, `"skipLibCheck": true`.
- Poll interval `300_000` ms. Search pages: `per_page=50`, max 2 pages per feed, stop early on short page.
- Auto-poll skips a tick when `client.rateLimit.remaining < 10` until reset.
- DB path: `$XDG_STATE_HOME/gitwatcher/gitwatcher.db`, default base `~/.local/state`. `schema_version=1`; on version mismatch or corruption delete `gitwatcher.db`, `-wal`, `-shm` and recreate.
- Unread = `updated_at > COALESCE(seen_at, '')`. Opening detail sets `seen_at = updated_at`.
- Notifications: first sweep after launch never notifies; later sweeps emit one grouped `notify-send -a gitwatcher "gitwatcher" "<count> updated:\n<up to 3 keys>"` plus BEL (`\x07`) to stdout, best-effort. Toggle persists as `meta.notifications_enabled` = `"1"`/`"0"` (absent means enabled).
- Every API request: headers `Authorization: Bearer <token>`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2026-03-10`, `User-Agent: gitwatcher`; timeout via `AbortSignal.timeout(15_000)`; record `x-ratelimit-remaining`/`-reset`.
- Retry policy: network errors, timeouts, and HTTP 5xx retry up to 3 extra attempts with backoff 1 s / 2 s / 4 s. `RateLimitError` carrying `retryAfterSec <= 30` is waited out once inside that budget; harder rate limits throw immediately. Other 4xx throw immediately.
- Tests import from `bun:test`. UI render tests use `testRender` from `@opentui/react/test-utils` and `mockInput.pressKey/pressEnter/pressArrow` + `captureCharFrame()` from the returned setup.
- Commit after every task. Never add dependencies beyond the list above.

---

### Task 1: Scaffold and shared contracts

**Files:**
- Create: `package.json`, `tsconfig.json`, `.gitignore`
- Create: `src/types.ts`, `src/config.ts`, `src/paths.ts`
- Create: `src/index.tsx` (placeholder boot screen)
- Test: `tests/types.test.ts`

**Interfaces:**
- Produces (everything downstream imports these):
```ts
// src/types.ts
export const FEEDS = ["review_requested", "mentions", "mine", "involves"] as const;
export type Feed = (typeof FEEDS)[number];
export type PRSummary = {
  repo: string; number: number; title: string; author: string;
  comments: number; htmlUrl: string; createdAt: string; updatedAt: string;
};
export type PRRow = PRSummary & { unread: boolean; feeds: Feed[] };
export type TimelineEntryKind = "body" | "comment" | "review";
export type TimelineEntry = { id: string; kind: TimelineEntryKind; author: string; submittedAt: string; text: string };
export type FeedDelta = { newCount: number; bumpedCount: number; samples: string[] };
// src/config.ts
export const POLL_INTERVAL_MS = 300_000;
// src/paths.ts
export function dbPath(env?: Record<string, string | undefined>): string
```

- [ ] **Step 1: Write package.json**

```json
{
  "name": "gitwatcher",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "bun run src/index.tsx",
    "test": "bun test",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@opentui/core": "0.5.6",
    "@opentui/react": "0.5.6",
    "react": "^19.2.0"
  },
  "devDependencies": {
    "@types/react": "^19.2.0",
    "typescript": "^5.9.0"
  },
  "engines": { "bun": ">=1.4.0" }
}
```

- [ ] **Step 2: Write tsconfig.json and .gitignore**

```json
{
  "compilerOptions": {
    "lib": ["ESNext", "DOM"],
    "target": "ESNext",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "jsxImportSource": "@opentui/react",
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["bun-types"],
    "verbatimModuleSyntax": false
  },
  "include": ["src", "tests"]
}
```

.gitignore:
```
node_modules/
*.tsbuildinfo
```

- [ ] **Step 3: Write src/types.ts, src/config.ts, src/paths.ts**

```ts
// src/types.ts — contents exactly as in Interfaces above.
```

```ts
// src/config.ts
export const POLL_INTERVAL_MS = 300_000;
```

```ts
// src/paths.ts
import { homedir } from "node:os";
import { join } from "node:path";

export function dbPath(env: Record<string, string | undefined> = process.env): string {
  const base = env.XDG_STATE_HOME?.trim() || join(homedir(), ".local", "state");
  return join(base, "gitwatcher", "gitwatcher.db");
}
```

- [ ] **Step 4: Write placeholder src/index.tsx**

```tsx
import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";

function App() {
  return (
    <box alignItems="center" justifyContent="center" flexGrow={1}>
      <text>gitwatcher</text>
    </box>
  );
}

const renderer = await createCliRenderer({ exitOnCtrlC: true });
createRoot(renderer).render(<App />);
```

- [ ] **Step 5: Write failing test tests/types.test.ts**

```ts
import { describe, expect, test } from "bun:test";
import { FEEDS } from "../src/types";
import { dbPath } from "../src/paths";

describe("contracts", () => {
  test("four feeds in display order", () => {
    expect([...FEEDS]).toEqual(["review_requested", "mentions", "mine", "involves"]);
  });
  test("dbPath honors XDG_STATE_HOME", () => {
    expect(dbPath({ XDG_STATE_HOME: "/tmp/state" })).toBe("/tmp/state/gitwatcher/gitwatcher.db");
  });
  test("dbPath falls back to ~/.local/state", () => {
    expect(dbPath({})).toContain(".local/state/gitwatcher/gitwatcher.db");
  });
});
```

- [ ] **Step 6: Install deps and run tests**

Run: `export PATH="$HOME/.bun/bin:$PATH"; bun install && bun test`
Expected: 3 pass.

- [ ] **Step 7: Smoke the renderer boots**

Run: `timeout 3 bun run src/index.tsx; code=$?; [ $code -eq 124 ] || [ $code -eq 0 ]`
Expected: exit 124 or 0 (app ran until timeout), no crash stack.

- [ ] **Step 8: Commit**

```bash
git add -A && git commit -m "chore: scaffold bun+opentui project with shared contracts"
```

---

### Task 2: SQLite schema and Store

**Files:**
- Create: `src/db/schema.ts`, `src/db/store.ts`
- Test: `tests/store.test.ts`

**Interfaces:**
- Consumes: types from Task 1.
- Produces:
```ts
// src/db/schema.ts
export const SCHEMA_VERSION = 1;
export class SchemaMismatchError extends Error { constructor(public readonly found: number); }
export function applySchema(db: Database): void; // throws SchemaMismatchError on foreign version stamp
// src/db/store.ts
export class Store {
  static open(path: string): Store;              // mkdir parents; recreate file on mismatch/corruption
  close(): void;
  replaceFeed(feed: Feed, items: PRSummary[]): FeedDelta;
  feedPRs(feed: Feed): PRRow[];                  // ORDER BY updated_at DESC
  unreadCount(feed: Feed): number;
  markSeen(repo: string, number: number): void;   // seen_at = updated_at
  cachedTimeline(repo: string, number: number): { entries: TimelineEntry[]; fresh: boolean };
  saveTimeline(repo: string, number: number, updatedAt: string, entries: TimelineEntry[], body?: string | null): void;
  getMeta(key: string): string | null;
  setMeta(key: string, value: string): void;
}
```

Schema DDL (note composite PK on timeline_entries so ids are unique per PR):

```sql
CREATE TABLE IF NOT EXISTS prs (
  repo TEXT NOT NULL, number INTEGER NOT NULL, title TEXT NOT NULL, author TEXT NOT NULL,
  body TEXT, comments INTEGER NOT NULL DEFAULT 0, html_url TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  seen_at TEXT, detail_updated_at TEXT,
  PRIMARY KEY (repo, number)
);
CREATE TABLE IF NOT EXISTS pr_feeds (
  feed TEXT NOT NULL, repo TEXT NOT NULL, number INTEGER NOT NULL,
  PRIMARY KEY (feed, repo, number)
);
CREATE TABLE IF NOT EXISTS timeline_entries (
  id TEXT NOT NULL, repo TEXT NOT NULL, number INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('body','comment','review')),
  author TEXT NOT NULL, submitted_at TEXT NOT NULL, text TEXT NOT NULL,
  PRIMARY KEY (repo, number, id)
);
CREATE INDEX IF NOT EXISTS idx_timeline_pr ON timeline_entries(repo, number, submitted_at);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
```

- [ ] **Step 1: Write failing tests first (tests/store.test.ts)** covering:
  - `replaceFeed` computes deltas: first call all-new (`newCount === items.length`), second call unchanged → zeros, third call with one bumped `updated_at` and one extra item → `{newCount:1, bumpedCount:1}` and samples contain their keys.
  - Membership replacement: item removed from query results disappears from `feedPRs` but its row survives in `prs` (query `prs` directly through a second Store on same path? no—expose nothing; assert via `unreadCount` unaffected and re-add).
    Simpler assertion: after removal, `feedPRs(feed)` excludes it; `saveTimeline` for it still works.
  - `feedPRs` ordering by `updated_at DESC`; `unread` true when `seen_at` null or older; `markSeen` clears unread; newer `updated_at` re-flags.
  - `replaceFeed` preserves `body`, `seen_at`, `detail_updated_at` on update (set them via saveTimeline/markSeen, then replaceFeed with new title; body still present via `cachedTimeline` fresh path).
  - `cachedTimeline`: no row → `{entries:[],fresh:false}`; after `saveTimeline(upatedAt=T)` fresh when `updated_at <= T`, stale when `>`; stale returns empty entries; entries ordered by `submitted_at ASC`.
  - meta get/set round-trip; missing key null.
  - Reopen persistence: close store, reopen same path, data survives.
  - Corruption recovery: write garbage bytes to the db file path, `Store.open` recreates working db.
  Use temp dirs: `mkdtempSync(join(tmpdir(), "gw-"))`.

- [ ] **Step 2: Run `bun test tests/store.test.ts`** — expect FAIL (modules missing).

- [ ] **Step 3: Implement src/db/schema.ts and src/db/store.ts**

Key implementation notes (full code by implementer, following these contracts exactly):
- `applySchema`: `PRAGMA journal_mode=WAL`, read `meta.schema_version`; present-but-different → `throw new SchemaMismatchError(found)`; absent → run DDL then insert `schema_version`.
- `Store.open`: mkdir parents; try open+applySchema; on `SchemaMismatchError` or sqlite "file is not a database"/"malformed" error → unlink path, path-wal, path-shm; retry once.
- All ISO timestamps compare lexicographically (GitHub emits `YYYY-MM-DDTHH:MM:SSZ`).
- `replaceFeed` runs in one transaction: compute delta against existing feed rows (`SELECT p.updated_at FROM pr_feeds f JOIN prs p USING (repo,number) WHERE f.feed=?`), upsert prs (`ON CONFLICT DO UPDATE SET title, author, comments, html_url, created_at, updated_at` — never touch body/seen_at/detail_updated_at), `DELETE FROM pr_feeds WHERE feed=?`, bulk `INSERT OR IGNORE` memberships.
- `saveTimeline` in one transaction: delete old timeline rows for (repo,number), insert entries, set `detail_updated_at = updatedAt`, and if `body !== undefined/null` also `UPDATE prs SET body=?`.

- [ ] **Step 4: Run `bun test tests/store.test.ts`** — expect PASS.

- [ ] **Step 5: Commit** `feat: sqlite cache layer`

---

### Task 3: GitHub client with auth bootstrap and retry

**Files:**
- Create: `src/github/client.ts`
- Test: `tests/client.test.ts`

**Interfaces:**
- Consumes: nothing internal.
- Produces:
```ts
export class NoAuthError extends Error;
export class ApiError extends Error { status: number; path: string; }
export class RateLimitError extends Error { retryAfterSec: number | null; }
export class GitHubClient {
  rateLimit: { remaining: number; resetEpochSec: number } | null; // starts null
  constructor(token: string);
  static async resolveToken(
    env?: Record<string, string | undefined>,
    runGh?: (args: string[]) => Promise<string>,   // injectable for tests
  ): Promise<string>;                              // throws NoAuthError when none
  async api<T>(path: string): Promise<T>;          // GET https://api.github.com<path> w/ retry policy
}
```

- [ ] **Step 1: Failing tests (tests/client.test.ts)** with mocked `globalThis.fetch` (save/restore in beforeEach/afterEach) and injected env/runGh:
  - resolveToken order: GH_TOKEN wins over GITHUB_TOKEN; GITHUB_TOKEN used without gh; gh output used when no env; trims whitespace; NoAuthError when gh fails and no env.
  - api success returns parsed JSON; sends all four required headers (assert from captured Request init).
  - records rateLimit from response headers.
  - non-ok 404 → ApiError thrown immediately, exactly 1 fetch call.
  - 500 twice then 200 → succeeds, 3 calls total (backoff not actually awaited: make sleep injectable too — export `setSleepFnForTests(fn)` or accept optional `sleep` param on api; prefer exported `let sleep = (ms)=>new Promise(...)` in client module that tests override).
  - network rejection (fetch throws TypeError) retried then succeeds.
  - 403 with `retry-after: 1` header → waits (fake sleep called with ~1000ms) and retries; 403 without retry-after → RateLimitError thrown immediately... wait: spec says 403/429 surfaces as rate-limited state. Rule: 403/429 WITH retry-after ≤ 30 → wait once within budget; 403/429 with retry-after > 30 or absent → throw RateLimitError immediately.

- [ ] **Step 2: Run** — expect FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.

- [ ] **Step 5: Commit** `feat: github client with token bootstrap and retries`

---

### Task 4: Feed searches

**Files:**
- Create: `src/github/search.ts`
- Test: `tests/search.test.ts`

**Interfaces:**
- Consumes: `GitHubClient.api`, types.
- Produces:
```ts
export function feedQuery(feed: Feed): string;
// review_requested -> "is:pr state:open review-requested:@me"
// mentions -> "is:pr state:open mentions:@me"
// mine -> "is:pr state:open author:@me"
// involves -> "is:pr state:open involves:@me"
export function parseRepoFullName(repositoryUrl: string): string; // ".../repos/owner/name" -> "owner/name"; throws otherwise
export async function fetchFeed(client: GitHubClient, feed: Feed): Promise<PRSummary[]>; // up to 2 pages of 50, early stop
```

Search item shape to map: `{ number, title, user?: {login?}, comments?, html_url, created_at, updated_at, repository_url, pull_request?: unknown }`. Map login-missing to `"unknown"`, comments-missing to 0. Ignore items without `pull_request` marker (defensive filter).

- [ ] **Step 1: Failing tests**: exact query strings; parseRepoFullName valid/invalid; fetchFeed maps fields, filters non-PR items, requests page 2 only when page 1 returned exactly 50 items (mock two responses), stops after short first page (one call).
- [ ] **Step 2: FAIL. Step 3: Implement. Step 4: PASS. Step 5: Commit** `feat: feed search queries`

---

### Task 5: Conversation fetch and merge

**Files:**
- Create: `src/github/pr.ts`
- Test: `tests/pr.test.ts`

**Interfaces:**
- Consumes: `GitHubClient.api`.
- Produces:
```ts
export type IssueCommentDto = { id: number; user: { login: string }; body: string; created_at: string };
export type PullReviewDto = { id: number; user: { login: string }; body: string | null; submitted_at?: string | null; state: string };
export type Conversation = { entries: TimelineEntry[]; updatedAt: string; body: string | null };

export function mergeTimeline(
  pr: { author: string; body: string | null; createdAt: string },
  comments: IssueCommentDto[],
  reviews: PullReviewDto[],
): TimelineEntry[]; // body entry id "body:<number>"? NO — id must be unique per (repo,number) PK: use "body"
// body entry: { id:"body", kind:"body", author:pr.author, submittedAt:pr.createdAt, text:pr.body ?? "" }
// comment: { id:`comment:${c.id}`, kind:"comment", ... }
// review: { id:`review:${r.id}`, kind:"review", text: r.body ? `[${r.state}] ${r.body}` : `[${r.state}]`, submittedAt: r.submitted_at ?? "" }
// sort by submittedAt asc; stable tiebreak: body first, then id lexicographic; reviews with empty submittedAt sort last
export async function fetchConversation(client: GitHubClient, repo: string, number: number): Promise<Conversation>;
// parallel: /repos/{repo}/pulls/{n}, /repos/{repo}/issues/{n}/comments, /repos/{repo}/pulls/{n}/reviews
```

Note: timeline PK is `(repo, number, id)` so plain `"body"` id is fine.

- [ ] **Step 1: Failing tests**: body-first ordering; interleaving by timestamp across kinds; review with null body renders `[state]` alone; empty submittedAt review sorts last; fetchConversation issues three correct paths and assembles Conversation with pulls' `created_at`/`body`.
- [ ] **Steps 2–4: FAIL → implement → PASS. Step 5: Commit** `feat: pr conversation fetch and merge`

---

### Task 6: Notifications and poll sweep

**Files:**
- Create: `src/notify.ts`, `src/poller.ts`
- Test: `tests/poller.test.ts`

**Interfaces:**
- Consumes: Store, GitHubClient, fetchFeed, FEEDS.
- Produces:
```ts
// src/notify.ts
export function notificationsEnabled(store: Store): boolean;   // meta.notifications_enabled !== "0"
export async function toggleNotifications(store: Store): Promise<boolean>;
export function collectDeltas(map: Partial<Record<Feed, FeedDelta>>): { count: number; lines: string[] }; // unique sample keys, max 3
export async function notifyDeltas(store: Store, map: Partial<Record<Feed, FeedDelta>>): Promise<boolean>;
// muted or count==0 -> false. else: BEL byte to stdout (try/catch), spawn ["notify-send","-a","gitwatcher","gitwatcher",`${count} updated:\n${lines.join("\n")}`] best-effort (catch ENOENT), return true
// export let _spawnImpl = Bun.spawn; tests override. Same for a _writeBell impl.
// src/poller.ts
export type FetchFeedFn = typeof fetchFeed;
export async function sweep(client: GitHubClient, store: Store, opts?: { suppressNotify?: boolean; fetchFeedImpl?: FetchFeedFn }): Promise<SweepResult>;
export type SweepResult = { deltas: Partial<Record<Feed, FeedDelta>>; errors: Partial<Record<Feed, string>>; notified: boolean };
// parallel over FEEDS; per-feed try/catch into errors; success writes meta poll:<feed>:at = Date.now(); notifyDeltas unless suppressNotify
export function autoPollDelayMs(client: GitHubClient): number; // remaining<10 ? max(0, reset*1000 - now) : 0
```

- [ ] **Step 1: Failing tests** (override `_spawnImpl`/`_writeBell`/fetchFeedImpl; use real Store on temp dir):
  - sweep writes rows and membership for each feed; poll timestamps set.
  - feed failure lands in errors, other feeds still populate.
  - first sweep (suppressNotify) never notifies even with deltas.
  - second sweep with bumps calls notify-send with count and up-to-3 lines; muted (toggle off) doesn't.
  - collectDeltas dedupes samples across feeds, caps at 3.
  - autoPollDelayMs: 0 when remaining >= 10 or null; positive from reset otherwise.
- [ ] **Steps 2–4: FAIL → implement → PASS. Step 5: Commit** `feat: polling sweeps and desktop notifications`

---

### Task 7: UI state reducer and relative time

**Files:**
- Create: `src/state/store.ts`, `src/ui/relative.ts`
- Test: `tests/state.test.ts`

**Interfaces:**
- Consumes: types.
- Produces:
```ts
// src/state/store.ts
export type AppState = {
  activeFeed: Feed; mode: "list" | "detail";
  selected: Partial<Record<Feed, number>>;
  listsVersion: number; lastPollAt: number | null;
  error: string | null; notifsOn: boolean; sweeping: boolean;
};
export type AppAction =
  | { type: "set_feed"; feed: Feed }
  | { type: "mode"; mode: "list" | "detail" }
  | { type: "move"; delta: number; len: number }
  | { type: "poll_done"; at: number; error: string | null }
  | { type: "bump_lists" }
  | { type: "sweeping"; sweeping: boolean }
  | { type: "toggle_notifs" };
export const initialState: AppState;
export function reducer(state: AppState, action: AppAction): AppState;
export function clampIndex(i: number, len: number): number; // len<=0 -> 0; else min(max(i,0),len-1)
// reducer: move updates selected[activeFeed] clamped against len; set_feed keeps mode; bump_lists increments listsVersion
// src/ui/relative.ts
export function relTime(iso: string, nowMs: number): string;
// "<60s" -> "<1m"; minutes -> "42m"; hours -> "3h"; days -> "5d"; older -> ">30d" capped at 30 -> "30d+"
// invalid/empty iso -> "?"
```

- [ ] **Step 1: Failing tests**: reducer transitions (move clamps at 0 and len-1, empty list stays 0; set_feed preserves selection map; bump_lists increments; toggle_notifs flips; poll_done sets lastPollAt+error); relTime boundaries (59s→"<1m", 60s→"1m", 3599s→"59m", 3600s→"1h", 86399s→"23h", 86400s→"1d", 30d→"30d", 31d→"30d+", ""→"?").
- [ ] **Steps 2–4: FAIL → implement → PASS. Step 5: Commit** `feat: ui state reducer and relative time`

---

### Task 8: UI chrome — tabs, list, status bar, setup screen

**Files:**
- Create: `src/ui/FeedTabs.tsx`, `src/ui/PRList.tsx`, `src/ui/StatusBar.tsx`, `src/ui/SetupScreen.tsx`
- Test: `tests/chrome.test.tsx`, helper `tests/helpers.ts`

**Interfaces:**
- Consumes: Store, reducer state pieces, relTime.
- Produces:
```tsx
export function FeedTabs(props: { store: Store; active: Feed; listsVersion: number; onSelect(f: Feed): void });
// horizontal boxes: label + unread count badge; active feed highlighted (fg/bg props)
export function PRList(props: { rows: PRRow[]; selectedIndex: number });
// scrollbox flexGrow={1}; one height-1 box per row:
// `${unread ? "*" : " "} ${repo}#${number}  ${title.slice(0, 40)}  @${author}  ${relTime(updatedAt)} (${comments})`
// selected row: backgroundColor="#334455"; unread rows fg white, read rows fg "#888888"
export function StatusBar(props: { lastPollAt: number | null; rateRemaining: number | null; notifsOn: boolean; sweeping: boolean; error: string | null });
// single line: `r refresh · enter open · o web · n notify:${notifsOn ? "on" : "off"} · updated ${relTime-ish}s ago · api ${rateRemaining ?? "?"} · ${error ?? ""}`
// freshness recomputed via useState(Date.now()) + setInterval 10s in useEffect (cleanup clears)
export function SetupScreen(); // centered box: instructions to run `gh auth login` or export GH_TOKEN, q quits
```

tests/helpers.ts:
```ts
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/db/store";
import type { Feed, PRSummary } from "../src/types";

export function tmpStore(): Store {
  return Store.open(join(mkdtempSync(join(tmpdir(), "gw-test-")), "test.db"));
}
export function pr(over: Partial<PRSummary>): PRSummary {
  return { repo: "o/r", number: 1, title: "t", author: "a", comments: 0, htmlUrl: "https://x/1", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", ...over };
}
export function seedRows(store: Store, feed: Feed, rows: PRSummary[]) { store.replaceFeed(feed, rows); }
```

- [ ] **Step 1: Failing render tests (tests/chrome.test.tsx)** using `testRender(<El/>, { width: 80, height: N })` from `@opentui/react/test-utils`, `await setup.renderOnce()`, assert `setup.captureCharFrame()` contains expected substrings:
  - FeedTabs shows all four labels with counts from seeded store; active highlight differs (assert frame contains `[Review requested 2]` style text you render).
  - PRList: seeded 2 rows (one unread) → frame has `* o/r#1` and non-starred second row; selected row index 0 highlighted (assert via captureSpans bg on line 0 optional; substring check sufficient).
  - StatusBar: shows `notify:on`, `api 12`, error string when provided; `updated` text present.
  - SetupScreen: contains `gh auth login`.
  Destroy renderers in finally.
- [ ] **Steps 2–4: FAIL → implement → PASS. Step 5: Commit** `feat: ui chrome components`

---

### Task 9: Detail view and App integration

**Files:**
- Create: `src/ui/PRDetail.tsx`, `src/App.tsx`, rewrite `src/index.tsx`
- Test: `tests/app.test.tsx`, `tests/detail.test.tsx`

**Interfaces:**
- Consumes: everything above.
- Produces:
```tsx
// src/ui/PRDetail.tsx
export function PRDetail(props: { repo: string; number: number; title: string; htmlUrl: string;
  entries: TimelineEntry[]; loading: boolean; error: string | null });
// scrollbox flexGrow={1}: header line `repo#number — title`, then per entry:
// separator box `<text fg="#666666">── {author || "OP"} · {kind} · {submittedAt}</text>`
// body/comment/review content via <markdown content={entry.text} />
// loading -> "loading conversation…"; error strip fg red
// src/App.tsx
export function App(props: { client: GitHubClient | null; store: Store });
// stateRef pattern: useRef mirrors of state+rows consumed inside useKeyboard callback (avoids stale closures)
// useKeyboard routing:
//   digits 1..4 / left|right arrows -> set_feed (FEEDS[i]); resets mode to "list"
//   j/k/down/up: detail mode -> detailScrollRef.current.scrollBy(±5); list mode -> dispatch move ±1
//   return: list mode opens detail (async loadConversation below, dispatch mode); detail mode closes (mode list)
//   escape/q: detail->back; list->renderer.destroy()
//   r: void runSweep()
//   o: Bun.spawn(["xdg-open", url], {stdout:"ignore",stderr:"ignore"})
//   n: await toggleNotifications(store); dispatch toggle_notifs
// opening a PR: ensureConversation(store, client, repo, number) in local async fn:
//   cached fresh -> entries; else fetchConversation -> saveTimeline(...conv) -> markSeen -> dispatch bump_lists
// layout column: FeedTabs (height 1-2) / main area (PRList xor PRDetail, flexGrow 1) / StatusBar
// useSweeps effect: immediate sweep({suppressNotify:true}), setInterval(POLL_INTERVAL_MS) gated by autoPollDelayMs(client)>0 skip; dispatch poll_done with joined errors
// src/index.tsx final:
//   open Store(dbPath()); resolveToken try/catch NoAuthError -> client|null
//   createCliRenderer({exitOnCtrlC:true}); createRoot(renderer).render(client ? <App .../> : <SetupScreen/>)
//   q handled inside App via renderer.destroy()
```

- [ ] **Step 1: Failing tests**
  - tests/detail.test.tsx: PRDetail with 3 entries (body/comment/review incl. markdown `` `code` `` and `**bold**`) renders header line, authors, and markdown-stripped text visible in frame; loading flag shows loading line.
  - tests/app.test.tsx: full `<App client={fakeClient} store={seeded}/>` where fakeClient is `{ api: async () => {items:[...]}, rateLimit:{remaining:5000,resetEpochSec:...} } as unknown as GitHubClient`; assert frame lists seeded row; press `j` then Enter via `setup.mockInput.pressArrow("down")`, `pressEnter(KeyCodes...)`/`pressKey(KeyCodes.RETURN)`; `waitForFrame(f => f.includes("loading") || f.includes(entryText))` — detail appears; press Escape returns to list. Press `n` toggles status bar to `notify:off` and meta persisted.
- [ ] **Steps 2–4: FAIL → implement → PASS.** Keyboard-driven asserts may need `await setup.flush()` between input and assertions.
- [ ] **Step 5: Commit** `feat: app shell, detail reader, keybinds`

---

### Task 10: Full verification and live smoke

**Files:** none new.

- [x] **Step 1: `bun test`** — entire suite green.
- [x] **Step 2: `bun run typecheck`** — clean (or fix trivial typing fallout).
- [x] **Step 3: Live smoke under PTY** (main session does this via hub): start `bun run src/index.tsx` in a hub process; observe frames; send keys `j`, `enter`, `escape`, `q`; verify list renders real GitHub data when `gh auth token` exists (host has gh configured — verify `gh auth token` non-empty first; if host unauthenticated, seed the store with fixtures and verify offline rendering instead).
- [x] **Step 4: Fix anything found; re-run suite. Commit any fixes.**

## Self-review notes

- Spec coverage: feeds T4, auth T3, retry T3 (spec §Resilience), SQLite semantics T2, polling+notifications T6, read/unread T2+T9, conversation reader T5+T9, keybinds T9, error handling T3/T6/T8/T9, testing throughout.
- Type consistency checked: `PRRow.unread/feeds`, `FeedDelta.samples`, `cachedTimeline.fresh`, `sweep(opts.fetchFeedImpl)` names match across tasks.
- Deviation from spec: native `<markdown>` component replaces hand-rolled markdown-lite rendering (strictly better, zero deps).

---

## Next steps (post split-pane UI)

The app now renders a persistent two-pane master–detail layout (commit
`feat: split-pane master-detail ui`); the mode-switching flow from Task 9 is
retired. Remaining work:

- [ ] **Live smoke under PTY with real auth**: verify `gh auth token`, launch `bun run src/index.tsx`, confirm all five feeds populate from live search results, `j/k` swaps the reader, `o` opens the browser, `n` toggles + persists, `r` refreshes, `q` quits cleanly.
- [ ] **Resize handling**: pane widths derive from `renderer.width` at render time; exercise a real terminal resize (narrow <80 and wide >200 cols) and verify column alignment, truncation, and the divider hold.
- [x] **Reader line overflow**: `<markdown>` output wider than the right pane currently clips; decide between enabling wrap in the scrollbox/markdown component or clipping with a visual continuation marker, then cover with a render test using a long body.
- [x] **Detail scroll memory**: reader resets to top on selection change; optionally remember scroll offset per `(repo, number)` while navigating back and forth within a session.
- [x] **Empty-state polish**: per-feed empty hints ("nothing needs review", "no mentions") instead of the generic "no pull requests".

---

## ghui-derived visual redesign

Reference: `https://github.com/kitlangton/ghui` (MIT). Adapt its visual language to
gitwatcher's existing read-only four-feed product rather than importing unrelated
features.

- [x] **Theme and primitives**: warm dark palette, gold section headings, blue links/repositories,
  muted warm metadata, semantic status colors, glyph dividers, padded single-line rows, and compact
  key/label footer hints.
- [x] **App shell**: `GITWATCHER` breadcrumb header with right-aligned sync status; feed queue bar;
  master-detail split joined by a `│` divider; mouse-draggable pane sizing with hover/drag feedback
  and narrow-terminal clamps.
- [x] **PR list**: `PULL REQUESTS` section title, colored repository groups, compact aligned PR rows,
  unread/review markers, age/comment metadata, selected full-row background, mouse hover/select, and
  feed-specific empty/loading/error treatments.
- [x] **Conversation detail**: ghui-style subject header and horizontal section dividers; warm metadata;
  comment/review markers; indented wrapped bodies; semantic review colors; preserved scroll memory.
- [x] **Clickable links**: highlight markdown links and bare URLs using the link color + underline and
  emit OSC-8 terminal hyperlinks; make the PR number/URL clickable as well.
- [x] **Footer/status**: ghui-style colored key hints plus compact API/notification/sync/error state.
- [x] **Verification**: render tests for palette/layout/selection/links, mouse divider drag/clamping,
  narrow/wide terminal resize, and full `bun test` + `bun run typecheck`.

### Embedded Hunk diff viewer

- [x] Add `GitHubClient` support for authenticated text responses using the GitHub diff media type,
  preserving timeout, retry, and rate-limit behavior.
- [x] Bind `d` to fetch the selected PR's unified patch and parse it with Hunk's reusable OpenTUI API.
- [x] Render Hunk's responsive multi-file review stream inside gitwatcher, with scrolling,
  horizontal panning, and `Esc` return navigation owned by the host app.
- [x] Prevent concurrent loads, discard late patch responses after the viewer closes, and surface
  fetch or parse failures in the status bar.
- [x] Cover successful rendering, return navigation, load failure, and cancelled late responses.

### Native PR stack membership

- [x] Validate GitHub's native Pull payload `stack` metadata and show its layer/base summary in
  detail views, with cache persistence and malformed-data suppression.
- [x] Show compact `⛓position/size` badges in PR rows and refresh stack metadata once for
  conversations cached before stack support, while caching known non-stack results.

### Repository-scoped All feed

- [x] Add an All tab that searches open PRs only in repositories available to the authenticated
  account, keeping Mine as the authored-by-you view.
- [x] Load an optional JSON repository allowlist from the XDG config path, with a macOS Application
  Support fallback, validation, de-duplication, and setup-screen guidance.
- [x] Apply the allowlist to every feed, split larger scopes into bounded searches, and merge results
  deterministically without ever issuing a global public-PR query.

### Inline review conversations

- [x] Preserve review-comment paths, diff hunks, line ranges, sides, commit metadata, and reply IDs.
- [x] Keep inline review comments out of the flat activity timeline and group them into independent
  top-level conversations, including defensive handling for missing parents and reply cycles.
- [x] Render file-specific comment trees with unified-diff context, old/new line numbers, semantic
  addition/deletion colors, and an explicit highlight on the commented line range.
- [x] Cache review threads with the conversation and invalidate pre-thread timeline caches.
- [ ] Enrich threads through GitHub GraphQL for authoritative resolved/outdated badges; REST does not
  expose those states, so the UI currently omits unknown badges.

### Comment posting

- [x] Add a multiline terminal composer for general PR comments with preview, explicit confirmation,
  edit/cancel controls, error recovery, and a refresh after success.
- [x] Post directly through GitHub's issue-comment endpoint and make mutation requests single-attempt
  to prevent duplicate comments after ambiguous timeouts.
- [x] Add the direct API wrapper for replying to a top-level inline review thread.
- [x] Add mouse and keyboard thread focus/navigation and connect the reply wrapper to the composer.
- [ ] Add native diff-line/range selection before enabling creation of brand-new inline comments.
  Hunk's reusable OpenTUI stream currently exposes file/hunk selection rather than selectable diff rows.

### Pull-request labels

- [x] Parse label names and colors from GitHub search results and persist them in the PR cache.
- [x] Migrate existing schema-v1 databases in place without discarding cached PR or timeline data.
- [x] Render compact, colored, width-aware label badges beside PR titles.

## Working convention

Keep follow-up work in small, self-contained, always-green commits with concise imperative subjects.
