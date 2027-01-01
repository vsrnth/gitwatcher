import { test, open, expect } from "nsh/test"
import { artifacts, pullCommits } from "./github"

const desktop = { width: 1320, height: 840 }

test("PR header opens GitHub and copies checkout commands for the selected repository", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("Open #143 on GitHub")
  expect(app.openedUrls()).toEqual(["https://github.com/studio/desktop/pull/143"])
  await app.press("Check out")
  await app.press("Copy checkout command")
  expect(app.clipboard()).toBe("gh pr checkout 143")
  await app.press("id:item-studio/tools#142")
  await app.press("Check out")
  await app.press("Copy with repository")
  expect(app.clipboard()).toBe("gh pr checkout 142 --repo studio/tools")
})

test("Summary reveals checks and comments without acknowledging feedback", async () => {
  const app = await open("./Demo.tsx", desktop)
  expect(app.accessibility("Description")?.expanded).toBe(true)
  await app.press("Description")
  expect(app.accessibility("Description")?.expanded).toBe(false)
  expect(app.count("Build and test")).toBe(0)
  await app.press("All checks passed")
  await app.waitFor("Build and test")
  await app.press("Comments (2)")
  expect(app.count("Reply")).toBe(0)
  await app.press("Show comments (2)")
  await app.waitFor("Reply")
  await app.press("Newest first")
  expect(app.layout("text:lee")!.y < app.layout("text:sam >> nth=1")!.y).toBe(true)
  await app.press("Filter comments")
  await app.press("label:New")
  await app.waitFor("Next new")
})

test("Timeline interleaves commits and comments and reverses the sequence", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("Timeline")
  expect(app.accessibility("Timeline")?.selected).toBe(true)
  const commit = "Keep in-progress drafts",
    opened = "alex  Pull request opened"
  expect(app.layout(opened)!.y < app.layout(commit)!.y).toBe(true)
  await app.press("Newest first")
  expect(app.layout(opened)!.y > app.layout(commit)!.y).toBe(true)
  await app.press("017f252b")
  await app.waitFor("text:src/drafts.ts")
  await app.press("Show comments (2)")
  expect(app.accessibility("Summary")?.selected).toBe(true)
})

test("Code shares viewed state across file rows, patches and sections", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("id:item-studio/tools#142")
  await app.press("Show changed files")
  expect(app.accessibility("Code")?.selected).toBe(true)
  const file = "Viewed src/timing.ts"
  expect(app.accessibility(file)).toMatchObject({ role: "checkbox", checked: "false" })
  await app.press(file)
  await app.waitFor("2 files  ·  1 / 2 viewed")
  await app.press("Open diff for src/timing.ts · modified")
  if (app.count("Basic view")) await app.press("Basic view")
  await app.waitFor("Unmark file")
  await app.press("Unmark section >> nth=0")
  await app.press("‹ All files")
  expect(app.accessibility(file)?.checked).toBe("false")
  await app.press("All commits")
  await app.press("017f252b")
  await app.waitFor("text:src/timing.ts")
})

test("Artifacts shows an empty state and changing PRs resets to Summary", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("Artifacts")
  await app.waitFor("No workflow artifacts for this commit.")
  await app.press("id:item-studio/tools#142")
  expect(app.accessibility("Summary")?.selected).toBe(true)
  await app.press("My issues")
  await app.press("id:item-studio/desktop#61")
  expect(app.accessibility("Discussion")?.selected).toBe(true)
  expect(app.count("Artifacts")).toBe(0)
})

test("workflow artifacts are scoped to the selected head and keep expiration information", async () => {
  const result = await artifacts(
    "studio/tools",
    "abc",
    () => false,
    async (path, field) => {
      if (field === "workflow_runs") {
        expect(path).toBe("repos/studio/tools/actions/runs?head_sha=abc")
        return [
          { id: 1, head_sha: "old" },
          { id: 2, head_sha: "abc" },
        ]
      }
      expect(path).toBe("repos/studio/tools/actions/runs/2/artifacts")
      return [
        { id: 3, name: "build", size_in_bytes: 1024, expired: false },
        { id: 4, name: "logs", size_in_bytes: 99, expired: true },
      ]
    },
  )
  expect(result.length).toBe(2)
  expect(result[0]).toMatchObject({
    name: "build",
    size: 1024,
    url: "https://github.com/studio/tools/actions/runs/2/artifacts/3",
  })
  expect(result[1].expired).toBe(true)
})

test("a compact PR keeps the four tabs together and offers the full title in Details", async () => {
  const app = await open("./Demo.tsx", { width: 320, height: 680 })
  expect(app.layout("Summary")!.y).toBe(app.layout("Artifacts")!.y)
  await app.press("Details")
  expect(app.layout("Open #143 on GitHub")?.clipped).toBe(false)
  await app.press("Code")
  expect(app.accessibility("Code")?.selected).toBe(true)
  expect(app.layout("Viewed src/drafts.ts")?.clipped).toBe(false)
})

test("commit history follows cursors but never combines different heads", async () => {
  const item = { repo: "studio/tools", number: 5 }
  const get = (changed: boolean) =>
    pullCommits(item, "current", async (_, params) => {
      const next = (params as { cursor: string | null }).cursor === "next"
      const commit = {
        oid: next ? "second" : "first",
        messageHeadline: "Test",
        additions: 3,
        deletions: 1,
        author: { user: { login: "alex" } },
      }
      return {
        repository: {
          pullRequest: {
            headRefOid: changed && next ? "new" : "current",
            commits: { nodes: [{ commit }], pageInfo: { hasNextPage: !next, endCursor: "next" } },
          },
        },
      }
    })
  const commits = await get(false)
  expect(commits.map((c) => c.sha)).toEqual(["first", "second"])
  expect(commits[0]).toMatchObject({ author: "alex", additions: 3, deletions: 1 })
  let error = ""
  try {
    await get(true)
  } catch (e) {
    error = String(e)
  }
  expect(error).toContain("New commits arrived")
})

test("merged PRs show the merge event and hide review requests", async () => {
  const app = await open("./Demo.tsx", desktop)
  await app.press("id:item-studio/desktop#141")
  await app.waitFor("Merged")
  expect(app.count("Request review")).toBe(0)
  await app.press("Timeline")
  await app.waitFor("Pull request merged")
})
