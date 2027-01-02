import { expect, open, test } from "nsh/test"
import { choose } from "./testMenu"
import { ensure, type Detail } from "./model"
import { createStore } from "./store"
import { checkTone } from "./ui"
import { defaultTheme, themes, themeNames } from "./colors"
import * as github from "./github"

const desktop = { width: 1320, height: 840 }

test("an issue URL for a PR repairs the cached entry without losing local work", async () => {
  let issueLoads = 0
  const s = createStore(false, {
    ...github,
    loadIssue: async () => {
      issueLoads++
      return null
    },
    load: async (item) => {
      expect(item.type).toBe("PullRequest")
      return { detail: { title: "Recovered PR", head: "new" } as Detail, events: [] }
    },
  })
  const item = ensure(s.box(), "studio/tools", 3, "Issue")
  item.note = "Keep this draft"
  item.pinned = true
  s.selection.set(item.key)
  await s.refresh(item)
  expect(s.detail()?.title).toBe("Recovered PR")
  expect(s.picked()).toMatchObject({
    type: "PullRequest",
    url: "https://github.com/studio/tools/pull/3",
    note: "Keep this draft",
    pinned: true,
  })
  await s.refresh(item)
  expect(issueLoads).toBe(1)
})

test("stale Outbox requests cannot replay after new activity", async () => {
  let attempts = 0
  const s = createStore(false, {
    ...github,
    execute: async (item, job, account) => {
      attempts++
      return github.execute(item, job, account, async (url) => ({
        code: 200,
        headers: {},
        data: url === "user" ? { id: account } : { updated_at: "new" },
      }))
    },
  })
  const i = ensure(s.box(), "studio/tools", 3)
  i.unread = true
  await s.submit({ action: "Done on GitHub", key: i.key, body: "", uid: "1", tid: "7", stamp: "old" })
  const job = s.box().jobs[0]
  expect(job.status).toContain("Discard this request, sync")
  expect(job.staleNotification).toBe(true)
  await s.submit(job)
  expect(attempts).toBe(1)
  expect(i.unread).toBe(true)
})

test("discussion Markdown renders collapsible release notes and keeps the draft source", async () => {
  const app = await open("./Demo.tsx", desktop)
  const text = [
    "Updates `debug` from 1.9.2 to 1.11.2",
    "",
    "<details>",
    "<summary>Release notes</summary>",
    "<blockquote>",
    "<h2>v1.11.2</h2>",
    '<ul><li><a href="https://github.com/ruby/debug/releases">Other fixes</a></li></ul>',
    '<img src="https://example.invalid/badge.png" alt="Build status">',
    "</blockquote>",
    "</details>",
  ].join("\n")
  await app.paste("id:comment", { text })
  await app.press("Preview")
  expect(app.count("text:v1.11.2")).toBe(0)
  await app.press("Release notes")
  await app.waitFor("text:v1.11.2")
  await app.waitFor("text:Other fixes")
  await app.waitFor("text:Build status")
  await app.press("Write")
  expect(app.value("id:comment")).toBe(text)
})

test("a review snapshot cannot be dispatched after its contents change", async () => {
  const s = createStore(true)
  const item = ensure(s.box(), "studio/tools", 1)
  s.select(item)
  item.head = "abc"
  s.detail.set({ head: item.head } as Detail)
  item.drafts.push({ line: 1, body: "original", path: "file.ts", side: "RIGHT", commit: "abc" })
  s.draft("Submit review")
  const pending = s.preview()!
  expect(s.reviewCurrent(pending)).toBe(true)
  item.drafts[0].body = "edited"
  expect(s.reviewCurrent(pending)).toBe(false)
  expect(pending.drafts?.[0].body).toBe("original")
  await s.submit(pending)
  expect(s.preview()).toBe(null)
  expect(s.box().jobs).toEqual([])
  expect(s.notice()).toContain("review changed")
  expect(item.drafts[0].body).toBe("edited")
})

test("removing a pending comment cancels its open submission", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("Code")
  await app.press("Open diff")
  if (app.count("Basic view")) await app.press("Basic view")
  await app.press("text:+  persistDraft()")
  await app.type("id:inline", "Do not publish")
  await app.press("Add to review")
  await app.press("Review 1")
  await app.press("Submit review")
  await app.waitFor("id:confirm")
  await app.press("Remove draft")
  await app.waitFor("Pending comments · 0")
  expect(app.count("id:confirm")).toBe(0)
  await app.press("Submit review")
  await app.waitFor("id:confirm")
  await app.press("Undo")
  await app.waitFor("Pending comments · 1")
  await app.waitFor("Do not publish")
  expect(app.count("id:confirm")).toBe(0)
})

