# gitwatcher — Design

Date: 2026-08-22
Status: Approved design, pending implementation plan

## Overview

gitwatcher is a terminal UI app for tracking GitHub pull requests that need your attention:
PRs where your review is requested, PRs that mention you, your own open PRs, and anything
that involves you. It renders as a fast native TUI (OpenTUI + React bindings on Bun),
caches everything in a local SQLite database, polls every five minutes, and fires a desktop
notification when new activity arrives.

## Goals

- Four PR feeds, one keystroke away, each with an unread badge.
- Full conversation reading (PR body + issue comments + reviews) inside the terminal.
- Instant startup from local cache; network failures never blank the UI.
- Unread tracking that survives restarts and re-flags when a PR updates.
- Low-friction awareness: grouped desktop notification + terminal bell on new activity.
- Zero config beyond GitHub auth you already have (`gh` CLI or env token).

## Non-goals

- Posting comments or submitting reviews from the TUI.
- Diff/file viewing.
- Repo-subscription ("watching") firehose feeds.
- Multiple GitHub accounts, custom filters beyond the four feeds.

## Stack

- Runtime: Bun (required by OpenTUI).
- Language: TypeScript.
- UI: `@opentui/react` + `@opentui/core` (Zig render core, Yoga flexbox).
- Storage: `bun:sqlite` (built-in; database file is plain SQLite on disk).
- GitHub: REST API v3 via `fetch`. No octokit, no other runtime dependencies.

## Architecture

```
src/
  index.tsx          entry: token bootstrap, DB open, renderer + root render
  github/client.ts   auth resolution + fetch wrapper (headers, rate-limit tracking)
  github/search.ts   feed queries -> PRSummary[]; pagination
  github/pr.ts       PR conversation fetch + merge into TimelineEntry[]
  db/schema.ts       DDL + version-stamped migration
  db/store.ts        all SQL: upserts, feed reads, read-state, timeline cache, meta kv
  state/store.ts     in-memory UI state (useReducer + context): selection, loading flags
  notify.ts          poll-delta detection; BEL + notify-send; mute toggle persisted in meta
  ui/App.tsx         layout shell, global keybinds, focus routing
  ui/FeedTabs.tsx    tab bar with unread badges
  ui/PRList.tsx      selectable PR list
  ui/PRDetail.tsx    scrollbox conversation reader
  ui/StatusBar.tsx   freshness, rate-limit remaining, error line, notification state
```

Data flow: poller (`search.ts`) writes summaries + feed membership to SQLite through
`db/store`; UI reads lists from SQLite (reactive re-query after each poll); opening a PR
reads the timeline from `db/store`, fetching from `github/pr.ts` only on cache miss or
stale cache.

## Data model (SQLite)

File: `$XDG_STATE_HOME/gitwatcher/gitwatcher.db` (default `~/.local/state/gitwatcher/`).

```sql
CREATE TABLE IF NOT EXISTS prs (
  repo              TEXT NOT NULL,          -- 'owner/name'
  number            INTEGER NOT NULL,
  title             TEXT NOT NULL,
  author            TEXT NOT NULL,
  body              TEXT,                   -- PR description markdown
  comments          INTEGER NOT NULL DEFAULT 0,
  html_url          TEXT NOT NULL,
  created_at        TEXT NOT NULL,          -- ISO8601 from GitHub
  updated_at        TEXT NOT NULL,          -- PR's last update; drives unread + staleness
  seen_at           TEXT,                   -- updated_at value when conversation last opened
  detail_updated_at TEXT,                   -- updated_at value at which timeline was cached
  PRIMARY KEY (repo, number)
);

CREATE TABLE IF NOT EXISTS pr_feeds (
  feed   TEXT NOT NULL,                     -- 'review_requested' | 'mentions' | 'mine' | 'involves'
  repo   TEXT NOT NULL,
  number INTEGER NOT NULL,
  PRIMARY KEY (feed, repo, number)
);

CREATE TABLE IF NOT EXISTS timeline_entries (
  id           TEXT NOT NULL,               -- stable GitHub id ('comment:<id>' | 'review:<id>')
  repo         TEXT NOT NULL,
  number       INTEGER NOT NULL,
  kind         TEXT NOT NULL,               -- 'body' | 'comment' | 'review'
  author       TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  text         TEXT NOT NULL,
  PRIMARY KEY (id)
);
CREATE INDEX IF NOT EXISTS idx_timeline_pr ON timeline_entries(repo, number, submitted_at);

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,                   -- 'poll:<feed>:at', 'rate_remaining', 'notifications_enabled', ...
  value TEXT NOT NULL
);

-- schema version stamp lives in meta ('schema_version')
```

Semantics:

- A PR can appear in several feeds (`pr_feeds` is many-to-many); refresh replaces that
  feed's membership wholesale — a PR that stops matching disappears from that feed.
- **Unread** = `updated_at > COALESCE(seen_at, '')`. Opening the detail view sets
  `seen_at = updated_at` (not wall-clock, so a PR that changed between open and stamp
  stays honest).
- **Timeline cache hit** = `detail_updated_at >= updated_at` for that PR. Otherwise
  refetch, replace entries, and store `detail_updated_at = updated_at`.
- `prs.body` is cached so reopening works offline.

## GitHub integration

### Auth

Resolution order, evaluated once at startup:
1. `GH_TOKEN` env
2. `GITHUB_TOKEN` env
3. `gh auth token` (spawned once)

No token found -> full-screen setup message: run `gh auth login` or export `GH_TOKEN`.

### Endpoints

