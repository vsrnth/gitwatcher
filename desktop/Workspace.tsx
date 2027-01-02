import { Settings } from "./Settings"
import { Repos } from "./Repos"
import {
  Image,
  View,
  Scroll,
  List,
  signal,
  computed,
  effect,
  keymap,
  cleanup,
  windowSize,
  fontScale,
} from "nsh"
import { editor, type Store } from "./store"
import { Hint } from "./PullRequest"
import { Reader } from "./Review"
import { actionLabel } from "./copy"
import { countText } from "./countText"
import {
  colors,
  Theme,
  Button,
  Label,
  Field,
  focusRing,
  scrollbar,
  Pill,
  row,
  wrap,
  pad,
  rule,
} from "./ui"
import {
  type Item,
  type Job,
  ensure,
  validRepo,
  parseItemLink,
  count,
  hasNew,
  toggleLater,
  match,
  belongs,
  groupFor,
  groupName,
  OTHER,
  age,
  acknowledge,
} from "./model"
import icon from "./Icon.svg"
import { FolderIcon } from "./FolderIcon"
import { Sidebar } from "./Sidebar"

function searchAction(value: string) {
  if (parseItemLink(value)) return "Watch and open"
  return validRepo(value.trim()) ? "Watch repository" : "Search GitHub"
}
const folderHints: Record<string, string> = {
  Saved: "Select Save on a conversation to keep it here.",
  Watching: "Open a PR or issue link to watch it in gitwatcher.",
  Later: "Choose Later in Manage to return to a conversation.",
  Snoozed: "Choose a snooze duration in Manage to pause a conversation.",
  Muted: "Mute a conversation in Manage to silence its alerts.",
  Done: "Select Done on a conversation to move it here.",
  Hidden: "Hidden items stay here for seven days after hiding or new activity.",
}
function hintsFor(bindings: Record<string, string>) {
  return Object.entries(bindings)
    .map(([keys, label]) => keymap.label(keys) + "  " + label)
    .join("     ")
}

