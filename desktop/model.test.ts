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

import { badgeCount, shouldAlert, belongs, matchesRule, groupFor } from "./model"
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
    { name: "Direct", pattern: "org:octo type:pr new:mention,review_requested", count: false },
    { name: "Rest", pattern: "*", hidden: true },
  ]
  expect(matchesRule(i, "state:open author:maya")).toBe(true)
  expect(groupFor(b, i)?.name).toBe("Direct")
  expect(badgeCount(b, t)).toBe(0)
  expect(shouldAlert(b, i, t)).toBe(true)
  b.groups.reverse()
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