- Search (feeds): `GET /search/issues?q=<q>&sort=updated&order=desc&per_page=50`
  - `review_requested`: `is:pr state:open review-requested:@me`
  - `mentions`:        `is:pr state:open mentions:@me`
  - `mine`:            `is:pr state:open author:@me`
  - `involves`:        `is:pr state:open involves:@me`
  - Fetch up to 2 pages (100 items) per feed; stop early on a short page.
  - Items are issue-shaped; `repository_url` yields `owner/name`, presence of
    `pull_request` confirms PR. Mapped to `(repo, number, title, author, comments,
    html_url, created_at, updated_at)`.
- Conversation: `GET /repos/{repo}/pulls/{n}` (body),
  `GET /repos/{repo}/issues/{n}/comments`,
  `GET /repos/{repo}/pulls/{n}/reviews`.
  Merged chronologically: `kind='body'` entry first (authored at PR `created_at`), then
  comments and reviews interleaved by timestamp. Review entries render as
  `review (<state>)`.

### Rate limits

- Track `x-ratelimit-remaining` / `x-ratelimit-reset` from every response.
- Search budget: 30 req/min authenticated; our poll costs 4–8 requests per 5 min — safe.
- Guard: if `remaining < 10`, auto-poll pauses until `reset`; manual refresh still allowed.
- HTTP 403/429 surfaces as a rate-limited error state, not a crash.

## Polling & notifications

- Auto-poll interval: **300 s**, all four feeds swept, results written to SQLite.
- Manual `r` triggers the same sweep immediately.
- Delta detection after each sweep (including the first):
  - New = `(repo, number)` present now but absent from `pr_feeds` before.
  - Bumped = known PR whose `updated_at` moved forward.
- Notification policy:
  - The very first sweep after app start never notifies (startup noise suppression).
  - Later sweeps with any new/bumped PRs emit ONE grouped notification:
    bell (`\a`) + `notify-send -a gitwatcher "gitwatcher" "<count> updated: #123 title, …"`
    (first three titles, then ellipsis). `notify-send` missing -> bell only, never an error.
  - `n` toggles notifications; preference persists in `meta.notifications_enabled`.
- Status bar shows `updated Ns ago` from `meta.poll:*` timestamps.
- Resilience: every API call has a 15 s timeout; transient failures (network errors,
  timeouts, 5xx) are retried up to three times with 1 s / 2 s / 4 s backoff. A 403/429
  with `retry-after` <= 30 s is waited out once within that budget; harder limits
  surface immediately as rate-limited state.

## UI

Two modes: list mode (feed tabs + PR list focused) and detail mode (scrollbox reader).

```
┌ gitwatcher ──────────────────────────────────────────────────────────────────┐
│ [Review requested 3] [Mentions 1] [My PRs 5] [Involves 12]                   │
├──────────────────────────────────────────────────────────────────────────────┤
│ ● owner/repo#123  feat: retry transient 5xx      @alice    2h    (4)        │
│   owner/repo#77   fix: off-by-one in parser      @bob      1d    (2)        │
│ …                                                                            │
├──────────────────────────────────────────────────────────────────────────────┤
│ owner/repo#123 — feat: retry transient 5xx                    (detail mode) │
│ @alice opened 2h ago                                                        │
│ Retries transient 5xx responses with exponential backoff…                   │
│ ── @bob commented 1h ago ────────────────────────                           │
│ Looks good, nit on the timeout constant                                     │
├──────────────────────────────────────────────────────────────────────────────┤
│ updated 42s ago · api 4987/5000 · bell on · j/k move · enter open · o web   │
└──────────────────────────────────────────────────────────────────────────────┘
```

List rows: unread dot (`●`), `repo#number`, title, author, relative age, comment count;
rows sourced from the review-requested feed additionally show `[review]`.

Keybinds:

| Key            | List mode            | Detail mode        |
|----------------|----------------------|--------------------|
| `←`/`→`, `1-4` | switch feed          | switch feed        |
| `j/k`, `↑/↓`   | move selection       | scroll reader      |
| `enter`        | open detail          | close to list      |
| `esc`          | quit                 | back to list       |
| `q`            | quit                 | back to list       |
| `r`            | refresh now          | refresh now        |
| `o`            | open PR in browser   | open PR in browser |
| `n`            | toggle notifications | toggle notifications|

Markdown in bodies/comments renders as plain text: code fences preserved verbatim,
inline markup stripped to its text content, images replaced by `[image]`.

## Error handling

| Failure                  | Behavior                                                    |
|--------------------------|-------------------------------------------------------------|
| No auth at startup       | Setup screen; app does not enter main UI                    |
| Feed request fails       | Inline error banner for that feed tab; previous rows remain |
| Detail request fails     | Error strip atop reader; cached timeline shown if present   |
| Rate limit low/exhausted | Status warning; auto-poll paused until reset                |
| DB corruption            | Delete file, recreate schema (it is a rebuildable cache)    |

All errors also land on the status bar as the latest-error string.

## Testing

Bun test (`bun:test`) over pure logic, no network:

- Query construction for the four feeds (exact qualifier strings).
- Search-item -> PRSummary mapping incl. `repository_url` parsing.
- Timeline merge: body-first ordering, comment/review interleaving by timestamp.
- `db/store` round-trips against an in-memory/temp-file DB: upsert, feed membership
  replacement, unread computation (`updated_at > seen_at`), timeline cache-staleness rule.
- Notification delta: new vs bumped vs unchanged; first-sweep suppression; mute flag.

The TUI itself is verified by running it live (smoke test): feeds load from cache,
refresh updates rows, detail opens cached/fetched conversations, keybinds work.

## Open questions

None.
