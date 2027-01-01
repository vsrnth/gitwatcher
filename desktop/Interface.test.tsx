import { expect, open, test } from "nsh/test"
import { ensure, type Detail } from "./model"
import { createStore } from "./store"
import { checkTone } from "./ui"
import { accentFill } from "./colors"

const desktop = { width: 1320, height: 840 }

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
  await app.press("Changes 1")
  if (app.count("Basic view")) await app.press("Basic view")
  await app.press("text:+  persistDraft()")
  await app.type("id:inline", "Do not publish")
  await app.press("Add to review")
  await app.press("Review 1")
  await app.press("Submit review")
  await app.waitFor("id:confirm")
  await app.press("Remove")
  await app.waitFor("Pending comments · 0")
  expect(app.count("id:confirm")).toBe(0)
})

test("plain comments and suggested edits survive switching modes and views", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("Changes 1")
  if (app.count("Basic view")) await app.press("Basic view")
  await app.press("text:+  persistDraft()")
  await app.type("id:inline", "Keep the fallback")
  await app.press("Suggest edit")
  await app.type("id:inline", " // suggested")
  const suggestion = app.value("id:inline")
  expect(suggestion).toContain("// suggested")
  await app.press("Plain comment")
  expect(app.value("id:inline")).toBe("Keep the fallback")
  await app.press("Discussion")
  await app.press("Changes 1")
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
  await app.press("Issue +")
  await app.type("id:create-title", "Draft issue")
  await app.press("Create issue")
  await app.waitFor("Confirm create issue")
  await app.press("Settings")
  await app.press("New PR")
  expect(app.value("id:create-title")).toBe("")
  await app.type("id:create-title", "Draft PR")
  await app.press("Issue +")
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
  expect(app.accessibility("Discussion")).toMatchObject({ role: "tab", selected: true })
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
    await app.press("New comments")
    await app.press("Add rule")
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

test("a narrow window keeps folders, results and the reader reachable", async () => {
  const app = await open("./Demo.tsx", { width: 320, height: 680 })
  await app.press("Folders")
  await app.press("Comments")
  await app.press("id:item-studio/desktop#143")
  await app.press("Changes 1")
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
  await app.press("Changes 1")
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
  await app.press("Confirm submit review")
  await app.waitFor("Pending comments · 0")
})

const zoomed = { width: 320, height: 680, uiScale: 2 }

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
  await app.press("Changes 1")
  await app.press("Full file")
  await app.setViewport(zoomed.width, zoomed.height)
  await app.scroll("id:reader", 1200)
  expect(app.layout("text:function save() {")?.clipped).toBe(false)
})

test("long inbox group names share the row with a complete group action", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("Settings")
  await app.type("id:group-name", "Infrastructure and deployment requests")
  await app.type("id:rule", "*")
  await app.press("Add rule")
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
  await app.press("Changes 2")
  if (app.count("Basic view")) await app.press("Basic view")
  await app.press("Mark reviewed")
  await app.press("text:src/timing.ts")
  await app.press("Mark reviewed")
  await app.press("Reviewed")
  await app.press("Unmark file")
  await app.waitFor("text:+  persistDraft()")
  await app.press("Unmark file")
  await app.waitFor("No matching files")
  await app.press("Reviewed")
  await app.waitFor("Mark reviewed")
})

for (const filter of ["Reviewed", "Unreviewed"]) {
  test(filter + " keeps inline drafts when the last matching section disappears", async () => {
    const app = await open("./Demo.tsx", desktop)
    await app.press("Changes 1")
    if (app.count("Basic view")) await app.press("Basic view")
    if (filter === "Reviewed") await app.press("Mark reviewed")
    await app.press(filter)
    await app.press("text:+  persistDraft()")
    await app.type("id:inline", "Keep this draft")
    await app.press(filter === "Reviewed" ? "Unmark section" : "Review section")
    await app.waitFor("No matching files")
    await app.press(filter)
    await app.press("text:+  persistDraft()")
    expect(app.value("id:inline")).toBe("Keep this draft")
  })
}

test("filtering out an edited section returns to the remaining patch", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("id:item-studio/tools#142")
  await app.press("Changes 2")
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
  await app.press("Save")
  await app.waitFor(bookmark)
  await app.waitFor("text:sam · Could we keep the draft when the user switches branches?")
  await app.press("label:Saved")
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
  const app = await open("./Demo.tsx", desktop)
  const filled = (label: string) => app.viewStyle("label:" + label)?.backgroundColor === accentFill + "ff"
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
  expect(filled("Confirm submit review")).toBe(true)
})
