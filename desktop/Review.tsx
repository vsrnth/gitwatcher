import {
  PullHeader,
  Avatar,
  SummaryDetails,
  Files,
  Artifacts,
  Sort,
  Disclosure,
  Icon,
  toggleViewed,
} from "./PullRequest"
import { ReviewViewer } from "./ReviewViewer"
import type { ReviewPage } from "./reviewPage"
import { suggestion } from "./suggestion"
import { Source, Commits } from "./Source"
import { TextView } from "nsh/base"
import { View, Scroll, signal, List, computed, fontScale, effect, colorScheme } from "nsh"
import { type Store, editor, message } from "./store"
import { actionLabel, confirmLabel } from "./copy"
import { countText } from "./countText"
import {
  type Draft,
  type FileChange,
  type Action,
  lines,
  hunkKeys,
  fileToken,
  age,
  acknowledge,
  hasNew,
  active,
} from "./model"
import { api, reviewActions, mergeActions } from "./github"
import {
  colors,
  Button,
  Label,
  Field,
  Pill,
  checkTone,
  row,
  wrap,
  pad,
  rule,
  focusRing,
  scrollbar,
} from "./ui"

function Markdown(p: { body: string; s: Store; description?: boolean }) {
  return (
    <TextView
      markdown={p.body}
      selectable
      options={{ html: true, images: false }}
      styles={{
        root: { color: colors().ink, fontSize: p.description ? 14 : 13 },
        paragraph: { maxWidth: (p.description ? 800 : 445) * fontScale() },
      }}
      onLinkPress={(e) => p.s.open(e.url)}
    />
  )
}
function invalidateReview(s: Store) {
  const job = s.preview()
  if (job && reviewActions.includes(job.action)) {
    s.preview.set(null)
    s.flash("Review changed. Check your drafts and submit again.")
  }
}

export function Confirm(props: { s: Store }) {
  const s = props.s
  const job = () => s.preview()!
  const preview = job()
  const a = job().action,
    review = reviewActions.includes(a),
    merge = mergeActions.includes(a)
  const key = JSON.stringify(["confirm", preview.key, a, preview.target, preview.original])
  const body = editor(s, key, preview.body),
    title = editor(s, key + ":title", preview.title)
  const metadata = ["Labels", "Assignees", "Milestone"].includes(a),
    reviewers = a === "Request review" || a === "Remove reviewers"
  const edit = ["Comment", "Reply", "Edit PR", "Edit issue"].includes(a) || review || metadata || reviewers
  const required =
    ["Comment", "Reply", "Request review", "Remove reviewers", "Request changes"].includes(a) ||
    (a === "Submit review" && !job().drafts?.length)
  const outdated = () => review && !s.reviewCurrent(preview)
  const ok = () =>
    s.preview()?.uid === preview.uid &&
    !outdated() &&
    !s.sending() &&
    (!required || body.value().trim()) &&
    (a !== "Milestone" || !body.value() || /^[1-9]\d*$/.test(body.value())) &&
    (!["Edit issue", "Edit PR"].includes(a) || title.value().trim())
  function clear() {
    body.clear()
    title.clear()
  }
  function send() {
    if (!ok()) return
    void s.submit({ ...job(), body: body.value(), title: title.value() })
    clear()
  }
  return (
    <View
      ref={(node) => node.reveal({ vertical: "nearest", animated: false })}
      style={{
        ...pad,
        gap: 12,
        backgroundColor: colors().confirmationSurface,
        borderTopColor: colors().edge,
        borderTopWidth: 1,
      }}
    >
      <View style={row}>
        <Label strong size={15} fill text={actionLabel(a) + " · " + job().key} />
        <Button
          label="Cancel"
          on={() => {
            clear()
            s.preview.set(null)
          }}
        />
      </View>
      <If when={outdated()}>
        <Label
          color={colors().danger}
          text="This review changed. Cancel, check the latest drafts and submit again."
        />
      </If>
      <If when={job().change}>
        {(c) => (
          <Scroll style={{ maxHeight: 160 }} contentStyle={{ gap: 6 }}>
            <Label strong text={"Commit to " + job().branch + " · " + job().head?.slice(0, 9)} />
            <Label text={c().path + "  L" + c().start + "–" + c().end} />
            <Label
              code
              color={colors().deletion}
              text={c()
                .before.map((v) => "− " + v)
                .join("\n")}
            />
            <Label
              code
              color={c().after ? colors().addition : colors().danger}
              text={
                c().after
                  ? c()
                      .after.split("\n")
                      .map((v) => "+ " + v)
                      .join("\n")
                  : "Delete selected lines"
              }
            />
          </Scroll>
        )}
      </If>
      <If when={merge || review}>
        <Label
          color={colors().muted}
          text={
            "Commit " +
            job().head?.slice(0, 9) +
            (review
              ? "   ·   " +
                countText(job().drafts?.length || 0, "{count} inline comment", "{count} inline comments")
              : "   ·   This will merge into " + s.detail()?.base)
          }
        />
      </If>
      <If when={a === "Edit PR" || a === "Edit issue"}>
        <Field value={title.value()} change={title.change} placeholder="Title" />
      </If>
      <If when={metadata}>
        <Label
          color={colors().muted}
          text={
            "Replace current " +
            a.toLowerCase() +
            ". Leave empty to clear. " +
            (a === "Labels"
              ? "Use one label per line."
              : a === "Milestone"
                ? "Enter the milestone number."
                : "Separate usernames with commas.")
          }
        />
      </If>
      <If when={a === "Auto-merge stack"}>
        <Label
          color={colors().danger}
          strong
          text={
            "Enable " +
            job().target +
            " auto-merge for this PR AND all eligible PRs below it. GitHub can merge them without another confirmation."
          }
        />
        <Scroll style={{ maxHeight: 110 }}>
          <Each of={job().stack}>
            {(v) => <Label code text={v().split("@")[0] + " · " + v().split("@")[1].slice(0, 10)} />}
          </Each>
        </Scroll>
      </If>
      <If when={a === "Enable auto-merge" || a === "Join queue"}>
        <Label
          color={colors().danger}
          text={
            "This may merge automatically when ready. " +
            (job().target || "") +
            " · " +
            job().head?.slice(0, 9)
          }
        />
      </If>
      <If when={edit}>
        <Field
          id="action-body"
          multi={!reviewers && a !== "Milestone"}
          value={body.value()}
          change={body.change}
          placeholder={
            reviewers
              ? "GitHub usernames or team/slug, separated by commas"
              : metadata
                ? a
                : review
                  ? "Review summary"
                  : "Write a message…"
          }
        />
      </If>
      <If when={!edit && !merge}>
        <Label text={"Confirm this action on GitHub as @" + s.login() + "."} />
      </If>
      <View style={row}>
        <Label
          fill
          size={12}
          color={colors().muted}
          text={s.demo ? "Demo only · no GitHub writes" : "Using @" + s.login()}
        />
        <Button
          primary
          red={a.startsWith("Close") || a === "Request changes" || (metadata && !body.value().trim())}
          disabled={!ok()}
          id="confirm"
          label={confirmLabel(a, body.value())}
          on={send}
        />
      </View>
    </View>
  )
}
type Jump = { section: "Checks" | "Comments" }

