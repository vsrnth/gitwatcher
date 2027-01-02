import { test, expect } from "nsh/test"
import {
  ensure,
  absorb,
  ingest,
  fresh,
  acknowledge,
  active,
  parsePR,
  inFolder,
  lines,
  hunkKeys,
  validRepo,
  type Job,
} from "./model"
import { parseResponse, request, execute } from "./github"
import { countText } from "./countText"
import { confirmLabel } from "./copy"

test("count messages handle zero, one and many", () => {
  const results = (n: number) => countText(n, "{count} result found", "{count} results found")
  expect([0, 1, 2].map(results)).toEqual(["0 results found", "1 result found", "2 results found"])
})

test("confirmation labels distinguish replacing and clearing metadata", () => {
  expect(confirmLabel("Labels", "bug")).toBe("Update labels")
  expect(confirmLabel("Labels", "  ")).toBe("Clear labels")
  expect(confirmLabel("Assignees", "")).toBe("Clear assignees")
  expect(confirmLabel("Milestone", "")).toBe("Clear milestone")
})
const t = Date.now(),
  first = {
    id: "001",
    kind: "Inline",
    time: new Date(t).toISOString(),
    who: "sam",
    body: "first",
    url: "",
  }
const repo = "octo/project",
  item = () => ensure(fresh(), repo, 3)
test("two replies, a late replay, a concurrent arrival and self feedback", () => {
  const i = item()
  ingest(i, [first, { ...first, id: "002" }, { ...first, id: "self", who: "alex" }], "alex", true, t)
  const snapshot = [...i.pending]
  expect(snapshot).toEqual(["001", "002"])
  ingest(i, [first, { ...first, id: "002" }, { ...first, id: "003" }], "alex", true, t)
  acknowledge(i, snapshot)
  expect(i.pending).toEqual(["003"])
  expect(inFolder(i, "Inbox")).toBe(true)
  const restored = JSON.parse(JSON.stringify(i))
  ingest(restored, [first, { ...first, id: "002" }, { ...first, id: "003" }], "alex", true, t)
  expect(restored.pending).toEqual(["003"])
})
test("a read elsewhere cannot dismiss local replies, and snooze expires", () => {
  const b = fresh(),
    event = {
      id: "12",
      subject: {
        type: "PullRequest",
        title: "private",
        url: "https://api.github.com/repos/octo/project/pulls/3",
      },
      repository: { full_name: repo },
      updated_at: first.time,
      reason: "author",
      unread: true,
    }
  const i = absorb(b, event)!
  ingest(i, [first], "alex", true, t)
  absorb(b, { ...event, unread: false })
  expect(i.remoteUnread).toBe(false)
  expect(inFolder(i, "Inbox")).toBe(true)
  i.until = t + 200
  expect(active(i, t)).toBe(false)
  expect(active(i, t + 201)).toBe(true)
  acknowledge(i)
  ingest(i, [first, { ...first, id: "new" }], "alex", true, t)
  expect(i.done).toBe(false)
})
test("reject cross-host links and traversal", () => {
  expect(parsePR("https://github.com/octo/project/pull/3#discussion_r42")).toEqual({ repo, number: 3 })
  expect(parsePR("https://github.com.bad/owner/repo/pull/3")).toBe(undefined)
  expect(validRepo("octo/..")).toBe(false)
})
test("old and new patch line numbering and moved hunks", () => {
  const patch = "@@ -7,2 +8,2 @@\n context\n-deleted\n+added"
  expect(lines(patch).map((x) => [x.old, x.next])).toEqual([
    [0, 0],
    [7, 8],
    [8, 0],
    [0, 9],
  ])
  expect(hunkKeys(patch)).toEqual(hunkKeys(patch.replace("-7", "-14")))
  expect(hunkKeys(patch)[0] === hunkKeys(patch + "!")[0]).toBe(false)
})
test("API scopes writes to one PR and includes reviewed commit", () => {
  const i = item(),
    job: Job = { uid: "1", key: i.key, body: "x", action: "Squash", head: "abc" }
  expect(request(i, job)).toEqual([
    "repos/octo/project/pulls/3/merge",
    "PUT",
    { sha: "abc", merge_method: "squash" },
  ])
  const inline = { path: "a", line: 5, side: "LEFT" as const, body: "test" }
  expect(
    request(i, { ...job, action: "Request changes", drafts: [{ ...inline, commit: "abc" }] }),
  ).toEqual([
    "repos/octo/project/pulls/3/reviews",
    "POST",
    { body: "x", event: "REQUEST_CHANGES", commit_id: "abc", comments: [inline] },
  ])
  expect(request(i, { ...job, action: "Done on GitHub", tid: "67" })).toEqual([
    "notifications/threads/67",
    "DELETE",
  ])
  expect(request(i, { ...job, action: "Mute", tid: "67" })).toEqual([
    "notifications/threads/67/subscription",
    "PUT",
    { ignored: true },
  ])
})
test("conditional responses and launch errors", () => {
  const r = parseResponse({
    code: 0,
    stdout: "HTTP/2.0 304 Not Modified\nX-Poll-Interval: 120\r\n\r\n",
    stderr: "",
  })
  expect(r.headers["x-poll-interval"]).toBe("120")
  expect(r.code).toBe(304)
  expect(() => parseResponse({ code: 1, stdout: "", stderr: "sensitive" })).toThrow()
})

