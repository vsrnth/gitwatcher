import { commitRequest } from "./suggestion"
import { platform, run, spawn } from "process"
import {
  type Item,
  type Job,
  type Feedback,
  type Detail,
  type PullCommit,
  type Metadata,
  validRepo,
} from "./model"

const candidates =
  platform === "linux"
    ? ["/usr/bin/gh", "/usr/local/bin/gh", "gh"]
    : ["/opt/homebrew/bin/gh", "/usr/local/bin/gh", "gh"]
let exe = candidates[0]
export async function discover() {
  for (const p of candidates) {
    try {
      if ((await run(p, ["--version"])).code === 0) {
        exe = p
        return
      }
    } catch {}
  }
  throw Error("Install GitHub CLI, then run gh auth login.")
}
type Result = { code?: number | null; stdout: string; stderr: string }
function send(args: string[], input: string): Promise<Result> {
  return new Promise((resolve, reject) => {
    if (input.length > 240000)
      throw Error("This submission is too large. Shorten the text or split the changes and submit again.")
    const child = spawn(exe, [...args, "--input", "-"], { stdin: "pipe", timeoutMs: 30000 })
    let stdout = "",
      stderr = ""
    child
      .on("stdout", (text) => {
        stdout += text
      })
      .on("stderr", (text) => {
        stderr += text
      })
    child.on("exit", (r) =>
      r.error
        ? reject(Error("Request interrupted. Verify on GitHub before retrying."))
        : resolve({ code: r.code, stdout, stderr }),
    )
    child.write(input)
    child.end()
  })
}
export function parseResponse(r: Result) {
  const split = /\r?\n\r?\n/.exec(r.stdout)
  const raw = split ? r.stdout.slice(0, split.index) : ""
  const code = Number(raw.match(/^HTTP\/\S+ (\d+)/)?.[1])
  const headers: Record<string, string> = {}
  for (const line of raw.split(/\r?\n/).slice(1)) {
    const colon = line.indexOf(":")
    if (colon > 0) headers[line.slice(0, colon).toLowerCase()] = line.slice(colon + 1).trim()
  }
  const body = split ? r.stdout.slice(split.index + split[0].length) : r.stdout
  let data: any
  if (body.trim())
    try {
      data = JSON.parse(body)
    } catch {
      throw Error("Unexpected GitHub response. Check the connection.")
    }
  if (code !== 304 && (r.code !== 0 || !code || code >= 400 || data?.errors?.length)) {
    const message =
      code === 401
        ? "Sign in with gh auth login."
        : code === 404
          ? "Unavailable or missing access. Check organization SSO."
          : code === 403
            ? "Permission denied. Check gh scopes, SSO and rate limits."
            : code === 409
              ? "The branch changed or cannot merge. Refresh and review again."
              : code === 422
                ? "GitHub rejected this action. Check the branch, review or input."
                : data?.errors?.length
                  ? "GitHub could not return these fields. Check permissions."
                  : "GitHub request failed. Check gh auth status and network access."
    throw Object.assign(Error((code ? code + " · " : "") + message), { status: code, headers })
  }
  return { data, headers, code }
}
let waitUntil = 0
export async function api(endpoint: string, method = "GET", body?: unknown, extra: string[] = []) {
  if (Date.now() < waitUntil) throw Error("GitHub rate limit reached. Sync will resume automatically.")
  const args = ["api", "--hostname", "github.com", "--include", "--method", method, endpoint, ...extra]
  const result =
    body === undefined
      ? await run(exe, args, { timeoutMs: 30000 })
      : await send(args, JSON.stringify(body))
  try {
    return parseResponse(result)
  } catch (err) {
    const h = (err as any).headers || {}
    if (h["retry-after"]) waitUntil = Date.now() + 1000 * Number(h["retry-after"])
    else if (h["x-ratelimit-remaining"] === "0") waitUntil = 1000 * Number(h["x-ratelimit-reset"])
    throw err
  }
}
export async function pages(path: string, field?: string) {
  const all: any[] = []
  for (let p = 1; ; p++) {
    const { data, headers } = await api(
      path + (path.includes("?") ? "&" : "?") + "per_page=100&page=" + p,
    )
    if (data.incomplete_results) throw Error("GitHub returned an incomplete search. Try again.")
    all.push(...(field ? data[field] : data))
    if (!headers.link?.includes('rel="next"')) return all
    if (field && p === 10) throw Error("Search exceeds 1,000 results. Narrow the query.")
  }
}
export async function notifications(modified: string, since: number) {
  const events: any[] = []
  let last = "",
    interval = 60
  for (let page = 1; ; page++) {
    const r = await api(
      "notifications?all=true&per_page=50&page=" + page,
      "GET",
      undefined,
      page === 1 && modified ? ["-H", "If-Modified-Since: " + modified] : [],
    )
    interval = Math.max(interval, +r.headers["x-poll-interval"] || 60)
    if (page === 1) last = r.headers["last-modified"] || modified
    if (r.code === 304) break
    events.push(...r.data)
    if (
      !r.headers.link?.includes('rel="next"') ||
      r.data.some((t: any) => Date.parse(t.updated_at) < since)
    )
      break
  }
  return { events, last, interval }
}
export function search(q: string) {
  return pages(
    "search/issues?q=" +
      encodeURIComponent(/\bis:issue\b/i.test(q) ? q : "is:pr " + q) +
      "&sort=updated&order=desc",
    "items",
  )
}
export async function feedback(i: Item): Promise<Feedback[]> {
  const base = "repos/" + i.repo
  const common = (c: any) => ({
    id: c.node_id,
    who: c.user?.login || "deleted",
    body: c.body || "",
    time: c.submitted_at || c.created_at,
    url: c.html_url,
  })
  const discussion = (await pages(base + "/issues/" + i.number + "/comments")).map((c) => ({
    ...common(c),
    kind: "Comment",
  }))
  if (i.type !== "PullRequest") return discussion
  const pr = base + "/pulls/" + i.number
  const inline = (await pages(pr + "/comments")).map((c) => ({
    ...common(c),
    kind: c.in_reply_to_id ? "Reply" : "Inline",
    root: c.in_reply_to_id || c.id,
    path: c.path,
    line: c.line || c.original_line,
    outdated: !c.line,
    original: c.diff_hunk,
    start: c.start_line,
    side: c.side,
    commit: c.commit_id,
  }))
  const reviews = (await pages(pr + "/reviews"))
    .filter((c) => c.submitted_at && (c.body?.trim() || c.state !== "COMMENTED"))
    .map((c) => ({
      ...common(c),
      kind:
        c.state === "CHANGES_REQUESTED"
          ? "Changes requested"
          : c.state === "APPROVED"
            ? "Approved"
            : "Review",
    }))
  return [...discussion, ...inline, ...reviews]
}
export async function graph(query: string, variables: object) {
  return (await api("graphql", "POST", { query, variables })).data.data
}
const stackQuery = "stack{size entries(first:100){nodes{position pullRequest{number headRefOid}}}}"
function stackHeads(stack: any): string[] | undefined {
  if (!stack || stack.size !== stack.entries.nodes.length) return
  return stack.entries.nodes.map(
    (entry: any) => "#" + entry.pullRequest.number + "@" + entry.pullRequest.headRefOid,
  )
}
const moreQuery = `query($owner:String!,$repo:String!,$n:Int!,$cursor:String){
 repository(owner:$owner,name:$repo){pullRequest(number:$n){
 ${stackQuery}
 reviewDecision mergeStateStatus headRefOid viewerCanUpdateBranch viewerCanEnableAutoMerge viewerCanDisableAutoMerge isMergeQueueEnabled isInMergeQueue
 commits(last:1){nodes{commit{statusCheckRollup{state contexts(first:100){nodes{
 ...on CheckRun{name status conclusion detailsUrl}
 ...on StatusContext{context state targetUrl}
 }}}}}}
 reviewThreads(first:100,after:$cursor){pageInfo{hasNextPage endCursor}
 nodes{id isResolved isOutdated comments(first:1){nodes{databaseId}}}}
 }}}`