test("appearance follows system changes until overridden and resumes on System", async () => {
  const app = await open("./Demo.tsx", { ...desktop, colorScheme: "dark" })
  const selected = () => app.viewStyle("id:item-studio/desktop#143")?.backgroundColor
  expect(selected()).toBe(themes[defaultTheme].dark.rowSelected + "ff")
  await app.setColorScheme("light")
  expect(selected()).toBe(themes[defaultTheme].light.rowSelected + "ff")
  await app.press("Settings")
  expect(app.accessibility("System")?.pressed).toBe("true")
  await app.press("Dark")
  expect(app.accessibility("Dark")?.pressed).toBe("true")
  expect(selected()).toBe(themes[defaultTheme].dark.rowSelected + "ff")
  await app.press("Light")
  await app.setColorScheme("dark")
  expect(selected()).toBe(themes[defaultTheme].light.rowSelected + "ff")
  await app.press("System")
  expect(selected()).toBe(themes[defaultTheme].dark.rowSelected + "ff")
})

test("a saved theme is restored unless a newer choice was made during startup", async () => {
  const first = createStore()
  first.chooseTheme("Copper")
  const next = createStore()
  await next.restoreAppearance()
  expect(next.theme()).toBe("Copper")
  const restoring = next.restoreAppearance()
  next.chooseTheme("Lagoon")
  await restoring
  expect(next.theme()).toBe("Lagoon")
})

test("theme changes update the inbox and keep following the chosen appearance", async () => {
  const app = await open("./Demo.tsx", { ...desktop, colorScheme: "light" })
  const selected = () => app.viewStyle("id:item-studio/desktop#143")?.backgroundColor
  await app.press("Settings")
  expect(app.accessibility("Blume")?.pressed).toBe("true")
  for (const name of themeNames) {
    await app.press(name)
    expect(app.accessibility(name)?.pressed).toBe("true")
    expect(selected()).toBe(themes[name].light.rowSelected + "ff")
    await app.setColorScheme("dark")
    expect(selected()).toBe(themes[name].dark.rowSelected + "ff")
    await app.setColorScheme("light")
  }
  await app.press("Dark")
  await app.press("Iris")
  expect(selected()).toBe(themes.Iris.dark.rowSelected + "ff")
  await app.press("Classic")
  expect(selected()).toBe(themes.Classic.dark.rowSelected + "ff")
})

test("settings show the enabled state and hidden rules retain their preferences through undo", async () => {
  const app = await open("./Demo.tsx", { ...desktop, platform: "macos" })
  await app.press("Settings")
  await app.waitFor("Show notification banners")
  await app.waitFor("Launch at login")
  expect(app.accessibility("Show private previews")?.pressed).toBe("false")
  await app.press("Show private previews")
  expect(app.accessibility("Show private previews")?.pressed).toBe("true")
  await app.press("New group")
  await app.type("id:group-name", "Feedback")
  await app.press("Create group")
  await app.press("Add rule")
  await choose(app, "Add condition", "New comments")
  await app.press("Save rule")
  await app.press("Notify for Feedback")
  await choose(app, "Manage group Feedback", "Hide")
  expect(app.count("label:Count for Feedback")).toBe(0)
  await choose(app, "Manage rule 1", "Remove rule")
  await app.waitFor("6 items")
  await app.press("Undo")
  await app.waitFor("0 items")
  await choose(app, "Manage group Feedback", "Unhide")
  expect(app.accessibility("Notify for Feedback")?.checked).toBe("false")
  expect(app.accessibility("Count for Feedback")?.checked).toBe("true")
})

test("merge methods state the consequence before and during confirmation", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("Review")
  for (const method of ["Squash and merge", "Rebase and merge"]) {
    await app.press(method)
    await app.waitFor(method + " PR")
    await app.press("Cancel")
  }
  await app.press("Edit PR")
  await app.waitFor("Save PR changes")
})

