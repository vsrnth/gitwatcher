import { computed, signal, View } from "nsh"
import { colors, Button, Field, Label, wrap, rule } from "./ui"
import type { Store } from "./store"
import type { Group } from "./model"
import { countText } from "./countText"

export function Rules(props: { s: Store }) {
  const s = props.s,
    b = s.box,
    pattern = signal(""),
    name = signal(""),
    editing = signal(-1),
    attempted = signal(false),
    removing = signal(false)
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
  const snapshotCount = computed(() => Object.values(b().items).filter((i) => i.cached).length)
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
  function change(key: "ownPRs" | "ownIssues" | "cacheDiffs" | "syncDone") {
    const box = b()
    box[key] = !box[key]
    if (key === "cacheDiffs" && !box.cacheDiffs) {
      removing.set(false)
      for (const i of Object.values(box.items)) {
        delete i.cached
        delete i.cachedAt
      }
    }
    if ((key === "ownPRs" || key === "ownIssues") && box[key]) {
      box.lastSearch = 0
      for (const i of Object.values(box.items))
        if (i.mine && !i.done && i.state === "open" && (i.type === "Issue") === (key === "ownIssues"))
          i.unread = true
    }
    s.touch()
  }
  return (
    <View style={{ gap: 12 }}>
      <Label strong size={16} text="Inbox preferences" />
      <View style={wrap}>
        <Button active={!!b().ownPRs} label="Include my PRs" on={() => change("ownPRs")} />
        <Button active={!!b().ownIssues} label="Include my issues" on={() => change("ownIssues")} />
        <Button active={!!b().syncDone} label="Confirm Done on GitHub" on={() => change("syncDone")} />
      </View>
      <Label
        color={colors().muted}
        text="Include your open work even without feedback. Confirm Done on GitHub also offers to clear the matching notification when you finish an item."
      />
      <Label strong size={16} text="Inbox groups" />
      <Label
        color={colors().muted}
        text="First match wins. Combine filters with spaces and alternatives with commas. Use * for all other items."
      />
      <View style={wrap}>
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
      <View style={wrap}>
        <View style={{ flex: 1, minWidth: 150 }}>
          <Field
            id="group-name"
            value={name()}
            change={name.set}
            placeholder="Group name"
            error={nameError()}
          />
        </View>
        <Button
          label={editing() < 0 ? "Add rule" : "Update rule"}
          disabled={!name().trim() || !pattern().trim()}
          on={add}
        />
        <If when={editing() >= 0}>
          <Button label="Cancel" on={clear} />
        </If>
      </View>
      <If when={nameError()}>
        <View role="alert" accessibilityLiveRegion="assertive">
          <Label color={colors().danger} text={nameError()} />
        </View>
      </If>
      <Field
        id="rule"
        label="Group filter"
        value={pattern()}
        change={pattern.set}
        placeholder="org:studio type:pr"
      />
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
          <View style={{ ...rule(), paddingBottom: 12, gap: 6 }}>
            <View style={wrap}>
              <View style={{ flex: 1, minWidth: 120 }}>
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
      <Label text="Offline review" size={16} strong />
      <Label
        color={colors().muted}
        text="Keep up to ten PR snapshots including private code on this device. Turning this off removes cached snapshots, preserving drafts and review history."
      />
      <If
        when={removing()}
        else={
          <View style={wrap}>
            <Button
              red={b().cacheDiffs}
              label={b().cacheDiffs ? "Remove offline snapshots" : "Prefetch PR diffs"}
              on={() => (b().cacheDiffs ? removing.set(true) : change("cacheDiffs"))}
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
            on={() => change("cacheDiffs")}
          />
        </View>
      </If>
    </View>
  )
}
