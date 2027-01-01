import { test } from "node:test"
import assert from "node:assert/strict"
import { webkit } from "playwright"
import { readFile } from "node:fs/promises"

const fixture = {
  files: [
    { path: "src/drafts.ts", additions: 2, deletions: 1, status: "modified", reviewed: false },
    { path: "src/store.ts", additions: 6, deletions: 0, status: "added", reviewed: true },
    { path: "README.md", additions: 0, deletions: 6, status: "removed", reviewed: false },
  ],
  path: "src/drafts.ts",
  readOnly: false,
  patch:
    "@@ -7,3 +7,3 @@\n function save() {\n-  clearDraft()\n+  persistDraft()\n }\n@@ -20,1 +20,2 @@\n test\n+abc",
  sections: [
    { visible: true, reviewed: false },
    { visible: true, reviewed: true },
  ],
}

test("offline WebKit review", async (t) => {
  const browser = await webkit.launch()
  t.after(() => browser.close())
  const p = await browser.newPage({ viewport: { width: 820, height: 420 } })
  p.setDefaultTimeout(4000)
  const errors = []
  p.on("pageerror", (e) => errors.push(e.message))
  p.on("request", (request) => {
    if (!request.url().startsWith("blob:")) errors.push(request.url())
  })
  await p.evaluate(() => {
    window.events = []
    window.nsh = { postMessage: (data) => window.events.push(JSON.parse(data)) }
  })
  await p.setContent(await readFile("../desktop/review.html", "utf8"))
  await p.waitForFunction(() => window.events[0]?.type === "ready")
  let revision = 0
  async function render(page) {
    await p.evaluate((message) => window.postMessage(JSON.stringify(message), "*"), {
      page,
      revision: ++revision,
    })
    await p.waitForFunction(
      (n) => window.events.some((e) => e.revision === n && ["rendered", "failed"].includes(e.type)),
      revision,
    )
    assert.equal((await last()).type, "rendered")
  }
  const last = () => p.evaluate(() => window.events.at(-1))
  await render(fixture)
  await p.getByRole("treeitem", { name: /drafts\.ts, 2 additions, 1 deletion,/ }).waitFor()
  await p.locator('[data-line="8"]').first().click()
  assert.deepEqual(await last(), { type: "line", revision, side: "LEFT", start: 8, end: 8 })
  await p.locator('[data-line="8"]').last().click()
  assert.deepEqual(await last(), { type: "line", revision, side: "RIGHT", start: 8, end: 8 })
  await render({ ...fixture, selection: { section: 0, side: "RIGHT", start: 8, end: 8 } })
  await p.locator('[data-line="8"][data-selected-line]').waitFor()
  await p.click("#split")
  await p.locator('[data-diff-type="split"] [data-line="8"]').last().waitFor()
  const old = await p.locator('[data-line="8"]').first().boundingBox()
  const added = await p.locator('[data-line="8"]').last().boundingBox()
  assert.ok(added.x > old.x && old.y === added.y)
  const gutter = (n) => p.locator('[data-column-number="' + n + '"]').last()
  await gutter(9).dragTo(gutter(7))
  assert.deepEqual(await last(), { type: "line", revision, side: "RIGHT", start: 7, end: 9 })
  await p.getByText("Review section", { exact: true }).click()
  assert.deepEqual(await last(), { type: "section", revision, section: 0 })
  const reviewed = {
    ...fixture,
    files: fixture.files.map((f) => ({ ...f, reviewed: true })),
    sections: fixture.sections.map((s) => ({ ...s, reviewed: true })),
  }
  await render(reviewed)
  await p.getByText("Unmark section", { exact: true }).nth(1).waitFor()
  assert.equal(await p.locator("file-tree-container").count(), 1)
  await render({ ...fixture, sections: fixture.sections.map((s) => ({ ...s, visible: false })) })
  await p.getByText(/No sections match/).waitFor()
  await p.getByRole("button", { name: "Clear filters" }).click()
  assert.deepEqual(await last(), { type: "clearFilters", revision })
  await render({ ...fixture, sections: [{ visible: false, reviewed: true }, fixture.sections[1]] })
  await p.getByText("Unmark section", { exact: true }).click()
  assert.deepEqual(await last(), { type: "section", revision, section: 1 })
  assert.equal(await p.locator('[data-line="8"]').count(), 0)
  await p.click("#find")
  await p.locator("input").first().fill("abc")
  await p.keyboard.press("Escape")
  await p.getByText("store.ts", { exact: true }).click()
  assert.deepEqual(await last(), { type: "file", revision, path: "src/store.ts" })
  await render({
    ...fixture,
    path: "src/store.ts",
    patch: "@@ -0,0 +1 @@\n+<img src=https://example.org/test>",
    sections: [{ visible: true, reviewed: false }],
    readOnly: true,
  })
  await p.locator('[data-line="1"]').click()
  assert.equal((await last()).type, "rendered")
  assert.equal(await p.locator(".section button").count(), 0)
  assert.equal(await p.locator("img").count(), 0)
  await render({
    ...fixture,
    path: "src/store.ts",
    patch: "@@ -0,0 +1 @@\n+ok",
    sections: [{ visible: true, reviewed: false }],
  })
  await p.locator('[data-line="1"]').click()
  assert.deepEqual(await last(), { type: "line", revision, side: "RIGHT", start: 1, end: 1 })
  await p.setViewportSize({ width: 320, height: 380 })
  await p.locator("#tree").waitFor({ state: "hidden" })
  await p.click("#toggle")
  await p.getByText("README.md", { exact: true }).click()
  assert.deepEqual(await last(), { type: "file", revision, path: "README.md" })
  await render({ ...fixture, path: "README.md", patch: undefined, sections: [] })
  await p.getByText(/Patch unavailable/).waitFor()
  assert.equal(await p.locator("[data-line]").count(), 0)
  const many = Array.from({ length: 2000 }, (_, i) => "+line " + i).join("\n")
  await render({
    ...fixture,
    patch: "@@ -0,0 +1,2000 @@\n" + many,
    sections: [{ visible: true, reviewed: false }],
  })
  await p.locator('[data-line="1"]').waitFor()
  assert.ok((await p.locator("[data-line]").count()) < 2000)
  await p.locator("#diff").evaluate((node) => (node.scrollTop = node.scrollHeight))
  await p.locator('[data-line="2000"]').waitFor()
  assert.deepEqual(errors, [])
})
