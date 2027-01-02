import { Canvas, colorScheme, computed, fontScale, keymap, platform, Scroll, signal, Text, View } from "nsh"
import { MenuButton } from "nsh/base"
import { Application } from "nsh/desktop"
import type { JSX, ViewRef } from "nsh/types"
import { themes, themeNames, type ThemeName } from "./colors"
import { countText } from "./countText"
import { Rules } from "./Rules"
import type { Store } from "./store"
import { Button, colors, focusRing, Label, row, rule, scrollbar, wrap } from "./ui"

const previewWidth = 78
const previewGap = 10
const appearanceModes = ["system", "light", "dark"] as const

const sections = {
  appearance: "Appearance",
  theme: "Theme",
  notifications: "Notification settings",
  inbox: "Inbox preferences",
  groups: "Inbox groups",
  repositories: "Watched repositories",
  offline: "Offline review",
  device: "On this device",
  shortcuts: "Shortcuts",
}
const destinations = Object.entries(sections).map(([id, label]) => ({ id, label }))

function Preference(p: { label: string; detail?: string; active: boolean; on: () => void }) {
  return (
    <View
      role="button"
      focusable
      accessibilityLabel={p.label}
      accessibilityDescription={p.detail}
      accessibilityState={{ pressed: p.active }}
      onPress={() => p.on()}
      style={{ ...row, gap: 12, cursor: "pointer", padding: 8, borderRadius: 7 }}
      hoverStyle={{ backgroundColor: colors().rowHover }}
      activeStyle={{ backgroundColor: colors().hover }}
      focusVisibleStyle={focusRing()}
    >
      <View style={{ flex: 1, gap: 3 }}>
        <Label text={p.label} strong />
        <If when={p.detail}>
          <Label text={p.detail || ""} color={colors().muted} size={12} />
        </If>
      </View>
      <View
        accessible={false}
        style={{
          ...row,
          flexShrink: 0,
          width: 34,
          padding: 2,
          borderRadius: 10,
          justifyContent: p.active ? "flex-end" : "flex-start",
          backgroundColor: p.active ? colors().accentFill : colors().fieldBorder,
        }}
      >
        <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: colors().onFill }} />
      </View>
    </View>
  )
}

// Draw the same miniature workspace in both palettes, split down the middle for System.
function ThemePreview(p: { mode: (typeof appearanceModes)[number]; theme: ThemeName }) {
  return (
    <Canvas
      accessible={false}
      style={{ height: 60, borderRadius: 5, overflow: "hidden" }}
      draw={(ctx, { width, height }) => {
        const palettes = themes[p.theme]
        function paint(c: typeof palettes.light) {
          const sidebar = Math.round(width * 0.29)
          const list = Math.round(width * 0.32)
          const start = sidebar + list
          ctx.fillStyle = c.surface
          ctx.fillRect(0, 0, width, height)
          ctx.fillStyle = c.secondarySurface
          ctx.fillRect(0, 0, sidebar, height)
          ctx.fillStyle = c.soft
          ctx.fillRect(sidebar, 0, list, 20)
          ctx.fillStyle = c.edge
          ctx.fillRect(start, 0, 1, height)
          ctx.fillRect(sidebar, 20, list, 1)
          ctx.fillRect(sidebar, 40, list, 1)
          function bar(x: number, y: number, w: number, color: string) {
            ctx.fillStyle = color
            ctx.beginPath()
            ctx.roundRect(x, y, w, 4, 2)
            ctx.fill()
          }
          bar(sidebar * 0.15, 8, sidebar * 0.7, c.accent)
          for (let i = 0; i < 3; i++) {
            bar(sidebar * 0.15, 20 + i * 10, sidebar * 0.52, c.edge)
            bar(sidebar + list * 0.15, 8 + i * 20, list * 0.65, i ? c.edge : c.accent)
          }
          bar(start + width * 0.06, 8, width * 0.19, c.muted)
          bar(start + width * 0.06, 20, width * 0.27, c.edge)
          bar(start + width * 0.06, 29, width * 0.21, c.edge)
          bar(start + width * 0.06, 44, width * 0.12, c.accent)
        }
        if (p.mode === "system") {
          paint(palettes.light)
          ctx.beginPath()
          ctx.rect(width / 2, 0, width / 2, height)
          ctx.clip()
          paint(palettes.dark)
        } else {
          paint(palettes[p.mode])
        }
      }}
    />
  )
}

