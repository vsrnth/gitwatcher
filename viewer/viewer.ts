import { FileTree, type GitStatusEntry } from "@pierre/trees"
import { CodeView, processFile, registerCustomTheme, type CodeViewDiffItem, type SelectedLineRange } from "@pierre/diffs"
import { blumeSyntax, themes } from "../desktop/colors"
import type { ReviewPage } from "../desktop/reviewPage"
import { countText } from "../desktop/countText"

declare global {
  interface Window {
    nsh: { postMessage(data: string): void }
  }
}
function applyScheme({ scheme, theme }: ReviewPage) {
  const root = document.documentElement.style
  root.colorScheme = scheme
  for (const [role, value] of Object.entries(themes[theme][scheme])) {
    root.setProperty("--" + role, value)
  }
}

const el = (id: string) => document.getElementById(id)!
const narrow = matchMedia("(max-width:580px)")
const divider = el("divider")
const toolbar = el("toolbar")
new ResizeObserver(() => {
  document.body.style.setProperty("--toolbar-bottom", toolbar.getBoundingClientRect().bottom + "px")
}).observe(toolbar)
const detail = el("detail") as HTMLDialogElement
function showDetail(heading: string, text: string) {
  el("detail-heading").textContent = heading
  el("detail-text").textContent = text
  detail.showModal()
}
function collapse(closed: boolean) {
  document.body.classList.toggle("closed", closed)
  el("toggle").setAttribute("aria-expanded", String(!closed))
}
collapse(narrow.matches)
narrow.onchange = () => collapse(narrow.matches)
el("toggle").onclick = () => {
  const opening = document.body.classList.contains("closed")
  if (narrow.matches && opening) code.closeSearch()
  collapse(!opening)
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && narrow.matches && !detail.open) collapse(true)
})
function resize(width: number) {
  const max = Math.max(160, innerWidth - 300)
  const value = Math.round(Math.min(max, Math.max(160, width)))
  document.body.style.setProperty("--rail", value + "px")
  divider.setAttribute("aria-valuemin", "160")
  divider.setAttribute("aria-valuemax", String(max))
  divider.setAttribute("aria-valuenow", String(value))
}
window.onresize = () => {
  if (!narrow.matches) resize(Number(divider.getAttribute("aria-valuenow")))
}
const inlineDirection = () => (getComputedStyle(divider).direction === "rtl" ? -1 : 1)
let initialX = 0
let initialWidth = 0
divider.onpointerdown = (e) => {
  initialX = e.clientX
  initialWidth = el("tree").offsetWidth
  divider.setPointerCapture(e.pointerId)
  e.preventDefault()
}
divider.onpointermove = (e) => {
  if (!divider.hasPointerCapture(e.pointerId)) return
  resize(initialWidth + (e.clientX - initialX) * inlineDirection())
}
divider.onkeydown = (e) => {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
  resize(el("tree").offsetWidth + (e.key === "ArrowLeft" ? -16 : 16) * inlineDirection())
  e.preventDefault()
}

