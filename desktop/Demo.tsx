import { mount } from "nsh"
import { Window } from "nsh/desktop"
import { createStore } from "./store"
import { Workspace } from "./Workspace"
import { ensure, ingest, observePing } from "./model"
function Demo() {
  const s = createStore(true)
  s.login.set("alex")
  const titles = [
    "Preserve drafts when switching branches",
    "Add request timing to the activity view",
    "Defer loading hidden workspaces",
    "Fix flicker in the file tree",
    "Update keyboard shortcut hints",
    "Move notifications to the menu bar",
  ]
  const iso = (m: number) => new Date(Date.now() - 60000 * m).toISOString()
  for (const [k, title] of titles.entries()) {
    const i = ensure(s.box(), k % 2 ? "studio/tools" : "studio/desktop", 143 - k)
    i.title = title
    i.author = k ? "mia" : "alex"
    i.mine = !k
    i.requested = k === 1
    i.tid = "7" + k
    i.remoteUnread = true
    i.reason = k === 2 ? "mention" : "author"
    if (k === 2) observePing(i, "mention", true)
    i.saved = k === 2
    i.updated = iso(5 + k * 13)
    i.state = k === 2 ? "merged" : "open"
    i.head = "017f252bb"
    const comment = {
      id: "reply" + k,
      kind: "Inline",
      who: k ? "mia" : "sam",
      time: i.updated,
      body: [
        "Could we keep the draft when the user switches branches?",
        "Should this use the same clock as the timeline?",
        "Looks good to me. Thanks for the fix!",
        "This also occurs when a repository is first opened.",
        "Can we include the new action here?",
        "Please check the compact layout.",
      ][k],
      url: i.url,
      path: "src/drafts.ts",
      line: 8,
      root: 8,
      thread: "thread",
    }
    ingest(
      i,
      k
        ? [comment]
        : [
            comment,
            {
              ...comment,
              id: "2",
              who: "lee",
              kind: "Comment",
              body: "I tested this with two workspaces open. The latest revision looks good.",
              time: iso(9),
              root: undefined,
              path: undefined,
              thread: undefined,
            },
          ],
      "alex",
      true,
      Date.now(),
    )
  }
  const issue = ensure(s.box(), "studio/desktop", 61, "Issue")
  issue.title = "Search indexing"
  issue.mine = true
  issue.state = "open"
  issue.description = "Index files when they change."
  issue.meta = { labels: ["bug"], assignees: ["alex"], milestone: null }
  s.detail.set({
    auto: true,
    updateBranch: true,
    createdAt: iso(42),
    meta: { labels: ["bug"], assignees: [], milestone: null },
    title: titles[0],
    head: "017f252bb",
    id: "demo",
    base: "main",
    author: "alex",
    state: "open",
    draft: false,
    body: "Keep in-progress review comments available across branch switches and restore them when the original workspace reopens.",
    branch: "alex:restore-drafts",
    checks: "SUCCESS",
    checksList: [{ name: "Build and test", state: "SUCCESS" }],
    decision: "",
    mergeable: "CLEAN",
    reviewers: ["sam"],
    files: [
      {
        filename: "src/drafts.ts",
        sha: "abc",
        additions: 1,
        deletions: 1,
        status: "modified",
        patch: "@@ -7,3 +7,3 @@\n function save() {\n-  clearDraft()\n+  persistDraft()\n }",
      },
    ],
    count: 1,
    commits: [
      {
        sha: "017f252bb",
        time: iso(45),
        author: "alex",
        additions: 1,
        deletions: 1,
        title: "Keep in-progress drafts",
        url: "",
      },
    ],
    warning: "",
  })
  s.diffReady.set(true)
  for (const item of Object.values(s.box().items))
    if (item.type === "PullRequest") {
      item.cached = {
        ...s.detail()!,
        title: item.title,
        author: item.author!,
        state: item.state!,
        mergedAt: item.state === "merged" ? item.updated : undefined,
      }
    }
  const tools = s.box().items["studio/tools#142"]
  const detail = s.detail()!
  tools.cached = {
    ...tools.cached!,
    count: 2,
    files: [
      ...detail.files,
      {
        filename: "src/timing.ts",
        sha: "def",
        additions: 2,
        deletions: 0,
        status: "modified",
        patch: "@@ -1,0 +1 @@\n+start()\n@@ -8,0 +9 @@\n+stop()",
      },
    ],
  }
  s.select(Object.values(s.box().items)[0])
  return (
    <Window id="main" defaultSize={{ width: 1260, height: 800 }}>
      <Workspace s={s} />
    </Window>
  )
}
mount(Demo)