test("the launcher names watching before opening a link or repository", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.keyboard.press("mod+t")
  await app.waitFor("Open in gitwatcher")
  await app.type("id:launcher", "studio/desktop")
  await app.waitFor("Watch repository")
  await app.type("id:launcher", "#143")
  await app.press("Watch and open")
  await app.press("More actions")
  await app.press("Manage")
  await app.waitFor("Stop watching")
  await app.press("Mark done locally")
  await app.waitFor("Restore")
})

test("filtered lists, discussions and changes offer an exit", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.type("id:search", "absent")
  await app.waitFor("No matches for “absent” in Inbox.")
  await app.press("Clear filter")
  await app.waitFor("6 items")
  await app.press("Code")
  await app.press("Open diff")
  await app.press("Reviewed")
  await app.waitFor("No reviewed files.")
  await app.press("Clear filters")
  await app.waitFor("Mark reviewed")
  await app.press("Done")
  await app.press("Summary")
  await app.press("Filter comments")
  await app.press("New")
  await app.waitFor("No new feedback.")
  await app.press("Show all")
  await app.waitFor("Description")
})

test("repository searches distinguish open issues and closed PRs, including empty searches", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("Repositories")
  await app.press("Private only")
  await app.press("Open issues")
  await app.waitFor("1 item")
  await app.press("Repositories")
  await app.press("Private only")
  await app.press("Closed PRs")
  await app.waitFor("No GitHub results for “is:closed repo:studio/desktop”.")
  await app.press("Back to Inbox")
  await app.waitFor("6 items")
})

test("plain comments and suggested edits survive switching modes and views", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("Code")
  await app.press("Open diff")
  if (app.count("Basic view")) await app.press("Basic view")
  await app.press("text:+  persistDraft()")
  await app.type("id:inline", "Keep the fallback")
  await app.press("Suggest edit")
  await app.type("id:inline", " // suggested")
  const suggestion = app.value("id:inline")
  expect(suggestion).toContain("// suggested")
  await app.press("Plain comment")
  expect(app.value("id:inline")).toBe("Keep the fallback")
  await app.press("Summary")
  await app.press("Code")
  await app.press("Open diff")
  if (app.count("Basic view")) await app.press("Basic view")
  await app.press("text:+  persistDraft()")
  expect(app.value("id:inline")).toBe("Keep the fallback")
  await app.press("Suggest edit")
  expect(app.value("id:inline")).toBe(suggestion)
})

test("reply drafts survive panel navigation and are scoped to the conversation", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("Reply")
  await app.type("id:action-body", "For #143")
  await app.press("Settings")
  await app.keyboard.press("mod+shift+d")
  await app.waitFor("6 items")
  await app.press("Back")
  expect(app.value("id:action-body")).toBe("For #143")
  await app.press("id:item-studio/tools#142")
  await app.press("Reply")
  expect(app.value("id:action-body")).toBe("")
  await app.press("id:item-studio/desktop#143")
  await app.press("Reply")
  expect(app.value("id:action-body")).toBe("For #143")
})

test("new issue and PR text is separate and returning requires a fresh confirmation", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("New issue")
  await app.type("id:create-title", "Draft issue")
  await app.press("Create issue")
  await app.waitFor("Confirm create issue")
  await app.press("Settings")
  await app.press("New PR")
  expect(app.value("id:create-title")).toBe("")
  await app.type("id:create-title", "Draft PR")
  await app.press("New issue")
  expect(app.value("id:create-title")).toBe("Draft issue")
  expect(app.count("Confirm create issue")).toBe(0)
  await app.press("New PR")
  expect(app.value("id:create-title")).toBe("Draft PR")
})

for (const [start, confirm] of [
  ["Done all", "Mark 6 items done locally"],
  ["Read all ↗", "Mark 6 threads read on GitHub"],
]) {
  test(start + " cannot carry over to another repository search", async () => {
    const app = await open("./Demo.tsx", desktop)
    await app.press(start)
    await app.waitFor(confirm)
    await app.press("Repositories")
    await app.press("Private only")
    await app.press("Open PRs")
    await app.waitFor("3 items")
    expect(app.count(confirm)).toBe(0)
    await app.press("Inbox")
    await app.waitFor("6 items")
  })
}

