export type Feedback = {
  id: string
  who: string
  body: string
  time: string
  url: string
  kind: string
  path?: string
  line?: number
  root?: number
  thread?: string
  resolved?: boolean
  outdated?: boolean
  original?: string
  commit?: string
  start?: number
  side?: string
}
export type FileChange = {
  filename: string
  sha: string
  additions: number
  deletions: number
  status: string
  patch?: string
  previous_filename?: string
}
export type PullCommit = {
  sha: string
  title: string
  url: string
  author?: string
  time?: string
  additions?: number
  deletions?: number
}
export type Detail = {
  createdAt?: string
  updatedAt?: string
  closedAt?: string
  mergedAt?: string
  additions?: number
  deletions?: number
  id: string
  title: string
  author: string
  body: string
  state: string
  draft: boolean
  head: string
  base: string
  branch: string
  checks: string
  decision: string
  mergeable: string
  reviewers: string[]
  commits: PullCommit[]
  files: FileChange[]
  count: number
  checksList: { name: string; state: string; url?: string }[]
  warning: string
  stack?: string[]
  localBranch?: string
  updateBranch?: boolean
  auto?: boolean
  disableAuto?: boolean
  queue?: boolean
  queued?: boolean
  methods?: string[]
  meta?: Metadata
}
export type Metadata = {
  labels: string[]
  assignees: string[]
  milestone: number | null
  milestoneTitle?: string
}
export type Group = {
  name: string
  pattern: string
  notify?: boolean
  count?: boolean
  hidden?: boolean
  collapsed?: boolean
}
export type Draft = {
  start?: number
  path: string
  line: number
  side: "LEFT" | "RIGHT"
  body: string
  commit: string
}
export type Item = {
  key: string
  repo: string
  number: number
  type: string
  title: string
  url: string
  updated: string
  tid?: string
  reason?: string
  remoteUnread?: boolean
  notified?: string
  unread?: boolean
  mine?: boolean
  requested?: boolean
  pinned?: boolean
  saved?: boolean
  later?: boolean
  decision?: string
  draft?: boolean
  reviewers?: string[]
  description?: string
  meta?: Metadata
  cached?: Detail
  cachedAt?: number
  ping?: string
  muted?: boolean
  done?: boolean
  until?: number
  pending: string[]
  known: string[]
  feedback: Feedback[]
  scanned?: number
  state?: string
  viewed?: Record<string, string>
  drafts: Draft[]
  note?: string
  summary?: string
  head?: string
  seenHead?: string
  lastDone?: number
  author?: string
  lastRead?: string
  retryAt?: number
  githubMuted?: boolean
  sections?: Record<string, string[]>
}
export type Action =
  | "Comment"
  | "Reply"
  | "Resolve"
  | "Reopen thread"
  | "Approve"
  | "Request changes"
  | "Submit review"
  | "Close PR"
  | "Reopen PR"
  | "Ready for review"
  | "Convert to draft"
  | "Merge"
  | "Squash"
  | "Rebase"
  | "Request review"
  | "Edit PR"
  | "Commit suggestion"
  | "Create PR"
  | "Auto-merge stack"
  | "Create issue"
  | "Edit issue"
  | "Close issue"
  | "Reopen issue"
  | "Labels"
  | "Assignees"
  | "Milestone"
  | "Remove reviewers"
  | "Update branch"
  | "Enable auto-merge"
  | "Disable auto-merge"
  | "Join queue"
  | "Leave queue"
  | "Read on GitHub"
  | "Done on GitHub"
  | "Mute"
  | "Unmute"
  | "Subscribe"
  | "Unsubscribe"