let state: ReviewPage | undefined
let revision = 0
function send(type: string, payload = {}) {
  window.nsh.postMessage(JSON.stringify({ type, revision, ...payload }))
}
let tree: FileTree | undefined
let updating = false
// Activating the current file doesn't fire onSelectionChange. The row is
// inside the tree's shadow root, so use the composed click path.
el("tree").addEventListener("click", (event) => {
  if (!narrow.matches) return
  const current = event.composedPath().some(
    (node) =>
      node instanceof HTMLElement && node.dataset.itemType === "file" && node.dataset.itemPath === state?.path,
  )
  if (current) collapse(true)
})
function updateTree(page: ReviewPage) {
  if (!tree || JSON.stringify(state?.files) !== JSON.stringify(page.files)) {
    const files = new Map(page.files.map((f) => [f.path, f]))
    const paths = [...files.keys()]
    const gitStatus: GitStatusEntry[] = page.files.map(({ path, status }) => ({
      path,
      status:
        status === "removed" ? "deleted" : status === "renamed" || status === "added" ? status : "modified",
    }))
    const expanded = tree?.getExpandedPaths()
    const samePaths = state?.files.every((f, i) => f.path === paths[i]) && state.files.length === paths.length
    tree?.cleanUp()
    el("tree").replaceChildren()
    tree = new FileTree({
      paths,
      gitStatus,
      initialExpansion: "open",
      stickyFolders: true,
      search: false,
      getRowAttributes: (row) => {
        const file = files.get(row.path)
        if (file && String(file.additions).length + String(file.deletions).length > 6)
          return { "data-large-counts": "true" }
      },
      // Trees owns both the scrolling viewport and the per-row trees-label
      // container. Use the space left after indentation, not the rail width.
      unsafeCSS: `
        [data-item-selected="true"] { box-shadow: inset 3px 0 var(--selectionIndicator); }
        [data-file-tree-virtualized-scroll] { overscroll-behavior: contain; }
        [data-item-section="spacing"] { max-width: 30%; overflow: hidden; }
        [data-item-section="decoration"] { flex: 1 0 auto; }
        [data-item-section="decoration"] > span { gap: 3px; }
        @container trees-label (width < 9em) {
          [data-item-section="decoration"] > span > :nth-last-child(-n+2) { display: none; }
        }
        @container trees-label (width < 15em) {
          [data-large-counts] [data-item-section="decoration"] > span > :nth-last-child(-n+2) { display: none; }
        }
        @media (hover: none) {
          [data-type="item"]:hover:not([data-item-selected="true"]) { background: var(--trees-bg); }
        }
      `,
      renderRowDecoration: ({ item }) => {
        const file = files.get(item.path)
        if (!file) return null
        const summary =
          (file.reviewed ? "Reviewed, " : "") +
          countText(file.additions, "{count} addition", "{count} additions") +
          ", " +
          countText(file.deletions, "{count} deletion", "{count} deletions")
        return {
          text: summary,
          title: summary,
          parts: [
            ...(file.reviewed ? [{ text: "✓", color: "var(--accent)" }] : []),
            { text: "+" + file.additions, color: "var(--addition)" },
            { text: "−" + file.deletions, color: "var(--deletion)" },
          ],
        }
      },
      onSelectionChange(paths) {
        if (updating) return
        const path = paths.at(-1)
        if (!path || !files.has(path)) return
        if (narrow.matches) collapse(true)
        if (path !== state?.path) send("file", { path })
      },
    })
    if (samePaths && expanded) tree.setExpandedPaths(expanded)
    tree.render({ containerWrapper: el("tree") })
    el("count").textContent = countText(paths.length, "{count} changed file", "{count} changed files")
  } else if (page.path === state?.path) return
  if (page.path !== state?.path) {
    for (let i = page.path.indexOf("/"); i >= 0; i = page.path.indexOf("/", i + 1)) {
      const folder = tree.getItem(page.path.slice(0, i + 1))
      if (folder && "expand" in folder) folder.expand()
    }
  }
  tree.restoreSelection([page.path], page.path)
  tree.scrollToPath(page.path, { offset: "nearest", focus: false })
}

let split = false
function select(range: SelectedLineRange) {
  if (state?.readOnly || (range.endSide && range.endSide !== range.side)) return
  send("line", {
    side: range.side === "deletions" ? "LEFT" : "RIGHT",
    start: Math.min(range.start, range.end),
    end: Math.max(range.start, range.end),
  })
}
// Translate Blume's syntax groups into the TextMate scopes used by the patch viewer.
for (const type of ["light", "dark"] as const) {
  const p = themes.Blume[type]
  const syntax = blumeSyntax[type]
  const name = "blume-" + type
  registerCustomTheme(name, async () => ({
    name,
    type,
    colors: { "editor.background": p.surface, "editor.foreground": p.ink },
    tokenColors: [
      { scope: ["comment", "punctuation"], settings: { foreground: p.muted } },
      { scope: ["keyword", "storage", "entity.name.tag"], settings: { foreground: syntax.keyword } },
      { scope: ["entity.name.function", "support.function", "meta.function-call variable.function"], settings: { foreground: syntax.function } },
      { scope: ["string", "markup.inserted"], settings: { foreground: syntax.string } },
      { scope: ["constant", "entity.name.type", "support.type"], settings: { foreground: syntax.constant } },
      { scope: ["invalid", "markup.deleted"], settings: { foreground: syntax.invalid } },
    ],
  }))
}

