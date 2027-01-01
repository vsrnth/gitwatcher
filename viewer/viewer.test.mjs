import { test } from "node:test"
import assert from "node:assert/strict"
import { webkit } from "playwright"
import { readFile } from "node:fs/promises"
import { blumeSyntax, defaultTheme, themes, themeNames } from "../desktop/colors.ts"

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

async function openViewer(t, { hasTouch = false, colorScheme = "light" } = {}) {
  const browser = await webkit.launch()
  t.after(() => browser.close())
  const p = await browser.newPage({ hasTouch, colorScheme, viewport: { width: 820, height: 420 } })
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
      page: { scheme: colorScheme, theme: defaultTheme, ...page },
      revision: ++revision,
    })
    await p.waitForFunction(
      (n) => window.events.some((e) => e.revision === n && ["rendered", "failed"].includes(e.type)),
      revision,
    )
    assert.equal((await last()).type, "rendered")
  }
  const last = () => p.evaluate(() => window.events.at(-1))
  t.after(() => assert.deepEqual(errors, []))
  return {
    p, render, last,
    get revision() {
      return revision
    },
  }
}

test("offline WebKit review", async (t) => {
  const viewer = await openViewer(t)
  const { p, render, last } = viewer
  await render(fixture)
  await p.getByRole("treeitem", { name: /drafts\.ts, 2 additions, 1 deletion,/ }).waitFor()
  await p.locator('[data-line="8"]').first().click()
  assert.deepEqual(await last(), { type: "line", revision: viewer.revision, side: "LEFT", start: 8, end: 8 })
  await p.locator('[data-line="8"]').last().click()
  assert.deepEqual(await last(), { type: "line", revision: viewer.revision, side: "RIGHT", start: 8, end: 8 })
  await render({ ...fixture, selection: { section: 0, side: "RIGHT", start: 8, end: 8 } })
  await p.locator('[data-line="8"][data-selected-line]').waitFor()
  await p.click("#split")
  await p.locator('[data-diff-type="split"] [data-line="8"]').last().waitFor()
  const old = await p.locator('[data-line="8"]').first().boundingBox()
  const added = await p.locator('[data-line="8"]').last().boundingBox()
  assert.ok(added.x > old.x && old.y === added.y)
  const gutter = (n) => p.locator('[data-column-number="' + n + '"]').last()
  await gutter(9).dragTo(gutter(7))
  assert.deepEqual(await last(), { type: "line", revision: viewer.revision, side: "RIGHT", start: 7, end: 9 })
  await p.getByText("Review section", { exact: true }).click()
  assert.deepEqual(await last(), { type: "section", revision: viewer.revision, section: 0 })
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
  assert.deepEqual(await last(), { type: "clearFilters", revision: viewer.revision })
  await render({
    ...fixture,
    sections: [{ visible: false, reviewed: true }, fixture.sections[1]],
  })
  await p.getByText("Unmark section", { exact: true }).click()
  assert.deepEqual(await last(), { type: "section", revision: viewer.revision, section: 1 })
  assert.equal(await p.locator('[data-line="8"]').count(), 0)
  await p.click("#find")
  await p.locator("input").first().fill("abc")
  await p.keyboard.press("Escape")
  await p.getByText("store.ts", { exact: true }).click()
  assert.deepEqual(await last(), { type: "file", revision: viewer.revision, path: "src/store.ts" })
  await render({
    ...fixture,
    path: "src/store.ts",
    patch: "@@ -0,0 +1 @@\n+<img src=https://example.org/test>",
    sections: [{ visible: true, reviewed: false }],
    readOnly: true,
  })
  await p.locator('[data-line="1"]').click()
  assert.equal((await last()).type, "rendered")
  assert.equal(await p.locator('.section button:not([aria-haspopup])').count(), 0)
  assert.equal(await p.locator("img").count(), 0)
  await render({
    ...fixture,
    path: "src/store.ts",
    patch: "@@ -0,0 +1 @@\n+ok",
    sections: [{ visible: true, reviewed: false }],
  })
  await p.locator('[data-line="1"]').click()
  assert.deepEqual(await last(), { type: "line", revision: viewer.revision, side: "RIGHT", start: 1, end: 1 })
  await p.setViewportSize({ width: 320, height: 380 })
  await p.locator("#tree").waitFor({ state: "hidden" })
  await p.click("#toggle")
  await p.getByText("README.md", { exact: true }).click()
  assert.deepEqual(await last(), { type: "file", revision: viewer.revision, path: "README.md" })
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
})

