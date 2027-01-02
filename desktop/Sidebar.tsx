import { Image, Scroll, Text, View, computed, effect, fontScale, keymap, windowSize } from "nsh"
import { FolderIcon, type IconName } from "./FolderIcon"
import { Avatar, Hint } from "./PullRequest"
import { belongs, type Item } from "./model"
import type { Store } from "./store"
import { colors, focusRing, Label, row, scrollbar } from "./ui"
import { countText } from "./countText"
import icon from "./Icon.svg"

const sections = [
  { title: "", folders: ["Inbox", "Done", "Hidden", "Comments", "Mentions", "Review requests"] },
  {
    title: "My work",
    folders: ["My pull requests", "My issues", "Watching", "Saved", "Later", "Snoozed"],
  },
  { title: "Activity", folders: ["GitHub unread", "Muted", "All activity"] },
] as const
const panels = [
  { label: "Repositories", panel: "Repos" },
  { label: "Outbox", panel: "Outbox" },
  { label: "Settings", panel: "Settings" },
] as const
const scale = () => Math.max(1, fontScale())
const tight = () => windowSize().width < 90 + 105 * scale()

function Heading(p: { title: string }) {
  return (
    <Text
      role="header"
      style={{
        fontSize: 12,
        fontWeight: 600,
        color: colors().muted,
        paddingStart: 10,
        paddingTop: 14,
        paddingBottom: 4,
      }}
    >
      {p.title}
    </Text>
  )
}

function NavRow(p: {
  icon: IconName
  label: string
  active: boolean
  utility?: boolean
  disabled?: boolean
  count?: number
  on: () => void
}) {
  const count = computed(() => p.count || 0)
  let ref: import("nsh/types").ViewRef
  // A wrapped label can grow when selected, especially at the scroll edge.
  effect(() => {
    if (p.active) ref?.reveal({ vertical: "nearest", animated: false })
  })
  return (
    <View
      role="button"
      ref={(node) => {
        ref = node
      }}
      focusable={!p.disabled}
      disabled={!!p.disabled}
      accessibilityLabel={p.utility ? p.label : p.label + (p.icon === "Group" ? " group" : " folder")}
      accessibilityValue={
        count() ? { text: countText(count(), "{count} item", "{count} items") } : undefined
      }
      accessibilityState={{ selected: p.active }}
      focusVisibleStyle={focusRing()}
      onPress={p.on}
      hoverStyle={{
        backgroundColor: p.active ? colors().navigationSelected : colors().navigationHover,
      }}
      activeStyle={{ backgroundColor: colors().navigationSelected }}
      style={{
        ...row,
        gap: 10,
        paddingHorizontal: 10,
        paddingVertical: 4,
        minHeight: 31,
        borderRadius: 7,
        cursor: p.disabled ? "default" : "pointer",
        opacity: p.disabled ? 0.45 : 1,
        backgroundColor: p.active ? colors().navigationSelected : "transparent",
      }}
    >
      <FolderIcon name={p.icon} active={p.active} />
      <Label fill strong={p.active} text={p.label} color={p.active ? colors().accent : colors().ink} />
      <If when={count()}>
        <Text
          style={{
            flexShrink: 0,
            minWidth: 21,
            paddingHorizontal: 5,
            paddingVertical: 2,
            borderRadius: 6,
            textAlign: "center",
            fontVariant: ["tabular-nums"],
            fontSize: 12,
            fontWeight: p.active ? 600 : 400,
            color: p.active ? colors().onFill : colors().muted,
            backgroundColor: p.active ? colors().accentFill : "transparent",
          }}
        >
          {String(count())}
        </Text>
      </If>
    </View>
  )
}