function Appearance(p: { s: Store; compact: boolean }) {
  return (
    <View style={{ ...wrap, gap: previewGap, alignItems: "stretch" }}>
      <Each of={appearanceModes}>
        {(mode) => {
          const selected = () => p.s.appearance() === mode()
          const label = mode()[0].toUpperCase() + mode().slice(1)
          return (
            <View
              role="button"
              focusable
              accessibilityLabel={label}
              accessibilityState={{ pressed: selected() }}
              onPress={() => p.s.chooseAppearance(mode())}
              style={{
                flex: 1,
                minWidth: p.compact ? "100%" : previewWidth * fontScale(),
                maxWidth: "100%",
                cursor: "pointer",
                borderRadius: 12,
                padding: 5,
                gap: 7,
                borderWidth: 2,
                borderColor: selected() ? colors().accent : colors().edge,
                backgroundColor: selected() ? colors().soft : colors().surface,
              }}
              hoverStyle={{ backgroundColor: selected() ? colors().soft : colors().hover }}
              activeStyle={{ backgroundColor: colors().navigationSelected }}
              focusVisibleStyle={{ ...focusRing(), outlineOffset: 2 }}
            >
              <If when={!p.compact}>
                <ThemePreview mode={mode()} theme={p.s.theme()} />
              </If>
              <Text
                style={{
                  textAlign: "center",
                  paddingTop: p.compact ? 2 : 0,
                  paddingBottom: 2,
                  fontSize: 12,
                  fontWeight: 600,
                  color: selected() ? colors().accent : colors().ink,
                }}
              >
                {(selected() ? "✓ " : "") + label}
              </Text>
            </View>
          )
        }}
      </Each>
    </View>
  )
}

function ThemeOption(p: { s: Store; name: ThemeName }) {
  const sample = () => themes[p.name][colorScheme()]
  const selected = () => p.s.theme() === p.name
  const size = () => 18 * Math.max(1, fontScale())
  return (
    <View
      role="button"
      focusable
      accessibilityLabel={p.name}
      accessibilityState={{ pressed: selected() }}
      focusVisibleStyle={focusRing()}
      hoverStyle={{ backgroundColor: colors().hover }}
      onPress={() => p.s.chooseTheme(p.name)}
      style={{
        ...row,
        gap: 6,
        cursor: "pointer",
        backgroundColor: selected() ? colors().soft : colors().pale,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 6,
      }}
    >
      <View
        style={{
          width: size(),
          height: size(),
          borderRadius: size() / 2,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: sample().accentFill,
        }}
      >
        <If when={selected()}>
          <Label text="✓" size={12} strong color={sample().onFill} />
        </If>
      </View>
      <Label text={p.name} size={12} strong color={selected() ? colors().accent : colors().ink} />
    </View>
  )
}

function OfflineReview(p: { s: Store }) {
  const b = p.s.box
  const removing = signal(false)
  const snapshotCount = computed(() => Object.values(b().items).filter((i) => i.cached).length)
  function change() {
    const box = b()
    box.cacheDiffs = !box.cacheDiffs
    if (!box.cacheDiffs) {
      removing.set(false)
      for (const i of Object.values(box.items)) {
        delete i.cached
        delete i.cachedAt
      }
    }
    p.s.touch()
  }
  return (
    <View style={{ gap: 12 }}>
      <Label
        color={colors().muted}
        text="Save up to ten PR snapshots on this device, including private code. Turning this off removes snapshots and keeps drafts and review history."
      />
      <If
        when={removing()}
        else={
          <View style={wrap}>
            <Button
              red={b().cacheDiffs}
              label={b().cacheDiffs ? "Remove offline snapshots" : "Prefetch PR diffs"}
              on={() => (b().cacheDiffs ? removing.set(true) : change())}
            />
          </View>
        }
      >
        <View role="alert" accessibilityLiveRegion="assertive">
          <Label
            strong
            text={
              snapshotCount()
                ? "Turn off prefetching and remove all offline snapshots from this device?"
                : "Turn off prefetching? There are no saved snapshots."
            }
          />
        </View>
        <View style={wrap}>
          <Button label="Cancel" on={() => removing.set(false)} />
          <Button
            id="confirm-remove-snapshots"
            primary
            red
            label={
              !snapshotCount()
                ? "Turn off prefetching"
                : countText(snapshotCount(), "Remove {count} snapshot", "Remove {count} snapshots")
            }
            on={change}
          />
        </View>
      </If>
    </View>
  )
}