test("stale commits, changed accounts and newer thread activity prevent writes", async () => {
  const i = item()
  const j: Job = { uid: "job", key: i.key, action: "Approve", head: "old", body: "" }
  const writes: string[] = []
  const fake = async (url: string, method = "GET") => {
    if (method !== "GET") writes.push(url)
    const data = url === "user" ? { id: 7 } : { head: { sha: "new" }, updated_at: "later" }
    return { code: 200, headers: {}, data }
  }
  await expect(execute(i, j, 7, fake)).rejects.toThrow()
  await expect(execute(i, { ...j, action: "Merge" }, 7, fake)).rejects.toThrow()
  await expect(execute(i, { ...j, action: "Comment" }, 9, fake)).rejects.toThrow()
  await expect(
    execute(i, { ...j, action: "Done on GitHub", tid: "12", stamp: "earlier" }, 7, fake),
  ).rejects.toThrow()
  expect(writes).toEqual([])
  await execute(i, { ...j, action: "Comment", body: "Thanks" }, 7, fake)
  expect(writes).toEqual(["repos/octo/project/issues/3/comments"])
})

import {
  badgeCount,
  shouldAlert,
  belongs,
  matchesRule,
  groupFor,
  groupCounts,
  migrateInbox,
  HIDDEN,
  OTHER,
} from "./model"
import { suggestion, commitRequest } from "./suggestion"
test("group order and per-group delivery are independent of read state", () => {
  const b = fresh(),
    i = ensure(b, repo, 3)
  i.author = "maya"
  i.ping = "mention"
  i.state = "open"
  i.unread = true
  b.alerts = true
  b.groups = [
    { id: "direct", name: "Direct", count: false },
    { id: "rest", name: "Rest", hidden: true },
  ]
  b.rules = [
    { id: "1", target: "direct", pattern: "org:octo type:pr new:mention,review_requested" },
    { id: "2", target: "rest", pattern: "*" },
  ]
  expect(matchesRule(i, "state:open author:maya")).toBe(true)
  expect(groupFor(b, i)?.name).toBe("Direct")
  expect(badgeCount(b, t)).toBe(0)
  expect(shouldAlert(b, i, t)).toBe(true)
  b.groups.reverse()
  expect(groupFor(b, i)?.name).toBe("Direct")
  b.rules.reverse()
  expect(belongs(b, i, "Inbox", t)).toBe(false)
  expect(belongs(b, i, "Hidden", t)).toBe(true)
  expect(shouldAlert(b, i, t)).toBe(false)
  expect(i.unread).toBe(true)
})
test("later resets when new feedback arrives", () => {
  const i = item()
  i.later = true
  ingest(i, [first], "alex", true, t)
  expect(i.later).toBe(false)
})
test("issue metadata, branch guards and enqueue inputs", () => {
  const i = item(),
    j: Job = {
      uid: "job",
      action: "Labels",
      body: "needs review\nbug",
      key: i.key,
      head: "abc",
      detailId: "pr",
    }
  expect(request(i, j)).toEqual([
    "repos/octo/project/issues/3",
    "PATCH",
    { labels: ["needs review", "bug"] },
  ])
  expect(request(i, { ...j, action: "Milestone", body: "" })[2]).toEqual({ milestone: null })
  expect(request(i, { ...j, action: "Close issue" })[2]).toEqual({ state: "closed" })
  expect(request(i, { ...j, action: "Update branch" })[2]).toEqual({ expected_head_sha: "abc" })
  for (const action of ["Join queue", "Enable auto-merge"] as const) {
    const op = request(i, { ...j, action, target: "Squash" })[2] as any
    expect(op.variables).toEqual({ id: "pr", head: "abc" })
    expect(op.query).toContain("expectedHeadOid")
  }
})
test("single suggestion preserves adjacent lines and rejects stale context", () => {
  const i = item(),
    event = {
      ...first,
      commit: "abc",
      line: 2,
      side: "RIGHT",
      path: "a.txt",
      original: "@@ -1,2 +1,2 @@\n a\n+b",
      body: "```suggestion\nc\n```",
    }
  const change = suggestion(event, "abc")
  expect(change?.before).toEqual(["b"])
  expect(suggestion(event, "new")).toBe(undefined)
  const j: Job = {
    action: "Commit suggestion",
    uid: "1",
    body: "",
    change,
    key: i.key,
    branch: "feature",
    head: "abc",
  }
  const input = (commitRequest(i, j, btoa("a\r\nb\r\n"))[2] as any).variables.input
  expect(atob(input.fileChanges.additions[0].contents)).toBe("a\r\nc\r\n")
  expect(input.expectedHeadOid).toBe("abc")
  expect(() => commitRequest(i, j, btoa("a\nd\n"))).toThrow()
})

