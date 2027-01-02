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
export type Rule = { id: string; pattern: string; target: string }
export const OTHER = "other"
export const HIDDEN = "hidden"
export type Group = {
  id: string
  name: string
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
  hiddenAt?: number
  seenFeedback?: boolean
  decision?: string
  draft?: boolean
  reviewers?: string[]
  description?: string
  meta?: Metadata
  cached?: Detail
  cachedAt?: number
  ping?: string
  sinceDone?: string[]
  observed?: string[]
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
  viewer?: string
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
  rules: Rule[]
  fallback: string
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
    rules: [],
    fallback: OTHER,
    paused: 0,
    repos: [],
  }
}
type LegacyBox = Omit<Box, "groups" | "rules" | "fallback"> & {
  groups: (Omit<Group, "id"> & { pattern: string })[]
}

// A wildcard in the middle intentionally shadows later rows. Only a trailing
// wildcard can become the fixed fallback without changing precedence.
export function migrateInbox(saved: Box | LegacyBox): Box {
  if ("rules" in saved) return saved
  const groups: Group[] = [],
    rules: Rule[] = []
  let fallback = OTHER
  saved.groups.forEach(({ pattern, ...prefs }, index) => {
    const target = "group-" + index
    groups.push({ ...prefs, id: target })
    if (index === saved.groups.length - 1 && pattern.trim() === "*") fallback = target
    else rules.push({ id: "rule-" + index, pattern, target })
  })
  for (const i of Object.values(saved.items)) {
    if (i.reason) observePing(i, i.reason, false)
    if (i.requested) observePing(i, "review_requested", false)
    if (i.ping) observePing(i, i.ping, true)
  }
  return { ...saved, groups, rules, fallback }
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
// Preserve the latest reason for legacy new: filters. The two sets only
// record pings actually observed and are bounded by the kinds of ping.
export function observePing(i: Item, reason: string, fresh: boolean) {
  if (fresh) i.ping = reason
  if (!["mention", "team_mention", "review_requested"].includes(reason)) return
  const observed = (i.observed ??= [])
  if (!observed.includes(reason)) observed.push(reason)
  if (fresh) {
    const since = (i.sinceDone ??= [])
    if (!since.includes(reason)) since.push(reason)
  }
}

// Every arrival starts a fresh Later/Hidden interval, even when the
// conversation was already in the inbox. A repeated poll is not an arrival.
function resume(i: Item) {
  i.done = false
  i.later = false
  i.hiddenAt = undefined
}

export function updateHead(i: Item, head: string) {
  const changed = i.head !== head && (!!i.seenHead || (!!i.head && !!i.later))
  i.head = head
  if (changed) {
    resume(i)
    i.unread = true
  }
  return changed
}

export function absorb(b: Box, t: any) {
  const sub = t.subject,
    repo = t.repository.full_name
  const n = ["PullRequest", "Issue"].includes(sub.type) ? Number(sub.url?.match(/\/(\d+)$/)?.[1] || 0) : 0
  const i = ensure(b, repo, n, sub.type, t.id)
  if (i.notified && i.notified > t.updated_at) return
  const changed = i.notified !== t.updated_at
  const incoming = changed && !!(t.unread || i.notified)
  // GitHub can keep the same reason on a thread long after the ping.
  // A new timestamp alone must not turn that ping into a fresh one.
  const newReason = incoming && (!i.notified || i.reason !== t.reason)
  observePing(i, t.reason, newReason)
  if (incoming) {
    i.ping = t.reason // retain the latest reason for legacy new: filters
    if (newReason && t.reason === "review_requested" && i.type === "PullRequest") i.requested = true
    if (newReason && t.unread && ["mention", "team_mention"].includes(t.reason)) i.githubMuted = false
    resume(i)
    i.unread = true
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
// A personal mention can recur while the thread reason stays unchanged.
// Ignore quoted text, code, email addresses, and team handles.
function mentions(body: string, login: string) {
  if (!login || !body.includes("@")) return false
  const prose = body.replace(/^[ \t]*>.*$|```[^]*?```|`[^`\n]*`/gm, " ")
  return [...prose.matchAll(/(?:^|[^\w@\\])@([\w-]+)(?![\w/-])/g)].some(
    (match) => match[1].toLowerCase() === login.toLowerCase(),
  )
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
    const mentioned = mentions(e.body, login)
    if (mentioned) observePing(i, "mention", false)
    // Baseline existing threads without replaying their entire history.
    if (
      !i.scanned &&
      Date.parse(e.time) < (i.unread && i.lastRead ? Date.parse(i.lastRead) : now - 86400000)
    )
      continue
    if (!i.scanned && i.lastDone && Date.parse(e.time) <= i.lastDone) continue
    if (mentioned) observePing(i, "mention", true)
    pending.add(e.id)
    fresh.push(e)
  }
  if (fresh.length) resume(i)
  if (sorted.length && sorted[0].time > i.updated) i.updated = sorted[0].time
  // A deleted comment must not leave a badge that cannot be cleared.
  const present = new Set(sorted.map((e) => e.id))
  i.scanned = now
  i.known = [...known]
  i.pending = [...pending].filter((id) => present.has(id))
  i.feedback = sorted
  return fresh
}
// Seen clears the per-comment indicator. Only Done completes the task.
export function markSeen(i: Item, id: string) {
  if (!i.pending.includes(id)) return
  i.pending = i.pending.filter((key) => key !== id)
  i.seenFeedback = true
  if (!i.pending.length) i.unread = false
}

export function pendingTask(i: Item) {
  return !i.done && (hasNew(i) || !!i.seenFeedback)
}

export function toggleLater(i: Item) {
  if (!pendingTask(i)) i.unread = true
  i.done = false
  i.later = !i.later
}

export function acknowledge(i: Item, ids = i.pending, stamp = i.notified) {
  const seen = new Set(ids)
  i.pending = i.pending.filter((id) => !seen.has(id))
  if (stamp === i.notified) i.unread = false
  i.done = !hasNew(i)
  i.until = 0
  if (i.done) {
    i.lastDone = Date.now()
    i.hiddenAt = undefined
    i.seenFeedback = undefined
    i.seenHead = i.head
    i.later = false
    i.ping = undefined
    i.sinceDone = undefined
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
// A successful review search is a snapshot. Do not re-open a handled
// request on every poll, but do surface transitions on already tracked PRs.
export function reconcileRequests(b: Box, requested: Set<string>, changed: Set<string>) {
  for (const i of Object.values(b.items)) {
    if (i.type !== "PullRequest") continue
    const next = requested.has(i.key)
    if (next) {
      const incoming = !i.requested && (!i.done || i.requested === false)
      observePing(i, "review_requested", incoming)
      if (incoming) {
        resume(i)
        i.unread = true
        changed.add(i.key)
      }
    }
    i.requested = next
  }
}

function reviewRequested(i: Item) {
  return !!i.requested || (!i.done && i.reason === "review_requested" && i.requested === undefined)
}
export function inFolder(i: Item, f: string, now = Date.now()) {
  switch (f) {
    case "Inbox":
      return active(i, now) && pendingTask(i)
    case "Comments":
      return !!i.pending.length && active(i, now)
    case "Mentions":
      return !!i.reason?.includes("mention")
    case "Review requests":
      return reviewRequested(i)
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
export function ruleTerms(pattern: string) {
  return pattern.match(/(?:[^\s"]|"[^"]*")+/g) || []
}
export function matchesRule(i: Item, pattern: string, viewer?: string) {
  const q = pattern.trim()
  if (q === "*") return true
  if (!q) return false
  const mine = i.mine || (viewer && i.author?.toLowerCase() === viewer.toLowerCase())
  const fields: Record<string, string[]> = {
    repo: [i.repo],
    org: [i.repo.split("/")[0]],
    author: mine ? [i.author || "", "@me"] : [i.author || ""],
    type: [i.type === "PullRequest" ? "pr" : i.type],
    state: [i.draft && i.state === "open" ? "draft" : i.state || ""],
    review: [i.decision || ""],
    reason: [i.reason || ""],
    is: [
      ...(reviewRequested(i) ? ["review_requested"] : []),
      ...(mine && i.type === "PullRequest" ? ["my_pr"] : []),
    ],
    // Pending IDs come from ingestion after self and bot filtering. GitHub's
    // thread reason alone cannot establish that someone replied.
    has: i.pending.length || i.seenFeedback ? ["feedback"] : [],
    since: i.sinceDone || [],
    ping: i.observed || [],
    new: [i.ping || "", ...(i.pending.length ? ["comment"] : [])],
    reviewer: i.reviewers || [],
    label: i.meta?.labels || [],
  }
  const terms = ruleTerms(q)
  if (!terms.some((t) => Object.hasOwn(fields, t.split(":")[0]) && t.includes(":")))
    return match(i, q)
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
const hidden: Group = { id: HIDDEN, name: "Hidden", hidden: true }
function firstRule(rules: Rule[], i: Item, viewer?: string) {
  return rules.find((rule) => matchesRule(i, rule.pattern, viewer))
}
export function previewRule(b: Box, draft: Rule, now: number) {
  const rules = draft.id
    ? b.rules.map((r) => (r.id === draft.id ? draft : r))
    : [...b.rules, draft]
  return Object.values(b.items).filter(
    (i) => i.type !== "Repository" && inFolder(i, "Inbox", now) && firstRule(rules, i, b.viewer) === draft,
  ).length
}
export function groupFor(b: Box, i: Item) {
  const target = firstRule(b.rules, i, b.viewer)?.target ?? b.fallback
  return target === HIDDEN ? hidden : b.groups.find((g) => g.id === target)
}
export function groupName(b: Pick<Box, "groups">, id: string) {
  if (id === HIDDEN) return hidden.name
  return b.groups.find((g) => g.id === id)?.name ?? "Other"
}
export function groupCounts(b: Box, now: number) {
  const counts = new Map<string, number>()
  for (const i of Object.values(b.items)) {
    if (i.type === "Repository" || !inFolder(i, "Inbox", now)) continue
    const id = groupFor(b, i)?.id ?? OTHER
    counts.set(id, (counts.get(id) || 0) + 1)
  }
  return counts
}
// Time starts when routing first hides a task, not at its GitHub updated_at.
// Expiry affects only the Hidden view. Keep the local conversation and drafts.
export function reconcileHidden(b: Box, now: number) {
  const hiding =
    b.fallback === HIDDEN || b.groups.some((g) => g.hidden) || b.rules.some((r) => r.target === HIDDEN)
  for (const i of Object.values(b.items)) {
    if (hiding && pendingTask(i) && groupFor(b, i)?.hidden) i.hiddenAt ??= now
    else if (i.hiddenAt !== undefined) i.hiddenAt = undefined
  }
}

export function belongs(b: Box, i: Item, f: string, now: number) {
  if (f === "All activity" || f === "GitHub unread" || f === "Done") return inFolder(i, f, now)
  const g = groupFor(b, i)
  if (f === "Hidden")
    return !!g?.hidden && pendingTask(i) && now - (i.hiddenAt ?? now) < 7 * 86400000
  if (g?.hidden) return false
  if (f.startsWith("• ")) return g?.id === f.slice(2) && inFolder(i, "Inbox", now)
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
