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

async function openViewer(t, hasTouch = false) {
  const browser = await webkit.launch()
  t.after(() => browser.close())
  const p = await browser.newPage({ hasTouch, viewport: { width: 820, height: 420 } })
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
  async function expectAction(action) {
    assert.deepEqual(await last(), { ...action, revision })
  }
  return { p, render, last, errors, expectAction }
}

test("offline WebKit review", async (t) => {
  const { p, render, last, errors, expectAction } = await openViewer(t)
  await p.locator('[data-line="8"]').first().click()
  await expectAction({ type: "line", side: "LEFT", start: 8, end: 8 })
  await p.locator('[data-line="8"]').last().click()
  await expectAction({ type: "line", side: "RIGHT", start: 8, end: 8 })
  await render({ ...fixture, selection: { section: 0, side: "RIGHT", start: 8, end: 8 } })
  await p.locator('[data-line="8"][data-selected-line]').waitFor()
  await p.click("#split")
  await p.locator('[data-diff-type="split"] [data-line="8"]').last().waitFor()
  const old = await p.locator('[data-line="8"]').first().boundingBox()
  const added = await p.locator('[data-line="8"]').last().boundingBox()
  assert.ok(added.x > old.x && old.y === added.y)
  const gutter = (n) => p.locator('[data-column-number="' + n + '"]').last()
  await gutter(9).dragTo(gutter(7))
  await expectAction({ type: "line", side: "RIGHT", start: 7, end: 9 })
  await p.getByText("Review section", { exact: true }).click()
  await expectAction({ type: "section", section: 0 })
  const reviewed = {
    ...fixture,
    files: fixture.files.map((f) => ({ ...f, reviewed: true })),
    sections: fixture.sections.map((s) => ({ ...s, reviewed: true })),
  }
  await render(reviewed)
  await p.getByText("Unmark section", { exact: true }).nth(1).waitFor()
  assert.equal(await p.locator("file-tree-container").count(), 1)
  await render({ ...fixture, sections: [{ visible: false, reviewed: true }, fixture.sections[1]] })
  await p.getByText("Unmark section", { exact: true }).click()
  await expectAction({ type: "section", section: 1 })
  assert.equal(await p.locator('[data-line="8"]').count(), 0)
  await p.click("#find")
  await p.locator("input").first().fill("abc")
  await p.keyboard.press("Escape")
  await p.getByText("store.ts", { exact: true }).click()
  await expectAction({ type: "file", path: "src/store.ts" })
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
  await expectAction({ type: "line", side: "RIGHT", start: 1, end: 1 })
  await p.setViewportSize({ width: 320, height: 380 })
  await p.locator("#tree").waitFor({ state: "hidden" })
  await p.click("#toggle")
  await p.getByText("README.md", { exact: true }).click()
  await expectAction({ type: "file", path: "README.md" })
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

test("touch controls release their highlights and narrow overlays are exclusive", async (t) => {
  const { p, last, errors } = await openViewer(t, true)
  const background = (selector) => p.locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor)
  assert.equal(await p.evaluate(() => matchMedia("(hover: hover)").matches), false)
  const divider = await background("#divider")
  await p.tap("#divider")
  assert.equal(await background("#divider"), divider)
  await p.setViewportSize({ width: 320, height: 380 })
  const tree = p.locator("#tree")
  const search = p.locator("input").first()
  await tree.waitFor({ state: "hidden" })
  const normal = await background("#toggle")
  await p.tap("#find")
  await search.fill("abc")
  await p.tap("#toggle")
  await search.waitFor({ state: "hidden" })
  await tree.waitFor()
  assert.equal(await background("#toggle"), normal)
  await p.getByText("drafts.ts", { exact: true }).tap()
  await tree.waitFor({ state: "hidden" })
  assert.equal((await last()).type, "rendered")
  await p.tap("#toggle")
  await p.tap("#find")
  await search.waitFor()
  await tree.waitFor({ state: "hidden" })
  await p.tap("#toggle")
  await p.getByText("store.ts", { exact: true }).tap()
  await tree.waitFor({ state: "hidden" })
  assert.equal((await last()).path, "src/store.ts")
  assert.deepEqual(errors, [])
})

test("a narrow tree keeps reviewed markers and hides counts as a pair", async (t) => {
  const { p, render, errors } = await openViewer(t)
  await render({
    ...fixture,
    files: [
      { ...fixture.files[0], additions: 123, deletions: 456, reviewed: true },
      { ...fixture.files[1], additions: 123456, deletions: 789012 },
      ...Array.from({ length: 60 }, (_, n) => ({ ...fixture.files[1], path: "src/utility" + n + ".ts" })),
    ],
  })
  const scroll = p.locator("[data-file-tree-virtualized-scroll]")
  assert.equal(await scroll.evaluate((el) => el.scrollHeight > el.clientHeight), true)
  for (const viewport of [scroll, p.locator("#tree"), p.locator("#diff")]) {
    assert.equal(await viewport.evaluate((el) => getComputedStyle(el).overscrollBehaviorY), "contain")
  }
  const row = p.locator('[data-item-path="src/drafts.ts"]')
  const parts = row.locator('[data-item-section="decoration"] > span > span:visible')
  assert.deepEqual(await parts.allTextContents(), ["✓", "+123", "−456"])
  const large = p.locator(
    '[data-item-path="src/store.ts"] [data-item-section="decoration"] > span > span:visible',
  )
  assert.deepEqual(await large.allTextContents(), ["✓"])
  await p.locator("#divider").focus()
  for (let i = 0; i < 7; i++) await p.keyboard.press("ArrowLeft")
  assert.equal(await p.locator("#divider").getAttribute("aria-valuenow"), "160")
  assert.deepEqual(await parts.allTextContents(), ["✓"])
  assert.match(await row.getAttribute("aria-label"), /Reviewed, 123 additions, 456 deletions/)
  await p.setViewportSize({ width: 320, height: 380 })
  await p.click("#toggle")
  assert.deepEqual(await large.allTextContents(), ["✓", "+123456", "−789012"])
  assert.deepEqual(await parts.allTextContents(), ["✓", "+123", "−456"])
  assert.deepEqual(errors, [])
})