function options() {
  return {
    diffStyle: split ? ("split" as const) : ("unified" as const),
    theme: state?.theme === "Blume"
      ? { light: "blume-light", dark: "blume-dark" }
      : { light: "github-light-high-contrast", dark: "github-dark-high-contrast" },
    themeType: state?.scheme ?? ("system" as const),
    // Use the same solid row colors as Basic view, including when WebKit
    // resolves the library's light-dark() background mixes in dark mode.
    unsafeCSS: `
      :host { --diffs-bg: var(--surface); }
      [data-line-type="change-addition"] { background-color: var(--addedSurface) }
      [data-line-type="change-deletion"] { background-color: var(--deletedSurface) }
      [data-hovered] { background-color: var(--lineHover) }
      [data-selected-line] { background-color: var(--lineSelected) }
      [data-column-number][data-selected-line] {
        color: var(--ink);
        box-shadow: inset 3px 0 var(--modification);
      }
    `,
    diffIndicators: "classic" as const,
    lineDiffType: "word" as const,
    hunkSeparators: "simple" as const,
    lineHoverHighlight: "both" as const,
    enableLineSelection: !state?.readOnly,
    layout: { paddingTop: 0, paddingBottom: 10, gap: 4 },
    itemMetrics: { diffHeaderHeight: 32, lineHeight: 21 },
  }
}
const code = new CodeView({
  ...options(),
  onSearchStateChange(search) {
    if (search && narrow.matches) collapse(true)
  },
  renderCustomHeader(_, { item }) {
    if (item.type !== "diff") return
    const section = Number(item.id)
    const header = document.createElement("div")
    header.className = "section"
    const spec = item.fileDiff.hunks[0].hunkSpecs?.trim() || "Section " + (section + 1)
    const disclosure = document.createElement("button")
    disclosure.setAttribute("aria-haspopup", "dialog")
    disclosure.onclick = () => showDetail("Section " + (section + 1), spec)
    const label = document.createElement("span")
    label.dir = "ltr"
    label.textContent = spec
    disclosure.append(label)
    header.append(disclosure)
    if (!state?.readOnly) {
      const button = document.createElement("button")
      button.textContent = state?.sections[section]?.reviewed ? "Unmark section" : "Review section"
      button.onclick = () => send("section", { section })
      header.append(button)
    }
    return header
  },
  onLineClick(event) {
    if (event.type !== "diff-line" || event.numberColumn || !window.getSelection()?.isCollapsed) return
    select({ start: event.lineNumber, end: event.lineNumber, side: event.annotationSide })
  },
  onLineSelectionEnd(range) {
    if (range) select(range)
  },
})
code.setup(el("diff"))
function layout(value: boolean) {
  split = value
  el("unified").setAttribute("aria-pressed", String(!split))
  el("split").setAttribute("aria-pressed", String(split))
  code.setOptions({ ...code.options, ...options() })
  code.render()
}
el("unified").onclick = () => layout(false)
el("split").onclick = () => layout(true)
el("find").onclick = () => code.openSearch({ mode: "find", scope: "all" })

function render(page: ReviewPage) {
  const previous = state
  if (page.scheme !== previous?.scheme || page.theme !== previous.theme) applyScheme(page)
  if (!previous) {
    // Install the native palette before revealing or measuring the controls.
    document.body.hidden = false
    resize(el("tree").offsetWidth || 220)
  }
  const changed =
    previous?.path !== page.path || previous.patch !== page.patch || previous.readOnly !== page.readOnly
  if (changed || previous?.previous !== page.previous) {
    detail.close()
    const path = el("path")
    const full = page.previous ? page.previous + " → " + page.path : page.path
    path.querySelector("span")!.textContent = page.previous ? "↪ " + page.path : page.path
    path.title = full
    path.setAttribute("aria-label", full)
    path.onclick = () => showDetail(page.previous ? "Renamed file" : "File path", full)
  }
  updateTree(page)
  state = page
  if (!changed && (previous.scheme !== page.scheme || previous.theme !== page.theme)) layout(split)
  if (changed || JSON.stringify(page.sections) !== JSON.stringify(previous?.sections)) {
    if (changed) {
      code.closeSearch()
      code.reset()
      layout(split)
    }
    // Each review section is a virtualized item. Keep original GitHub coordinates
    // and IDs even when reviewed/unreviewed filters hide intermediate hunks.
    const items: CodeViewDiffItem[] = []
    const hunks = page.patch ? page.patch.split(/(?=^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@)/m) : []
    if (hunks.length !== page.sections.length) throw Error("Unexpected patch")
    for (const [section, patch] of hunks.entries()) {
      if (!page.sections[section].visible) continue
      const fileDiff = processFile("--- file\n+++ file\n" + (patch.endsWith("\n") ? patch : patch + "\n"), {
        throwOnError: true,
      })
      if (fileDiff?.hunks.length !== 1) throw Error("Invalid section")
      fileDiff.name = page.path
      items.push({ id: String(section), type: "diff", fileDiff, version: revision })
    }
    el("empty").hidden = items.length > 0
    el("empty").textContent = page.patch
      ? "No sections match the review filters."
      : "Patch unavailable or binary. Open the file on GitHub."
    if (!items.length && page.patch && !page.readOnly) {
      const clear = document.createElement("button")
      clear.textContent = "Clear filters"
      clear.onclick = () => send("clearFilters")
      el("empty").append(clear)
    }
    el("find").hidden = items.length === 0
    if (!items.length) code.closeSearch()
    code.setItems(items)
    code.render()
  }
  const s = page.selection
  if (s && page.sections[s.section]?.visible) {
    const id = String(s.section)
    const range: SelectedLineRange = {
      start: s.start,
      end: s.end,
      side: s.side === "LEFT" ? "deletions" : "additions",
    }
    code.setSelectedLines({ id, range }, { notify: false })
    if (previous?.selection?.end !== s.end) code.scrollTo({ type: "range", id, range, align: "center" })
  } else code.clearSelectedLines({ notify: false })
}
window.addEventListener("message", (e) => {
  if (typeof e.data !== "string") return
  try {
    const message = JSON.parse(e.data)
    updating = true
    revision = message.revision
    render(message.page)
    send("rendered")
  } catch {
    send("failed")
  } finally {
    updating = false
  }
})
send("ready")