test("active filters, selected tabs and unavailable actions expose their state", async () => {
  const app = await open("./Demo.tsx", desktop)
  expect(app.accessibility("label:Comment")?.disabled).toBe(true)
  expect(app.accessibility("Summary")).toMatchObject({ role: "tab", selected: true })
  await app.type("id:comment", "Ready")
  expect(app.accessibility("label:Comment")?.disabled).toBe(false)
  await app.press("Repositories")
  expect(app.accessibility("Private only")?.pressed).toBe("false")
  await app.press("Private only")
  expect(app.accessibility("Private only")?.pressed).toBe("true")
})

test("group validation stays with the name until corrected", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("Settings")
  for (let i = 0; i < 2; i++) {
    await app.press("New group")
    await app.type("id:group-name", "Feedback")
    if (!i) await app.press("Create group")
  }
  const error = "Choose a unique group name."
  await app.waitFor(error)
  expect(app.accessibility("id:group-name")?.description).toBe(error)
  await app.type("id:group-name", " 2")
  expect(app.count(error)).toBe(0)
})

test("removing offline snapshots shows the affected count and requires confirmation", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("Settings")
  await app.press("Prefetch PR diffs")
  await app.press("Remove offline snapshots")
  await app.waitFor("Remove 6 snapshots")
  await app.press("Cancel")
  await app.press("Remove offline snapshots")
  await app.press("id:confirm-remove-snapshots")
  await app.waitFor("Prefetch PR diffs")
})

test("sidebar selection and counts follow the open folder or panel", async () => {
  const app = await open("./Demo.tsx", { width: 1260, height: 800 })
  expect(app.layout("label:All activity folder")?.clipped).toBe(false)
  expect(app.accessibility("label:Inbox folder")).toMatchObject({ selected: true, value: "6 items" })
  await app.press("label:My issues folder")
  expect(app.accessibility("label:My issues folder")).toMatchObject({ selected: true, value: "1 item" })
  await app.press("Outbox")
  expect(app.accessibility("label:Outbox")?.selected).toBe(true)
  expect(app.accessibility("label:My issues folder")?.selected).toBe(false)
  await app.press("Back")
  expect(app.accessibility("label:My issues folder")?.selected).toBe(true)
  await app.press("label:Open a PR or issue")
  await app.waitFor("id:launcher")
})

test("custom inbox groups stay visible after selection changes the label weight", async () => {
  const app = await open("./Demo.tsx", { platform: "macos", width: 1260, height: 800 })
  const name = "Infrastruktur und Bereitstellungsanfragen"
  await app.press("Settings")
  await app.press("New group")
  await app.type("id:group-name", name)
  await app.press("Create group")
  await choose(app, "Destination for all other items", name)
  await app.scroll("id:folders", 500)
  const group = "label:" + name + " group"
  await app.press(group)
  expect(app.accessibility(group)?.selected).toBe(true)
  expect(app.layout(group)?.clipped).toBe(false)
  await app.waitFor("6 items")
})

test("a narrow window keeps folders, results and the reader reachable", async () => {
  const app = await open("./Demo.tsx", { width: 320, height: 680 })
  await app.press("Folders")
  await app.press("Comments")
  await app.press("id:item-studio/desktop#143")
  await app.press("Code")
  await app.press("Open diff")
  if (app.count("Basic view")) await app.press("Basic view")
  await app.press("text:+  persistDraft()")
  await app.type("id:inline", "Readable on a small screen")
  await app.press("Add to review")
  await app.press("Review 1")
  await app.waitFor("Readable on a small screen")
})

test("double text size allows folder names to grow without overlap", async () => {
  const app = await open("./Demo.tsx", { ...desktop, fontScale: 2 })
  await app.press("Folders")
  const review = app.layout("text:Review requests")!
  const mine = app.layout("text:My pull requests")!
  expect(review.y + review.height <= mine.y).toBe(true)
  await app.press("My pull requests")
  await app.waitFor("1 item")
})

test("switching panes at 200 percent zoom preserves the editor and returns to the review", async () => {
  const app = await open("./Demo.tsx", { ...desktop, uiScale: 2 })
  await app.press("Code")
  await app.press("Open diff")
  if (app.count("Basic view")) await app.press("Basic view")
  await app.press("text:+  persistDraft()")
  await app.type("id:inline", "Review at double scale")
  await app.press("List")
  await app.press("Reader")
  expect(app.value("id:inline")).toBe("Review at double scale")
  await app.press("Add to review")
  await app.press("Review 1")
  await app.waitFor("Review at double scale")
  await app.press("Submit review")
  await app.press("Post review")
  await app.waitFor("Pending comments · 0")
})

