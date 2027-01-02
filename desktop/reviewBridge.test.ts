import { test, expect } from "nsh/test"
import { reviewAction } from "./reviewBridge"
import type { ReviewPage } from "./reviewPage"

const page: ReviewPage = {
  scheme: "light",
  theme: "Classic",
  path: "src/main.ts",
  files: [{ path: "src/main.ts", status: "modified", additions: 2, deletions: 1, reviewed: false }],
  patch: "@@ -7,2 +7,2 @@\n keep\n-old\n+new\n@@ -20 +20,2 @@\n tail\n+more",
  sections: [
    { reviewed: false, visible: true },
    { reviewed: true, visible: false },
  ],
  readOnly: false,
}
const selection = { type: "line", revision: 5, side: "RIGHT", start: 7, end: 8 }
test("only an empty filtered patch can clear the current review filters", () => {
  const message = { type: "clearFilters", revision: 5 }
  const hidden = { ...page, sections: page.sections.map((s) => ({ ...s, visible: false })) }
  expect(reviewAction(message, 5, hidden)).toEqual({ type: "clearFilters" })
  expect(reviewAction(message, 6, hidden)).toBe(undefined)
  expect(reviewAction(message, 5, page)).toBe(undefined)
  expect(reviewAction(message, 5, { ...hidden, readOnly: true })).toBe(undefined)
})
test("review clicks use original coordinates and distinguish both sides of a replacement", () => {
  expect(reviewAction(selection, 5, page)).toMatchObject({ start: 7, side: "RIGHT", last: { text: "+new" } })
  expect(reviewAction({ ...selection, side: "LEFT" }, 5, page)).toMatchObject({
    side: "LEFT",
    last: { text: "-old" },
  })
  expect(reviewAction({ type: "section", section: 0, revision: 5 }, 5, page)).toEqual({
    type: "section",
    section: 0,
  })
})

test("review events reject stale, hidden, invalid and read-only targets", () => {
  for (const message of [
    null,
    {},
    { ...selection, revision: 4 },
    { ...selection, start: 8.5 },
    { ...selection, end: 20 },
    { ...selection, start: 20, end: 21 },
    { ...selection, side: "invalid" },
    { type: "section", section: 1, revision: 5 },
    { type: "file", path: "hidden.ts", revision: 5 },
  ])
    expect(reviewAction(message, 5, page)).toBe(undefined)
  const comparison = { ...page, readOnly: true }
  expect(reviewAction(selection, 5, comparison)).toBe(undefined)
  expect(reviewAction({ type: "section", section: 0, revision: 5 }, 5, comparison)).toBe(undefined)
  expect(reviewAction({ type: "file", path: page.path, revision: 5 }, 5, comparison)).toEqual({
    type: "file",
    path: page.path,
  })
})
