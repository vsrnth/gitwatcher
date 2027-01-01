import type { ReviewPage } from "./reviewPage"
import { lines } from "./model"

export function reviewAction(message: unknown, revision: number, page: ReviewPage) {
  if (!message || typeof message !== "object") return
  const { type, path, section, start, end, side, revision: received } = message as Record<string, unknown>
  if (received !== revision) return
  if (type === "file" && typeof path === "string" && page.files.some((f) => f.path === path))
    return { type: "file" as const, path }
  if (page.readOnly) return
  if (type === "clearFilters" && page.sections.length && page.sections.every((s) => !s.visible))
    return { type: "clearFilters" as const }
  if (
    type === "section" &&
    typeof section === "number" &&
    Number.isSafeInteger(section) &&
    page.sections[section]?.visible
  )
    return { type: "section" as const, section }
  if (
    type !== "line" ||
    (side !== "LEFT" && side !== "RIGHT") ||
    typeof start !== "number" ||
    typeof end !== "number" ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 1 ||
    start > end
  )
    return
  const rows = lines(page.patch || "")
  const number = (row: (typeof rows)[number]) => (side === "LEFT" ? row.old : row.next)
  const last = rows.find((row) => number(row) === end)
  if (
    !last ||
    !page.sections[last.section]?.visible ||
    !rows.some((row) => row.section === last.section && number(row) === start)
  )
    return
  return { type: "line", last, side, start } as const
}
