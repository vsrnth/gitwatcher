import type { JSX } from "nsh/types"
import {
  Canvas,
  Clipboard,
  Path2D,
  Text,
  View,
  Scroll,
  List,
  signal,
  cleanup,
  fontScale,
  computed,
} from "nsh"
import { Tooltip } from "nsh/base"
import {
  colors,
  Button,
  Label,
  Pill,
  checkTone,
  focusRing,
  pad,
  row,
  rule,
  wrap,
} from "./ui"
import { age, fileToken, hunkKeys, type FileChange, type Item } from "./model"
import { message, type Store } from "./store"
import { artifacts, type Artifact } from "./github"
import { countText } from "./countText"

const paths = {
  external: "M9 2h5v5M14 2 7 9M6 3H2v11h11v-4",
  comment: "M2 2.5h12v9H6l-4 3Z",
  merged:
    "M3 5v6M3 5q0 7 8 7M5 3a2 2 0 1 1-4 0 2 2 0 1 1 4 0M5 13a2 2 0 1 1-4 0 2 2 0 1 1 4 0M15 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  branch:
    "M3 10V5m0 5c0-5 9 0 9-5M5 3a2 2 0 1 1-4 0 2 2 0 1 1 4 0M5 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M14 3a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  file: "M3 1.5h6l4 4v9H3ZM9 2v4h4M6 9h4M6 12h2",
  check: "M14.5 8a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM5 8l2 2 4-4",
  down: "M4 6l4 4 4-4",
  right: "M6 4l4 4-4 4",
  people: "M9 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M1 14v-1q0-3 5-3t5 3v1M11 2q4 3 0 6M13 10q2 1 2 4",
  tag: "M2 2h6l6.5 6.5-6 6L2 8ZM6 5.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0",
  sort: "M5 2v12M2 5l3-3 3 3M11 2v12M8 11l3 3 3-3",
  filter: "M1 4h14M4 8h8M6 12h4",
}
export function Icon(p: { name: keyof typeof paths; color?: string }) {
  return (
    <Canvas
      accessible={false}
      style={{ width: 14 * fontScale(), height: 14 * fontScale(), flexShrink: 0 }}
      draw={(ctx, { width }) => {
        ctx.scale(width / 16, width / 16)
        ctx.lineWidth = 1.35
        ctx.lineCap = "round"
        ctx.lineJoin = "round"
        ctx.strokeStyle = p.color || colors().muted
        ctx.stroke(new Path2D(paths[p.name]))
      }}
    />
  )
}