test("stack auto-merge verifies every reviewed head before dispatch", async () => {
  const i = item()
  const j: Job = {
    uid: "id",
    key: i.key,
    action: "Auto-merge stack",
    body: "",
    target: "Squash",
    head: "abc",
    stack: ["#2@old", "#3@abc"],
    detailId: "p",
  }
  const fields = request(i, j)[2] as any
  expect(fields.query).toContain("includeStack:true")
  let writes = 0
  const mock = async (url: string, _method?: string, payload?: any) => {
    if (payload?.query?.startsWith("mutation")) writes++
    const data =
      url === "user"
        ? { id: 7 }
        : url === "graphql"
          ? {
              data: {
                node: {
                  stack: {
                    size: 2,
                    entries: {
                      nodes: [
                        { pullRequest: { number: 2, headRefOid: "new" } },
                        { pullRequest: { number: 3, headRefOid: "abc" } },
                      ],
                    },
                  },
                },
              },
            }
          : { head: { sha: "abc" } }
    return { code: 200, headers: {}, data }
  }
  await expect(execute(i, j, 7, mock)).rejects.toThrow()
  expect(writes).toBe(0)
})

test("inbox migration preserves early wildcards and promotes only the last catch-all", () => {
  const { rules, fallback, groups, ...legacy } = fresh()
  const config = {
    ...legacy,
    otherCollapsed: true,
    groups: [
      { name: "Quiet", pattern: "*", notify: false, count: false, collapsed: true },
      { name: "Priority", pattern: 'org:octo label:"needs review"' },
      { name: "Rest", pattern: " * ", hidden: true },
    ],
  }
  const b = migrateInbox(config)
  const i = ensure(b, repo, 1)
  i.unread = true
  i.meta = { labels: ["needs review"], assignees: [], milestone: null }
  expect(b.rules.length).toBe(2)
  expect(b.rules[1].pattern).toBe(config.groups[1].pattern)
  expect(groupFor(b, i)).toMatchObject({
    name: "Quiet",
    collapsed: true,
    notify: false,
    count: false,
  })
  expect(b.otherCollapsed).toBe(true)
  b.rules.shift()
  expect(groupFor(b, i)?.name).toBe("Priority")
  b.rules.shift()
  expect(belongs(b, i, "Hidden", t)).toBe(true)
  expect(migrateInbox(JSON.parse(JSON.stringify(b)))).toEqual(b)
  expect(migrateInbox({ ...legacy, groups: config.groups.slice(1, 2) }).fallback).toBe(OTHER)
})