const zoomed = { width: 320, height: 680, uiScale: 2 }

test("settings section navigation keeps the current rule draft at minimum size and 200% zoom", async () => {
  const app = await open("./Demo.tsx", { ...zoomed, platform: "macos" })
  await app.press("Folders")
  await app.press("Settings")
  const jump = async (section: string) => {
    expect(app.layout("Jump to section")?.clipped).toBe(false)
    await app.press("Jump to section")
    await app.chooseMenuItem(section)
    await app.waitUntil(() => app.layout("text:" + section)?.clipped === false)
  }
  await jump("Inbox groups")
  await app.press("Add rule")
  await choose(app, "Add condition", "New comments")
  await app.press("Edit filter")
  await app.waitFor("id:rule")
  await jump("Shortcuts")
  await jump("Theme")
  expect(app.layout("Classic")?.clipped).toBe(false)
  await app.press("Classic")
  expect(app.accessibility("Classic")?.pressed).toBe("true")
  await jump("Appearance")
  expect(app.layout("System")?.clipped).toBe(false)
  expect(app.layout("Back")?.clipped).toBe(false)
  await app.waitFor("Remove New comments")
  expect(app.value("id:rule")).toBe("new:comment")
})

test("settings adapt to the reader width and keep preference state when resized", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("Settings")
  await app.press("Include bot comments")
  await app.press("Include my issues")
  await app.setViewport(320, 680)
  expect(app.accessibility("Include bot comments")?.pressed).toBe("false")
  expect(app.accessibility("Include my issues")?.pressed).toBe("true")
  const system = app.layout("System")!
  const dark = app.layout("Dark")!
  expect(system.y).toBe(dark.y)
  expect(dark.x + dark.width <= 320).toBe(true)
  await app.press("New group")
  await app.press("Add rule")
  await app.press("Edit filter")
  const name = app.layout("id:group-name")!
  const filter = app.layout("id:rule")!
  expect(name.y + name.height <= filter.y).toBe(true)
  expect(filter.x + filter.width <= 320).toBe(true)
})

test("repository results remain reachable below wrapped filters at minimum size and 200% zoom", async () => {
  const app = await open("./Demo.tsx", zoomed)
  await app.press("Folders")
  await app.press("Repositories")
  const filter = app.layout("label:Filter loaded repositories")!
  expect(filter.x + filter.width <= zoomed.width).toBe(true)
  await app.scroll("id:repositories", 320)
  expect(app.layout("text:studio/desktop")?.clipped).toBe(false)
})

test("full file retains a source viewport below wrapped controls at 200% zoom", async () => {
  const app = await open("./Demo.tsx", { ...desktop, uiScale: 2 })
  await app.press("Code")
  await app.press("Open diff")
  await app.press("Full file")
  await app.setViewport(zoomed.width, zoomed.height)
  await app.scroll("id:reader", 1200)
  expect(app.layout("text:function save() {")?.clipped).toBe(false)
})

test("long inbox group names share the row with a complete group action", async () => {
  const app = await open("./Demo.tsx", { ...desktop, platform: "macos" })
  await app.press("Settings")
  await app.press("New group")
  await app.type("id:group-name", "Infrastructure and deployment requests")
  await app.press("Create group")
  await choose(app, "Destination for all other items", "Infrastructure and deployment requests")
  await app.waitFor("▾ Infrastructure and deployment requests")
  const group = app.layout("▾ Infrastructure and deployment requests")!
  const action = app.layout("Done group")!
  expect(group.clipped).toBe(false)
  expect(action.clipped).toBe(false)
  expect(group.x + group.width <= action.x || group.y + group.height <= action.y).toBe(true)
  await app.press("Done group")
  await app.waitFor("Mark 6 items done locally")
})

test("item count and GitHub batch option fit at minimum size and 200% zoom", async () => {
  const app = await open("./Demo.tsx", zoomed)
  await app.press("List")
  const count = app.layout("text:6 items")!
  expect(count.width > count.height).toBe(true)
  await app.scroll("id:list-controls", 320)
  await app.press("Done all")
  await app.scroll("id:list-controls", 320)
  expect(app.layout("Also mark done on GitHub…")?.clipped).toBe(false)
  await app.press("Also mark done on GitHub…")
  await app.waitFor("Mark 6 threads done on GitHub")
})