function Outbox(props: { s: Store }) {
  const s = props.s
  const retry = signal(""),
    remove = signal("")
  function discard(j: Job) {
    if (remove() !== j.uid) {
      remove.set(j.uid)
      return
    }
    s.box().jobs = s.box().jobs.filter((x) => x.uid !== j.uid)
    s.touch()
    remove.set("")
  }
  return (
    <Scroll
      scrollbar={scrollbar("Scroll outbox")}
      style={{ flex: 1 }}
      contentStyle={{ padding: 24, gap: 16 }}
    >
      <View style={row}>
        <Label text="Outbox" size={21} strong fill />
        <Button label="Back" on={() => s.panel.set("")} />
      </View>
      <Label
        color={colors().muted}
        text={
          !s.box().jobs.length
            ? "Outbox is empty. Failed or interrupted submissions appear here."
            : s.box().jobs.every((j) => j.staleNotification)
              ? "New activity has made these requests out of date."
              : "Check GitHub before retrying. A connection failure can happen after an action succeeds."
        }
      />
      <Each of={s.box().jobs}>
        {(j) => (
          <View style={{ ...rule(), paddingBottom: 16, gap: 10 }}>
            <Label strong text={actionLabel(j().action) + " · " + j().key} />
            <View selectable style={{ gap: 6 }}>
              <If when={j().title}>
                <Label strong text={j().title!} />
              </If>
              <If when={j().branch}>
                <Label code text={[j().branch, j().base].filter(Boolean).join(" → ")} />
              </If>
              <If when={j().body}>
                <Label text={j().body} />
              </If>
              <Each of={j().drafts || []}>
                {(draft) => (
                  <View style={{ gap: 4, padding: 10, backgroundColor: colors().pale }}>
                    <Label
                      code
                      color={colors().fileLink}
                      text={
                        draft().path +
                        " · " +
                        draft().side +
                        " L" +
                        (draft().start ? draft().start + "–" : "") +
                        draft().line
                      }
                    />
                    <Label text={draft().body} />
                  </View>
                )}
              </Each>
              <If when={j().change}>
                {(change) => (
                  <View style={{ gap: 4 }}>
                    <Label
                      code
                      text={change().path + " · L" + change().start + "–" + change().end}
                    />
                    <Label
                      code
                      text={change()
                        .before.map((line) => "− " + line)
                        .join("\n")}
                      color={colors().deletion}
                    />
                    <Label
                      code
                      text={
                        change().after
                          ? change()
                              .after.split("\n")
                              .map((line) => "+ " + line)
                              .join("\n")
                          : "Delete selected lines"
                      }
                      color={change().after ? colors().addition : colors().danger}
                    />
                  </View>
                )}
              </If>
            </View>
            <Label
              color={j().status ? colors().danger : colors().muted}
              text={j().status || (s.sending() === j().uid ? "Sending…" : "Queued")}
            />
            <View style={wrap}>
              <Button label="View on GitHub ↗" on={() => s.open(s.box().items[j().key].url)} />
              <If when={!j().staleNotification}>
                <Button
                  disabled={!!s.sending()}
                  label={retry() === j().uid ? "Confirm retry" : "Retry"}
                  on={() => (retry() === j().uid ? s.submit(j()) : retry.set(j().uid))}
                />
              </If>
              <Button
                disabled={!!s.sending()}
                red
                label={remove() === j().uid ? "Confirm discard" : "Discard"}
                on={() => discard(j())}
              />
            </View>
          </View>
        )}
      </Each>
    </Scroll>
  )
}
function Create(props: { s: Store }) {
  const s = props.s
  const issue = s.panel() === "Create issue"
  // Scope drafts to the repository where the form was opened. The repository
  // field itself is editable, so its current text cannot serve as the key.
  const origin = s.picked()?.repo || ""
  const key = "create:" + s.panel() + ":" + origin + ":"
  const repo = editor(s, key + "repo", origin),
    branch = editor(s, key + "branch"),
    base = editor(s, key + "base", "main"),
    title = editor(s, key + "title"),
    body = editor(s, key + "body")
  const fields = [repo, branch, base, title, body]
  const confirm = signal(false),
    discard = signal(false)
  const dirty = () =>
    repo.value() !== origin ||
    branch.value() ||
    base.value() !== "main" ||
    title.value() ||
    body.value()
  effect(() => {
    for (const field of fields) field.value()
    confirm.set(false)
    discard.set(false)
  })
  function clearDraft() {
    for (const field of fields) field.clear()
  }
  function submit() {
    if (!confirm()) {
      confirm.set(true)
      return
    }
    const i = ensure(s.box(), repo.value(), 0, "Repository", repo.value())
    i.title = repo.value()
    void s.submit({
      action: issue ? "Create issue" : "Create PR",
      uid: Date.now().toString(),
      key: i.key,
      branch: branch.value(),
      base: base.value(),
      body: body.value(),
      title: title.value(),
    })
    clearDraft()
    s.panel.set("Outbox")
  }
  return (
    <Scroll
      scrollbar={scrollbar("Scroll form")}
      style={{ flex: 1 }}
      contentStyle={{ padding: 24, gap: 14 }}
    >
      <View style={row}>
        <Label text={issue ? "New issue" : "New pull request"} size={21} strong fill />
        <Button label={dirty() ? "Save for later" : "Cancel"} on={() => s.panel.set("")} />
      </View>
      <Field id="create-repo" placeholder="owner/repo" value={repo.value()} change={repo.change} />
      <If when={!issue}>
        <View style={row}>
          <Field fill placeholder="Head branch" value={branch.value()} change={branch.change} />
          <Label text="→" />
          <Field fill placeholder="Base branch" value={base.value()} change={base.change} />
        </View>
      </If>
      <Field id="create-title" placeholder="Title" value={title.value()} change={title.change} />
      <Field multi placeholder="Description" value={body.value()} change={body.change} />
      <Label
        color={colors().muted}
        text={
          issue
            ? "Create this issue on GitHub as @" + s.login()
            : "Use a branch already pushed to GitHub. No local checkout is modified."
        }
      />
      <If when={dirty()}>
        <Label text="Draft kept in this session until you quit." color={colors().muted} size={12} />
      </If>
      <View style={wrap}>
        <Button
          primary
          label={
            issue
              ? confirm()
                ? "Confirm create issue"
                : "Create issue"
              : confirm()
                ? "Confirm create PR"
                : "Create PR"
          }
          disabled={
            !validRepo(repo.value()) ||
            (!issue && (!branch.value() || !base.value())) ||
            !title.value().trim() ||
            !!s.sending() ||
            !s.login()
          }
          on={() => {
            discard.set(false)
            submit()
          }}
        />
        <If when={dirty()}>
          <Button
            red
            label={discard() ? "Confirm discard" : "Discard draft"}
            on={() => {
              confirm.set(false)
              if (!discard()) return discard.set(true)
              clearDraft()
              s.panel.set("")
            }}
          />
        </If>
      </View>
    </Scroll>
  )
}
function Entry(p: { s: Store; item: Item }) {
  const s = p.s,
    i = () => p.item
  const pending = () => i().feedback.find((e) => i().pending.includes(e.id))
  return (
    <View
      role="button"
      testID={"item-" + i().key}
      accessibilityState={{ selected: s.selection() === i().key }}
      focusVisibleStyle={focusRing()}
      onPress={() => s.select(s.box().items[i().key])}
      hoverStyle={{ backgroundColor: colors().rowHover }}
      style={{
        ...rule(),
        paddingHorizontal: 15,
        paddingVertical: 13,
        gap: 7,
        cursor: "pointer",
        backgroundColor: s.selection() === i().key ? colors().rowSelected : colors().surface,
        borderStartWidth: 3,
        borderStartColor: s.selection() === i().key ? colors().selectionIndicator : "transparent",
      }}
    >
      <View style={row}>
        <Label
          fill
          lines={1}
          color={colors().muted}
          size={12}
          text={i().repo + (i().number ? "  #" + i().number : "")}
        />
        <If when={i().sinceDone?.some((kind) => kind === "mention" || kind === "team_mention")}>
          <View tooltip={<Hint text="Mention since Done" />}>
            <FolderIcon name="Mentions" active label="Mention since Done" />
          </View>
        </If>
        <If when={i().sinceDone?.includes("review_requested")}>
          <View tooltip={<Hint text="Review requested since Done" />}>
            <FolderIcon name="Review requests" active label="Review requested since Done" />
          </View>
        </If>
        <If when={i().saved}>
          <FolderIcon name="Saved" active label="Saved conversation" />
        </If>
        <If when={i().seenHead && i().head !== i().seenHead}>
          <Pill text="Push" />
        </If>
        <If when={i().later}>
          <Pill text="Later" />
        </If>
        <If when={i().type === "Issue"}>
          <Pill text="Issue" />
        </If>
        <Label text={age(i().updated, s.now())} size={11} color={colors().muted} />
      </View>
      <View style={row}>
        <Label fill strong={hasNew(i())} text={i().title} lines={2} size={14} />
        <If when={hasNew(i())}>
          <View tooltip={<Hint text={i().pending.length ? "Unseen feedback" : "New activity"} />}>
            <Pill text={String(count(i()))} />
          </View>
        </If>
      </View>
      <Label
        text={
          pending()
            ? pending()!.who + " · " + (pending()!.body || pending()!.kind)
            : [
                i().requested
                  ? "Review requested"
                  : i().reason?.replaceAll("_", " ") || i().state || i().type,
                i().author ? "@" + i().author : "",
              ]
                .filter(Boolean)
                .join(" · ")
        }
        color={colors().muted}
        lines={2}
        size={12}
      />
    </View>
  )
}
export function Workspace(props: { s: Store }) {
  return (
    <Theme.Provider value={props.s.theme}>
      <WorkspaceContent s={props.s} />
    </Theme.Provider>
  )
}
function WorkspaceContent(props: { s: Store }) {
  const s = props.s
  const scale = () => Math.max(1, fontScale())
  const compact = computed(() => windowSize().width < 1050 * scale())
  const listOnly = () => !compact() && s.hidePreview() && !s.panel()
  const visible = (pane: "Folders" | "List" | "Reader") =>
    compact() ? s.pane() === pane : pane !== "Reader" || !listOnly()
  const canAct = () => !s.panel() && (visible("Reader") ||
    (visible("List") && display().some((d) => d.item?.key === s.selection())))
  function togglePreview() {
    if (s.panel() || (!visible("List") && !visible("Reader"))) return
    if (compact()) s.pane.set(visible("Reader") ? "List" : "Reader")
    else s.hidePreview.set(!s.hidePreview())
  }
  effect(() => {
    if (s.panel()) {
      s.hidePreview.set(false)
      s.pane.set("Reader")
    }
  })
  const all = computed(() =>
    Object.values(s.box().items)
      .filter((i) => i.type !== "Repository")
      .sort((a, b) => b.updated.localeCompare(a.updated)),
  )
  const folderTitle = () =>
    s.folder().startsWith("• ") ? groupName(s.box(), s.folder().slice(2)) : s.folder()
  const rows = computed(() =>
    all()
      .filter(
        (i) =>
          (s.folder() === "Search results"
            ? s.results().includes(i.key)
            : belongs(s.box(), i, s.folder(), s.now())) &&
          (!s.query() || match(i, s.query())),
      )
      .sort((a, b) => Number(!!a.later) - Number(!!b.later))
      .map((i) => ({ ...i })),
  )
  type Display = { item?: Item; key: string; group?: string; size?: number; collapsed?: boolean }
  const display = computed(() => {
    const data: Display[] = [],
      b = s.box()
    if (s.folder() !== "Inbox" || !b.groups.length)
      return rows().map((item): Display => ({ item, key: item.key }))
    const buckets = new Map<string, Item[]>()
    for (const i of rows()) {
      const id = groupFor(b, i)?.id ?? OTHER
      if (!buckets.has(id)) buckets.set(id, [])
      buckets.get(id)!.push(i)
    }
    for (const id of [...b.groups.map((g) => g.id), OTHER]) {
      const items = buckets.get(id)
      if (!items) continue
      const collapsed =
        id === OTHER ? b.otherCollapsed : b.groups.find((g) => g.id === id)?.collapsed
      data.push({ key: "group:" + id, group: id, size: items.length, collapsed })
      if (!collapsed) for (const item of items) data.push({ item, key: item.key })
    }
    return data
  })
  function collapse(id: string) {
    const b = s.box(),
      g = b.groups.find((g) => g.id === id)
    if (g) g.collapsed = !g.collapsed
    else b.otherCollapsed = !b.otherCollapsed
    s.touch()
  }
  type BatchAction = "Done locally" | "Read on GitHub" | "Done on GitHub"
  function snapshot(action: BatchAction, group?: string) {
    const targets = rows()
      .filter((i) => group === undefined || (groupFor(s.box(), i)?.id ?? OTHER) === group)
      .filter(
        (i) =>
          action === "Done locally" || (!!i.tid && (action !== "Read on GitHub" || i.remoteUnread)),
      )
      .map((i) => ({ key: i.key, tid: i.tid, stamp: i.notified, snapshot: [...i.pending] }))
    const scope =
      (group === undefined ? folderTitle() : groupName(s.box(), group)) +
      (s.query() ? " · “" + s.query() + "”" : "")
    return { action, group, scope, targets }
  }
  type Batch = ReturnType<typeof snapshot>
  const batch = signal<Batch | null>(null)
  function prepare(action: BatchAction, group?: string) {
    const next = snapshot(action, group)
    if (!next.targets.length) return s.flash("No matching threads. Check the filter or sync again.")
    batch.set(next)
  }
  // All routes (including repository search, the launcher and the tray) pass
  // through these signals. Never carry an armed batch into a different view.
  effect(() => {
    s.login()
    s.folder()
    s.query()
    s.results()
    s.selection()
    s.panel()
    s.pane()
    batch.set(null)
  })
  function current(b: Batch) {
    return JSON.stringify(snapshot(b.action, b.group)) === JSON.stringify(b)
  }
  effect(() => {
    const b = batch()
    if (b && !current(b)) batch.set(null)
  })
  function batchLabel({ action, targets }: Batch) {
    const n = targets.length
    if (action === "Done locally")
      return countText(n, "Mark {count} item done locally", "Mark {count} items done locally")
    return action === "Read on GitHub"
      ? countText(n, "Mark {count} thread read on GitHub", "Mark {count} threads read on GitHub")
      : countText(n, "Mark {count} thread done on GitHub", "Mark {count} threads done on GitHub")
  }
  function confirmBatch() {
    const b = batch()
    batch.set(null)
    if (!b || !current(b)) return s.flash("The list changed. Select the batch again.")
    const { action, targets } = b
    if (action === "Done locally") {
      for (const target of targets)
        acknowledge(s.box().items[target.key], target.snapshot, target.stamp)
      s.touch()
    } else {
      void s.bulkGitHub(
        targets.map((target) => ({
          ...target,
          action,
          body: "",
          uid: Date.now() + "-" + target.tid,
        })),
      )
    }
  }
  function go(f: string) {
    batch.set(null)
    s.panel.set("")
    s.folder.set(f)
    s.query.set("")
    s.pane.set("List")
    s.preview.set(null)
  }
  let listRef: import("nsh/types").ListRef | undefined
  function step(k: number) {
    if (s.panel()) return
    const list = display().flatMap((d) => (d.item ? [d.item] : []))
    if (!list.length) return
    const n = list.findIndex((i) => i.key === s.selection())
    const index = n < 0 ? 0 : (n + k + list.length) % list.length
    s.select(s.box().items[list[index].key], true, true)
    listRef?.scrollToIndex({
      index: display().findIndex((d) => d.key === list[index].key),
      viewPosition: 0.5,
    })
  }
  function finish() {
    const item = s.picked()
    if (!item || !canAct() || s.preview()) return
    if (s.box().syncDone && item.tid) {
      s.hidePreview.set(false)
      s.pane.set("Reader")
    }
    s.done(item)
  }
  const shortcuts: Record<string, () => void> = {
    "mod+[": () => s.goHistory(-1),
    "mod+]": () => s.goHistory(1),
    "mod+j": () => step(1),
    "mod+k": () => step(-1),
    "mod+r": () => s.sync(true),
    "mod+shift+d": finish,
  }
  ;["Discussion", "Changes", "Review", "Manage"].forEach(
    (t, k) =>
      (shortcuts["mod+" + (k + 1)] = () => {
        if (s.picked() && !s.panel() && (s.detail() || k === 0 || k === 3)) {
          s.hidePreview.set(false)
          s.pane.set("Reader")
          s.switchTab(t)
        }
      }),
  )
  const hints = signal(false),
    launcher = signal("")
  const launch = () => {
    launcher.set("")
    s.panel.set("Launcher")
  }
  cleanup(
    keymap.bind({
      ...shortcuts,
      "mod+t": launch,
      "mod+enter": s.keep,
      "mod+shift+t": s.restoreReview,
      "ctrl+tab": () => {
        const list = s.tabs()
        if (list.length) s.switchReview(list[(list.indexOf(s.activeReview()) + 1) % list.length])
      },
    }),
  )
  cleanup(
    keymap.bind(
      {
        "/": () => hints.set(!hints()),
        s: togglePreview,
        enter: () => {
          if (canAct()) s.keep()
        },
        j: () => step(1),
        k: () => step(-1),
        "shift+d": finish,
        c: () => {
          if (s.picked()?.type === "PullRequest" && canAct()) {
            s.keep()
            s.switchTab("Changes")
          }
        },
        d: () => {
          if (s.picked() && canAct()) {
            s.hidePreview.set(false)
            s.pane.set("Reader")
            s.switchTab("Discussion")
          }
        },
        "shift+l": () => {
          const i = s.picked()
          if (i && canAct()) {
            toggleLater(i)
            s.touch()
          }
        },
      },
      { when: "notEditing" },
    ),
  )
  return (
    <View style={{ flex: 1, backgroundColor: colors().surface }}>
      <If when={compact()}>
        <View
          role="tablist"
          accessibilityLabel="Workspace"
          style={{ ...wrap, ...rule(), padding: 6 }}
        >
          <Each of={["Folders", "List", "Reader"] as const}>
            {(pane) => (
              <Button
                small
                kind="tab"
                active={s.pane() === pane()}
                label={pane()}
                on={() => {
                  if (pane() !== "Reader") s.panel.set("")
                  s.pane.set(pane())
                }}
              />
            )}
          </Each>
        </View>
      </If>
      <If when={hints()}>
        <View style={{ padding: 10, backgroundColor: colors().soft }}>
          <Label
            text={hintsFor({
              s: "Toggle preview",
              n: "Next new",
              p: "Previous new",
              enter: "Open tab",
              j: "Next",
              k: "Previous",
              d: "Summary or discussion",
              c: "Open diff",
              "shift+l": "Later",
              "shift+d": "Done",
              "mod+t": "Open",
              "mod+enter": "Keep tab",
              "ctrl+tab": "Switch",
              "mod+shift+t": "Restore",
              "/": "Hide",
            })}
          />
        </View>
      </If>
      <View style={{ flex: 1, flexDirection: "row" }}>
        <Sidebar
          s={s}
          compact={compact()}
          visible={visible("Folders")}
          items={all()}
          go={go}
          launch={launch}
        />
        <View
          style={{
            flexDirection: "column",
            display: visible("List") ? "flex" : "none",
            width: compact() ? "100%" : listOnly() ? undefined : 323 * scale(),
            flex: listOnly() ? 1 : undefined,
            borderEndWidth: 1,
            borderEndColor: colors().edge,
          }}
        >
          <Scroll
            testID="list-controls"
            style={{ ...rule(), maxHeight: "65%" }}
            contentStyle={{ padding: 14, gap: 12 }}
            scrollbar={scrollbar("Scroll list controls")}
          >
            <View style={wrap}>
              <Label grow text={folderTitle()} strong size={18} />
              <View style={{ ...wrap, maxWidth: "100%" }}>
                <Button label="New issue" on={() => s.panel.set("Create issue")} />
                <Button label="New PR" primary={compact() && !batch()} on={() => s.panel.set("Create")} />
              </View>
            </View>
            <View style={row}>
              <Field
                fill
                id="search"
                placeholder="Filter or paste a GitHub link…"
                value={s.query()}
                change={s.query.set}
                submit={() => s.find(s.query())}
              />
              <Button
                label={searchAction(s.query())}
                disabled={!s.query().trim()}
                on={() => s.find(s.query())}
              />
            </View>
            <If
              when={batch()}
              else={
                <View style={wrap}>
                  <Label
                    grow
                    text={countText(rows().length, "{count} item", "{count} items")}
                    color={colors().muted}
                    size={12}
                  />
                  <View style={{ ...wrap, maxWidth: "100%" }}>
                    <If when={!compact() && !s.panel()}>
                      <View
                        role="button"
                        focusable
                        accessibilityLabel={listOnly() ? "Show preview" : "Hide preview"}
                        tooltip={<Hint text={listOnly() ? "Show preview (S)" : "Hide preview (S)"} />}
                        style={{ padding: 5, borderRadius: 5, cursor: "pointer" }}
                        focusVisibleStyle={focusRing()}
                        hoverStyle={{ backgroundColor: colors().hover }}
                        onPress={togglePreview}
                      >
                        <FolderIcon name="Preview" active={!listOnly()} />
                      </View>
                    </If>
                    <If when={rows().some((i) => i.tid && i.remoteUnread)}>
                      <Button
                        small
                        label="Read all ↗"
                        hint="Mark matching threads read on GitHub"
                        on={() => prepare("Read on GitHub")}
                      />
                    </If>
                    <Button
                      small
                      label="Done all"
                      disabled={!rows().length}
                      on={() => prepare("Done locally")}
                    />
                  </View>
                </View>
              }
            >
              {(b) => (
                <View
                  ref={(node) => node.reveal({ vertical: "nearest", animated: false })}
                  style={{ gap: 8 }}
                >
                  <Label
                    text={b().scope + (b().action === "Done locally" ? "" : " · @" + s.login())}
                    strong
                  />
                  <View style={wrap}>
                    <Button
                      primary={compact() || (!s.picked() && !s.panel() && !!s.login())}
                      disabled={b().action !== "Done locally" && !!s.sending()}
                      label={batchLabel(b())}
                      on={confirmBatch}
                    />
                    <Button label="Cancel" on={() => batch.set(null)} />
                  </View>
                  <If
                    when={b().action === "Done locally" && b().targets.some((target) => target.tid)}
                  >
                    <Button
                      label="Also mark done on GitHub…"
                      on={() => prepare("Done on GitHub", b().group)}
                    />
                  </If>
                </View>
              )}
            </If>
          </Scroll>
          <List
            ref={(node) => {
              listRef = node
            }}
            style={{ flex: rows().length ? 1 : 0 }}
            scrollbar={scrollbar("Scroll conversations")}
            each={display()}
            estimatedItemSize={102}
            keyExtractor={(i) => i.key}
          >
            {(d) => (
              <If
                when={d().item}
                else={
                  <View style={{ ...wrap, padding: 10, backgroundColor: colors().pale }}>
                    <View style={{ ...row, flexGrow: 1, flexBasis: 120 * scale(), flexShrink: 1 }}>
                      <View style={{ flexShrink: 1 }}>
                        <Button
                          small
                          label={(d().collapsed ? "▸ " : "▾ ") + groupName(s.box(), d().group!)}
                          on={() => collapse(d().group!)}
                        />
                      </View>
                      <Label text={String(d().size)} color={colors().muted} />
                    </View>
                    <Button
                      small
                      label="Done group"
                      on={() => prepare("Done locally", d().group)}
                    />
                  </View>
                }
              >
                {(item) => <Entry s={s} item={item()} />}
              </If>
            )}
          </List>
          <If when={!rows().length}>
            <View
              style={{
                paddingHorizontal: 20,
                paddingTop: 32,
                alignItems: "center",
                gap: 8,
              }}
            >
              <If when={s.query()}>
                <Label strong text={`No matches for “${s.query()}” in ${folderTitle()}.`} />
                <Button label="Clear filter" on={() => s.query.set("")} />
              </If>
              <If when={!s.query() && s.folder() === "Search results"}>
                <Label strong text={`No GitHub results for “${s.searchTerm()}”.`} />
                <Button label="Back to Inbox" on={() => go("Inbox")} />
              </If>
              <If when={!s.query() && s.folder() !== "Search results"}>
                <Label strong text={s.busy() || `No items in ${folderTitle()}.`} />
                <If when={!s.busy() && folderHints[s.folder()]}>
                  <Label text={folderHints[s.folder()]} color={colors().muted} />
                  <Button label="View all activity" on={() => go("All activity")} />
                </If>
                <If when={!s.busy() && !folderHints[s.folder()]}>
                  <Button label="Sync now" on={() => s.sync(true)} />
                </If>
              </If>
            </View>
          </If>
        </View>
        <View
          style={{ flexDirection: "column", display: visible("Reader") ? "flex" : "none", flex: 1 }}
        >
          <If when={s.tabs().length}>
            <Scroll
              horizontal
              style={{ height: 40 * scale(), flexShrink: 0, ...rule() }}
              contentStyle={{ ...row, paddingHorizontal: 12 }}
            >
              <Button
                id="inbox-tab"
                small
                kind="tab"
                active={!s.activeReview() && !s.panel()}
                label="Inbox"
                on={s.inbox}
              />
              <Each of={s.tabs()}>
                {(key) => (
                  <View style={{ ...row, gap: 0 }}>
                    <Button
                      small
                      kind="tab"
                      active={s.activeReview() === key() && !s.panel()}
                      label={key().split("/").at(-1) || key()}
                      on={() => s.switchReview(key())}
                    />
                    <Button small label="×" hint="Close tab" on={() => s.closeReview(key())} />
                  </View>
                )}
              </Each>
            </Scroll>
          </If>
          <If when={s.panel() === "Launcher"}>
            <Scroll style={{ flex: 1 }} contentStyle={{ ...pad, gap: 12 }}>
              <View style={row}>
                <Label fill strong text="Open in gitwatcher" size={18} />
                <Button label="Inbox settings" on={() => s.panel.set("Inbox settings")} />
                <Button label="Back" on={() => s.panel.set("")} />
              </View>
              <View style={row}>
                <Field
                  fill
                  id="launcher"
                  placeholder="PR or issue URL, owner/repo or search"
                  value={launcher()}
                  change={launcher.set}
                  submit={() => s.find(launcher())}
                />
                <Button
                  label={searchAction(launcher())}
                  disabled={!launcher().trim()}
                  primary
                  on={() => s.find(launcher())}
                />
              </View>
              <Label
                color={colors().muted}
                text="Opening a PR or issue link adds it to Watching. Enter owner/repo to watch its open PRs. This only affects gitwatcher."
              />
              <Label strong text="Recently opened" />
              <Each of={[...new Set([...s.history()].reverse())]}>
                {(key) => <Button label={key()} on={() => s.switchReview(key())} />}
              </Each>
            </Scroll>
          </If>
          <If when={s.panel() === "Repos"}>
            <Repos s={s} />
          </If>
          <If when={s.panel() === "Settings" || s.panel() === "Inbox settings"}>
            <Settings s={s} />
          </If>
          <If when={s.panel() === "Outbox"}>
            <Outbox s={s} />
          </If>
          <Each of={s.panel().startsWith("Create") ? [s.panel()] : []}>
            {() => <Create s={s} />}
          </Each>
          <If when={!s.panel()}>
            <If
              when={s.picked()}
              else={
                <View
                  style={{
                    flex: 1,
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 12,
                    padding: 38,
                  }}
                >
                  <Image src={icon} style={{ width: 62, height: 62 }} />
                  <Label
                    size={20}
                    strong
                    text={s.login() ? "Choose a conversation" : "Connect with GitHub CLI"}
                  />
                  <Label
                    color={colors().muted}
                    text={
                      s.login()
                        ? "Pick an item or paste a private PR link in search."
                        : s.busy() || "Run gh auth login in Terminal, then sync."
                    }
                  />
                  <If when={!s.busy() && !s.login()}>
                    <Button label="Try again" primary on={() => s.sync(true)} />
                  </If>
                  <If when={s.login() && !s.box().alerts}>
                    <Button label="Set up notifications" on={() => s.panel.set("Settings")} />
                  </If>
                </View>
              }
            >
              <Each of={[s.selection()]}>{() => <Reader s={s} />}</Each>
            </If>
          </If>
        </View>
      </View>
      <View
        style={{
          ...row,
          paddingHorizontal: 14,
          paddingVertical: compact() ? 4 : 7,
          backgroundColor: colors().statusSurface,
          borderTopColor: colors().edge,
          borderTopWidth: 1,
        }}
      >
        <If when={!compact()}>
          <Label text={s.demo ? "Demo" : s.total() + " unseen"} strong color={colors().accent} size={12} />
        </If>
        <Label
          fill
          color={s.issue() && !s.notice() ? colors().danger : colors().muted}
          lines={2}
          size={12}
          text={
            s.notice() ||
            s.issue() ||
            s.busy() ||
            (s.box().lastScan
              ? "Last sync · " + new Date(s.box().lastScan).toLocaleTimeString()
              : "Waiting for GitHub")
          }
        />
        <Label
          text={
            s.sending()
              ? "Sending…"
              : s.box().paused > s.now()
                ? "Alerts paused"
                : s.box().alerts
                  ? "Banners on"
                  : "Banners off"
          }
          color={colors().muted}
          size={12}
        />
      </View>
    </View>
  )
}
