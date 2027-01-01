import { Rules } from "./Rules"
import { Repos } from "./Repos"
import { Application } from "nsh/desktop"
import { platform, Image, Text, View, Scroll, List, signal, computed, keymap, cleanup } from "nsh"
import { type Store } from "./store"
import { Reader } from "./Review"
import {
  Button,
  Label,
  Field,
  Pill,
  ink,
  muted,
  edge,
  accent,
  soft,
  pale,
  danger,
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
  count,
  hasNew,
  match,
  belongs,
  groupFor,
  age,
  acknowledge,
} from "./model"
import icon from "./Icon.svg"

const folders = [
  "Inbox",
  "Comments",
  "Mentions",
  "Review requests",
  "My pull requests",
  "Watching",
  "Saved",
  "Snoozed",
  "GitHub unread",
  "Muted",
  "Done",
  "All activity",
  "My issues",
  "Later",
  "Hidden",
]
const glyphs = ["▣", "◌", "@", "⑂", "↳", "◎", "☆", "◷", "◉", "⊘", "✓", "≡", "◉", "↘", "–"]
function settingsChange(s: Store, fn: () => void) {
  fn()
  s.touch()
}
function hintsFor(bindings: Record<string, string>) {
  return Object.entries(bindings)
    .map(([keys, label]) => keymap.label(keys) + "  " + label)
    .join("     ")
}