export function metadata(p: any): Metadata {
  return {
    labels: p.labels.map((x: any) => x.name),
    assignees: p.assignees.map((x: any) => x.login),
    milestone: p.milestone?.number ?? null,
    milestoneTitle: p.milestone?.title,
  }
}
export async function loadIssue(i: Item) {
  const p = (await api("repos/" + i.repo + "/issues/" + i.number)).data
  // GitHub also accepts PR numbers on the issues endpoint.
  if (p.pull_request) return null
  return {
    events: await feedback(i),
    detail: null,
    issue: {
      description: p.body || "",
      author: p.user?.login,
      title: p.title,
      state: p.state,
      meta: metadata(p),
    },
  }
}
export async function load(i: Item) {
  const pr = "repos/" + i.repo + "/pulls/" + i.number
  const p = (await api(pr)).data
  const detail: Detail = {
    localBranch: p.head.repo?.id === p.base.repo.id ? p.head.ref : undefined,
    id: p.node_id,
    meta: metadata(p),
    methods: mergeActions.filter(
      (m) =>
        p.base.repo[m === "Merge" ? "allow_merge_commit" : "allow_" + m.toLowerCase() + "_merge"] !==
        false,
    ),
    title: p.title,
    author: p.user?.login || "deleted",
    body: p.body || "",
    state: p.merged ? "merged" : p.state,
    draft: p.draft,
    head: p.head.sha,
    base: p.base.ref,
    branch: p.head.label,
    checks: "Unknown",
    decision: "",
    mergeable: p.mergeable_state,
    reviewers: [
      ...p.requested_reviewers.map((u: any) => u.login),
      ...p.requested_teams.map((u: any) => "team/" + u.slug),
    ],
    commits: [],
    files: [],
    count: p.changed_files,
    additions: p.additions,
    deletions: p.deletions,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
    mergedAt: p.merged_at || undefined,
    closedAt: p.closed_at || undefined,
    checksList: [],
    warning: "",
  }
  const events = await feedback(i)
  try {
    let cursor: string | null = null
    do {
      const [owner, repo] = i.repo.split("/")
      const d: any = (await graph(moreQuery, { owner, repo, n: i.number, cursor })).repository.pullRequest
      if (d.headRefOid !== detail.head) throw Error("New commits arrived. Reload the pull request.")
      detail.decision = d.reviewDecision || ""
      detail.stack = stackHeads(d.stack)
      detail.auto = d.viewerCanEnableAutoMerge
      detail.disableAuto = d.viewerCanDisableAutoMerge
      detail.queued = d.isInMergeQueue
      detail.queue = d.isMergeQueueEnabled
      detail.updateBranch = d.viewerCanUpdateBranch
      detail.mergeable = d.mergeStateStatus
      const roll = d.commits.nodes[0]?.commit.statusCheckRollup
      detail.checks = roll?.state || "No checks"
      detail.checksList = (roll?.contexts.nodes || []).map((c: any) => ({
        name: c.name || c.context,
        state: c.conclusion || c.state || c.status,
        url: c.detailsUrl || c.targetUrl,
      }))
      for (const t of d.reviewThreads.nodes) {
        const root = t.comments.nodes[0]?.databaseId
        if (root)
          for (const e of events)
            if (e.root === root) {
              e.thread = t.id
              e.resolved = t.isResolved
              e.outdated = t.isOutdated
            }
      }
      cursor = d.reviewThreads.pageInfo.hasNextPage ? d.reviewThreads.pageInfo.endCursor : null
    } while (cursor)
  } catch {
    detail.warning = "Some checks or thread controls are unavailable. Refresh or check access."
  }
  return { detail, events }
}
export async function changes(i: Item, head: string, loaded?: PullCommit[]) {
  const pr = "repos/" + i.repo + "/pulls/" + i.number
  const files = await pages(pr + "/files")
  if (loaded?.length) {
    await verifyHead(pr, head)
    return { files, commits: loaded }
  }
  return { files, commits: await pullCommits(i, head) }
}