test("expanded toolbar labels wrap above the file drawer", async (t) => {
  const { p, render } = await openViewer(t)
  await render(fixture)
  await p.setViewportSize({ width: 320, height: 380 })
  await p.locator("#tree").waitFor({ state: "hidden" })
  for (const labels of [
    ["Dateien", "Suchen", "Vereinheitlicht", "Nebeneinander"],
    ["[Fïlës~~~~]", "[Fïnd~~~]", "[Ünïfïëd~~~~~]", "[Splït~~~~]"],
  ]) {
    await p.locator("#toggle, #find, #unified, #split").evaluateAll((buttons, labels) => {
      buttons.forEach((button, i) => (button.textContent = labels[i]))
    }, labels)
    const path = await p.locator("#path span").boundingBox()
    assert.ok(path.width > 90)
    for (const button of await p.locator("#toolbar button").all()) {
      const box = await button.boundingBox()
      assert.ok(box.x >= 0 && box.x + box.width <= 320)
    }
    await p.click("#toggle")
    await p.locator("#tree").waitFor()
    const header = await p.locator("#toolbar").boundingBox()
    assert.equal((await p.locator("nav").boundingBox()).y, header.y + header.height)
    await p.keyboard.press("Escape")
  }
})

test("keyboard users can read complete renames and hunk headers", async (t) => {
  const { p, render, last } = await openViewer(t)
  await p.setViewportSize({ width: 320, height: 380 })
  const previous = "src/config/production/defaults/index.ts"
  const path = "src/config/development/defaults/index.ts"
  const spec = "@@ -7,3 +7,3 @@ function authorizeDevelopmentAccessForUser()"
  await render({
    ...fixture,
    files: [{ ...fixture.files[0], status: "renamed", path }],
    previous,
    path,
    patch: fixture.patch.replace("@@ -7,3 +7,3 @@", spec),
  })
  for (const [trigger, text] of [
    [p.locator("#path"), previous + " → " + path],
    [p.locator('.section [aria-haspopup="dialog"]').first(), spec],
  ]) {
    await trigger.press("Enter")
    await p.locator("dialog").waitFor()
    assert.equal(await p.textContent("#detail-text"), text)
    assert.ok(await p.locator("dialog").evaluate((node) => node.scrollWidth === node.clientWidth))
    if (text === spec) await p.getByRole("button", { name: "Close", exact: true }).press("Enter")
    else await p.keyboard.press("Escape")
    await p.locator("dialog").waitFor({ state: "hidden" })
    assert.ok(await trigger.evaluate((button) => button.matches(":focus")))
    assert.equal((await last()).type, "rendered")
  }
})

test("the divider follows arrow keys and dragging in both directions", async (t) => {
  const { p, render } = await openViewer(t)
  await render(fixture)
  const divider = p.locator("#divider")
  const width = async () => (await p.locator("nav").boundingBox()).width
  for (const dir of ["ltr", "rtl"]) {
    await p.evaluate((dir) => (document.documentElement.dir = dir), dir)
    const start = await width()
    const sign = dir === "rtl" ? -1 : 1
    await divider.press("ArrowLeft")
    assert.equal(await width(), start - sign * 16)
    await divider.press("ArrowRight")
    assert.equal(await width(), start)
    const { x, y } = await divider.boundingBox()
    await p.mouse.move(x, y + 50)
    await p.mouse.down()
    await p.mouse.move(x + 24, y + 50, { steps: 4 })
    await p.mouse.up()
    assert.equal(await width(), start + sign * 24)
  }
})

test("touch controls release their highlights and narrow overlays are exclusive", async (t) => {
  const { p, render, last } = await openViewer(t, { hasTouch: true })
  await render(fixture)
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
})

test("a narrow tree keeps reviewed markers and hides counts as a pair", async (t) => {
  const { p, render } = await openViewer(t)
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
})