test("several rules share a renamed destination and Hidden never consumes feedback", () => {
  const b = fresh()
  b.alerts = true
  b.groups = [{ id: "important", name: "Direct" }]
  b.rules = [
    { id: "a", pattern: "is:review_requested", target: "important" },
    { id: "b", pattern: "type:issue label:bug", target: "important" },
    { id: "c", pattern: "org:octo", target: HIDDEN },
  ]
  b.fallback = HIDDEN
  const pr = ensure(b, repo, 1)
  pr.requested = true
  pr.unread = true
  const issue = ensure(b, repo, 2, "Issue")
  issue.meta = { labels: ["bug"], assignees: [], milestone: null }
  issue.pending = ["1", "2"]
  const other = ensure(b, "test/other", 3)
  other.unread = true
  b.groups[0].name = "Act now"
  expect(matchesRule(pr, "new:review_requested")).toBe(false)
  expect(belongs(b, pr, "• important", t)).toBe(true)
  expect(belongs(b, issue, "• important", t)).toBe(true)
  expect(groupCounts(b, t).get("important")).toBe(2)
  expect(badgeCount(b, t)).toBe(3)
  expect(shouldAlert(b, other, t)).toBe(false)
  expect(belongs(b, other, "Hidden", t)).toBe(true)
  b.rules.reverse()
  expect(badgeCount(b, t)).toBe(0)
  expect(groupCounts(b, t).get(HIDDEN)).toBe(3)
  b.fallback = OTHER
  expect(belongs(b, other, "Inbox", t)).toBe(true)
  expect(issue.pending).toEqual(["1", "2"])
})

test("review status, observed pings, new pings and latest reason have distinct lifetimes", () => {
  const b = fresh()
  const notify = (reason: string, offset: number) =>
    absorb(b, {
      id: "1",
      repository: { full_name: repo },
      subject: { type: "PullRequest", url: "pulls/3", title: "Review" },
      updated_at: new Date(t + offset).toISOString(),
      reason,
      unread: true,
    })!
  const i = notify("review_requested", 0)
  expect(matchesRule(i, "is:review_requested")).toBe(true)
  const stamp = i.notified
  notify("mention", 1)
  acknowledge(i, [], stamp)
  expect(matchesRule(i, "since:review_requested since:mention")).toBe(true)
  expect(matchesRule(i, "new:review_requested")).toBe(false)
  expect(matchesRule(i, "reason:mention")).toBe(true)
  i.requested = true
  acknowledge(i)
  notify("mention", 1)
  expect(matchesRule(i, "since:review_requested,mention")).toBe(false)
  expect(matchesRule(i, "ping:review_requested ping:mention")).toBe(true)
  expect(matchesRule(i, "is:review_requested")).toBe(true)
  i.requested = false
  ingest(
    i,
    [{ ...first, time: new Date(i.lastDone! + 1).toISOString() }],
    "alex",
    true,
    i.lastDone! + 1,
  )
  expect(matchesRule(i, "is:review_requested")).toBe(false)
  expect(matchesRule(i, "new:comment")).toBe(true)
  expect(matchesRule(i, "since:review_requested")).toBe(false)
})

import { presetRouting } from "./inboxPresets"
import { reconcileRequests, observePing } from "./model"

test("developer inbox routes feedback across repos without counting my own comments or routine updates", () => {
  const b = fresh()
  b.viewer = "Alex"
  b.alerts = true
  Object.assign(b, presetRouting(b, "developer"))
  const mine = ensure(b, "work/web", 41)
  mine.author = "alex"
  mine.unread = true
  const other = ensure(b, "other/cli", 41)
  other.mine = true
  const issue = ensure(b, "work/web", 42, "Issue")
  issue.mine = true
  const teammate = ensure(b, "other/cli", 52)
  const self = { ...first, id: "self", who: "alex" }
  const bot = { ...first, id: "bot", who: "lint[bot]" }
  ingest(mine, [self, bot], "alex", false, t)
  mine.ping = "comment"
  expect(groupFor(b, mine)?.name).toBe("Can wait")
  expect(shouldAlert(b, mine, t)).toBe(false)
  expect(badgeCount(b, t)).toBe(0)
  ingest(mine, [first, self, bot], "alex", false, t)
  ingest(other, [{...first, kind: "Changes requested"}], "alex", false, t)
  ingest(issue, [first], "alex", false, t)
  ingest(teammate, [first], "alex", false, t)
  observePing(mine, "mention", true)
  expect(groupFor(b, mine)?.name).toBe("My PR feedback")
  expect(groupFor(b, other)?.name).toBe("My PR feedback")
  expect(groupFor(b, teammate)?.name).toBe("Can wait")
  expect(groupFor(b, issue)?.name).toBe("Can wait")
  observePing(issue, "mention", true)
  expect(groupFor(b, issue)?.name).toBe("Mentions")
  expect(shouldAlert(b, other, t)).toBe(true)
  expect(badgeCount(b, t)).toBe(3)
  acknowledge(mine)
  expect(belongs(b, mine, "Inbox", t)).toBe(false)
  ingest(mine, [first, { ...first, id: "reply", kind: "Reply" }], "alex", false, t+10)
  expect(groupFor(b, mine)?.name).toBe("My PR feedback")
  expect(mine.pending).toEqual(["reply"])
})