async function verifyHead(pr: string, head: string) {
  if ((await api(pr)).data.head.sha !== head) throw Error("New commits arrived. Refresh before reviewing.")
}

export async function pullCommits(
  i: Pick<Item, "repo" | "number">,
  head: string,
  query = graph,
): Promise<PullCommit[]> {
  const pr = "repos/" + i.repo + "/pulls/" + i.number
  // GraphQL includes per-commit totals without one request per commit.
  const commits: PullCommit[] = []
  const [owner, repo] = i.repo.split("/")
  let cursor: string | null = null
  do {
    const result: any = await query(
      `query($owner:String!,$repo:String!,$n:Int!,$cursor:String){
      repository(owner:$owner,name:$repo){pullRequest(number:$n){
        headRefOid commits(first:100,after:$cursor){pageInfo{hasNextPage endCursor}
        nodes{commit{oid messageHeadline url committedDate additions deletions author{user{login} name}}}}
      }}}`,
      { owner, repo, n: i.number, cursor },
    ).catch(() => null)
    if (!result?.repository?.pullRequest) {
      // Keep basic diffs available when the GraphQL endpoint is unavailable.
      const fallback = (await pages(pr + "/commits")).map((c) => ({
        sha: c.sha,
        title: c.commit.message.split("\n")[0],
        url: c.html_url,
        author: c.author?.login || c.commit.author?.name,
        time: c.commit.committer?.date,
      }))
      await verifyHead(pr, head)
      return fallback
    }
    const pull = result.repository.pullRequest
    if (pull.headRefOid !== head) throw Error("New commits arrived. Refresh before reviewing.")
    for (const { commit: c } of pull.commits.nodes)
      commits.push({
        sha: c.oid,
        title: c.messageHeadline,
        url: c.url,
        time: c.committedDate,
        author: c.author?.user?.login || c.author?.name,
        additions: c.additions,
        deletions: c.deletions,
      })
    cursor = pull.commits.pageInfo.hasNextPage ? pull.commits.pageInfo.endCursor : null
  } while (cursor)
  return commits
}

