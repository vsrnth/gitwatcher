import { signal, Notifications, openUrl, setColorScheme, Storage } from "nsh"
import { Application } from "nsh/desktop"
import process from "process"
import { readFile, writeFile, exists, rename, mkdir } from "fs/promises"
import {
  fresh,
  ensure,
  ingest,
  absorb,
  migrateInbox,
  reconcileRequests,
  reconcileHidden,
  updateHead,
  belongs,
  badgeCount,
  shouldAlert,
  acknowledge,
  validRepo,
  parseItemLink,
  identifyPR,
  type Item,
  type Box,
  type Job,
  type Action,
  type Detail,
  type Feedback,
} from "./model"
import * as github from "./github"
import { actionLabel } from "./copy"
import { countText } from "./countText"
import { defaultTheme, themeNames, type ThemeName } from "./colors"

export function message(e: unknown) {
  return e instanceof Error ? e.message : "Something went wrong. Try again."
}
const iso = () => new Date().toISOString()
export function createStore(demo = false, gh = github) {
  const box = signal(fresh(), { equals: false }),
    login = signal(""),
    busy = signal(""),
    issue = signal(""),
    notice = signal(""),
    selection = signal(""),
    detail = signal<Detail | null>(null),
    loading = signal(""),
    tab = signal("Discussion"),
    folder = signal("Inbox"),
    query = signal(""),
    now = signal(Date.now()),
    panel = signal(""),
    pane = signal<"Folders" | "List" | "Reader">("Reader"),
    launch = signal(false)
  const file = signal(0),
    diffReady = signal(false),
    sending = signal(""),
    outcome = signal(""),
    preview = signal<Job | null>(null)
  let account = 0,
    path = "",
    epoch = 0,
    persist = Promise.resolve(),
    timer: number | undefined,
    flashTimer: number | undefined,
    loadingVersion = 0
  const picked = () => box().items[selection()]
  const total = () => badgeCount(box(), now())
  // Keep open review locations in memory. Never serialize an unfinished
  // editor or confirmation into a background command.
  const hidePreview = signal(false),
    activeReview = signal(""),
    tabs = signal<string[]>([]),
    closed = signal<string[]>([])
  const tabState = new Map<string, { tab: string; file: number }>()
  const editors = new Map<string, string>()
  function keep() {
    if (!picked() || panel()) return
    hidePreview.set(false)
    pane.set("Reader")
    activeReview.set(selection())
    if (!tabs().includes(selection())) tabs.set([...tabs(), selection()])
  }
  function switchReview(key: string) {
    const item = box().items[key]
    if (!item) return
    if (activeReview() === key && !panel() && !hidePreview()) return
    const state = tabState.get(key)
    select(item)
    activeReview.set(key)
    if (state) {
      file.set(state.file)
      switchTab(state.tab)
    }
  }
  function inbox() {
    if (activeReview()) tabState.set(activeReview(), { tab: tab(), file: file() })
    activeReview.set("")
    panel.set("")
    if (folder() !== "Inbox") query.set("")
    folder.set("Inbox")
    pane.set("List")
    preview.set(null)
    if (picked() && !belongs(box(), picked(), "Inbox", now())) {
      loadingVersion++
      loading.set("")
      selection.set("")
    }
    switchTab("Discussion")
  }
  function closeReview(key: string) {
    closed.set([...closed(), key].slice(-20))
    tabs.set(tabs().filter((k) => k !== key))
    if (activeReview() !== key) return
    if (tabs().length) switchReview(tabs().at(-1)!)
    else inbox()
  }
  function restoreReview() {
    const key = closed().at(-1)
    if (!key) return
    closed.set(closed().slice(0, -1))
    switchReview(key)
    keep()
  }
  const moving = signal<number | null>(null)
  const history = signal<string[]>([]),
    position = signal(-1)
  function goHistory(offset: number) {
    const index = position() + offset
    const i = box().items[history()[index]]
    if (i) {
      position.set(index)
      select(i, false)
    }
  }
  function done(i: Item) {
    if (i.done) {
      i.done = false
      i.unread = true
      touch()
      return
    }
    if (box().syncDone && i.tid && picked() === i) {
      draft("Done on GitHub")
      return
    }
    acknowledge(i)
    touch()
  }
  function cache(i: Item, d: Detail) {
    if (!box().cacheDiffs || JSON.stringify(d).length > 1500000) return
    i.cached = d
    i.cachedAt = Date.now()
    const stored = Object.values(box().items)
      .filter((x) => x.cached)
      .sort((a, b) => (b.cachedAt || 0) - (a.cachedAt || 0))
    for (const old of stored.slice(10)) {
      delete old.cached
      delete old.cachedAt
    }
    touch()
  }
  function flash(text: string) {
    notice.set(text)
    clearTimeout(flashTimer)
    flashTimer = setTimeout(() => notice.set(""), 5000)
  }
  function save() {
    if (!path || demo) return Promise.resolve()
    const dest = path,
      body = JSON.stringify(box())
    const write = persist
      .catch(() => {})
      .then(async () => {
        await writeFile(dest + ".new", body)
        await rename(dest + ".new", dest)
      })
    persist = write
    write.catch(() => issue.set("Unable to save local data. Check disk space before closing."))
    return write
  }
  function touch() {
    reconcileHidden(box(), Date.now())
    box.set(box())
    clearTimeout(timer)
    if (!demo)
      timer = setTimeout(() => {
        save().catch(() => {})
      }, 250)
  }
  function reset() {
    editors.clear()
    pane.set("Reader")
    hidePreview.set(false)
    activeReview.set("")
    tabs.set([])
    closed.set([])
    tabState.clear()
    history.set([])
    position.set(-1)
    moving.set(null)
    epoch++
    loadingVersion++
    selection.set("")
    detail.set(null)
    login.set("")
    preview.set(null)
    panel.set("")
    folder.set("Inbox")
    query.set("")
    path = ""
    account = 0
    box.set(fresh())
    loading.set("")
    results.set([])
    searchTerm.set("")
    notice.set("")
    outcome.set("")
  }
  async function identity() {
    const user = (await gh.api("user")).data
    if (user.id === account) return
    if (account) {
      await save()
      clearTimeout(timer)
    }
    reset()
    if (!process.dataDir)
      throw Error("Local storage is unavailable. Check app folder permissions and restart gitwatcher.")
    // Linux may create the XDG application directory before the first sync.
    const dir = process.platform === "linux" ? process.dataDir + "/accounts" : process.dataDir
    if (!(await exists(dir))) await mkdir(dir, { recursive: true, mode: 0o700 })
    const dest = dir + "/github-" + Number(user.id) + ".json"
    const b: Box = (await exists(dest))
      ? migrateInbox(JSON.parse(await readFile(dest, "utf8")))
      : fresh()
    for (const job of b.jobs) {
      if (!job.status) job.status = "Interrupted. Verify on GitHub before retrying."
      if (job.status === "New activity arrived. Refresh before clearing it.") {
        job.staleNotification = true
        job.status = new gh.StaleNotification().message
      }
    }
    path = dest
    account = user.id
    login.set(user.login)
    pane.set("List")
    b.viewer = user.login
    reconcileHidden(b, Date.now())
    box.set(b)
  }
  async function banner(i: Item, events: Feedback[]) {
    const b = box()
    if (!shouldAlert(b, i, Date.now()) || demo) return
    try {
      const e = events[0]
      const ok = await Notifications.show({
        id: i.key,
        title: b.previews ? i.repo + " · " + i.title : "gitwatcher",
        body:
          b.previews && e
            ? (e.who + " · " + e.body).slice(0, 130)
            : events.length
              ? countText(events.length, "{count} new GitHub update", "{count} new GitHub updates")
              : "New GitHub activity",
      })
      if (!ok)
        issue.set("Banners are unavailable. Check desktop notification settings. Sync is still running.")
    } catch {
      issue.set("Notification delivery failed. Check your desktop notification settings.")
    }
  }
  function applySearch(b: Box, rows: any[], kind?: "mine" | "issues", requests?: Set<string>) {
    if (kind)
      for (const i of Object.values(b.items)) {
        if ((kind === "issues") === (i.type === "Issue")) i.mine = false
      }
    for (const p of rows) {
      const repo = p.repository_url.split("/repos/")[1]
      const fresh = !b.items[repo.toLowerCase() + "#" + p.number]
      const i = ensure(b, repo, p.number, p.pull_request ? "PullRequest" : "Issue")
      if (p.pull_request && i.type === "Issue") identifyPR(i)
      i.meta = gh.metadata(p)
      i.draft = p.draft
      if (!p.pull_request) i.description = p.body || ""
      if (
        fresh &&
        ((kind === "mine" && b.ownPRs) || (kind === "issues" && b.ownIssues))
      ) {
        i.unread = true
      }
      i.title = p.title
      i.author = p.user?.login
      i.state = p.pull_request?.merged_at ? "merged" : p.state
      if (p.updated_at > i.updated) i.updated = p.updated_at
      if (kind) i.mine = true
      requests?.add(i.key)
    }
  }
  async function sync(force = false) {
    if (demo || busy() || sending()) return
    busy.set("Connecting")
    issue.set("")
    try {
      await gh.discover()
      try {
        await identity()
      } catch (e) {
        if ((e as any).status === 401 && account) {
          await save()
          reset()
        }
        throw e
      }
      const b = box(),
        start = Date.now(),
        errors: string[] = [],
        changed = new Set<string>(),
        initial = !b.lastScan
      const summarize = (name: string, e: unknown) => errors.push(name + " · " + message(e))
      if (start >= b.nextPoll) {
        busy.set("Checking notifications")
        try {
          const r = await gh.notifications(
            b.modified,
            b.lastPoll ? b.lastPoll - 120000 : start - 7 * 86400000,
          )
          for (const t of r.events.reverse()) {
            if (!t.repository?.full_name || !t.subject) continue
            const i = absorb(b, t)
            if (i && b.lastPoll && Date.parse(t.updated_at) > b.lastPoll && (t.unread || !initial))
              changed.add(i.key)
          }
          b.modified = r.last
          b.lastPoll = start
          b.nextPoll = Date.now() + r.interval * 1000
        } catch (e) {
          b.nextPoll = start + 120000
          summarize("Notifications", e)
        }
        touch()
      }
      if (force || start - b.lastSearch >= 180000) {
        busy.set("Finding pull requests")
        try {
          applySearch(b, await gh.search("is:open author:@me"), "mine")
          const requests = new Set<string>()
          applySearch(b, await gh.search("is:open review-requested:@me"), undefined, requests)
          reconcileRequests(b, requests, changed)
          applySearch(b, await gh.search("is:issue is:open author:@me"), "issues")
          for (const repo of b.repos) applySearch(b, await gh.search("is:open repo:" + repo))
          b.lastSearch = start
        } catch (e) {
          summarize("PR search", e)
        }
        touch()
      }
      const due = Object.values(b.items)
        .filter(
          (i) =>
            i.number &&
            !i.muted &&
            !i.githubMuted &&
            (!i.retryAt || i.retryAt < start || force) &&
            (changed.has(i.key) ||
              i.retryAt ||
              (i.notified && Date.parse(i.notified) > (i.scanned || 0) && i.unread) ||
              ((force || start - (i.scanned || 0) > 180000) &&
                (i.mine ||
                  i.requested ||
                  i.pinned ||
                  (i.done && i.state === "open" && !!i.lastDone && start - i.lastDone < 86400000) ||
                  i.key === selection() ||
                  (b.repos.includes(i.repo) && i.state === "open") ||
                  (!!i.scanned && i.state === "open" && start - Date.parse(i.updated) < 86400000)))),
        )
        .sort(
          (a, c) =>
            Number(changed.has(c.key)) - Number(changed.has(a.key)) ||
            (a.scanned || 0) - (c.scanned || 0),
        )
      let scanned = 0,
        prefetched = 0
      for (const i of due.slice(0, 12)) {
        busy.set("Checking feedback · " + ++scanned + "/" + Math.min(12, due.length))
        const before = Date.now(),
          wasScanned = i.scanned
        try {
          const preload =
            b.cacheDiffs &&
            i.type === "PullRequest" &&
            prefetched < 2 &&
            (!i.cached || (!!i.updated && Date.parse(i.updated) > (i.cachedAt || 0)))
          const needsContext = b.rules.some(({ pattern }) =>
            /(?:^|\s)(?:author|label|review|reviewer|state):/.test(pattern) ||
            (i.type === "PullRequest" && !i.mine && !i.author && pattern.includes("is:my_pr")),
          )
          const loaded =
            i.type === "PullRequest" && (preload || needsContext || !!i.seenHead)
              ? await gh.load(i)
              : null
          if (i.type === "Issue" && needsContext) {
            const data = (await gh.api("repos/" + i.repo + "/issues/" + i.number)).data
            i.author = data.user?.login
            i.meta = gh.metadata(data)
            i.state = data.state
          }
          const events = loaded?.events ?? (await gh.feedback(i))
          if (i.scanned && i.scanned > before) continue
          i.retryAt = undefined
          if (loaded) {
            const d = loaded.detail
            if (updateHead(i, d.head)) changed.add(i.key)
            i.author = d.author
            i.reviewers = d.reviewers
            i.decision = d.decision
            i.state = d.state
            i.draft = d.draft
            i.meta = d.meta
            if (preload)
              try {
                prefetched++
                const info = await gh.changes(i, d.head)
                if (!i.cachedAt || i.cachedAt < before) cache(i, { ...d, ...info })
              } catch (e) {
                summarize("Diff cache", e)
              }
          }
          const previous = new Map(i.feedback.filter((e) => e.thread).map((e) => [e.id, e]))
          for (const e of events) {
            const old = previous.get(e.id)
            if (old && !loaded) {
              e.thread = old.thread
              e.resolved = old.resolved
              e.outdated = old.outdated
            }
          }
          if (i.scanned && i.scanned > before) continue
          const incoming = ingest(i, events, login(), b.bots, before)
          if (
            !initial &&
            ((incoming.length && (wasScanned || changed.has(i.key))) || (changed.has(i.key) && i.unread))
          )
            await banner(i, incoming)
          changed.delete(i.key)
        } catch (e) {
          if ([403, 404].includes((e as any).status)) {
            delete i.cached
            delete i.cachedAt
          }
          i.retryAt = Date.now() + 180000
          summarize("Feedback", e)
        }
        touch()
      }
      if (!initial) for (const key of changed) if (b.items[key].unread) await banner(b.items[key], [])
      for (const i of Object.values(b.items))
        if (i.until && i.until <= Date.now()) {
          i.until = 0
          if (!changed.has(i.key)) await banner(i, [])
        }
      b.lastScan = Date.now()
      touch()
      await save()
      if (errors.length) issue.set([...new Set(errors)].join("  ·  "))
    } catch (e) {
      issue.set(message(e))
    } finally {
      busy.set("")
      now.set(Date.now())
    }
  }
  const needsFiles = (name: string) => name === "Code" || name === "Changes"
  const needsChanges = (name: string) => needsFiles(name) || name === "Timeline" || name === "Commits"
  async function refresh(i: Item) {
    if (demo || !i.number) return
    const v = ++loadingVersion,
      owner = epoch
    outcome.set("")
    loading.set("Loading conversation")
    try {
      const fetchStarted = Date.now()
      let result = i.type === "PullRequest" ? await gh.load(i) : await gh.loadIssue(i)
      if (v !== loadingVersion || owner !== epoch) return
      if (!result) {
        identifyPR(i)
        preview.set(null)
        touch()
        result = await gh.load(i)
      }
      if (v !== loadingVersion || owner !== epoch) return
      if ("issue" in result) Object.assign(i, result.issue)
      const d = result.detail
      if (d) {
        i.meta = d.meta
        i.reviewers = d.reviewers
        i.decision = d.decision
        i.draft = d.draft
        updateHead(i, d.head)
        i.title = d.title
        i.author = d.author
        i.state = d.state
        if (detail()?.head === d.head && diffReady()) {
          d.files = detail()!.files
          d.commits = detail()!.commits
        } else {
          diffReady.set(false)
          file.set(0)
        }
      }
      if (!i.scanned || i.scanned <= fetchStarted)
        ingest(i, result.events, login(), box().bots, Date.now())
      detail.set(d)
      touch()
      loading.set("")
      if (needsChanges(tab())) await fetchChanges()
    } catch (e) {
      if (v === loadingVersion) {
        loading.set("")
        outcome.set(message(e))
        if ([403, 404].includes((e as any).status)) {
          detail.set(null)
          delete i.cached
          delete i.cachedAt
          delete i.meta
          delete i.description
          i.feedback = []
          touch()
        }
      }
    }
  }
  function select(i: Item, record = true, preserveLayout = false) {
    if (activeReview()) tabState.set(activeReview(), { tab: tab(), file: file() })
    activeReview.set("")
    if (!preserveLayout) hidePreview.set(false)
    if (record && history()[position()] !== i.key) {
      history.set([...history().slice(0, position() + 1), i.key].slice(-40))
      position.set(history().length - 1)
    }
    moving.set(null)
    loadingVersion++
    loading.set("")
    panel.set("")
    pane.set("Reader")
    preview.set(null)
    tab.set("Discussion")
    outcome.set("")
    file.set(0)
    if (!demo || i.type === "Issue" || i.cached) {
      detail.set(i.cached || null)
      diffReady.set(!!i.cached)
    }
    selection.set(i.key)
    void refresh(i)
  }
  async function fetchChanges() {
    const i = picked(),
      d = detail(),
      v = loadingVersion
    if (!i || !d || diffReady() || loading() || demo) return
    const commitsOnly = !needsFiles(tab())
    if (commitsOnly && d.commits.length) return
    outcome.set("")
    loading.set(commitsOnly ? "Loading commits" : "Loading changes")
    try {
      // Opening the timeline should not download every patch on a large PR.
      if (commitsOnly) {
        const commits = await gh.pullCommits(i, d.head)
        if (v !== loadingVersion) return
        detail.set({ ...d, commits })
        if (!needsFiles(tab())) return
        loading.set("Loading changes")
      }
      const info = await gh.changes(i, d.head, detail()?.commits)
      if (v === loadingVersion) {
        detail.set({ ...d, ...info })
        cache(i, { ...d, ...info })
        diffReady.set(true)
      }
    } catch (e) {
      if (v === loadingVersion) outcome.set(message(e))
    } finally {
      if (v === loadingVersion) loading.set("")
    }
  }
  function switchTab(name: string) {
    if (name !== "Changes") moving.set(null)
    tab.set(name)
    if (needsChanges(name)) void fetchChanges()
  }
  async function find(value: string) {
    if (!account && !demo) return flash("Run gh auth login in Terminal, then sync.")
    const p = parseItemLink(value)
    if (p) {
      const i = ensure(box(), p.repo, p.number, p.type)
      i.pinned = true
      touch()
      select(i)
      query.set("")
      folder.set("Watching")
      return
    }
    if (!value.trim()) return
    const repo = validRepo(value.trim()) ? value.trim() : ""
    if (demo) {
      if (repo && !box().repos.includes(repo)) {
        box().repos.push(repo)
        touch()
      }
      searchTerm.set(value.trim())
      results.set(
        Object.values(box().items)
          .filter(
            (i) =>
              value.includes(i.repo) &&
              !value.includes("is:closed") &&
              value.includes("is:issue") === (i.type === "Issue"),
          )
          .map((i) => i.key),
      )
      folder.set("Search results")
      pane.set("List")
      panel.set("")
      query.set("")
      return
    }
    const v = epoch
    try {
      flash("Searching GitHub…")
      const rows = await gh.search(repo ? "is:open repo:" + repo : value)
      if (v !== epoch) return
      applySearch(box(), rows)
      if (repo && !box().repos.includes(repo)) box().repos.push(repo)
      searchTerm.set(value.trim())
      results.set(rows.map((p) => p.repository_url.split("/repos/")[1].toLowerCase() + "#" + p.number))
      folder.set("Search results")
      pane.set("List")
      panel.set("")
      query.set("")
      touch()
      flash(countText(rows.length, "{count} result found", "{count} results found"))
    } catch (e) {
      flash(message(e))
    }
  }
  const results = signal<string[]>([])
  const searchTerm = signal("")
  function draft(action: Action, body = "", target?: string) {
    const i = picked()
    if (!i || preview()) return
    preview.set({
      uid: Date.now().toString(36) + Math.random().toString(36).slice(2),
      action,
      key: i.key,
      body,
      stack: action === "Auto-merge stack" ? detail()?.stack : undefined,
      original: body,
      target,
      head: detail()?.head,
      detailId: detail()?.id,
      tid: i.tid,
      stamp: i.notified,
      snapshot: [...i.pending],
      title: i.title,
      drafts: gh.reviewActions.includes(action) ? i.drafts.map((d) => ({ ...d })) : undefined,
    })
  }
  function reviewCurrent(j: Job) {
    const i = picked()
    return (
      i?.key === j.key &&
      !!j.head &&
      detail()?.head === j.head &&
      (!i.head || i.head === j.head) &&
      (i.summary || "") === j.original &&
      JSON.stringify(i.drafts) === JSON.stringify(j.drafts)
    )
  }
  async function submit(j: Job) {
    if (sending() || j.staleNotification) return
    const b = box(),
      i = b.items[j.key]
    if (!i) return
    const v = epoch
    // Retries use the saved Outbox payload, which the user inspects separately.
    if (!b.jobs.some((x) => x.uid === j.uid)) {
      if (gh.reviewActions.includes(j.action) && !reviewCurrent(j)) {
        preview.set(null)
        flash("The review changed. Check the current drafts and submit again.")
        return
      }
      b.jobs.push(j)
    }
    sending.set(j.uid)
    preview.set(null)
    j.status = ""
    touch()
    try {
      await save()
      const result = demo ? {} : await gh.execute(i, j, account)
      if (v !== epoch) return
      b.jobs = b.jobs.filter((x) => x.uid !== j.uid)
      if (j.action === "Read on GitHub" && j.stamp === i.notified) i.remoteUnread = false
      if (j.action === "Done on GitHub") {
        if (j.stamp === i.notified) i.remoteUnread = false
        acknowledge(i, j.snapshot, j.stamp)
      }
      if (["Mute", "Unmute", "Subscribe", "Unsubscribe"].includes(j.action))
        i.githubMuted = j.action === "Mute"
      if (j.action === "Comment" && (i.note === j.body || i.note === j.original)) i.note = ""
      if (gh.reviewActions.includes(j.action)) {
        i.drafts = i.drafts.filter(
          (d) => !j.drafts?.some((old) => JSON.stringify(d) === JSON.stringify(old)),
        )
        if (i.summary === j.body || i.summary === j.original) i.summary = ""
      }
      touch()
      // Once GitHub accepts a write, do not turn a local save failure into a retryable send.
      await save().catch(() =>
        issue.set("Sent to GitHub. Local changes could not be saved. Check GitHub before retrying."),
      )
      flash((demo ? "Simulated · " : "Sent · ") + actionLabel(j.action))
      if (["Create PR", "Create issue"].includes(j.action) && result.number) {
        const created = ensure(
          b,
          i.repo,
          result.number,
          j.action === "Create issue" ? "Issue" : "PullRequest",
        )
        created.unread = !!(j.action === "Create issue" ? b.ownIssues : b.ownPRs)
        created.state = "open"
        created.mine = true
        created.title = result.title
        created.updated = iso()
        touch()
        select(created)
      } else if (
        picked() === i &&
        !j.action.includes("GitHub") &&
        !["Mute", "Unmute", "Subscribe", "Unsubscribe"].includes(j.action)
      )
        void refresh(i)
    } catch (e) {
      j.status = message(e)
      if (e instanceof gh.StaleNotification) j.staleNotification = true
      touch()
      flash(
        j.staleNotification
          ? "New activity arrived. Discard the outdated request in Outbox."
          : "Could not send. Check the Outbox before retrying.",
      )
    } finally {
      sending.set("")
    }
  }
  async function bulkGitHub(items: Job[]) {
    if (sending() || !items.length) return
    const owner = epoch
    const b = box()
    b.jobs.push(...items)
    touch()
    try {
      await save()
    } catch {
      return
    }
    for (const j of items) {
      if (epoch !== owner || !b.jobs.includes(j)) break
      await submit(j)
      if (j.status) {
        for (const pending of items)
          if (b.jobs.includes(pending) && !pending.status)
            pending.status = "Paused after an earlier failure. Retry when ready."
        touch()
        return
      }
    }
  }
  async function enable() {
    if (box().alerts) {
      box().alerts = false
      touch()
      return
    }
    try {
      const permission = await Notifications.requestPermission()
      if (permission !== "granted")
        return flash(
          "Permission " +
            permission +
            (process.platform === "linux"
              ? ". Check your desktop notification service."
              : ". Use the signed app and check macOS settings."),
        )
      box().alerts = true
      touch()
    } catch (e) {
      flash(message(e))
    }
  }
  async function testBanner() {
    try {
      const ok = await Notifications.show({
        id: "test",
        title: "gitwatcher",
        body: "Your notification preview is working.",
      })
      flash(ok ? "Test notification sent." : "Check your desktop notification settings.")
    } catch {
      flash("Test notification failed. Check desktop notification settings and try again.")
    }
  }
  type Appearance = "system" | "light" | "dark"
  const appearance = signal<Appearance>("system")
  const theme = signal<ThemeName>(defaultTheme)
  let appearanceChosen = false
  let themeChosen = false
  async function restoreAppearance() {
    const [saved, savedTheme] = await Promise.all([
      Storage.getItem("appearance").catch(() => null),
      Storage.getItem("theme").catch(() => null),
    ])
    const name = themeNames.find((name) => name === savedTheme)
    if (!themeChosen && name) theme.set(name)
    if (!appearanceChosen && (saved === "light" || saved === "dark")) {
      appearance.set(saved)
      setColorScheme(saved)
    }
  }
  function chooseTheme(value: ThemeName) {
    themeChosen = true
    theme.set(value)
    if (!demo)
      Storage.setItem("theme", value).catch(() => flash("Could not save theme for next time."))
  }
  function chooseAppearance(value: Appearance) {
    appearanceChosen = true
    appearance.set(value)
    setColorScheme(value)
    if (!demo)
      Storage.setItem("appearance", value).catch(() => flash("Could not save appearance for next time."))
  }
  async function startup() {
    try {
      await Application.setLaunchAtLogin(!launch())
      launch.set(await Application.launchAtLogin())
    } catch {
      flash(
        process.platform === "linux"
          ? "Launch at login is unavailable. Check your desktop autostart settings."
          : "Launch at login is unavailable. Check Login Items in macOS Settings.",
      )
    }
  }
  function open(url: string) {
    if (!/^https:\/\/github\.com\//i.test(url))
      return flash("Only github.com links open here. Open other links in your browser.")
    const failed = () => flash("Could not open GitHub. Check your default browser and try again.")
    openUrl(url)
      .then((r) => {
        if (!r.opened) failed()
      })
      .catch(failed)
  }
  return {
    demo,
    box,
    login,
    busy,
    issue,
    notice,
    selection,
    detail,
    loading,
    tab,
    folder,
    query,
    now,
    panel,
    pane,
    editors,
    launch,
    appearance,
    theme,
    chooseTheme,
    restoreAppearance,
    chooseAppearance,
    file,
    diffReady,
    sending,
    outcome,
    preview,
    picked,
    total,
    flash,
    save,
    touch,
    sync,
    refresh,
    select,
    switchTab,
    find,
    results,
    searchTerm,
    draft,
    reviewCurrent,
    submit,
    bulkGitHub,
    enable,
    testBanner,
    tabs,
    activeReview,
    inbox,
    hidePreview,
    keep,
    closeReview,
    switchReview,
    restoreReview,
    moving,
    history,
    position,
    goHistory,
    done,
    startup,
    open,
  }
}
export type Store = ReturnType<typeof createStore>

// Retain unfinished input across unmounts, never across accounts or app restarts.
export function editor(s: Store, key: string, initial = "") {
  const value = signal(s.editors.get(key) ?? initial)
  return {
    value,
    change(text: string) {
      if (text === initial) s.editors.delete(key)
      else s.editors.set(key, text)
      value.set(text)
    },
    clear() {
      s.editors.delete(key)
      value.set(initial)
    },
  }
}