export function Avatar(p: { name: string; small?: boolean }) {
  const size = () => (p.small ? 20 : 28) * fontScale()
  return (
    <View
      style={{
        width: size(),
        height: size(),
        borderRadius: size() / 2,
        flexShrink: 0,
        backgroundColor: colors().soft,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Label text={p.name.slice(0, p.small ? 1 : 2).toUpperCase()} size={11} strong color={colors().accent} />
    </View>
  )
}

export function Stats(p: { additions: number; deletions: number }) {
  return (
    <View style={{ ...row, gap: 5 }}>
      <Label code size={12} color={colors().addition} text={"+" + p.additions} />
      <Label code size={12} color={colors().deletion} text={"−" + p.deletions} />
    </View>
  )
}

export function ago(time: string, now: number) {
  const value = age(time, now)
  return value && value !== "now" ? value + " ago" : value
}

const plain = { ...row, gap: 5, minHeight: 26, maxWidth: "100%", cursor: "pointer", borderRadius: 5 } as const
const hover = () => ({ backgroundColor: colors().hover })
const outlined = () => ({ ...plain, borderWidth: 1, borderColor: colors().edge, paddingHorizontal: 8, borderRadius: 8 })
export function Hint(p: { text: string; end?: boolean }) {
  return (
    <Tooltip
      placement="bottom"
      align={p.end ? "end" : "center"}
      style={{ backgroundColor: colors().ink, borderRadius: 6, paddingHorizontal: 9, paddingVertical: 6 }}
    >
      <Label text={p.text} color={colors().onInverse} />
    </Tooltip>
  )
}

export function Disclosure(p: { label: string; open: boolean; toggle: () => void }) {
  return (
    <View
      role="button"
      focusable
      accessibilityLabel={p.label}
      accessibilityState={{ expanded: p.open }}
      style={{ ...plain, alignSelf: "flex-start" }}
      hoverStyle={hover()}
      focusVisibleStyle={focusRing()}
      onPress={p.toggle}
    >
      <Label text={p.label} strong color={colors().muted} />
      <Icon name={p.open ? "down" : "right"} />
    </View>
  )
}

export function Sort(p: { newest: boolean; toggle: () => void }) {
  const label = () => (p.newest ? "Newest first" : "Oldest first")
  return (
    <View
      role="button"
      focusable
      accessibilityLabel={label()}
      onPress={p.toggle}
      style={plain}
      hoverStyle={hover()}
      focusVisibleStyle={focusRing()}
    >
      <Icon name="sort" />
      <Label text={label()} color={colors().muted} size={12} />
    </View>
  )
}

export function PullHeader(p: {
  s: Store
  compact: boolean
  showComments: () => void
  showChecks: () => void
  newest: boolean
  sort: () => void
}) {
  const s = p.s,
    i = s.picked,
    d = s.detail
  const expanded = signal(false),
    more = signal(false),
    checkout = signal(false)
  const details = () => !p.compact || expanded()
  const author = () => d()?.author || i().author || ""
  const state = () => {
    const value = d()?.state || i().state
    if (value === "open" && (d()?.draft ?? i().draft)) return "Draft"
    return value ? value[0].toUpperCase() + value.slice(1) : ""
  }
  const reviewVisible = () => state() === "Open" || state() === "Draft" || !!i().drafts.length || !details()
  const stateColor = () =>
    state() === "Merged"
      ? colors().merged
      : state() === "Open"
        ? colors().success
        : state() === "Closed"
          ? colors().danger
          : colors().muted
  const totals = computed(() => {
    const detail = d()
    if (!detail) return null
    if (detail.additions != null && detail.deletions != null)
      return { additions: detail.additions, deletions: detail.deletions }
    if (detail.count !== detail.files.length) return null
    return detail.files.reduce(
      (total, file) => ({
        additions: total.additions + file.additions,
        deletions: total.deletions + file.deletions,
      }),
      { additions: 0, deletions: 0 },
    )
  })
  const command = () => "gh pr checkout " + i().number
  async function copy(value: string) {
    checkout.set(false)
    try {
      if ((await Clipboard.writeText(value)) !== "failed") return s.flash("Checkout command copied")
    } catch {}
    s.flash("Could not copy. Select the checkout command and copy it manually.")
  }
  function go(tab: string) {
    reveal(() => s.switchTab(tab))
  }
  function reveal(section: () => void) {
    more.set(false)
    checkout.set(false)
    expanded.set(false)
    section()
  }
  const current = () =>
    s.tab() === "Discussion" ? "Summary" : ["Changes", "Commits"].includes(s.tab()) ? "Code" : s.tab()
  const checks = () => d()?.checks || ""
  const checkLabel = () => {
    switch (checkTone(checks())) {
      case "success":
        return "All checks passed"
      case "failure":
        return "Checks failed"
      case "pending":
        return "Checks pending"
      default:
        return checks() === "Unknown" ? "Checks unavailable" : checks()
    }
  }
  return (
    <View>
      <View style={{ ...rule(), paddingHorizontal: 18, paddingVertical: details() ? 12 : 6, gap: 8 }}>
        <View style={wrap}>
          <If when={details()} else={<Label fill strong lines={1} text={i().title} />}>
            <View style={{ ...wrap, gap: 4, maxWidth: "100%" }}>
              <Label color={colors().muted} text={i().repo} grow />
              <View
                role="link"
                focusable
                accessibilityLabel={"Open #" + i().number + " on GitHub"}
                tooltip={<Hint text="Open on GitHub" />}
                onPress={() => s.open(i().url)}
                style={plain}
                hoverStyle={hover()}
                focusVisibleStyle={focusRing()}
              >
                <Text
                  style={{ fontSize: 13, fontWeight: 600, color: stateColor() }}
                  hoverStyle={{ textDecorationLine: "underline" }}
                >
                  {"#" + i().number}
                </Text>
                <Icon name="external" color={stateColor()} />
              </View>
            </View>
          </If>
          <View style={{ ...wrap, marginStart: "auto", maxWidth: "100%" }}>
            <If when={p.compact}>
              <Button
                small
                label={expanded() ? "Hide details" : "Details"}
                on={() => expanded.set(!expanded())}
              />
            </If>
            <If when={details()}>
              <View
                role="button"
                focusable
                accessibilityLabel={"Show comments (" + i().feedback.length + ")"}
                style={{ ...plain, paddingHorizontal: 4 }}
                hoverStyle={hover()}
                focusVisibleStyle={focusRing()}
                onPress={() => reveal(p.showComments)}
              >
                <Icon name="comment" />
                <Label text={String(i().feedback.length)} />
              </View>
              <If when={state()}>
                <View style={{ ...outlined(), cursor: "default" }}>
                  <Icon name={state() === "Merged" ? "merged" : "branch"} color={stateColor()} />
                  <Label text={state()} color={stateColor()} strong />
                </View>
              </If>
              <View
                role="button"
                focusable
                accessibilityLabel="Check out"
                accessibilityState={{ expanded: checkout() }}
                onPress={() => {
                  more.set(false)
                  checkout.set(!checkout())
                }}
                style={outlined()}
                hoverStyle={hover()}
                focusVisibleStyle={focusRing()}
              >
                <Icon name="branch" />
                <Label text="Check out" />
                <Icon name="down" />
              </View>
            </If>
            <If when={d() && reviewVisible()}>
              <Button
                small
                active={s.tab() === "Review"}
                label={"Review" + (i().drafts.length ? " " + i().drafts.length : "")}
                on={() => go("Review")}
              />
            </If>
            <If when={details()}>
              <Button
                primary={
                  !s.preview() &&
                  !["Changes", "Code", "Review"].includes(s.tab()) &&
                  !(s.tab() === "Discussion" && i().note?.trim())
                }
                label={i().done ? "Restore" : "Done"}
                on={() => s.done(i())}
              />
            </If>
            <View
              role="button"
              focusable
              accessibilityLabel="More actions"
              accessibilityState={{ expanded: more() }}
              onPress={() => {
                checkout.set(false)
                more.set(!more())
              }}
              style={{ ...plain, paddingHorizontal: 5, backgroundColor: more() ? colors().soft : undefined }}
              hoverStyle={hover()}
              focusVisibleStyle={focusRing()}
              tooltip={<Hint text="More actions" end />}
            >
              <Label text="•••" color={colors().muted} size={12} />
            </View>
          </View>
        </View>
        <If when={more()}>
          <View style={{ ...wrap, backgroundColor: colors().pale, borderRadius: 8, padding: 4 }}>
            <Button small label="Manage" on={() => go("Manage")} />
            <If when={d() && !reviewVisible()}>
              <Button small label="Review" on={() => go("Review")} />
            </If>
            <Button
              small
              label={i().saved ? "Unsave" : "Save"}
              on={() => {
                i().saved = !i().saved
                s.touch()
              }}
            />
            <If when={!s.tabs().includes(s.selection())}>
              <Button small label="Keep tab" on={s.keep} />
            </If>
            <Button small label="Back" disabled={s.position() <= 0} on={() => s.goHistory(-1)} />
            <Button
              small
              label="Forward"
              disabled={s.position() >= s.history().length - 1}
              on={() => s.goHistory(1)}
            />
            <Button
              small
              label="Reload"
              on={() => {
                more.set(false)
                s.refresh(i())
              }}
            />
          </View>
        </If>
        <If when={checkout() && details()}>
          <View style={{ ...wrap, padding: 6, borderRadius: 8, backgroundColor: colors().pale }}>
            <Button label="Copy checkout command" on={() => copy(command())} />
            <Button label="Copy with repository" on={() => copy(command() + " --repo " + i().repo)} />
          </View>
        </If>
        <If when={details()}>
          <Label text={i().title} strong size={18} />
          <View style={wrap}>
            <If when={author()}>
              <Avatar name={author()} small />
              <Label text={author()} strong />
            </If>
            <If when={d()?.updatedAt || i().updated}>
              <Label text={"·  updated " + ago(d()?.updatedAt || i().updated, s.now())} color={colors().muted} />
            </If>
            <View selectable style={{ marginStart: "auto", maxWidth: "100%" }}>
              <Label code color={colors().muted} text={command()} size={12} />
            </View>
          </View>
          <If when={d()}>
            <View style={{ ...wrap, marginTop: 4 }}>
              <Label
                grow
                code
                color={colors().muted}
                text={d()?.base + "  ←  " + (d()?.localBranch || d()?.branch)}
                size={12}
              />
              <View
                role="button"
                focusable
                accessibilityLabel="Show changed files"
                onPress={() => go("Code")}
                hoverStyle={hover()}
                focusVisibleStyle={focusRing()}
                style={{ ...plain, marginStart: "auto", flexWrap: "wrap" }}
              >
                <Icon name="file" />
                <Label
                  color={colors().muted}
                  size={12}
                  text={countText(d()?.count || 0, "{count} file", "{count} files")}
                />
                <If when={totals()}>
                  {(n) => <Stats additions={n().additions} deletions={n().deletions} />}
                </If>
              </View>
            </View>
          </If>
          <If when={i().seenHead && i().head !== i().seenHead}>
            <Label color={colors().accent} text="New commits since you marked this done" />
          </If>
        </If>
      </View>
      <View style={{ ...wrap, ...rule(), paddingHorizontal: 16, paddingVertical: 8 }}>
        <View
          role="tablist"
          accessibilityLabel="Pull request"
          style={{ ...wrap, gap: 2, maxWidth: "100%", backgroundColor: colors().pale, padding: 3, borderRadius: 9 }}
        >
          <Each of={["Summary", "Timeline", "Code", "Artifacts"]}>
            {(t) => (
              <View
                role="tab"
                focusable
                accessibilityLabel={t()}
                accessibilityState={{ selected: current() === t() }}
                style={{
                  ...plain,
                  paddingHorizontal: p.compact ? 6 : 10,
                  paddingVertical: 4,
                  borderRadius: 6,
                  backgroundColor: current() === t() ? colors().surface : "transparent",
                }}
                focusVisibleStyle={focusRing()}
                hoverStyle={hover()}
                onPress={() => go(t() === "Summary" ? "Discussion" : t())}
              >
                <Label
                  text={t()}
                  strong
                  color={current() === t() ? colors().accent : colors().muted}
                  size={p.compact ? 13 : 14}
                />
              </View>
            )}
          </Each>
        </View>
        <If when={current() === "Summary" && checks()}>
          <View
            role="button"
            focusable
            accessibilityLabel={checkLabel()}
            style={{ ...plain, marginStart: "auto" }}
            onPress={() => reveal(p.showChecks)}
            hoverStyle={hover()}
            focusVisibleStyle={focusRing()}
          >
            <If when={checkTone(checks()) === "success"}>
              <Icon name="check" color={colors().success} />
            </If>
            <Label
              text={checkLabel()}
              size={12}
              color={checkTone(checks()) === "failure" ? colors().danger : colors().muted}
            />
          </View>
        </If>
        <If when={current() === "Timeline"}>
          <View style={{ ...wrap, marginStart: "auto", maxWidth: "100%" }}>
            <Icon name="comment" />
            <Label text={String(i().feedback.length)} color={colors().muted} />
            <If when={d()?.commits.length}>
              <Label
                text={"·  " + countText(d()?.commits.length || 0, "{count} commit", "{count} commits")}
                color={colors().muted}
              />
            </If>
            <Sort newest={p.newest} toggle={p.sort} />
          </View>
        </If>
        <If when={["Review", "Manage"].includes(current())}>
          <Label strong text={current()} color={colors().accent} />
        </If>
      </View>
    </View>
  )
}

export function SummaryDetails(p: {
  s: Store
  children: JSX.Element
  checks: boolean
  toggle: () => void
  checksRef: (node: import("nsh/types").ViewRef) => void
}) {
  const s = p.s,
    d = s.detail
  const meta = () => d()?.meta || s.picked().meta
  const description = signal(true)
  return (
    <View style={{ gap: 12, paddingVertical: 12 }}>
      <If when={d()}>
        <View style={{ gap: 4 }}>
          <View style={wrap}>
            <View style={{ ...row, minWidth: 100 * fontScale(), maxWidth: "100%" }}>
              <Icon name="people" />
              <Label text="Reviewers" color={colors().muted} />
            </View>
            <Label grow text={d()?.reviewers.join(", ") || "None"} />
            <If when={d()?.state === "open"}>
              <Button
                small
                label="Request review"
                disabled={!!s.preview()}
                on={() => s.draft("Request review")}
              />
            </If>
          </View>
          <View style={wrap}>
            <View style={{ ...row, minWidth: 100 * fontScale(), maxWidth: "100%" }}>
              <Icon name="tag" />
              <Label text="Labels" color={colors().muted} />
            </View>
            <Label grow text={meta()?.labels.join(", ") || "None"} />
            <If when={meta()}>
              <Button
                small
                label="Edit labels"
                disabled={!!s.preview()}
                on={() => s.draft("Labels", meta()?.labels.join("\n"))}
              />
            </If>
          </View>
        </View>
      </If>
      <View style={{ gap: 6 }}>
        <Disclosure label="Description" open={description()} toggle={() => description.set(!description())} />
        <If when={description()}>
          <If
            when={d()?.body || s.picked().description}
            else={
              <Label color={colors().muted} text={s.loading() ? "Loading description…" : "No description provided."} />
            }
          >
            <View selectable>{p.children}</View>
          </If>
        </If>
      </View>
      <If when={d()}>
        <View ref={p.checksRef} style={{ gap: 8 }}>
          <Disclosure label="Checks" open={p.checks} toggle={p.toggle} />
          <If when={p.checks}>
            <Label text={[d()?.checks, d()?.decision, d()?.mergeable].filter(Boolean).join("  ·  ")} strong />
            <Each of={d()?.checksList}>
              {(c) => (
                <View style={{ ...wrap, ...rule(), paddingBottom: 8 }}>
                  <Label text={c().name} grow />
                  <Pill text={c().state} tone={checkTone(c().state)} />
                  <If when={c().url?.startsWith("https://github.com/")}>
                    <Button small label="Details ↗" on={() => s.open(c().url!)} />
                  </If>
                </View>
              )}
            </Each>
          </If>
        </View>
      </If>
    </View>
  )
}

export function toggleViewed(item: Item, file: FileChange) {
  const viewed = (item.viewed ??= {}),
    sections = (item.sections ??= {})
  if (viewed[file.filename] === fileToken(file)) {
    delete viewed[file.filename]
    delete sections[file.filename]
  } else {
    viewed[file.filename] = fileToken(file)
    sections[file.filename] = hunkKeys(file.patch || "")
  }
}

export function Files(p: { s: Store }) {
  const s = p.s
  const files = () => s.detail()?.files || []
  const viewed = (file: FileChange) => s.picked().viewed?.[file.filename] === fileToken(file)
  function inspect(n: number) {
    s.file.set(n)
    s.switchTab("Changes")
  }
  return (
    <View style={{ flexGrow: 1 }}>
      <View style={{ ...wrap, ...rule(), paddingHorizontal: 16, paddingVertical: 6 }}>
        <View
          role="button"
          focusable
          accessibilityLabel="All commits"
          style={{ ...plain, paddingHorizontal: 8, backgroundColor: colors().pale }}
          hoverStyle={hover()}
          focusVisibleStyle={focusRing()}
          onPress={() => s.switchTab("Commits")}
        >
          <Label text="All commits" size={12} strong />
          <Icon name="down" />
        </View>
        <If when={s.diffReady()}>
          <Label
            text={
              countText(files().length, "{count} file", "{count} files") +
              "  ·  " +
              files().filter(viewed).length +
              " / " +
              files().length +
              " viewed"
            }
            size={12}
            color={colors().muted}
          />
          <If when={files().length}>
            <View style={{ marginStart: "auto" }}>
              <Button small label="Open diff" on={() => inspect(s.file() < files().length ? s.file() : 0)} />
            </View>
          </If>
        </If>
      </View>
      <If when={s.diffReady() && files().length !== s.detail()?.count}>
        <Label
          color={colors().danger}
          text="Partial file list from GitHub. Check the full PR before approving."
        />
      </If>
      <If when={s.diffReady() && !s.detail()?.count}>
        <View style={pad}>
          <Label text="No files changed." color={colors().muted} />
        </View>
      </If>
      <List each={files()} estimatedItemSize={36} style={{ flex: 1, minHeight: 130 }}>
        {(f, k) => (
          <View
            style={{ ...wrap, paddingHorizontal: 14, paddingVertical: 2 }}
            hoverStyle={{ backgroundColor: colors().rowHover }}
          >
            <View
              role="button"
              focusable
              accessibilityLabel={"Open diff for " + f().filename + " · " + f().status}
              onPress={() => inspect(k())}
              style={{ ...plain, flex: 1, minWidth: 108, gap: 9, paddingVertical: 6 }}
              focusVisibleStyle={focusRing()}
            >
              <Icon name="right" />
              <View
                style={{
                  borderRadius: 4,
                  borderWidth: 1.5,
                  borderColor: colors().modification,
                  alignItems: "center",
                  justifyContent: "center",
                  width: 16,
                  height: 16,
                }}
              >
                <Label
                  strong
                  color={colors().modification}
                  size={11}
                  text={
                    f().status === "added"
                      ? "+"
                      : f().status === "removed"
                        ? "−"
                        : f().status === "renamed"
                          ? "→"
                          : "•"
                  }
                />
              </View>
              <Label fill color={colors().fileName} text={f().filename} />
            </View>
            <View style={{ ...wrap, marginStart: "auto", maxWidth: "100%" }}>
              <Stats additions={f().additions} deletions={f().deletions} />
              <View
                role="checkbox"
                focusable
                accessibilityLabel={"Viewed " + f().filename}
                accessibilityState={{ checked: viewed(f()) }}
                onPress={() => {
                  toggleViewed(s.picked(), f())
                  s.touch()
                }}
                style={{ ...plain, paddingHorizontal: 5 }}
                focusVisibleStyle={focusRing()}
                hoverStyle={hover()}
              >
                <View
                  style={{
                    width: 16 * fontScale(),
                    height: 16 * fontScale(),
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: 4,
                    borderWidth: 1,
                    borderColor: viewed(f()) ? colors().accent : colors().fieldBorder,
                    backgroundColor: viewed(f()) ? colors().accent : colors().surface,
                  }}
                >
                  <If when={viewed(f())}>
                    <Label strong size={12} text="✓" color={colors().onAccent} />
                  </If>
                </View>
                <Label text="Viewed" size={12} color={colors().muted} />
              </View>
            </View>
          </View>
        )}
      </List>
    </View>
  )
}

export function Artifacts(p: { s: Store }) {
  const s = p.s,
    repo = s.picked().repo,
    head = s.detail()!.head
  const files = signal<Artifact[]>([]),
    loading = signal(true),
    error = signal("")
  let disposed = false
  cleanup(() => {
    disposed = true
  })
  async function load() {
    loading.set(true)
    error.set("")
    try {
      const result = s.demo ? [] : await artifacts(repo, head, () => disposed)
      if (!disposed) files.set(result)
    } catch (e) {
      if (!disposed) error.set(message(e))
    } finally {
      if (!disposed) loading.set(false)
    }
  }
  void load()
  return (
    <Scroll style={{ flex: 1 }} contentStyle={{ ...pad, gap: 10 }}>
      <If when={loading()}>
        <Label color={colors().muted} text="Loading workflow artifacts…" />
      </If>
      <If when={error()}>
        <Label color={colors().danger} text={error()} />
        <View style={row}>
          <Button label="Try again" on={load} />
        </View>
      </If>
      <If when={!loading() && !error() && !files().length}>
        <Label color={colors().muted} text="No workflow artifacts for this commit." />
      </If>
      <Each of={files()}>
        {(f) => (
          <View style={{ ...wrap, ...rule(), paddingBottom: 10 }}>
            <Icon name="file" />
            <Label grow strong text={f().name} />
            <Label color={colors().muted} text={Math.ceil(f().size / 1024) + " KB"} />
            <If when={f().expired} else={<Button label="Download ↗" on={() => s.open(f().url)} />}>
              <Pill text="Expired" />
            </If>
          </View>
        )}
      </Each>
    </Scroll>
  )
}