function Discussion(props: { s: Store; jump: Jump | null }) {
  const pull = () => props.s.picked().type === "PullRequest"
  const checks = signal(false),
    comments = signal(true),
    filters = signal(false),
    newest = signal(true)
  let checksRef: import("nsh/types").ViewRef, commentsRef: import("nsh/types").ViewRef
  effect(() => {
    const target = props.jump?.section
    if (target === "Checks") {
      checks.set(true)
      checksRef?.reveal({ animated: false })
    } else if (target === "Comments") {
      comments.set(true)
      commentsRef?.reveal({ animated: false })
    }
  })
  const s = props.s
  let composer: import("nsh/types").ViewRef
  let composing = false
  const revealComposer = () => composer.reveal({ vertical: "nearest", animated: false })
  const i = s.picked,
    filter = signal("All")
  const original = signal(""),
    focus = signal(""),
    preview = signal(false)
  const events = () => {
    const matching = i().feedback.filter((e) =>
      focus()
        ? e.id === focus()
        : filter() === "All" || (filter() === "New" ? i().pending.includes(e.id) : !!e.root && !e.resolved),
    )
    return newest() ? matching : matching.reverse()
  }
  return (
    <View style={{ flexGrow: 1 }}>
      <Scroll
        style={{ flex: 1, minHeight: 120 }}
        contentStyle={{ paddingHorizontal: 20, paddingBottom: 22, gap: 4 }}
        scrollbar={scrollbar("Scroll discussion")}
      >
        <If when={pull()}>
          <SummaryDetails
            s={s}
            checks={checks()}
            toggle={() => checks.set(!checks())}
            checksRef={(node) => {
              checksRef = node
            }}
          >
            <Markdown description s={s} body={s.detail()?.body || i().description || ""} />
          </SummaryDetails>
          <View
            ref={(node) => {
              commentsRef = node
            }}
            style={wrap}
          >
            <Disclosure
              label={"Comments (" + i().feedback.length + ")"}
              open={comments()}
              toggle={() => comments.set(!comments())}
            />
            <If when={comments()}>
              <View style={{ ...wrap, marginStart: "auto", maxWidth: "100%" }}>
                <View
                  role="button"
                  focusable
                  accessibilityLabel="Filter comments"
                  accessibilityState={{ expanded: filters() }}
                  onPress={() => filters.set(!filters())}
                  focusVisibleStyle={focusRing()}
                  hoverStyle={{ backgroundColor: colors().pale }}
                  style={{
                    ...row,
                    gap: 5,
                    minHeight: 26,
                    paddingHorizontal: 5,
                    borderRadius: 5,
                    cursor: "pointer",
                  }}
                >
                  <Icon name="filter" />
                  <Label size={12} color={colors().muted} text={filter() === "All" ? "Filter" : filter()} />
                </View>
                <Sort newest={newest()} toggle={() => newest.set(!newest())} />
              </View>
            </If>
          </View>
        </If>
        <If when={!pull() || comments()}>
          <If when={!pull() || filters()}>
            <View
              role="tablist"
              accessibilityLabel="Discussion filters"
              style={{ ...wrap, paddingVertical: 8 }}
            >
              <Each of={["All", "New", "Unresolved"]}>
                {(f) => (
                  <Button
                    small
                    kind="tab"
                    label={f()}
                    active={filter() === f()}
                    on={() => {
                      focus.set("")
                      filter.set(f())
                    }}
                  />
                )}
              </Each>
              <If when={i().pending.length}>
                <Each of={[-1, 1]}>
                  {(step) => (
                    <Button
                      small
                      label={step() === 1 ? "Next new" : "Previous"}
                      on={() => {
                        const ids = i()
                          .feedback.filter((e) => i().pending.includes(e.id))
                          .map((e) => e.id)
                        if (!newest()) ids.reverse()
                        if (!ids.length) return
                        const n = ids.indexOf(focus())
                        focus.set(
                          ids[
                            n < 0 ? (step() > 0 ? 0 : ids.length - 1) : (n + step() + ids.length) % ids.length
                          ],
                        )
                        filter.set("New")
                      }}
                    />
                  )}
                </Each>
              </If>
            </View>
          </If>
          <If when={!pull() && filter() === "All" && i().description}>
            <View style={{ ...rule(), paddingBottom: 14, gap: 7 }}>
              <Label text="Description" strong />
              <View selectable>
                <Markdown s={s} body={s.detail()?.body || i().description || ""} />
              </View>
            </View>
          </If>
          <If when={!events().length && !s.loading() && !s.outcome()}>
            <Label
              color={colors().muted}
              text={
                !i().number
                  ? "Open GitHub to view this notification."
                  : filter() === "New"
                    ? "No new feedback."
                    : filter() === "Unresolved"
                      ? "No unresolved threads."
                      : "No feedback yet. Leave a comment to start the discussion."
              }
            />
            <If when={filter() !== "All"}>
              <Button
                label="Show all"
                on={() => {
                  focus.set("")
                  filter.set("All")
                }}
              />
            </If>
          </If>
          <Each of={events()}>
            {(e) => (
              <View style={{ ...rule(), paddingVertical: 13, gap: 8 }}>
                <View style={wrap}>
                  <Avatar name={e().who} />
                  <Label strong text={e().who} />
                  <Label text={e().kind + "  ·  " + age(e().time, s.now())} color={colors().muted} size={12} />
                  <If when={i().pending.includes(e().id)}>
                    <Pill text="New" />
                  </If>
                  <If when={e().resolved}>
                    <Pill text="Resolved" />
                  </If>
                  <If when={e().outdated}>
                    <Pill text="Outdated" tone="failure" />
                  </If>
                </View>
                <If when={e().path}>
                  <Label
                    text={(e().path || "") + (e().line ? "   L" + e().line : "")}
                    size={12}
                    code
                    color={colors().fileLink}
                  />
                </If>
                <If when={e().original}>
                  <View style={row}>
                    <Button
                      small
                      label={original() === e().id ? "Hide original" : "Show original"}
                      on={() => original.set(original() === e().id ? "" : e().id)}
                    />
                  </View>
                  <If when={original() === e().id}>
                    <View selectable style={{ padding: 9, backgroundColor: colors().pale }}>
                      <Label code text={e().original || ""} size={12} />
                    </View>
                  </If>
                </If>
                <If when={e().body}>
                  <View selectable>
                    <Markdown s={s} body={e().body} />
                  </View>
                </If>
                <View style={wrap}>
                  <If
                    when={
                      s.detail()?.state === "open" &&
                      s.detail()?.localBranch &&
                      suggestion(e(), s.detail()?.head)
                    }
                  >
                    <Button
                      small
                      label="Apply suggestion"
                      on={() => {
                        if (s.preview()) return
                        const change = suggestion(e(), s.detail()?.head)
                        if (!change) return
                        s.draft("Commit suggestion")
                        s.preview.set({ ...s.preview()!, change, branch: s.detail()?.localBranch })
                      }}
                    />
                  </If>
                  <If when={e().root}>
                    <Button small label="Reply" on={() => s.draft("Reply", "", String(e().root))} />
                  </If>
                  <If when={e().thread}>
                    <Button
                      small
                      label={e().resolved ? "Reopen thread" : "Resolve"}
                      on={() => s.draft(e().resolved ? "Reopen thread" : "Resolve", "", e().thread)}
                    />
                  </If>
                  <If when={i().pending.includes(e().id)}>
                    <Button
                      small
                      label="Seen"
                      on={() => {
                        focus.set("")
                        i().pending = i().pending.filter((id) => id !== e().id)
                        if (!i().pending.length) i().unread = false
                        s.touch()
                      }}
                    />
                  </If>
                  <Button small label="Permalink ↗" on={() => s.open(e().url)} />
                </View>
              </View>
            )}
          </Each>
        </If>
      </Scroll>
      <If when={i().number > 0 && !s.preview()}>
        <View
          ref={(node) => {
            composer = node
          }}
          onFocusIn={() => {
            composing = true
            revealComposer()
          }}
          onFocusOut={() => {
            composing = false
          }}
          onLayout={() => {
            if (composing) revealComposer()
          }}
          style={{ ...pad, gap: 8, borderTopWidth: 1, borderTopColor: colors().edge }}
        >
          <If
            when={preview()}
            else={
              <Field
                id="comment"
                multi
                value={i().note || ""}
                change={(v) => {
                  i().note = v
                  s.touch()
                }}
                placeholder="Leave a comment…"
              />
            }
          >
            <Scroll style={{ maxHeight: 110 }}>
              <Markdown s={s} body={i().note || ""} />
            </Scroll>
          </If>
          <View style={wrap}>
            <Button
              small
              label={preview() ? "Write" : "Preview"}
              disabled={!preview() && !i().note}
              on={() => preview.set(!preview())}
            />
            <Label grow size={11} color={colors().muted} text={i().note ? "Draft · local only" : ""} />
            <View style={{ marginStart: "auto", maxWidth: "100%" }}>
              <Button
                primary={!!i().note?.trim()}
                label="Comment"
                disabled={!i().note?.trim()}
                on={() => s.draft("Comment", i().note)}
              />
            </View>
          </View>
        </View>
      </If>
    </View>
  )
}
function Changes(props: { s: Store }) {
  const s = props.s
  const i = s.picked,
    filter = signal(""),
    unreviewed = signal(false),
    onlyReviewed = signal(false),
    suggest = signal(false),
    start = signal(""),
    line = signal(0),
    side = signal<"LEFT" | "RIGHT">("RIGHT"),
    note = signal(""),
    find = signal("")
  const basic = signal(false)
  let patchList: import("nsh/types").ListRef | undefined
  const comparison = signal<{ base: string; head: string; files: FileChange[] } | null>(null),
    comparing = signal(false)
  const incremental = () => !!comparison() && comparison()?.head === s.detail()?.head
  const files = () => (incremental() ? comparison()!.files : s.detail()?.files || []),
    file = () => files()[s.file()]
  async function compare() {
    if (comparing()) return
    if (incremental()) {
      comparison.set(null)
      changeFile(0)
      return
    }
    const item = i(),
      head = s.detail()?.head,
      base = item.seenHead
    if (!head || !base) return
    comparing.set(true)
    try {
      const result = await api("repos/" + item.repo + "/compare/" + base + "..." + head + "?per_page=1")
      if (s.picked() !== item || s.detail()?.head !== head) return
      if (result.data.merge_base_commit?.sha !== base)
        throw Error("History changed. Compare the full PR after a rebase.")
      if (!result.data.files?.length) throw Error("No files changed since Done.")
      comparison.set({ head, base, files: result.data.files })
      changeFile(0)
      filter.set("")
      unreviewed.set(false)
      onlyReviewed.set(false)
    } catch (e) {
      s.flash(message(e))
    } finally {
      comparing.set(false)
    }
  }
  const checked = (n: number) => {
    if (incremental()) return false
    const f = files()[n]
    return !!f && i().viewed?.[f.filename] === fileToken(f)
  }
  const visible = () =>
    files()
      .map((_, k) => k)
      .filter(
        (k) =>
          (!unreviewed() || !checked(k)) &&
          (!onlyReviewed() ||
            checked(k) ||
            hunkKeys(files()[k].patch || "").some((h) =>
              i().sections?.[files()[k].filename]?.includes(h),
            )) &&
          (files()[k].filename.toLowerCase().includes(filter().toLowerCase()) ||
            files()[k].patch?.toLowerCase().includes(filter().toLowerCase())),
      )
  const hunks = computed(() => hunkKeys(file()?.patch || ""))
  const reviewed = (section: number) =>
    !incremental() &&
    !!file() &&
    (checked(s.file()) || !!i().sections?.[file().filename]?.includes(hunks()[section]))
  const sectionVisible = (section: number) =>
    (!onlyReviewed() || reviewed(section)) && (!unreviewed() || !reviewed(section))
  const diff = computed(() =>
    lines(file()?.patch || "").filter(
      (l) =>
        sectionVisible(l.section) &&
        l.text.toLowerCase().includes(find().toLowerCase()),
    ),
  )
  function markHunk(section: number) {
    const f = file(),
      sections = (i().sections ??= {}),
      viewed = (i().viewed ??= {})
    const set = new Set(checked(s.file()) ? hunks() : sections[f.filename])
    if (reviewed(section)) set.delete(hunks()[section])
    else set.add(hunks()[section])
    sections[f.filename] = hunks().filter((h) => set.has(h))
    if (sections[f.filename].length === hunks().length) viewed[f.filename] = fileToken(f)
    else delete viewed[f.filename]
    s.touch()
    reconcileSelection()
  }
  const comments = () => i().feedback.filter((e) => !!e.path && e.path === file()?.filename)
  const showThreads = signal(false),
    source = signal("")
  // Different sides can share a line number. Keep drafts scoped to the exact
  // revision and destination, with independent plain text and suggestion buffers.
  const location = () => {
    const moving = s.moving()
    return JSON.stringify([
      "inline",
      i().key,
      s.detail()?.head,
      file().filename,
      side(),
      line(),
      moving,
      moving === null ? null : i().drafts[moving],
    ])
  }
  const noteKey = () => location() + (suggest() ? ":suggestion" : ":comment")
  function writeNote(value: string) {
    note.set(value)
    s.editors.set(noteKey(), value)
  }
  function loadNote() {
    const moving = s.moving()
    note.set(
      s.editors.get(noteKey()) ??
        (suggest()
          ? selectedLines()
              .map((l) => l.text.slice(1))
              .join("\n")
          : moving === null
            ? ""
            : i().drafts[moving]?.body || ""),
    )
  }
  function selectLine(
    l: ReturnType<typeof lines>[number],
    selectedSide: "LEFT" | "RIGHT" = l.next ? "RIGHT" : "LEFT",
    first?: number,
  ) {
    if (incremental() || !(l.next || l.old)) return
    invalidateReview(s)
    line.set(selectedSide === "RIGHT" ? l.next : l.old)
    side.set(selectedSide)
    if (first && first !== line()) s.editors.set(location() + ":start", String(first))
    start.set(s.editors.get(location() + ":start") || "")
    suggest.set(s.editors.get(location() + ":mode") === "suggestion")
    loadNote()
    if (basic()) {
      const index = diff().indexOf(l)
      if (index >= 0) patchList?.scrollToIndex({ index, viewPosition: 0.5, animated: false })
    }
  }
  function clearNote() {
    s.editors.delete(noteKey())
    s.editors.delete(location() + ":start")
    s.editors.delete(location() + ":mode")
  }
  function changeFile(k: number) {
    s.file.set(k)
    start.set("")
    suggest.set(false)
    line.set(0)
    note.set("")
    find.set("")
  }
  function clearFilters() {
    filter.set("")
    unreviewed.set(false)
    onlyReviewed.set(false)
    find.set("")
    if (!file() && files().length) changeFile(0)
  }
  function reconcileSelection() {
    const matches = visible()
    const current = s.file()
    // A review action can filter out the file or just the hunk being edited.
    // Leave its unsent text in s.editors, just like navigating away via Files.
    if (!matches.includes(current)) {
      changeFile(matches.find((k) => k > current) ?? matches[0] ?? current)
    } else if (line() && (onlyReviewed() || unreviewed())) {
      const selected = lines(file().patch || "").find((l) =>
        (side() === "LEFT" ? l.old : l.next) === line(),
      )
      if (!selected || !sectionVisible(selected.section)) line.set(0)
    }
  }
  function mark() {
    toggleViewed(i(), file())
    s.touch()
    reconcileSelection()
  }
  const rangeStart = () => Number(start() || line())
  const selectedLines = () =>
    lines(file()?.patch || "").filter((l) => {
      const n = side() === "LEFT" ? l.old : l.next
      return n && n >= rangeStart() && n <= line()
    })
  const validRange = () => {
    const ls = selectedLines()
    return (
      Number.isSafeInteger(rangeStart()) &&
      rangeStart() > 0 &&
      ls.length === line() - rangeStart() + 1 &&
      !!ls.length &&
      ls[0].section === ls[ls.length - 1].section
    )
  }
  function page(): ReviewPage {
    const f = file()
    const selected = line() && f && validRange() ? selectedLines().at(-1) : undefined
    return {
      scheme: colorScheme(),
      theme: s.theme(),
      files: visible().map((k) => {
        const { filename, status, additions, deletions } = files()[k]
        return { path: filename, status, additions, deletions, reviewed: checked(k) }
      }),
      path: f?.filename || "",
      previous: f?.previous_filename,
      patch: f?.patch,
      readOnly: incremental(),
      sections: hunks().map((_, n) => ({ reviewed: reviewed(n), visible: sectionVisible(n) })),
      selection: selected
        ? { section: selected.section, side: side(), start: rangeStart(), end: line() }
        : undefined,
    }
  }
  function add() {
    if (!validRange()) return
    invalidateReview(s)
    const index = s.moving()
    const draft = {
      path: file().filename,
      line: line(),
      side: side(),
      body: suggest() ? "```suggestion\n" + note() + "\n```" : note(),
      ...(rangeStart() !== line() ? { start: rangeStart() } : {}),
      commit: s.detail()!.head,
    }
    clearNote()
    if (index === null) i().drafts.push(draft)
    else i().drafts.splice(index, 1, draft)
    s.moving.set(null)
    start.set("")
    suggest.set(false)
    s.touch()
    line.set(0)
    note.set("")
    s.flash(index === null ? "Draft added to Review" : "Draft repositioned")
  }
  return (
    <View style={{ flexGrow: 1 }}>
      <If when={source()}>{(path) => <Source s={s} filename={path()} close={() => source.set("")} />}</If>
      <If when={!source()}>
        <If when={!line()}>
          <View style={{ ...wrap, ...pad }}>
            <Button small label="‹ All files" on={() => s.switchTab("Code")} />
            <View style={{ flex: 1, minWidth: 110 }}>
              <Field
                placeholder="Files or patch text"
                value={filter()}
                change={(v) => {
                  filter.set(v)
                  reconcileSelection()
                }}
              />
            </View>
            <Button
              disabled={incremental()}
              active={onlyReviewed()}
              label="Reviewed"
              on={() => {
                onlyReviewed.set(!onlyReviewed())
                unreviewed.set(false)
                reconcileSelection()
              }}
            />
            <Button
              disabled={incremental()}
              active={unreviewed()}
              label="Unreviewed"
              on={() => {
                onlyReviewed.set(false)
                unreviewed.set(!unreviewed())
                reconcileSelection()
              }}
            />
            <If when={i().seenHead && i().seenHead !== s.detail()?.head}>
              <Button
                disabled={comparing()}
                label={comparing() ? "Comparing…" : incremental() ? "Full PR" : "Since Done"}
                on={compare}
              />
            </If>
            <If when={!incremental()}>
              <Label
                size={12}
                text={files().filter((_, k) => checked(k)).length + " / " + files().length + " reviewed"}
                color={colors().muted}
              />
            </If>
          </View>
          <If
            when={
              s.diffReady() &&
              (incremental() ? files().length >= 300 : files().length !== s.detail()?.count)
            }
          >
            <Label
              color={colors().danger}
              text="Partial file list from GitHub. Check the full PR before approving."
            />
          </If>
          <If when={basic() || !visible().length}>
            <Scroll
              style={{ maxHeight: 130, ...rule() }}
              contentStyle={{ paddingHorizontal: 14, paddingBottom: 6 }}
            >
              <Each of={visible()}>
                {(k) => (
                  <View
                    role="button"
                    accessibilityState={{ selected: s.file() === k() }}
                    focusVisibleStyle={focusRing()}
                    onPress={() => changeFile(k())}
                    hoverStyle={{ backgroundColor: colors().pale }}
                    style={{
                      ...row,
                      backgroundColor: s.file() === k() ? colors().soft : colors().surface,
                      padding: 6,
                      borderRadius: 4,
                    }}
                  >
                    <Label text={s.file() === k() ? "›" : " "} color={colors().accent} strong />
                    <Label text={checked(k()) ? "✓" : "·"} color={colors().accent} />
                    <Label code fill color={colors().fileName} text={files()[k()]?.filename || ""} size={12} />
                    <Label text={"+" + files()[k()]?.additions} color={colors().addition} />
                    <Label text={"−" + files()[k()]?.deletions} color={colors().deletion} />
                  </View>
                )}
              </Each>
              <If when={!visible().length && !s.loading() && s.diffReady()}>
                <Label
                  color={colors().muted}
                  text={
                    filter()
                      ? `No files match “${filter()}”.`
                      : onlyReviewed()
                        ? "No reviewed files."
                        : unreviewed()
                          ? "No unreviewed files."
                          : "No files changed."
                  }
                />
                <If when={filter() || onlyReviewed() || unreviewed()}>
                  <Button label="Clear filters" on={clearFilters} />
                </If>
              </If>
            </Scroll>
          </If>
        </If>
        <If when={file() && visible().includes(s.file())}>
          <If
            when={!line()}
            else={
              <View style={{ ...row, paddingHorizontal: 14, paddingVertical: 6 }}>
                <Button small label="‹ Files" on={() => line.set(0)} />
                <Label code fill size={12} color={colors().fileName} text={file().filename} />
              </View>
            }
          >
            <View style={{ ...wrap, ...pad }}>
              <If when={file()?.status !== "removed"}>
                <Button label="Full file" on={() => source.set(file().filename)} />
              </If>
              <If when={basic()}>
                <View style={{ flex: 1, minWidth: 110 }}>
                  <Field placeholder="Search this patch" value={find()} change={find.set} />
                </View>
              </If>
              <Button
                small
                label={basic() ? "Tree view" : "Basic view"}
                on={() => {
                  find.set("")
                  basic.set(!basic())
                }}
              />
              <If when={comments().length > 0}>
                <Button
                  label={"Threads " + comments().length}
                  active={showThreads()}
                  on={() => showThreads.set(!showThreads())}
                />
              </If>
              <If when={!incremental()}>
                <Button
                  primary={!s.preview() && !checked(s.file())}
                  label={checked(s.file()) ? "Unmark file" : "Mark reviewed"}
                  on={mark}
                />
              </If>
            </View>
            <If when={showThreads() && comments().length > 0}>
              <Scroll style={{ maxHeight: 145, ...rule() }} contentStyle={{ ...pad, gap: 8 }}>
                <Each of={comments()}>
                  {(e) => (
                    <View style={{ gap: 4 }}>
                      <View style={wrap}>
                        <Label strong text={"L" + e().line + "   " + e().who} />
                        <If when={e().outdated}>
                          <Pill text="Outdated" tone="failure" />
                        </If>
                        <Button small label="Reply" on={() => s.draft("Reply", "", String(e().root))} />
                        <If when={e().thread}>
                          <Button
                            small
                            label={e().resolved ? "Reopen thread" : "Resolve"}
                            on={() => s.draft(e().resolved ? "Reopen thread" : "Resolve", "", e().thread)}
                          />
                        </If>
                      </View>
                      <Markdown s={s} body={e().body} />
                    </View>
                  )}
                </Each>
              </Scroll>
            </If>
          </If>
          <If
            when={basic()}
            else={
              <ReviewViewer
                page={page}
                fallback={() => basic.set(true)}
                act={(action) => {
                  if (action.type === "file") {
                    const k = files().findIndex((f) => f.filename === action.path)
                    if (k >= 0 && k !== s.file()) changeFile(k)
                  } else if (action.type === "clearFilters") clearFilters()
                  else if (action.type === "section") markHunk(action.section)
                  else selectLine(action.last, action.side, action.start)
                }}
              />
            }
          >
            <If when={!file()?.patch}>
              <Label text="Patch unavailable or binary. Open the file on GitHub." color={colors().muted} />
            </If>
            <If when={file()?.patch && !diff().length}>
              <Label
                color={colors().muted}
                text={find() ? `No lines match “${find()}”.` : "No sections match the review filters."}
              />
              <Button label="Clear filters" on={clearFilters} />
            </If>
            <List
              ref={(node) => {
                patchList = node
              }}
              each={diff()}
              estimatedItemSize={23}
              style={{ flex: 1, minHeight: 96 }}
            >
              {(l) => (
                <View
                  role={!incremental() && (l().next || l().old) ? "button" : undefined}
                  accessibilityLabel={
                    !incremental() && (l().next || l().old)
                      ? "Comment on " +
                        (l().next ? "right" : "left") +
                        " line " +
                        (l().next || l().old) +
                        " · " +
                        l().text
                      : undefined
                  }
                  focusable={!incremental() && !!(l().next || l().old)}
                  onPress={() => selectLine(l())}
                  focusVisibleStyle={focusRing()}
                  hoverStyle={{ backgroundColor: colors().lineHover }}
                  style={{
                    ...row,
                    gap: 6,
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    backgroundColor: l().text.startsWith("+")
                      ? colors().addedSurface
                      : l().text.startsWith("-")
                        ? colors().deletedSurface
                        : l().text.startsWith("@@")
                          ? colors().sectionSurface
                          : colors().surface,
                  }}
                >
                  <View style={{ width: 35 }}>
                    <Label code color={colors().muted} size={11} text={String(l().old || "")} />
                  </View>
                  <View style={{ width: 35 }}>
                    <Label code color={colors().muted} size={11} text={String(l().next || "")} />
                  </View>
                  <Label fill code size={12} text={l().text || " "} />
                  <If when={!incremental() && l().text.startsWith("@@")}>
                    <Button
                      small
                      label={reviewed(l().section) ? "Unmark section" : "Review section"}
                      on={() => markHunk(l().section)}
                    />
                  </If>
                </View>
              )}
            </List>
          </If>
          <If
            when={line() !== 0}
            else={
              <View style={pad}>
                <Label
                  text={
                    incremental()
                      ? "Read-only comparison. Switch to Full PR to comment."
                      : s.moving() !== null
                        ? "Select the new line for this draft. The original stays until you confirm."
                        : "Choose a line to start a review comment."
                  }
                  size={12}
                  color={colors().muted}
                />
              </View>
            }
          >
            <View
              ref={(node) => node.reveal({ vertical: "nearest", animated: false })}
              style={{ ...pad, gap: 6 }}
            >
              <View style={wrap}>
                <View style={{ flex: 1, minWidth: 100 }}>
                  <Field
                    id="start-line"
                    placeholder={"From line " + line()}
                    value={start()}
                    change={(v) => {
                      start.set(v)
                      s.editors.set(location() + ":start", v)
                    }}
                  />
                </View>
                <Label strong text={"to " + line() + " · " + side().toLowerCase()} />
                <If when={side() === "RIGHT" && s.moving() === null}>
                  <Button
                    label={suggest() ? "Plain comment" : "Suggest edit"}
                    disabled={!validRange()}
                    on={() => {
                      suggest.set(!suggest())
                      if (suggest()) s.editors.set(location() + ":mode", "suggestion")
                      else s.editors.delete(location() + ":mode")
                      loadNote()
                    }}
                  />
                </If>
              </View>
              <If when={!validRange()}>
                <Label color={colors().danger} text="Select a continuous range on the same side of this section." />
              </If>
              <Field
                multi
                value={note()}
                change={writeNote}
                placeholder={suggest() ? "Suggested replacement…" : "Comment on this line…"}
                id="inline"
              />
              <View style={row}>
                <Button
                  label={s.moving() !== null ? "Move draft" : "Add to review"}
                  primary={!s.preview()}
                  disabled={!validRange() || (!suggest() && !note().trim())}
                  on={add}
                />
                <Button
                  label="Cancel"
                  on={() => {
                    clearNote()
                    line.set(0)
                    s.moving.set(null)
                    note.set("")
                    suggest.set(false)
                  }}
                />
              </View>
            </View>
          </If>
        </If>
      </If>
    </View>
  )
}
function Review(props: { s: Store }) {
  const s = props.s
  const i = s.picked,
    d = s.detail
  const editKey = (k: number) => JSON.stringify(["draft", i().key, k, i().drafts[k]])
  const editing = signal(i().drafts.findIndex((_, k) => s.editors.has(editKey(k))))
  const body = signal(s.editors.get(editKey(editing())) || "")
  const removed = signal<{ draft: Draft; index: number }[]>([])
  function undoRemove() {
    const last = removed().at(-1)
    if (!last || s.sending() || editing() !== -1) return
    invalidateReview(s)
    i().drafts.splice(last.index, 0, last.draft)
    removed.set(removed().slice(0, -1))
    s.touch()
  }
  function finishEdit() {
    s.editors.delete(editKey(editing()))
    editing.set(-1)
  }
  const unresolved = computed(
    () =>
      new Set(
        i()
          .feedback.filter((e) => e.thread && !e.resolved)
          .map((e) => e.thread),
      ).size,
  )
  const stale = () => i().drafts.some((x) => x.commit !== d()?.head)
  return (
    <Scroll style={{ flex: 1 }} contentStyle={{ ...pad, gap: 14 }}>
      <Label
        color={colors().muted}
        text={countText(unresolved(), "{count} unresolved thread", "{count} unresolved threads")}
      />
      <Label strong size={15} text={"Pending comments · " + i().drafts.length} />
      <If when={removed().at(-1)}>
        {(last) => (
          <View style={wrap} ref={(node) => node.reveal({ vertical: "nearest", animated: false })}>
            <Label text={`Draft removed · ${last().draft.path} L${last().draft.line}`} />
            <Button label="Undo" disabled={!!s.sending() || editing() !== -1} on={undoRemove} />
          </View>
        )}
      </If>
      <Each of={i().drafts}>
        {(c, k) => (
          <View style={{ ...rule(), gap: 8, paddingBottom: 10 }}>
            <Label
              code
              text={c().path + "  L" + (c().start ? c().start + "–" : "") + c().line}
              color={colors().fileLink}
            />
            <If when={editing() === k()} else={<Label text={c().body} />}>
              <Field
                id="edit-draft"
                multi
                value={body()}
                change={(value) => {
                  s.editors.set(editKey(k()), value)
                  body.set(value)
                }}
                placeholder="Review comment"
              />
            </If>
            <View style={wrap}>
              <Button
                small
                primary={!s.preview() && editing() === k()}
                label={editing() === k() ? "Save draft" : "Edit draft"}
                disabled={!!s.sending() || (editing() !== -1 && (editing() !== k() || !body().trim()))}
                on={() => {
                  invalidateReview(s)
                  if (editing() === k()) {
                    finishEdit()
                    i().drafts[k()] = { ...c(), body: body() }
                    s.touch()
                  } else {
                    editing.set(k())
                    body.set(c().body)
                  }
                }}
              />
              <If when={editing() === k()}>
                <Button small label="Cancel edit" on={finishEdit} />
              </If>
              <Button
                small
                label="Reposition"
                disabled={!!s.sending() || editing() !== -1}
                on={() => {
                  invalidateReview(s)
                  s.moving.set(k())
                  s.file.set(Math.max(0, d()?.files.findIndex((f) => f.filename === c().path) ?? 0))
                  s.switchTab("Changes")
                }}
              />
              <Button
                small
                red
                label="Remove draft"
                disabled={!!s.sending() || editing() !== -1}
                on={() => {
                  invalidateReview(s)
                  s.moving.set(null)
                  const index = k()
                  const [draft] = i().drafts.splice(index, 1)
                  removed.set([...removed(), { draft, index }])
                  s.touch()
                }}
              />
            </View>
          </View>
        )}
      </Each>
      <If when={stale()}>
        <Label
          color={colors().danger}
          text="Code changed. Reposition outdated drafts on the current commit before submitting."
        />
      </If>
      <Field
        id="summary"
        multi
        placeholder="Review summary…"
        value={i().summary || ""}
        change={(v) => {
          invalidateReview(s)
          i().summary = v
          s.touch()
        }}
      />
      <View style={wrap}>
        <Each of={["Submit review", "Approve", "Request changes"] as Action[]}>
          {(a) => (
            <Button
              label={a()}
              primary={!s.preview() && editing() === -1 && a() === "Submit review"}
              disabled={
                !!s.sending() ||
                editing() !== -1 ||
                stale() ||
                d()?.state !== "open" ||
                (a() !== "Submit review" && s.login() === d()?.author)
              }
              on={() => s.draft(a(), i().summary)}
            />
          )}
        </Each>
      </View>
      <If when={d()?.stack?.length}>
        <Label strong text="PR stack" />
        <View style={wrap}>
          <Each of={d()?.stack}>
            {(entry) => (
              <Button label={entry().split("@")[0]} on={() => s.find(i().repo + entry().split("@")[0])} />
            )}
          </Each>
        </View>
      </If>
      <Label text={"Reviewers · " + (d()?.reviewers.join(", ") || "None requested")} color={colors().muted} />
      <View style={wrap}>
        <If when={d()?.state === "open"}>
          <If when={d()?.reviewers.length}>
            <Button label="Remove reviewers" on={() => s.draft("Remove reviewers")} />
          </If>
          <If when={d()?.updateBranch}>
            <Button label="Update branch" on={() => s.draft("Update branch")} />
          </If>
          <Button label="Request review" on={() => s.draft("Request review")} />
          <Button
            label={d()?.draft ? "Ready for review" : "Convert to draft"}
            on={() => s.draft(d()?.draft ? "Ready for review" : "Convert to draft")}
          />
          <Button label="Edit PR" on={() => s.draft("Edit PR", d()?.body)} />
          <Button red label="Close PR" on={() => s.draft("Close PR")} />
        </If>
        <If when={d()?.state === "closed"}>
          <Button label="Reopen PR" on={() => s.draft("Reopen PR")} />
        </If>
      </View>
      <If when={d()?.state === "open" && !d()?.draft}>
        <Label strong size={15} text={"Merge into " + d()?.base} />
        <Label
          text={[d()?.mergeable, d()?.decision, d()?.checks].filter(Boolean).join("  ·  ")}
          color={colors().muted}
        />
        <View style={wrap}>
          <If
            when={d()?.queue || d()?.queued}
            else={
              <Each of={d()?.methods || mergeActions}>
                {(a) => <Button label={actionLabel(a())} on={() => s.draft(a() as Action)} />}
              </Each>
            }
          >
            <Button
              label={d()?.queued ? "Leave queue" : "Join queue"}
              on={() => s.draft(d()?.queued ? "Leave queue" : "Join queue")}
            />
          </If>
          <If when={d()?.auto && d()?.stack?.length}>
            <Each of={d()?.methods || mergeActions}>
              {(m) => (
                <Button label={"Stack auto-merge · " + m()} on={() => s.draft("Auto-merge stack", "", m())} />
              )}
            </Each>
          </If>
          <If when={d()?.disableAuto}>
            <Button label="Disable auto-merge" on={() => s.draft("Disable auto-merge")} />
          </If>
          <If when={d()?.auto}>
            <Each of={d()?.methods || mergeActions}>
              {(method) => (
                <Button
                  label={"Auto-merge · " + method()}
                  on={() => s.draft("Enable auto-merge", "", method())}
                />
              )}
            </Each>
          </If>
        </View>
      </If>
    </Scroll>
  )
}
function Manage(props: { s: Store }) {
  const s = props.s
  const i = s.picked
  function local(fn: () => void) {
    fn()
    s.touch()
  }
  return (
    <Scroll style={{ flex: 1 }} contentStyle={{ ...pad, gap: 14 }}>
      <If when={i().type === "Issue" && i().number}>
        <View style={wrap}>
          <Pill text={i().state || "Issue"} />
          <Button
            label="Edit issue"
            disabled={!i().state}
            on={() => s.draft("Edit issue", i().description)}
          />
          <Button
            label={i().state === "closed" ? "Reopen issue" : "Close issue"}
            disabled={!i().state}
            on={() => s.draft(i().state === "closed" ? "Reopen issue" : "Close issue")}
          />
        </View>
      </If>
      <If when={i().meta}>
        {(m) => (
          <View style={{ gap: 8, ...rule(), paddingBottom: 12 }}>
            <View style={row}>
              <Button label="Labels" on={() => s.draft("Labels", m().labels.join("\n"))} />
              <Label fill text={m().labels.join(", ") || "None"} />
            </View>
            <View style={row}>
              <Button label="Assignees" on={() => s.draft("Assignees", m().assignees.join(", "))} />
              <Label fill text={m().assignees.join(", ") || "None"} />
            </View>
            <View style={row}>
              <Button label="Milestone" on={() => s.draft("Milestone", String(m().milestone || ""))} />
              <Label fill text={m().milestoneTitle || "None"} />
            </View>
          </View>
        )}
      </If>
      <Label text="Local inbox" size={15} strong />
      <View style={wrap}>
        <Button
          label={hasNew(i()) ? "Mark done locally" : "Mark unread"}
          on={() =>
            local(() => {
              if (hasNew(i())) acknowledge(i())
              else {
                i().unread = true
                i().done = false
              }
            })
          }
        />
        <Button
          label={i().later ? "Move up" : "Later"}
          on={() =>
            local(() => {
              i().later = !i().later
              if (i().later) {
                i().done = false
                i().unread = true
              }
            })
          }
        />
        <Button
          label={i().saved ? "Unsave" : "Save"}
          on={() => local(() => (i().saved = !i().saved))}
        />
        <Button
          label={i().pinned ? "Stop watching" : i().type === "Issue" ? "Watch issue" : "Watch PR"}
          on={() => local(() => (i().pinned = !i().pinned))}
        />
        <Button
          label={i().muted ? "Unmute locally" : "Mute locally"}
          on={() => local(() => (i().muted = !i().muted))}
        />
      </View>
      <Label text="Snooze" strong />
      <View style={wrap}>
        <Each of={[1, 4, 24, 168]}>
          {(h) => (
            <Button
              label={h() === 168 ? "1 week" : h() + "h"}
              on={() =>
                local(() => {
                  i().until = Date.now() + h() * 3600000
                  i().unread = true
                  i().done = false
                  s.flash("Snoozed")
                })
              }
            />
          )}
        </Each>
        <If when={i().until}>
          <Button label="Wake now" on={() => local(() => (i().until = 0))} />
        </If>
      </View>
      <If when={i().tid} else={<Label color={colors().muted} text="No matching GitHub notification thread." />}>
        <Label
          strong
          text={
            "GitHub notification · " + (i().githubMuted ? "Muted" : i().remoteUnread ? "Unread" : "Read")
          }
        />
        <Label color={colors().muted} text={"Reason · " + i().reason?.replaceAll("_", " ")} />
        <View style={wrap}>
          <Each
            of={
              ["Read on GitHub", "Done on GitHub", "Subscribe", "Unsubscribe", "Mute", "Unmute"] as Action[]
            }
          >
            {(a) => <Button label={a()} on={() => s.draft(a())} />}
          </Each>
        </View>
      </If>
      <Label
        text="Reading on GitHub keeps your local feedback queue. Done on GitHub also clears the displayed local updates."
        color={colors().muted}
      />
    </Scroll>
  )
}
function IssueHeader(props: { s: Store; small: boolean }) {
  const s = props.s,
    i = s.picked,
    expanded = signal(false)
  return (
    <View>
      <If when={props.small}>
        <View style={{ ...row, paddingHorizontal: 14, paddingVertical: 6 }}>
          <Label fill strong lines={1} text={i().title} />
          <Button label={expanded() ? "Hide details" : "Details"} on={() => expanded.set(!expanded())} />
        </View>
      </If>
      <If when={!props.small || expanded()}>
        <View style={{ ...pad, gap: 10 }}>
          <View style={wrap}>
            <View style={{ flex: 1, minWidth: 118 }}>
              <Label
                text={i().repo + (i().number ? "  #" + i().number : "")}
                size={13}
                color={colors().muted}
                strong
              />
            </View>
            <If when={!s.tabs().includes(s.selection())}>
              <Button small label="Keep tab" on={s.keep} />
            </If>
            <Button small label="‹" disabled={s.position() <= 0} on={() => s.goHistory(-1)} />
            <Button
              small
              label="›"
              disabled={s.position() >= s.history().length - 1}
              on={() => s.goHistory(1)}
            />
            <Button small label="Reload" on={() => s.refresh(i())} />
            <Button small label="GitHub ↗" on={() => s.open(i().url)} />
            <Button
              label={i().saved ? "Unsave" : "Save"}
              on={() => {
                i().saved = !i().saved
                s.touch()
              }}
            />
            <Button
              primary={!s.preview() && !(s.tab() === "Discussion" && i().note?.trim())}
              label={i().done ? "Restore" : "Done"}
              on={() => s.done(i())}
            />
          </View>
          <Label text={i().title} strong size={20} />
        </View>
      </If>
      <View
        role="tablist"
        accessibilityLabel="Conversation"
        style={{ ...wrap, ...rule(), paddingHorizontal: 14, paddingBottom: 8 }}
      >
        <Each of={["Discussion", "Manage"]}>
          {(t) => (
            <Button
              small
              kind="tab"
              active={s.tab() === t()}
              label={t()}
              on={() => {
                expanded.set(false)
                s.switchTab(t())
              }}
            />
          )}
        </Each>
      </View>
    </View>
  )
}