test("a new review on a tracked PR resurfaces once, including after a second request", () => {
  const b = fresh()
  Object.assign(b, presetRouting(b, "developer"))
  const pr = ensure(b, "work/core", 17)
  const changed = new Set<string>()
  const requests = new Set([pr.key])
  reconcileRequests(b, new Set(), changed)
  acknowledge(pr)
  reconcileRequests(b, requests, changed)
  expect(changed.has(pr.key)).toBe(true)
  expect(belongs(b, pr, "Inbox", t)).toBe(true)
  observePing(pr, "mention", true)
  expect(groupFor(b, pr)?.name).toBe("Needs my review")
  acknowledge(pr)
  changed.clear()
  reconcileRequests(b, requests, changed)
  expect(changed.size).toBe(0)
  expect(belongs(b, pr, "Inbox", t)).toBe(false)
  reconcileRequests(b, new Set(), changed)
  reconcileRequests(b, requests, changed)
  expect(belongs(b, pr, "Inbox", t)).toBe(true)
  expect(matchesRule(pr, "since:review_requested")).toBe(true)
})

test("organization rules follow actions, respect exclusions and preserve custom fallback", () => {
  const b = fresh()
  Object.assign(b, presetRouting(b, "developer"))
  Object.assign(b, presetRouting(b, "organizations", "work", "oss"))
  const pr = ensure(b, "oss/project", 17)
  expect(groupFor(b, pr)?.name).toBe("OSS")
  pr.requested = true
  expect(groupFor(b, pr)?.name).toBe("Needs my review")
  expect(groupFor(b, ensure(b, "elsewhere/tools", 1))?.name).toBe("Can wait")
  b.rules.unshift({ id: "hide", target: HIDDEN, pattern: "repo:work/private" })
  const again = presetRouting(b, "developer")
  expect(again.rules).toEqual(b.rules)
  expect(again.groups).toEqual(b.groups)
  expect(again.fallback).toBe(b.fallback)
})

test("adding developer rules to the review preset keeps review requests ahead of mentions", () => {
  const b = fresh()
  Object.assign(b, presetRouting(b, "review"))
  const review = b.rules[0]
  Object.assign(b, presetRouting(b, "developer"))
  const i = ensure(b, "work/core", 31)
  i.requested = true
  observePing(i, "mention", true)
  expect(groupFor(b, i)?.id).toBe(review.target)
  expect(b.rules.length).toBe(3)
})

import { markSeen, toggleLater, reconcileHidden, updateHead } from "./model"

test("seeing the last reply clears its badge but keeps my PR in the same group until Done", () => {
  const b = fresh()
  Object.assign(b, presetRouting(b, "developer"))
  const i = ensure(b, repo, 1)
  i.mine = true
  i.remoteUnread = i.unread = true
  ingest(i, [first], "alex", false, t)
  markSeen(i, first.id)
  expect(badgeCount(b, t)).toBe(0)
  expect(inFolder(i, "Comments")).toBe(false)
  expect(inFolder(i, "Inbox")).toBe(true)
  expect(groupFor(b, i)?.name).toBe("My PR feedback")
  toggleLater(i)
  expect(i.later).toBe(true)
  expect(badgeCount(b, t)).toBe(0)
  ingest(i, [first], "alex", false, t + 1)
  expect(i.later).toBe(true)
  ingest(i, [first, { ...first, id: "self", who: "alex" }], "alex", false, t + 2)
  expect(i.later).toBe(true)
  acknowledge(i)
  expect(i.remoteUnread).toBe(true)
  expect(inFolder(i, "Done")).toBe(true)
  expect(inFolder(i, "Inbox")).toBe(false)
  expect(matchesRule(i, "has:feedback")).toBe(false)
  ingest(i, [first, { ...first, id: "new" }], "alex", false, t + 3)
  expect(belongs(b, i, "Inbox", t)).toBe(true)
  expect(badgeCount(b, t)).toBe(1)
})