export type Artifact = { name: string; size: number; expired: boolean; url: string }

export async function artifacts(
  repo: string,
  head: string,
  cancelled: () => boolean,
  request = pages,
): Promise<Artifact[]> {
  const path = "repos/" + repo + "/actions/runs"
  const runs = await request(path + "?head_sha=" + encodeURIComponent(head), "workflow_runs")
  const result: Artifact[] = []
  for (const run of runs) {
    if (cancelled()) break
    if (run.head_sha !== head) continue
    const files = await request(path + "/" + run.id + "/artifacts", "artifacts")
    for (const f of files)
      result.push({
        name: f.name,
        size: f.size_in_bytes,
        expired: f.expired,
        url: "https://github.com/" + repo + "/actions/runs/" + run.id + "/artifacts/" + f.id,
      })
  }
  return result
}
export const mergeActions = ["Merge", "Rebase", "Squash"]
export const reviewActions = ["Approve", "Request changes", "Submit review"]
export function request(i: Item, j: Job): [string, string, unknown?] {
  if (!validRepo(i.repo) || i.key !== j.key)
    throw Error("The target is invalid. Open the correct repository and start the action again.")
  const base = "repos/" + i.repo,
    pr = base + "/pulls/" + i.number
  if (
    ["Read on GitHub", "Done on GitHub", "Mute", "Unmute", "Subscribe", "Unsubscribe"].includes(
      j.action,
    ) &&
    !/^\d+$/.test(j.tid || "")
  )
    throw Error("No notification thread found. Sync and check your GitHub notifications.")
  const thread = "notifications/threads/" + j.tid
  const mutation = (query: string, id?: string): [string, string, unknown] => [
    "graphql",
    "POST",
    { query: "mutation($id:ID!){" + query + "}", variables: { id } },
  ]
  const issue = base + "/issues/" + i.number
  const names = j.body.split(/[\s,]+/).filter(Boolean)
  const guarded = (op: string, fields: string): [string, string, unknown] => [
    "graphql",
    "POST",
    {
      query:
        "mutation($id:ID!,$head:GitObjectID!){" +
        op +
        "(input:{pullRequestId:$id,expectedHeadOid:$head" +
        fields +
        "}){clientMutationId}}",
      variables: { id: j.detailId, head: j.head },
    },
  ]
  switch (j.action) {
    case "Commit suggestion":
      throw Error("Load the matching source first.")
    case "Create issue":
      return [base + "/issues", "POST", { title: j.title, body: j.body }]
    case "Edit issue":
      return [issue, "PATCH", { title: j.title, body: j.body }]
    case "Close issue":
    case "Reopen issue":
      return [issue, "PATCH", { state: j.action === "Close issue" ? "closed" : "open" }]
    case "Assignees":
      return [issue, "PATCH", { assignees: names }]
    case "Labels":
      return [
        issue,
        "PATCH",
        {
          labels: j.body
            .split("\n")
            .map((v) => v.trim())
            .filter(Boolean),
        },
      ]
    case "Milestone": {
      if (j.body && !/^[1-9]\d*$/.test(j.body)) throw Error("Enter a milestone number.")
      return [issue, "PATCH", { milestone: j.body ? Number(j.body) : null }]
    }
    case "Update branch":
      return [pr + "/update-branch", "PUT", { expected_head_sha: j.head }]
    case "Join queue":
      return guarded("enqueuePullRequest", "")
    case "Leave queue":
      return mutation("dequeuePullRequest(input:{id:$id}){clientMutationId}", j.detailId)
    case "Auto-merge stack":
    case "Enable auto-merge": {
      if (!j.target || !mergeActions.includes(j.target)) throw Error("Choose a merge method.")
      return guarded(
        "enablePullRequestAutoMerge",
        ",mergeMethod:" +
          j.target.toUpperCase() +
          (j.action === "Auto-merge stack" ? ",includeStack:true" : ""),
      )
    }
    case "Disable auto-merge":
      return mutation(
        "disablePullRequestAutoMerge(input:{pullRequestId:$id}){clientMutationId}",
        j.detailId,
      )
    case "Read on GitHub":
      return [thread, "PATCH"]
    case "Done on GitHub":
      return [thread, "DELETE"]
    case "Unsubscribe":
      return [thread + "/subscription", "DELETE"]
    case "Mute":
    case "Unmute":
    case "Subscribe":
      return [thread + "/subscription", "PUT", { ignored: j.action === "Mute" }]
    case "Comment":
      return [base + "/issues/" + i.number + "/comments", "POST", { body: j.body }]
    case "Reply":
      return [pr + "/comments/" + j.target + "/replies", "POST", { body: j.body }]
    case "Resolve":
      return mutation("resolveReviewThread(input:{threadId:$id}){thread{id}}", j.target)
    case "Reopen thread":
      return mutation("unresolveReviewThread(input:{threadId:$id}){thread{id}}", j.target)
    case "Ready for review":
      return mutation(
        "markPullRequestReadyForReview(input:{pullRequestId:$id}){pullRequest{id}}",
        j.detailId,
      )
    case "Convert to draft":
      return mutation("convertPullRequestToDraft(input:{pullRequestId:$id}){pullRequest{id}}", j.detailId)
    case "Close PR":
    case "Reopen PR":
      return [pr, "PATCH", { state: j.action === "Close PR" ? "closed" : "open" }]
    case "Remove reviewers":
    case "Request review":
      return [
        pr + "/requested_reviewers",
        j.action === "Request review" ? "POST" : "DELETE",
        {
          reviewers: names.filter((n) => !n.startsWith("team/")),
          team_reviewers: names.filter((n) => n.startsWith("team/")).map((n) => n.slice(5)),
        },
      ]
    case "Edit PR":
      return [pr, "PATCH", { title: j.title, body: j.body }]
    case "Create PR":
      return [base + "/pulls", "POST", { title: j.title, body: j.body, head: j.branch, base: j.base }]
    case "Approve":
    case "Request changes":
    case "Submit review":
      return [
        pr + "/reviews",
        "POST",
        {
          commit_id: j.head,
          event:
            j.action === "Approve"
              ? "APPROVE"
              : j.action === "Request changes"
                ? "REQUEST_CHANGES"
                : "COMMENT",
          body: j.body,
          comments: j.drafts?.map(({ path, side, line, body, start }) => ({
            path,
            side,
            line,
            body,
            ...(start ? { start_line: start, start_side: side } : {}),
          })),
        },
      ]
    case "Merge":
    case "Rebase":
    case "Squash":
      return [pr + "/merge", "PUT", { sha: j.head, merge_method: j.action.toLowerCase() }]
  }
}
export class StaleNotification extends Error {
  constructor() {
    super("New activity arrived. Discard this request, sync, then mark the notification again.")
  }
}
export async function execute(i: Item, j: Job, account: number, transport: typeof api = api) {
  if ((await transport("user")).data.id !== account) throw Error("GitHub account changed. Sync again.")
  if (j.action === "Commit suggestion") {
    const pr = (await transport("repos/" + i.repo + "/pulls/" + i.number)).data
    if (
      !j.change ||
      !j.head ||
      pr.state !== "open" ||
      pr.head.sha !== j.head ||
      pr.head.repo?.id !== pr.base.repo.id ||
      pr.head.ref !== j.branch
    )
      throw Error("The PR changed. Reload the suggestion.")
    const path = j.change.path.split("/").map(encodeURIComponent).join("/")
    const file = (await transport("repos/" + i.repo + "/contents/" + path + "?ref=" + j.head)).data
    if (file.type !== "file" || file.encoding !== "base64" || file.target)
      throw Error("This file does not support suggestions here. Review the change on GitHub.")
    return (await transport(...commitRequest(i, j, file.content))).data
  }
  if (
    reviewActions.includes(j.action) ||
    mergeActions.includes(j.action) ||
    ["Join queue", "Enable auto-merge", "Update branch", "Auto-merge stack"].includes(j.action)
  ) {
    if (
      !j.head ||
      j.drafts?.some((d) => d.commit !== j.head) ||
      (await transport("repos/" + i.repo + "/pulls/" + i.number)).data.head.sha !== j.head
    )
      throw Error("The PR changed. Discard this action, refresh and review the new commit.")
  }
  if (j.action === "Auto-merge stack") {
    const state = (
      await transport("graphql", "POST", {
        query: "query($id:ID!){node(id:$id){... on PullRequest{" + stackQuery + "}}}",
        variables: { id: j.detailId },
      })
    ).data
    if (!j.stack?.length || JSON.stringify(stackHeads(state.data.node.stack)) !== JSON.stringify(j.stack))
      throw Error("The stack changed. Reload all affected PRs before confirming.")
  }
  if (j.tid && ["Read on GitHub", "Done on GitHub"].includes(j.action)) {
    const t = (await transport("notifications/threads/" + j.tid)).data
    if (t.updated_at !== j.stamp) throw new StaleNotification()
  }
  const r = await transport(...request(i, j))
  if (mergeActions.includes(j.action) && !r.data?.merged)
    throw Error(
      "GitHub did not merge this pull request. Reload it and check for conflicts, failed checks or missing approvals.",
    )
  return r.data
}