export function Reader(props: { s: Store }) {
  const s = props.s
  const i = s.picked,
    d = s.detail
  const pull = () => i().type === "PullRequest"
  const newest = signal(true),
    jump = signal<Jump | null>(null)
  effect(() => {
    if (s.tab() !== "Discussion") jump.set(null)
  })
  function showSection(section: Jump["section"]) {
    s.switchTab("Discussion")
    jump.set({ section })
  }
  const small = signal(false)
  return (
    <Scroll
      style={{ flex: 1, backgroundColor: colors().surface }}
      scrollbar={scrollbar("Scroll conversation")}
      testID="reader"
      onLayout={({ bounds }) => small.set(bounds.size.height < 550 || bounds.size.width < 500)}
      contentStyle={{ flexGrow: 1 }}
    >
      <If when={pull()} else={<IssueHeader s={s} small={small()} />}>
        <PullHeader
          s={s}
          compact={small()}
          showComments={() => showSection("Comments")}
          showChecks={() => showSection("Checks")}
          newest={newest()}
          sort={() => newest.set(!newest())}
        />
      </If>
      <If when={s.loading() || s.outcome() || d()?.warning}>
        <View style={{ padding: 10, backgroundColor: colors().pale }}>
          <If when={s.outcome() && pull() && !s.loading()}>
            <Button label="Retry" on={() => s.refresh(i())} />
          </If>
          <Label
            color={s.loading() ? colors().accent : colors().danger}
            text={s.loading() || s.outcome() || d()?.warning || ""}
          />
        </View>
      </If>
      <View style={{ flexGrow: 1, minHeight: 165 }}>
        <If when={s.tab() === "Discussion"}>
          <Discussion s={s} jump={jump()} />
        </If>
        <If when={s.tab() === "Manage"}>
          <Manage s={s} />
        </If>
        <If when={d()}>
          <If when={s.tab() === "Code"}>
            <Files s={s} />
          </If>
          <If when={s.tab() === "Changes" && s.diffReady()}>
            <Each of={[d()?.head]}>{() => <Changes s={s} />}</Each>
          </If>
          <If when={s.tab() === "Review"}>
            <Review s={s} />
          </If>
          <If when={s.tab() === "Timeline" || s.tab() === "Commits"}>
            <Each of={[d()?.head]}>
              {() => <Commits s={s} timeline={s.tab() === "Timeline"} newest={newest()} />}
            </Each>
          </If>
          <If when={s.tab() === "Artifacts"}>
            <Each of={[d()?.head]}>{() => <Artifacts s={s} />}</Each>
          </If>
        </If>
      </View>
      <Each of={s.preview() ? [s.preview()!.uid] : []}>{() => <Confirm s={s} />}</Each>
    </Scroll>
  )
}