test("Hidden expires from the date hidden and restarts only on fresh activity or rerouting", () => {
  const b = fresh()
  const i = ensure(b, repo, 1)
  const passive = ensure(b, repo, 2)
  i.updated = new Date(0).toISOString()
  i.unread = i.remoteUnread = true
  i.note = "unfinished"
  b.fallback = HIDDEN
  const week = 7 * 86400000
  reconcileHidden(b, t)
  reconcileHidden(b, t + week - 1)
  expect(belongs(b, passive, "Hidden", t)).toBe(false)
  expect(belongs(b, i, "Hidden", t + week - 1)).toBe(true)
  expect(belongs(b, i, "Hidden", t + week)).toBe(false)
  expect(i.remoteUnread).toBe(true)
  expect(i.note).toBe("unfinished")
  expect(belongs(b, i, "Done", t + week)).toBe(false)
  expect(belongs(b, i, "All activity", t + week)).toBe(true)
  ingest(i, [{ ...first, time: new Date(t + week).toISOString() }], "alex", true, t + week)
  reconcileHidden(b, t + week)
  expect(belongs(b, i, "Hidden", t + week)).toBe(true)
  expect(belongs(b, i, "Inbox", t + week)).toBe(false)
  b.fallback = OTHER
  reconcileHidden(b, t + week)
  expect(i.hiddenAt).toBe(undefined)
  expect(belongs(b, i, "Inbox", t + week)).toBe(true)
})

test("opening an updated diff cannot swallow a push before the next background sync", () => {
  const i = item()
  updateHead(i, "old")
  acknowledge(i)
  expect(updateHead(i, "new")).toBe(true)
  expect(inFolder(i, "Inbox")).toBe(true)
  toggleLater(i)
  expect(updateHead(i, "new")).toBe(false)
  expect(i.later).toBe(true)
  expect(updateHead(i, "newer")).toBe(true)
  expect(i.later).toBe(false)
})

test("the Requires me preset ignores a stale notification reason but catches a fresh mention", () => {
  const b = fresh()
  Object.assign(b, presetRouting(b, "pings"))
  const notify = (reason: string, offset: number) =>
    absorb(b, {
      id: "1",
      repository: { full_name: repo },
      subject: { type: "PullRequest", url: "pulls/3", title: "Review" },
      updated_at: new Date(t + offset).toISOString(),
      reason,
      unread: true,
    })!
  const i = notify("mention", 0)
  expect(groupFor(b, i)?.name).toBe("Requires me")
  ingest(i, [first], "alex", false, t)
  acknowledge(i)
  notify("mention", 1)
  const noise = { ...first, id: "other", body: "> @alex\n @alex-2 dev@alex.org `@alex` @alex/team" }
  ingest(i, [first, noise], "alex", false, t + 1)
  expect(groupFor(b, i)?.name).toBe("Can wait")
  expect(matchesRule(i, "ping:mention")).toBe(true)
  expect(matchesRule(i, "since:mention")).toBe(false)
  ingest(i, [first, noise, { ...first, id: "ask", body: "Thanks, @Alex!" }], "alex", false, t + 2)
  expect(groupFor(b, i)?.name).toBe("Requires me")
  notify("review_requested", 3)
  acknowledge(i)
  i.requested = false
  notify("review_requested", 4)
  expect(groupFor(b, i)?.name).toBe("Can wait")
  expect(matchesRule(i, "is:review_requested")).toBe(false)
  reconcileRequests(b, new Set([i.key]), new Set())
  expect(groupFor(b, i)?.name).toBe("Requires me")
})