test("draft status and comment action stay visible as the composer wraps", async () => {
  const app = await open("./Demo.tsx", zoomed)
  await app.type("id:comment", "Draft")
  const status = app.layout("text:Draft · local only")!
  expect(status.clipped).toBe(false)
  expect(status.width > status.height).toBe(true)
  expect(app.layout("label:Comment")?.clipped).toBe(false)
})

test("unmarking a filtered file selects another match and keeps the empty state reachable", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("id:item-studio/tools#142")
  await app.press("Code")
  await app.press("Open diff")
  if (app.count("Basic view")) await app.press("Basic view")
  await app.press("Mark reviewed")
  await app.press("text:src/timing.ts")
  await app.press("Mark reviewed")
  await app.press("Reviewed")
  await app.press("Unmark file")
  await app.waitFor("text:+  persistDraft()")
  await app.press("Unmark file")
  await app.waitFor("No reviewed files.")
  await app.press("Reviewed")
  await app.waitFor("Mark reviewed")
})

for (const filter of ["Reviewed", "Unreviewed"]) {
  test(filter + " keeps inline drafts when the last matching section disappears", async () => {
    const app = await open("./Demo.tsx", desktop)
    await app.press("Code")
    await app.press("Open diff")
    if (app.count("Basic view")) await app.press("Basic view")
    if (filter === "Reviewed") await app.press("Mark reviewed")
    await app.press(filter)
    await app.press("text:+  persistDraft()")
    await app.type("id:inline", "Keep this draft")
    await app.press(filter === "Reviewed" ? "Unmark section" : "Review section")
    await app.waitFor(filter === "Reviewed" ? "No reviewed files." : "No unreviewed files.")
    await app.press(filter)
    await app.press("text:+  persistDraft()")
    expect(app.value("id:inline")).toBe("Keep this draft")
  })
}

test("filtering out an edited section returns to the remaining patch", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("id:item-studio/tools#142")
  await app.press("Code")
  await app.press("Open diff")
  if (app.count("Basic view")) await app.press("Basic view")
  await app.press("text:src/timing.ts")
  await app.press("Unreviewed")
  await app.press("text:+start()")
  await app.press("Review section >> nth=0")
  await app.waitFor("text:+stop()")
  expect(app.count("id:inline")).toBe(0)
  await app.press("Unreviewed")
  await app.waitFor("text:+start()")
})

test("the bookmark stays visible alongside pending feedback", async () => {
  const app = await open("./Demo.tsx", desktop)
  const bookmark = "id:item-studio/desktop#143 >> label:Saved conversation"
  expect(app.count(bookmark)).toBe(0)
  await app.press("More actions")
  await app.press("Save")
  await app.waitFor(bookmark)
  await app.waitFor("text:sam · Could we keep the draft when the user switches branches?")
  await app.press("label:Unsave")
  expect(app.count(bookmark)).toBe(0)
})

test("only successful checks use the success color", () => {
  expect(checkTone("SUCCESS")).toBe("success")
  for (const state of ["FAILURE", "ERROR", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE"])
    expect(checkTone(state)).toBe("failure")
  for (const state of ["PENDING", "EXPECTED", "IN_PROGRESS", "WAITING", "REQUESTED", "QUEUED"])
    expect(checkTone(state)).toBe("pending")
  for (const state of ["NEUTRAL", "CANCELLED", "SKIPPED", "STALE", "No checks", "Unknown", ""])
    expect(checkTone(state)).toBe("neutral")
})

test("the active task owns the primary fill until confirmation", async () => {
  const app = await open("./Demo.tsx", { ...desktop, colorScheme: "light" })
  const filled = (label: string) =>
    app.viewStyle("label:" + label)?.backgroundColor === themes[defaultTheme].light.accentFill + "ff"
  expect(filled("New PR")).toBe(false)
  expect(filled("Done")).toBe(true)
  await app.type("id:comment", "Ready")
  expect(filled("Done")).toBe(false)
  expect(filled("Comment")).toBe(true)
  await app.press("Review")
  await app.type("id:summary", "Looks good")
  expect(filled("Submit review")).toBe(true)
  expect(filled("Approve")).toBe(false)
  await app.press("Submit review")
  expect(filled("Submit review")).toBe(false)
  expect(filled("Post review")).toBe(true)
})