const shortcuts = [
  ["Next", "mod+j"],
  ["Previous", "mod+k"],
  ["Refresh", "mod+r"],
  ["Done", "shift+d"],
  ["Later", "shift+l"],
  ["Show or hide preview", "s"],
  ["Keep tab", "enter"],
  ["Next new feedback", "n"],
  ["Previous new feedback", "p"],
  ["Summary or discussion", "mod+1"],
  ["Open diff", "mod+2"],
  ["Review", "mod+3"],
  ["Manage", "mod+4"],
] as const

export function Settings(p: { s: Store }) {
  const s = p.s
  const b = s.box
  const paused = () => b().paused > s.now()
  const width = signal(0)
  const maxWidth = 780
  const inset = () => (width() < 240 ? 8 : width() < 480 ? 16 : 24)
  const compact = () =>
    Math.min(width(), maxWidth) - 2 * inset() <
    appearanceModes.length * previewWidth * fontScale() + (appearanceModes.length - 1) * previewGap
  const column = () =>
    ({
      width: "100%",
      maxWidth,
      alignSelf: "center",
      paddingHorizontal: inset(),
    }) as const
  const anchors: Record<string, ViewRef> = {}
  function Section(p: { id: keyof typeof sections; children: JSX.Element }) {
    return (
      <View
        ref={(node) => {
          anchors[p.id] = node
          if (p.id === "inbox" && s.panel() === "Inbox settings") node.reveal({ animated: false })
        }}
        style={{ paddingTop: 20, gap: 9 }}
      >
        <If when={p.id !== "groups"}>
          <View role="header">
            <Label text={sections[p.id]} size={15} strong />
          </View>
        </If>
        <View
          style={
            p.id === "appearance" || p.id === "groups"
              ? {}
              : {
                  backgroundColor: colors().surface,
                  borderRadius: 15,
                  padding: 8,
                  gap: 2,
                  boxShadow: [{ x: 0, y: 1, blur: 4, color: colors().overlayShadow }],
                }
          }
        >
          {p.children}
        </View>
      </View>
    )
  }
  function toggle(key: "ownPRs" | "ownIssues" | "syncDone" | "previews" | "bots") {
    const box = b()
    box[key] = !box[key]
    if ((key === "ownPRs" || key === "ownIssues") && box[key]) {
      box.lastSearch = 0
      for (const i of Object.values(box.items))
        if (i.mine && !i.done && i.state === "open" && (i.type === "Issue") === (key === "ownIssues"))
          i.unread = true
    }
    s.touch()
  }
  return (
    <View
      style={{ flex: 1, backgroundColor: colors().inset }}
      onLayout={({ bounds }) => width.set(bounds.size.width)}
    >
      <View style={{ ...rule(), backgroundColor: colors().surface }}>
        <View
          style={{
            ...column(),
            ...wrap,
            paddingVertical: compact() ? 8 : 12,
            gap: 6,
            justifyContent: "space-between",
          }}
        >
          <If when={!compact()}>
            <Label text="Settings" grow strong size={20} />
          </If>
          <MenuButton
            accessibilityLabel="Jump to section"
            items={destinations}
            onSelect={({ id }) => anchors[id]?.reveal({ animated: false })}
            style={{
              maxWidth: "100%",
              paddingHorizontal: compact() ? 6 : 10,
              paddingVertical: 7,
              borderRadius: 6,
              backgroundColor: colors().pale,
              cursor: "pointer",
            }}
            hoverStyle={{ backgroundColor: colors().hover }}
            focusVisibleStyle={focusRing()}
          >
            <Label text={compact() ? "Settings ▾" : "Jump to  ▾"} strong size={12} />
          </MenuButton>
          <Button label="Back" on={() => s.panel.set("")} />
        </View>
      </View>
      <Scroll
        testID="settings"
        scrollbar={scrollbar("Scroll settings")}
        style={{ flex: 1 }}
        contentStyle={{ paddingBottom: 24 }}
      >
        <View style={column()}>
          <If when={s.issue()}>
            <View
              role="alert"
              style={{ marginTop: 16, padding: 12, borderRadius: 8, backgroundColor: colors().dangerSurface }}
            >
              <Label text={s.issue()} color={colors().danger} />
            </View>
          </If>
          <Section id="appearance">
            <Appearance s={s} compact={compact()} />
          </Section>
          <Section id="theme">
            <View style={wrap}>
              <Each of={themeNames}>
                {(name) => <ThemeOption s={s} name={name()} />}
              </Each>
            </View>
          </Section>
          <Section id="notifications">
            <Preference label="Show notification banners" active={b().alerts} on={s.enable} />
            <Preference
              label="Show private previews"
              detail="Private repository names and feedback can appear on your lock screen."
              active={b().previews}
              on={() => toggle("previews")}
            />
            <View style={{ ...wrap, padding: 8, gap: 8 }}>
              <If when={b().alerts}>
                <Button label="Send a test notification" on={s.testBanner} />
              </If>
              <Button
                label={paused() ? "Resume alerts" : "Pause alerts for 1h"}
                on={() => {
                  b().paused = paused() ? 0 : Date.now() + 3600000
                  s.touch()
                }}
              />
              <Button
                label="GitHub preferences ↗"
                on={() => s.open("https://github.com/settings/notifications")}
              />
            </View>
          </Section>
          <Section id="inbox">
            <View style={{ padding: 8 }}>
              <Label
                color={colors().muted}
                text="Enable GitHub web notifications for the activity you want here. Watch participating conversations and mentions for everyday work. Use All Activity for repositories you manage."
              />
            </View>
            <Preference
              label="Include my PRs"
              detail="Show your open pull requests even without feedback."
              active={!!b().ownPRs}
              on={() => toggle("ownPRs")}
            />
            <Preference
              label="Include my issues"
              detail="Show your open issues even without feedback."
              active={!!b().ownIssues}
              on={() => toggle("ownIssues")}
            />
            <Preference label="Include bot comments" active={b().bots} on={() => toggle("bots")} />
            <Preference
              label="Confirm Done on GitHub"
              detail="Offer to clear the GitHub notification when you mark an item done."
              active={!!b().syncDone}
              on={() => toggle("syncDone")}
            />
          </Section>
          <Section id="groups">
            <Rules s={s} />
          </Section>
          <Section id="repositories">
            <View style={{ padding: 8, gap: 12 }}>
              <If when={!b().repos.length}>
                <Label strong text="No repositories watched" />
              </If>
              <Label
                color={colors().muted}
                text="Enter owner/repo in search to watch open PRs in gitwatcher. Paste a PR or issue link to watch one conversation."
              />
              <Each of={b().repos}>
                {(r, k) => (
                  <View style={wrap}>
                    <Label grow strong text={r()} />
                    <Button
                      label="Stop watching"
                      on={() => {
                        b().repos.splice(k(), 1)
                        s.touch()
                      }}
                    />
                  </View>
                )}
              </Each>
            </View>
          </Section>
          <Section id="offline">
            <View style={{ padding: 8 }}>
              <OfflineReview s={s} />
            </View>
          </Section>
          <Section id="device">
            <Preference label="Launch at login" active={s.launch()} on={s.startup} />
            <View style={{ padding: 8, gap: 8 }}>
              <Label
                color={colors().muted}
                text="gitwatcher stores PR metadata, feedback, read history, drafts and the outbox on this device under your GitHub user ID."
              />
              <Label
                color={colors().muted}
                text={`Sync continues when you close the window. Quit with ${keymap.label("mod+q")}.`}
              />
              <If when={platform.os === "linux"}>
                <Label
                  color={colors().muted}
                  text="If your desktop has no tray icon, launch gitwatcher again to reopen the inbox."
                />
                <View style={wrap}>
                  <Button label="Quit gitwatcher" on={() => Application.quit()} />
                </View>
              </If>
            </View>
          </Section>
          <Section id="shortcuts">
            <View style={{ ...wrap, padding: 8, gap: 12, columnGap: 32 }}>
              <Each of={shortcuts}>
                {(entry) => (
                  <View style={{ ...wrap, flexGrow: 1, flexBasis: 220 * fontScale(), maxWidth: "100%" }}>
                    <Label grow text={entry()[0]} />
                    <View
                      style={{
                        backgroundColor: colors().pale,
                        borderRadius: 5,
                        paddingHorizontal: 7,
                        paddingVertical: 4,
                      }}
                    >
                      <Label strong size={12} text={keymap.label(entry()[1])} />
                    </View>
                  </View>
                )}
              </Each>
            </View>
          </Section>
        </View>
      </Scroll>
    </View>
  )
}