export type Job = {
  stack?: string[]
  change?: import("./suggestion").Suggestion
  uid: string
  key: string
  action: Action
  body: string
  target?: string
  head?: string
  drafts?: Draft[]
  detailId?: string
  tid?: string
  status?: string
  staleNotification?: boolean
  original?: string
  title?: string
  base?: string
  branch?: string
  snapshot?: string[]
  stamp?: string
}
export type Box = {
  items: Record<string, Item>
  jobs: Job[]
  alerts: boolean
  previews: boolean
  bots: boolean
  lastPoll: number
  nextPoll: number
  modified: string
  lastSearch: number
  lastScan: number
  groups: Group[]
  otherCollapsed?: boolean
  ownPRs?: boolean
  ownIssues?: boolean
  cacheDiffs?: boolean
  syncDone?: boolean
  paused: number
  repos: string[]
}
export function fresh(): Box {
  return {
    items: {},
    jobs: [],
    alerts: false,
    previews: false,
    bots: true,
    lastPoll: 0,
    nextPoll: 0,
    modified: "",
    lastSearch: 0,
    lastScan: 0,
    groups: [],
    paused: 0,
    repos: [],
  }
}
export function validRepo(s: string) {
  return /^[a-zA-Z0-9][\w-]*\/[\w.-]+$/.test(s) && !/\/(\.|\.\.)$/.test(s)
}
export function prKey(repo: string, n: number) {
  return repo.toLowerCase() + "#" + n
}
export function parsePR(s: string) {
  const m = /^(?:https:\/\/github\.com\/)?([\w-]+\/[\w.-]+)(?:\/pull\/|#)([1-9]\d*)(?:[/?#].*)?$/i.exec(
    s.trim(),
  )
  if (m && validRepo(m[1]) && Number.isSafeInteger(+m[2])) return { repo: m[1], number: +m[2] }
}
export function parseItemLink(value: string) {
  const issue = /^https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/issues\/([1-9]\d*)(?:[/?#].*)?$/i.exec(
    value.trim(),
  )
  if (issue && validRepo(issue[1]) && Number.isSafeInteger(+issue[2]))
    return { repo: issue[1], number: +issue[2], type: "Issue" }
  const pr = parsePR(value)
  if (pr) return { ...pr, type: "PullRequest" }
}
export function identifyPR(item: Item) {
  item.type = "PullRequest"
  item.url = "https://github.com/" + item.repo + "/pull/" + item.number
  delete item.description
}
export function ensure(b: Box, repo: string, n: number, type = "PullRequest", tid = "") {
  if (!validRepo(repo)) throw Error("Enter a valid repository in owner/repo format.")
  const key = n ? prKey(repo, n) : "thread-" + tid
  return (
    b.items[key] ??
    (b.items[key] = {
      key,
      repo,
      number: n,
      type,
      title: n ? repo + " #" + n : "Notification",
      url: "https://github.com/" + repo + (n ? (type === "PullRequest" ? "/pull/" : "/issues/") + n : ""),
      updated: "",
      pending: [],
      known: [],
      feedback: [],
      drafts: [],
    })
  )
}
export function absorb(b: Box, t: any) {
  const sub = t.subject,
    repo = t.repository.full_name
  const n = ["PullRequest", "Issue"].includes(sub.type) ? Number(sub.url?.match(/\/(\d+)$/)?.[1] || 0) : 0
  const i = ensure(b, repo, n, sub.type, t.id)
  if (i.notified && i.notified > t.updated_at) return
  const changed = i.notified !== t.updated_at
  if (changed && (t.unread || i.notified)) {
    if (t.unread && ["mention", "team_mention"].includes(t.reason)) i.githubMuted = false
    i.later = false
    i.ping = t.reason
    i.unread = true
    i.done = false
  }
  i.tid = String(t.id)
  i.reason = t.reason
  i.remoteUnread = !!t.unread
  i.notified = t.updated_at
  i.lastRead = t.last_read_at || i.lastRead
  i.title = sub.title
  i.updated = [i.updated, t.updated_at].sort()[1]
  if (!n) i.url = "https://github.com/notifications?query=" + encodeURIComponent("repo:" + repo)
  return i
}
export function ingest(i: Item, events: Feedback[], login: string, bots: boolean, now: number) {
  const known = new Set(i.known),
    pending = new Set(i.pending),
    fresh: Feedback[] = []
  const sorted = events.slice().sort((a, b) => b.time.localeCompare(a.time))
  for (const e of sorted) {
    if (known.has(e.id)) continue
    known.add(e.id)
    if (e.who.toLowerCase() === login.toLowerCase() || (!bots && /\[bot\]$/.test(e.who))) continue
    // Baseline existing threads without replaying their entire history.
    if (
      !i.scanned &&
      Date.parse(e.time) < (i.unread && i.lastRead ? Date.parse(i.lastRead) : now - 86400000)
    )
      continue
    if (!i.scanned && i.lastDone && Date.parse(e.time) <= i.lastDone) continue
    pending.add(e.id)
    fresh.push(e)
  }
  if (fresh.length) {
    i.done = false
    i.later = false
  }
  if (sorted.length && sorted[0].time > i.updated) i.updated = sorted[0].time
  // A deleted comment must not leave a badge that cannot be cleared.
  const present = new Set(sorted.map((e) => e.id))
  i.scanned = now
  i.known = [...known]
  i.pending = [...pending].filter((id) => present.has(id))
  i.feedback = sorted
  return fresh
}
export function acknowledge(i: Item, ids = i.pending, stamp = i.notified) {
  const seen = new Set(ids)
  i.pending = i.pending.filter((id) => !seen.has(id))
  if (stamp === i.notified) i.unread = false
  i.done = !hasNew(i)
  i.until = 0
  i.lastDone = Date.now()
  if (i.done) {
    i.seenHead = i.head
    i.later = false
    i.ping = undefined
  }
}
export function hasNew(i: Item) {
  return !!(i.pending.length || i.unread)
}
export function active(i: Item, now = Date.now()) {
  return !i.muted && !i.githubMuted && !(i.until && i.until > now)
}
export function count(i: Item) {
  return i.pending.length || Number(!!i.unread)
}
export function match(i: Item, q: string) {
  return [
    i.repo,
    i.title,
    "#" + i.number,
    i.author,
    i.reason,
    i.type,
    ...i.feedback.map((f) => f.who + " " + f.body),
  ]
    .join(" ")
    .toLowerCase()
    .includes(q.toLowerCase().trim())
}
export function inFolder(i: Item, f: string, now = Date.now()) {
  switch (f) {
    case "Inbox":
      return active(i, now) && hasNew(i)
    case "Comments":
      return !!i.pending.length && active(i, now)
    case "Mentions":
      return !!i.reason?.includes("mention")
    case "Review requests":
      return !!i.requested || (!i.done && i.reason === "review_requested" && i.requested === undefined)
    case "My pull requests":
      return i.type === "PullRequest" && !!i.mine
    case "My issues":
      return i.type === "Issue" && !!i.mine
    case "Later":
      return !!i.later
    case "Watching":
      return !!i.pinned
    case "Saved":
      return !!i.saved
    case "Snoozed":
      return (i.until || 0) > now
    case "Muted":
      return !!(i.muted || i.githubMuted)
    case "Done":
      return !!i.done
    case "GitHub unread":
      return !!i.remoteUnread
    case "All activity":
      return true
    default:
      return false
  }
}
export function lines(patch: string) {
  let left = 0,
    right = 0,
    section = -1
  return patch.split("\n").map((text) => {
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(text)
    if (h) {
      section++
      left = +h[1]
      right = +h[2]
    }
    const old = /^[- ]/.test(text) ? left++ : 0,
      next = /^[+ ]/.test(text) ? right++ : 0
    return { text, old, next, section }
  })
}
// Compare the full hunk body (including context) so line-number shifts alone
// do not invalidate review progress. Ambiguous, repeated bodies stay visible.
export function hunkKeys(patch: string) {
  const parts = patch
    .split(/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@.*$/m)
    .slice(1)
    .map((s) => s.trimEnd())
  const repeated = new Set(parts.filter((p, i) => parts.indexOf(p) !== i))
  return parts.map((p, i) => (repeated.has(p) ? JSON.stringify([i, patch]) : p))
}
export function fileToken(f: FileChange) {
  return JSON.stringify([f.sha, f.status, f.previous_filename, f.additions, f.deletions])
}
export function age(iso: string, now = Date.now()) {
  const m = Math.max(0, Math.floor((now - Date.parse(iso)) / 60000))
  return !iso
    ? ""
    : m < 1
      ? "now"
      : m < 60
        ? m + "m"
        : m < 1440
          ? Math.floor(m / 60) + "h"
          : Math.floor(m / 1440) + "d"
}

// A plain phrase is a full-text rule. Qualified terms combine with AND,
// comma-separated choices within one qualifier combine with OR.
export function matchesRule(i: Item, pattern: string) {
  const q = pattern.trim()
  if (q === "*") return true
  if (!q) return false
  const fields: Record<string, string[]> = {
    repo: [i.repo],
    org: [i.repo.split("/")[0]],
    author: [i.author || ""],
    type: [i.type === "PullRequest" ? "pr" : i.type],
    state: [i.draft && i.state === "open" ? "draft" : i.state || ""],
    review: [i.decision || ""],
    reason: [i.reason || ""],
    new: [i.ping || "", ...(i.pending.length ? ["comment"] : [])],
    reviewer: i.reviewers || [],
    label: i.meta?.labels || [],
  }
  const terms = q.match(/(?:[^\s"]|"[^"]*")+/g) || []
  if (!terms.some((t) => Object.hasOwn(fields, t.split(":")[0]) && t.includes(":"))) return match(i, q)
  return terms.every((term) => {
    const colon = term.indexOf(":"),
      key = term.slice(0, colon)
    if (colon < 0 || !Object.hasOwn(fields, key)) return match(i, term.replaceAll('"', ""))
    const choices = term
      .slice(colon + 1)
      .toLowerCase()
      .replaceAll('"', "")
      .split(",")
      .filter(Boolean)
    return fields[key].some((v) => choices.includes(v.toLowerCase()))
  })
}
export const groupFor = (b: Box, i: Item) => b.groups.find((g) => matchesRule(i, g.pattern))
export function belongs(b: Box, i: Item, f: string, now: number) {
  if (f === "All activity" || f === "GitHub unread" || f === "Done") return inFolder(i, f, now)
  const g = groupFor(b, i)
  if (f === "Hidden") return !!g?.hidden && !i.done
  if (g?.hidden) return false
  if (f.startsWith("• ")) return g?.name === f.slice(2) && inFolder(i, "Inbox", now)
  return inFolder(i, f, now)
}
export function shouldAlert(b: Box, i: Item, now: number) {
  const g = groupFor(b, i)
  return b.alerts && b.paused <= now && active(i, now) && !g?.hidden && g?.notify !== false
}
export function badgeCount(b: Box, now: number) {
  return Object.values(b.items).reduce((n, i) => {
    if (!active(i, now) || !hasNew(i)) return n
    const g = groupFor(b, i)
    return n + (g?.hidden || g?.count === false ? 0 : count(i))
  }, 0)
}