function Settings(props: { s: Store }) {
  const s = props.s
  const b = s.box
  return (
    <Scroll style={{ flex: 1 }} contentStyle={{ padding: 24, gap: 16 }}>
      <View style={row}>
        <Label text="Notification settings" fill strong size={21} />
        <Button label="Back" on={() => s.panel.set("")} />
      </View>
      <View style={wrap}>
        <Button active={b().alerts} label={b().alerts ? "Banners on" : "Enable banners"} on={s.enable} />
        <Button
          active={b().previews}
          label={b().previews ? "Hide private previews" : "Show private previews"}
          on={() => settingsChange(s, () => (b().previews = !b().previews))}
        />
        <Button
          active={s.launch()}
          label={s.launch() ? "Disable login launch" : "Launch at login"}
          on={s.startup}
        />
      </View>
      <Label
        text="Previews include private repository names and feedback on the lock screen. Leave them off for generic alerts."
        color={muted}
      />
      <View style={wrap}>
        <Button
          label={b().paused > s.now() ? "Resume alerts" : "Pause alerts for 1h"}
          on={() =>
            settingsChange(s, () => (b().paused = b().paused > s.now() ? 0 : Date.now() + 3600000))
          }
        />
        <Button
          label={b().bots ? "Ignore new bot comments" : "Include bot comments"}
          on={() => settingsChange(s, () => (b().bots = !b().bots))}
        />
        <Button
          label="GitHub preferences ↗"
          on={() => s.open("https://github.com/settings/notifications")}
        />
      </View>
      <Rules s={s} />
      <Label text="Watched repositories" size={16} strong />
      <Label
        text="Enter owner/repo in search and press Return to follow its open PRs. Paste a PR URL to watch one pull request."
        color={muted}
      />
      <Each of={b().repos}>
        {(r, k) => (
          <View style={row}>
            <Label fill text={r()} />
            <Button label="Stop watching" on={() => settingsChange(s, () => b().repos.splice(k(), 1))} />
          </View>
        )}
      </Each>
      <Label text="Shortcuts" size={16} strong />
      <Label
        text={hintsFor({
          "mod+j": "Next",
          "mod+k": "Previous",
          "mod+r": "Refresh",
          "mod+shift+d": "Done",
        })}
      />
      <Label
        text={hintsFor({
          "mod+1": "Discussion",
          "mod+2": "Changes",
          "mod+3": "Review",
          "mod+4": "Manage",
        })}
      />
      <Label
        color={muted}
        text={
          "PR metadata, feedback, read history, drafts and the outbox are stored on this device under your GitHub user ID. Full diff snapshots are opt-in. Closing the window keeps syncing. Quit with " +
          keymap.label("mod+q") +
          "."
        }
      />
      <If when={platform.os === "linux"}>
        <View style={row}>
          <Label
            fill
            color={muted}
            text="If your desktop has no tray icon, launch LocalGit again to reopen the inbox."
          />
          <Button label="Quit LocalGit" on={() => Application.quit()} />
        </View>
      </If>
      <If when={s.box().alerts}>
        <View style={row}>
          <Button label="Send a test notification" on={() => s.testBanner()} />
        </View>
      </If>
      <If when={s.issue()}>
        <Label text={s.issue()} color={danger} />
      </If>
    </Scroll>
  )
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
    <Scroll style={{ flex: 1 }} contentStyle={{ padding: 24, gap: 16 }}>
      <View style={row}>
        <Label text="Outbox" size={21} strong fill />
        <Button label="Back" on={() => s.panel.set("")} />
      </View>
      <Label
        color={muted}
        text={
          s.box().jobs.length
            ? "Check GitHub before retrying. A connection failure can happen after an action succeeds."
            : "Everything has been sent."
        }
      />
      <Each of={s.box().jobs}>
        {(j) => (
          <View style={{ ...rule, paddingBottom: 16, gap: 10 }}>
            <Label strong text={j().action + " · " + j().key} />
            <Label text={j().body} lines={4} />
            <Label color={danger} text={j().status || "Sending…"} />
            <View style={wrap}>
              <Button label="View on GitHub ↗" on={() => s.open(s.box().items[j().key].url)} />
              <Button
                disabled={!!s.sending()}
                label={retry() === j().uid ? "Confirm retry" : "Retry"}
                on={() => (retry() === j().uid ? s.submit(j()) : retry.set(j().uid))}
              />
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
  const repo = signal(s.picked()?.repo || ""),
    branch = signal(""),
    base = signal("main"),
    title = signal(""),
    body = signal(""),
    confirm = signal(false)
  function submit() {
    if (!confirm()) {
      confirm.set(true)
      return
    }
    const i = ensure(s.box(), repo(), 0, "Repository", repo())
    i.title = repo()
    void s.submit({
      action: issue ? "Create issue" : "Create PR",
      uid: Date.now().toString(),
      key: i.key,
      branch: branch(),
      base: base(),
      body: body(),
      title: title(),
    })
    s.panel.set("Outbox")
  }
  return (
    <View style={{ padding: 24, gap: 14 }}>
      <View style={row}>
        <Label text={issue ? "New issue" : "New pull request"} size={21} strong fill />
        <Button label="Cancel" on={() => s.panel.set("")} />
      </View>
      <Field id="create-repo" placeholder="owner/repo" value={repo()} change={repo.set} />
      <If when={!issue}>
        <View style={row}>
          <Field fill placeholder="Head branch" value={branch()} change={branch.set} />
          <Label text="→" />
          <Field fill placeholder="Base branch" value={base()} change={base.set} />
        </View>
      </If>
      <Field id="create-title" placeholder="Title" value={title()} change={title.set} />
      <Field multi placeholder="Description" value={body()} change={body.set} />
      <Label
        color={muted}
        text={
          issue
            ? "Create this issue on GitHub as @" + s.login()
            : "Use a branch already pushed to GitHub. No local checkout is modified."
        }
      />
      <View style={row}>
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
            !validRepo(repo()) ||
            (!issue && (!branch() || !base())) ||
            !title().trim() ||
            !!s.sending() ||
            !s.login()
          }
          on={submit}
        />
      </View>
    </View>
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
      onPress={() => s.select(s.box().items[i().key])}
      hoverStyle={{ backgroundColor: "#eff5f2" }}
      style={{
        ...rule,
        paddingHorizontal: 15,
        paddingVertical: 13,
        gap: 7,
        cursor: "pointer",
        backgroundColor: s.selection() === i().key ? "#e8f5f0" : "#ffffff",
        borderLeftWidth: 3,
        borderLeftColor: s.selection() === i().key ? accent : "transparent",
      }}
    >
      <View style={row}>
        <Label
          fill
          lines={1}
          color={muted}
          size={12}
          text={i().repo + (i().number ? "  #" + i().number : "")}
        />
        <If when={i().seenHead && i().head !== i().seenHead}>
          <Pill text="Push" />
        </If>
        <If when={i().later}>
          <Pill text="Later" />
        </If>
        <If when={i().type === "Issue"}>
          <Pill text="Issue" />
        </If>
        <Label text={age(i().updated, s.now())} size={11} color={muted} />
      </View>
      <View style={row}>
        <Label fill strong={hasNew(i())} text={i().title} lines={2} size={14} />
        <If when={hasNew(i())}>
          <Pill text={String(count(i()))} />
        </If>
      </View>
      <Label
        text={
          pending()
            ? pending()!.who + " · " + (pending()!.body || pending()!.kind)
            : [
                i().saved ? "★" : "",
                i().requested
                  ? "Review requested"
                  : i().reason?.replaceAll("_", " ") || i().state || i().type,
                i().author ? "@" + i().author : "",
              ]
                .filter(Boolean)
                .join(" · ")
        }
        color={muted}
        lines={2}
        size={12}
      />
    </View>
  )
}
export function Workspace(props: { s: Store }) {
  const s = props.s
  const all = computed(() =>
    Object.values(s.box().items)
      .filter((i) => i.type !== "Repository")
      .sort((a, b) => b.updated.localeCompare(a.updated)),
  )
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
  type Display = { item?: Item; key: string; name?: string; size?: number; collapsed?: boolean }
  const display = computed(() => {
    const data: Display[] = [],
      b = s.box()
    if (s.folder() !== "Inbox" || !b.groups.length)
      return rows().map((item): Display => ({ item, key: item.key }))
    const buckets = new Map<string, Item[]>()
    for (const i of rows()) {
      const name = groupFor(b, i)?.name || ""
      if (!buckets.has(name)) buckets.set(name, [])
      buckets.get(name)!.push(i)
    }
    for (const name of [...new Set([...b.groups.map((g) => g.name), ""])]) {
      const items = buckets.get(name)
      if (!items) continue
      const collapsed = b.groups.find((g) => g.name === name)?.collapsed || (!name && b.otherCollapsed)
      data.push({ key: "group:" + name, name, size: items.length, collapsed })
      if (!collapsed) for (const item of items) data.push({ item, key: item.key })
    }
    return data
  })
  function collapse(name: string) {
    const b = s.box(),
      g = b.groups.find((g) => g.name === name)
    if (g) g.collapsed = !g.collapsed
    else b.otherCollapsed = !b.otherCollapsed
    s.touch()
  }
  const bulk = signal<string[] | null>(null)
  const remote = signal<Job[]>([])
  function prepareRemote(action: "Read on GitHub" | "Done on GitHub") {
    const saved = new Map<string, [string, string[], string | null]>()
    for (const x of bulk() || []) {
      const entry = JSON.parse(x)
      saved.set(entry[0], entry)
    }
    const items = rows().filter(
      (i) =>
        (!saved.size || (saved.has(i.key) && saved.get(i.key)?.[2] === i.notified)) &&
        i.tid &&
        (action !== "Read on GitHub" || i.remoteUnread),
    )
    if (!items.length) {
      s.flash("No matching GitHub threads.")
      return
    }
    remote.set(
      items.map((i) => ({
        action,
        body: "",
        uid: Date.now() + "-" + i.tid,
        key: i.key,
        tid: i.tid,
        stamp: i.notified,
        snapshot: saved.get(i.key)?.[1] || [...i.pending],
      })),
    )
    bulk.set(null)
  }
  function go(f: string) {
    s.panel.set("")
    s.folder.set(f)
    s.query.set("")
    bulk.set(null)
    remote.set([])
    s.preview.set(null)
  }
  let listRef: import("nsh/types").ListRef | undefined
  function step(k: number) {
    const list = display().flatMap((d) => (d.item ? [d.item] : []))
    if (!list.length) return
    const n = list.findIndex((i) => i.key === s.selection())
    const index = n < 0 ? 0 : (n + k + list.length) % list.length
    s.select(s.box().items[list[index].key])
    listRef?.scrollToIndex({
      index: display().findIndex((d) => d.key === list[index].key),
      viewPosition: 0.5,
    })
  }
  const shortcuts: Record<string, () => void> = {
    "mod+[": () => s.goHistory(-1),
    "mod+]": () => s.goHistory(1),
    "mod+j": () => step(1),
    "mod+k": () => step(-1),
    "mod+r": () => s.sync(true),
    "mod+shift+d": () => {
      if (s.picked()) {
        s.done(s.picked())
      }
    },
  }
  ;["Discussion", "Changes", "Review", "Manage"].forEach(
    (t, k) =>
      (shortcuts["mod+" + (k + 1)] = () => {
        if (s.picked() && (s.detail() || k === 0 || k === 3)) s.switchTab(t)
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
        if (list.length) s.switchReview(list[(list.indexOf(s.selection()) + 1) % list.length])
      },
    }),
  )
  cleanup(
    keymap.bind(
      {
        "/": () => hints.set(!hints()),
        j: () => step(1),
        k: () => step(-1),
        "shift+d": () => {
          if (s.picked() && !s.panel()) s.done(s.picked())
        },
        c: () => {
          if (s.detail() && !s.panel()) s.switchTab("Changes")
        },
        d: () => {
          if (s.picked() && !s.panel()) s.switchTab("Discussion")
        },
        "shift+l": () => {
          const i = s.picked()
          if (i && !s.panel()) {
            i.later = !i.later
            i.unread = true
            i.done = false
            s.touch()
          }
        },
      },
      { when: "notEditing" },
    ),
  )
  return (
    <View style={{ flex: 1, backgroundColor: "#fff" }}>
      <If when={hints()}>
        <View style={{ padding: 10, backgroundColor: soft }}>
          <Label
            text={hintsFor({
              j: "Next",
              k: "Previous",
              d: "Discussion",
              c: "Changes",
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
        <View
          style={{
            width: 202,
            backgroundColor: "#f2f6f4",
            borderRightWidth: 1,
            borderRightColor: edge,
            padding: 12,
            gap: 10,
          }}
        >
          <View style={{ ...row, padding: 6 }}>
            <Image src={icon} style={{ width: 34, height: 34 }} />
            <Label fill strong size={18} text="LocalGit" />
            <Button small label="＋" hint="Open a PR or issue" on={launch} />
          </View>
          <Scroll style={{ flex: 1 }} contentStyle={{ gap: 3 }}>
            <Each of={folders}>
              {(f, k) => (
                <View>
                  <If when={k() === 6 || k() === 8}>
                    <View style={{ height: 13 }} />
                  </If>
                  <View
                    role="button"
                    onPress={() => go(f())}
                    hoverStyle={{ backgroundColor: "#e4eeea" }}
                    style={{
                      ...row,
                      paddingHorizontal: 9,
                      height: 33,
                      borderRadius: 7,
                      cursor: "pointer",
                      backgroundColor: f() === s.folder() ? "#d7ebe3" : "transparent",
                    }}
                  >
                    <View style={{ width: 17, alignItems: "center" }}>
                      <Label text={glyphs[k()]} color={accent} size={16} />
                    </View>
                    <Label
                      text={f()}
                      strong={s.folder() === f()}
                      fill
                      color={s.folder() === f() ? accent : ink}
                    />
                    <Label
                      color={muted}
                      size={11}
                      text={String(all().filter((i) => belongs(s.box(), i, f(), s.now())).length || "")}
                    />
                  </View>
                </View>
              )}
            </Each>
            <Each of={s.box().groups.filter((g) => !g.hidden)}>
              {(g) => (
                <Button
                  label={"• " + g().name}
                  active={s.folder() === "• " + g().name}
                  on={() => go("• " + g().name)}
                />
              )}
            </Each>
            <If when={s.results().length}>
              <Button label="Search results" on={() => go("Search results")} />
            </If>
          </Scroll>
          <View style={{ gap: 4, borderTopWidth: 1, borderTopColor: edge, paddingTop: 9 }}>
            <Button
              label="Repositories"
              disabled={!s.login()}
              active={s.panel() === "Repos"}
              on={() => s.panel.set("Repos")}
            />
            <Button
              label={"Outbox" + (s.box().jobs.length ? "   " + s.box().jobs.length : "")}
              active={s.panel() === "Outbox"}
              on={() => s.panel.set("Outbox")}
            />
            <Button
              label="Settings"
              active={s.panel() === "Settings"}
              on={() => s.panel.set("Settings")}
            />
            <View style={{ ...row, padding: 5 }}>
              <Label
                fill
                text={s.login() ? "@" + s.login() : "GitHub CLI"}
                strong
                color={muted}
                lines={1}
              />
              <Button small label="Sync" on={() => s.sync(true)} />
            </View>
          </View>
        </View>
        <View style={{ width: 323, borderRightWidth: 1, borderRightColor: edge }}>
          <View style={{ ...rule, padding: 14, gap: 12 }}>
            <View style={row}>
              <Label fill text={s.folder()} strong size={18} lines={1} />
              <Button label="Issue +" on={() => s.panel.set("Create issue")} />
              <Button label="New PR" primary on={() => s.panel.set("Create")} />
            </View>
            <View style={row}>
              <Field
                fill
                id="search"
                placeholder="Filter or paste a GitHub link…"
                value={s.query()}
                change={(v) => {
                  s.query.set(v)
                  bulk.set(null)
                  remote.set([])
                }}
                submit={() => s.find(s.query())}
              />
              <Button label="Go" on={() => s.find(s.query())} />
            </View>
            <View style={row}>
              <Label
                fill
                text={rows().length + (rows().length === 1 ? " item" : " items")}
                color={muted}
                size={12}
              />
              <If when={!bulk() && rows().some((i) => i.tid)}>
                <Button
                  small
                  label="Read all ↗"
                  hint="Mark matching threads read on GitHub"
                  on={() => prepareRemote("Read on GitHub")}
                />
              </If>
              <Button
                small
                label={bulk() ? "Confirm local done" : "Done all"}
                disabled={!rows().length}
                on={() => {
                  const list = bulk()
                  if (!list) {
                    remote.set([])
                    bulk.set(rows().map((i) => JSON.stringify([i.key, i.pending, i.notified || null])))
                    return
                  }
                  for (const x of list) {
                    const [key, ids, stamp] = JSON.parse(x)
                    const i = s.box().items[key]
                    if (i && (i.notified || null) === stamp) acknowledge(i, ids, i.notified)
                  }
                  bulk.set(null)
                  s.touch()
                }}
              />
              <If when={bulk()}>
                <Button label="Cancel" small on={() => bulk.set(null)} />
              </If>
            </View>
            <If when={bulk() && rows().some((i) => i.tid)}>
              <Button label="Also mark done on GitHub…" on={() => prepareRemote("Done on GitHub")} />
            </If>
            <If when={remote().length}>
              <Label
                text={remote()[0]?.action + " · " + remote().length + " threads as @" + s.login()}
                strong
              />
              <View style={wrap}>
                <Button
                  primary
                  disabled={!!s.sending()}
                  label="Confirm batch"
                  on={() => {
                    const jobs = remote()
                    remote.set([])
                    void s.bulkGitHub(jobs)
                  }}
                />
                <Button label="Cancel" on={() => remote.set([])} />
              </View>
            </If>
          </View>
          <List
            ref={(node) => {
              listRef = node
            }}
            style={{ flex: 1 }}
            each={display()}
            estimatedItemSize={102}
            keyExtractor={(i) => i.key}
          >
            {(d) => (
              <If
                when={d().item}
                else={
                  <View style={{ ...row, padding: 10, backgroundColor: pale }}>
                    <Button
                      small
                      label={(d().collapsed ? "▸ " : "▾ ") + (d().name || "Other")}
                      on={() => collapse(d().name || "")}
                    />
                    <Label fill text={String(d().size)} color={muted} />
                    <Button
                      small
                      label="Done group"
                      on={() => {
                        const items = rows().filter(
                          (i) => (groupFor(s.box(), i)?.name || "") === d().name,
                        )
                        remote.set([])
                        bulk.set(items.map((i) => JSON.stringify([i.key, i.pending, i.notified || null])))
                      }}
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
                position: "absolute",
                top: 174,
                left: 20,
                right: 20,
                alignItems: "center",
                gap: 8,
              }}
            >
              <Label strong text={s.busy() || "No items here"} />
              <Label
                text={s.query() ? "Use Go to search GitHub." : "Sync or choose another view."}
                color={muted}
              />
            </View>
          </If>
        </View>
        <View style={{ flex: 1 }}>
          <If when={s.tabs().length}>
            <Scroll
              horizontal
              style={{ height: 40, flexShrink: 0, ...rule }}
              contentStyle={{ ...row, paddingHorizontal: 12 }}
            >
              <Each of={s.tabs()}>
                {(key) => (
                  <View style={{ ...row, gap: 0 }}>
                    <Button
                      small
                      active={s.selection() === key()}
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
                <Label fill strong text="Open on GitHub" size={18} />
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
                <Button label="Open" primary on={() => s.find(launcher())} />
              </View>
              <Label strong text="Recently opened" />
              <Each of={[...new Set([...s.history()].reverse())]}>
                {(key) => <Button label={key()} on={() => s.switchReview(key())} />}
              </Each>
            </Scroll>
          </If>
          <If when={s.panel() === "Repos"}>
            <Repos s={s} />
          </If>
          <If when={s.panel() === "Settings"}>
            <Settings s={s} />
          </If>
          <If when={s.panel() === "Outbox"}>
            <Outbox s={s} />
          </If>
          <Each of={s.panel().startsWith("Create") ? [s.panel()] : []}>{() => <Create s={s} />}</Each>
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
                    color={muted}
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
          paddingVertical: 7,
          backgroundColor: "#edf3f0",
          borderTopColor: edge,
          borderTopWidth: 1,
        }}
      >
        <Label text={s.demo ? "Demo" : s.total() + " unseen"} strong color={accent} size={12} />
        <Label
          fill
          color={s.issue() && !s.notice() ? danger : muted}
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
          color={muted}
          size={12}
        />
      </View>
    </View>
  )
}
