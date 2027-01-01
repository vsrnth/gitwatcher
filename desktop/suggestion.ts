import { Buffer } from "buffer"
import type { Feedback, Item, Job } from "./model"

// Only one unambiguous suggestion on the current right side, with a
// matching original excerpt, can become a one-file commit.
export function suggestion(e: Feedback, head?: string) {
  if (!head || e.commit !== head || e.outdated || !e.path || !e.original || !e.line || e.side !== "RIGHT")
    return
  const blocks = Array.from(
    e.body.replaceAll("\r\n", "\n").matchAll(/^```suggestion[ \t]*\n([\s\S]*?)^```[ \t]*$/gm),
  )
  if (blocks.length !== 1) return
  const start = e.start || e.line
  const context = e.original
    .replaceAll("\r\n", "\n")
    .split("\n")
    .filter((s) => /^[ +]/.test(s))
    .map((s) => s.slice(1))
  const before = context.slice(-(e.line - start + 1))
  if (start < 1 || start > e.line || before.length !== e.line - start + 1) return
  return { path: e.path, start, end: e.line, before, after: blocks[0][1].replace(/\n$/, "") }
}
export type Suggestion = NonNullable<ReturnType<typeof suggestion>>
export function commitRequest(i: Item, j: Job, content: string): [string, string, unknown] {
  const change = j.change
  if (
    !change ||
    !j.branch ||
    !j.head ||
    !change.path ||
    change.path.split("/").some((p) => !p || p === "." || p === "..")
  )
    throw Error("This suggestion is incomplete. Reload the pull request and select it again.")
  const bytes = Buffer.from(content, "base64"),
    text = bytes.toString("utf8")
  if (
    bytes.length > 150000 ||
    text.includes("\0") ||
    Buffer.from(text).toString("base64") !== bytes.toString("base64")
  )
    throw Error("Only small UTF-8 files are supported. Review this suggestion on GitHub.")
  const sep = text.includes("\r\n") ? "\r\n" : "\n"
  const lines = text.split(sep)
  if (
    lines.some((line) => /[\r\n]/.test(line)) ||
    JSON.stringify(lines.slice(change.start - 1, change.end)) !== JSON.stringify(change.before)
  )
    throw Error("The original lines no longer match. Reload before applying.")
  lines.splice(change.start - 1, change.before.length, ...(change.after ? change.after.split("\n") : []))
  return [
    "graphql",
    "POST",
    {
      query:
        "mutation($input:CreateCommitOnBranchInput!){createCommitOnBranch(input:$input){commit{oid}}}",
      variables: {
        input: {
          branch: { repositoryNameWithOwner: i.repo, branchName: j.branch },
          expectedHeadOid: j.head,
          message: { headline: "Apply review suggestion to " + change.path },
          fileChanges: {
            additions: [{ path: change.path, contents: Buffer.from(lines.join(sep)).toString("base64") }],
          },
        },
      },
    },
  ]
}
