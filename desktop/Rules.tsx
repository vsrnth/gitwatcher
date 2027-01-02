import { computed, fontScale, signal, View } from "nsh"
import type { ViewRef } from "nsh/types"
import { colors, Button, Field, Label, wrap } from "./ui"
import type { Store } from "./store"
import type { Group } from "./model"

export function Rules(props: { s: Store }) {
  const s = props.s,
    b = s.box,
    pattern = signal(""),
    name = signal(""),
    editing = signal(-1),
    attempted = signal(false)
  let editor: ViewRef
  const removed = signal<{ rule: Group; index: number }[]>([])
  function undoRemove() {
    const last = removed().at(-1)
    if (!last || editing() >= 0) return
    if (b().groups.some((g) => g.name === last.rule.name))
      return s.flash("Rename the existing group before restoring this rule.")
    b().groups.splice(last.index, 0, last.rule)
    removed.set(removed().slice(0, -1))
    s.touch()
  }
  const nameError = computed(() =>
    attempted() && b().groups.some((g, k) => k !== editing() && g.name === name().trim())
      ? "Choose a unique group name."
      : "",
  )
  function clear() {
    attempted.set(false)
    pattern.set("")
    name.set("")
    editing.set(-1)
  }
  function add() {
    if (!name().trim() || !pattern().trim()) return
    attempted.set(true)
    if (nameError()) return
    const list = b().groups,
      k = editing()
    const g = { ...list[k], name: name().trim(), pattern: pattern().trim() }
    if (k < 0) list.push(g)
    else list[k] = g
    clear()
    s.touch()
  }
  function toggle(g: Group, key: "notify" | "count" | "hidden") {
    b().groups = b().groups.map((x) =>
      x === g ? { ...g, [key]: key === "hidden" ? !g.hidden : g[key] === false } : x,
    )
    s.touch()
  }
  function move(k: number, by: number) {
    const groups = b().groups
    groups.splice(k + by, 0, ...groups.splice(k, 1))
    clear()
    s.touch()
  }
  return (
    <View style={{ gap: 12 }}>
      <Label
        color={colors().muted}
        text="First match wins. Combine filters with spaces and alternatives with commas. Use * for all other items."
      />
      <View style={wrap}>
        <Label text="Templates" size={12} strong color={colors().muted} />
        <Button
          label="Needs me"
          on={() => {
            name.set("Needs me")
            pattern.set("new:mention,team_mention,review_requested")
          }}
        />
        <Button
          label="New comments"
          on={() => {
            name.set("Feedback")
            pattern.set("new:comment")
          }}
        />
        <Button
          label="Drafts"
          on={() => {
            name.set("Drafts")
            pattern.set("type:pr state:draft")
          }}
        />
      </View>
      <View
        ref={(node) => {
          editor = node
        }}
        style={{ ...wrap, alignItems: "flex-start", gap: 12 }}
      >
        <View style={{ gap: 6, flexGrow: 1, flexBasis: 140 * fontScale(), maxWidth: "100%" }}>
          <Label text="Group name" size={12} strong />
          <Field
            id="group-name"
            value={name()}
            change={name.set}
            label="Group name"
            placeholder="e.g. Triage"
            error={nameError()}
          />
          <If when={nameError()}>
            <View role="alert" accessibilityLiveRegion="assertive">
              <Label color={colors().danger} text={nameError()} />
            </View>
          </If>
        </View>
        <View style={{ gap: 6, flexGrow: 2, flexBasis: 240 * fontScale(), maxWidth: "100%" }}>
          <Label text="Group filter" size={12} strong />
          <Field
            id="rule"
            label="Group filter"
            value={pattern()}
            change={pattern.set}
            placeholder="org:studio type:pr"
          />
        </View>
      </View>
      <View style={wrap}>
        <Button
          primary
          label={editing() < 0 ? "Add rule" : "Update rule"}
          disabled={!name().trim() || !pattern().trim()}
          on={add}
        />
        <If when={editing() >= 0}>
          <Button label="Cancel" on={clear} />
        </If>
      </View>
      <If when={removed().at(-1)}>
        {(last) => (
          <View style={wrap} ref={(node) => node.reveal({ vertical: "nearest", animated: false })}>
            <Label text={`Rule removed · ${last().rule.name}`} />
            <Button label="Undo" disabled={editing() >= 0} on={undoRemove} />
          </View>
        )}
      </If>
      <Each of={b().groups}>
        {(g, k) => (
          <View style={{ borderTopWidth: 1, borderTopColor: colors().edge, paddingTop: 12, gap: 8 }}>
            <View style={wrap}>
              <View style={{ flex: 1, minWidth: 80, maxWidth: "100%" }}>
                <Label text={g().name} strong />
              </View>
              <Button small label="Up" disabled={!k()} on={() => move(k(), -1)} />
              <Button
                small
                label="Down"
                disabled={k() === b().groups.length - 1}
                on={() => move(k(), 1)}
              />
              <Button
                small
                label="Edit"
                on={() => {
                  attempted.set(false)
                  editing.set(k())
                  name.set(g().name)
                  pattern.set(g().pattern)
                  editor.reveal({ animated: false })
                }}
              />
              <Button
                small
                red
                label="Remove rule"
                disabled={editing() >= 0}
                on={() => {
                  const index = k()
                  const [rule] = b().groups.splice(index, 1)
                  removed.set([...removed(), { rule, index }])
                  s.touch()
                }}
              />
            </View>
            <Label text={g().pattern} code color={colors().muted} size={12} />
            <View style={wrap}>
              <Button label={g().hidden ? "Unhide" : "Hide"} on={() => toggle(g(), "hidden")} />
              <If when={g().hidden}>
                <Label color={colors().muted} text="Banners and badge counts are off while this group is hidden." />
              </If>
              <If when={!g().hidden}>
                <Button label="Notify" active={g().notify !== false} on={() => toggle(g(), "notify")} />
                <Button label="Count" active={g().count !== false} on={() => toggle(g(), "count")} />
              </If>
            </View>
          </View>
        )}
      </Each>
    </View>
  )
}