// Resolve WebKit's lab() and translucent backgrounds in sRGB, including the
// changed-word highlight inside a line and the row inside the tree shadow root.
async function checkContrast(locator) {
  const failures = await locator.evaluateAll((nodes) => {
    const ctx = document.createElement("canvas").getContext("2d")
    function paint(color) {
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
    }
    function luminance() {
      const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data, (channel) => {
        const c = channel / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const failures = []
    let count = 0
    for (const node of nodes) {
      if (!node.textContent.trim() || node.childElementCount || !node.getClientRects().length) continue
      const layers = []
      for (let n = node; n; n = n.parentElement || n.getRootNode().host)
        layers.push(getComputedStyle(n).backgroundColor)
      paint("white")
      layers.reverse().forEach(paint)
      const bg = luminance()
      paint(getComputedStyle(node).color)
      const fg = luminance()
      const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)
      if (ratio < 4.5) failures.push([node.textContent, ratio])
      count++
    }
    if (!count) throw Error("No visible text to check")
    return failures
  })
  assert.deepEqual(failures, [])
}

test("native appearance overrides WebKit without resetting the open review", async (t) => {
  const { p, render } = await openViewer(t, { colorScheme: "light" })
  const page = { ...fixture, selection: { section: 0, side: "RIGHT", start: 8, end: 8 } }
  await render(page)
  await p.click("#split")
  await p.click("#find")
  const search = p.locator("input").first()
  await search.fill("save")
  const token = p.locator('[data-diff-type="split"] [data-line="7"] span[style]').first()
  const color = (node) => node.evaluate((el) => getComputedStyle(el).color)
  const lightToken = await color(token)
  const count = p.locator("#tree").getByText("+2", { exact: true })
  const lightCount = await color(count)
  await render({ ...page, scheme: "dark" })
  await p.locator('[data-line="8"][data-selected-line]').first().waitFor()
  assert.equal(await search.inputValue(), "save")
  assert.notEqual(await color(token), lightToken)
  assert.notEqual(await color(count), lightCount)
  await checkContrast(p.locator("[data-line] span, [data-column-number] span"))
  await render({ ...page, scheme: "light" })
  assert.equal(await color(token), lightToken)
  assert.equal(await color(count), lightCount)
})

test("switching to Blume recolors open code and keeps the split layout", async (t) => {
  const { p, render } = await openViewer(t)
  await render({ ...fixture, theme: "Classic" })
  await p.click("#split")
  const keyword = p.locator('[data-diff-type="split"] [data-line="7"] span[style]').first()
  const color = () => keyword.evaluate((node) => getComputedStyle(node).color)
  const original = await color()
  for (const scheme of ["light", "dark"]) {
    await render({ ...fixture, scheme, theme: "Blume" })
    const hex = blumeSyntax[scheme].keyword
    const rgb = hex.slice(1).match(/../g).map((component) => parseInt(component, 16))
    await keyword.evaluate((node, expected) => {
      if (getComputedStyle(node).color !== expected) throw Error("Unexpected keyword color")
    }, "rgb(" + rgb.join(", ") + ")")
  }
  await render({ ...fixture, theme: "Classic" })
  assert.equal(await color(), original)
})

for (const scheme of ["light", "dark"]) {
  test("review contrast with " + scheme + " system colors", async (t) => {
    const { p, render } = await openViewer(t, { colorScheme: scheme })
    const page = {
      ...fixture,
      files: [
        ...fixture.files,
        { path: "moved.ts", additions: 0, deletions: 0, status: "renamed", reviewed: false },
      ],
      patch: "@@ -1,2 +1,2 @@\n // comment\n-const oldVal = 132; // old\n+const newVal = 184; // new",
      sections: [fixture.sections[0]],
    }
    await render(page)
    await p.getByText("moved.ts", { exact: true }).waitFor()
    assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).colorScheme), scheme)
    await p.locator("[data-line] span[style]").first().waitFor()
    const divider = p.locator("#divider")
    const grip = await divider.evaluate((el) => getComputedStyle(el, "::before").width)
    assert.ok(parseFloat(grip) > 1)
    const width = Number(await divider.getAttribute("aria-valuenow"))
    await divider.press("ArrowRight")
    assert.ok(Number(await divider.getAttribute("aria-valuenow")) > width)
    const code = p.locator("[data-line] span, [data-column-number] span")
    for (const theme of themeNames) {
      await render({ ...page, theme })
      const accent = await p.evaluate(() => document.documentElement.style.getPropertyValue("--accent"))
      assert.equal(accent, themes[theme][scheme].accent)
      await checkContrast(p.locator("#tree [data-item-git-status] span"))
      await checkContrast(p.locator("#toolbar button, .section button"))
      await checkContrast(code)
      await p.locator('[data-line="2"]').first().hover()
      await checkContrast(code)
      await render({ ...page, theme, selection: { section: 0, side: "LEFT", start: 1, end: 2 } })
      await p.locator('[data-line="2"][data-selected-line]').first().waitFor()
      await checkContrast(code)
      for (const layout of ["unified", "split"]) {
        await p.click("#" + layout)
        const active = p.locator('#layout [aria-pressed="true"]')
        assert.equal(await active.getAttribute("id"), layout)
        assert.equal(await active.evaluate((el) => getComputedStyle(el).textDecorationLine), "underline")
        const type = layout === "unified" ? "single" : "split"
        await p.locator('[data-diff-type="' + type + '"] [data-line] span[style]').first().waitFor()
        await checkContrast(code)
      }
    }
  })
}