function Utilities(p: { s: Store }) {
  const s = p.s
  const unavailable = () => !!s.busy() || !!s.sending()
  return (
    <View style={{ marginTop: 6, borderTopWidth: 1, borderTopColor: colors().edge, paddingTop: 7 }}>
      <Each of={panels}>
        {(item) => (
          <NavRow
            utility
            icon={item().label}
            label={item().label}
            disabled={item().label === "Repositories" && !s.login()}
            count={item().label === "Outbox" ? s.box().jobs.length : undefined}
            active={s.panel() === item().panel || (item().panel === "Settings" && s.panel() === "Inbox settings")}
            on={() => s.panel.set(item().panel)}
          />
        )}
      </Each>
      <View
        style={{
          ...row,
          flexWrap: "wrap",
          marginTop: 7,
          borderTopWidth: 1,
          borderTopColor: colors().edge,
          paddingVertical: 12,
          paddingHorizontal: 5,
        }}
      >
        <View style={{ ...row, flexGrow: 1, maxWidth: "100%" }}>
          <If when={s.login() && !tight()}>
            <Avatar name={s.login().slice(0, 1)} />
          </If>
          <Label grow strong text={s.login() ? "@" + s.login() : "GitHub CLI"} />
        </View>
        <View
          role="button"
          focusable={!unavailable()}
          disabled={unavailable()}
          accessibilityLabel={s.busy() ? "Syncing…" : "Sync"}
          accessibilityState={{ busy: !!s.busy() }}
          onPress={() => s.sync(true)}
          focusVisibleStyle={focusRing()}
          hoverStyle={{ backgroundColor: colors().navigationHover }}
          activeStyle={{ backgroundColor: colors().navigationSelected }}
          style={{
            ...row,
            gap: 5,
            padding: 6,
            borderRadius: 6,
            cursor: unavailable() ? "default" : "pointer",
          }}
        >
          <FolderIcon name="Sync" />
          <Label
            size={12}
            strong
            text={s.busy() ? "Syncing…" : "Sync"}
            color={unavailable() ? colors().muted : colors().ink}
          />
        </View>
      </View>
    </View>
  )
}

export function Sidebar(p: {
  s: Store
  items: Item[]
  compact: boolean
  visible: boolean
  go: (folder: string) => void
  launch: () => void
}) {
  const s = p.s
  const groups = computed(() => s.box().groups.filter((g) => !g.hidden))
  const current = computed(() => (s.panel() === "Inbox settings" || panels.some((item) => item.panel === s.panel()) ? "" : s.folder()))
  // Let the whole footer scroll when pinning it would crowd out the folders.
  const pin = () => windowSize().height >= 500 * scale() && !tight()
  return (
    <View
      role="navigation"
      accessibilityLabel="Folders"
      style={{
        flexDirection: "column",
        display: p.visible ? "flex" : "none",
        width: p.compact ? "100%" : 218 * scale(),
        backgroundColor: colors().secondarySurface,
        borderEndWidth: 1,
        borderEndColor: colors().edge,
      }}
    >
      <View style={{ ...row, paddingVertical: 14, paddingHorizontal: 16 }}>
        <If when={!tight()}>
          <Image src={icon} accessible={false} style={{ width: 32, height: 32, flexShrink: 0 }} />
        </If>
        <Label fill strong size={17} text="gitwatcher" />
        <View
          role="button"
          focusable
          accessibilityLabel="Open a PR or issue"
          tooltip={<Hint text={"Open a PR or issue  " + keymap.label("mod+t")} end />}
          onPress={p.launch}
          style={{
            padding: 7,
            borderRadius: 7,
            backgroundColor: colors().hover,
            cursor: "pointer",
            flexShrink: 0,
          }}
          hoverStyle={{ backgroundColor: colors().navigationSelected }}
          activeStyle={{ backgroundColor: colors().soft }}
          focusVisibleStyle={focusRing()}
        >
          <FolderIcon name="Open" />
        </View>
      </View>
      <Scroll
        testID="folders"
        style={{ flex: 1 }}
        contentStyle={{ paddingHorizontal: 10, paddingBottom: 8 }}
        scrollbar={scrollbar("Scroll folders")}
      >
        <Each of={sections}>
          {(section) => (
            <View>
              <If when={section().title}>
                <Heading title={section().title} />
              </If>
              <Each of={section().folders}>
                {(name) => (
                  <NavRow
                    icon={name()}
                    label={name()}
                    active={current() === name()}
                    count={p.items.filter((i) => belongs(s.box(), i, name(), s.now())).length}
                    on={() => p.go(name())}
                  />
                )}
              </Each>
            </View>
          )}
        </Each>
        <If when={s.searchTerm()}>
          <NavRow
            icon="Search results"
            label="Search results"
            count={s.results().length}
            active={current() === "Search results"}
            on={() => p.go("Search results")}
          />
        </If>
        <If when={groups().length}>
          <Heading title="Inbox groups" />
          <Each of={groups()}>
            {(g) => (
              <NavRow
                icon="Group"
                label={g().name}
                active={current() === "• " + g().id}
                on={() => p.go("• " + g().id)}
              />
            )}
          </Each>
        </If>
        <If when={!pin()}>
          <Utilities s={s} />
        </If>
      </Scroll>
      <If when={pin()}>
        <View style={{ paddingHorizontal: 10 }}>
          <Utilities s={s} />
        </View>
      </If>
    </View>
  )
}
