import { signal, View } from "nsh"
import { Button, Field, Label, muted, row, wrap, rule } from "./ui"
import type { Store } from "./store"
import type { Group } from "./model"

export function Rules(props: { s: Store }) {
  const s = props.s,
    b = s.box,
    pattern = signal(""),
    name = signal(""),
    editing = signal(-1)
  function clear() {
    pattern.set("")
    name.set("")
    editing.set(-1)
  }
  function add() {
    if (!name().trim() || !pattern().trim()) return
    const list = b().groups,
      k = editing()
    if (list.some((g, n) => n !== k && g.name === name().trim()))
      return s.flash("Choose a unique group name.")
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
    if (key === "cacheDiffs" && !box.cacheDiffs)
      for (const i of Object.values(box.items)) {
        delete i.cached
        delete i.cachedAt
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
        <Button
          active={b().ownPRs}
          label={(b().ownPRs ? "✓ " : "") + "Include my PRs"}
          on={() => change("ownPRs")}
        />
        <Button
          active={b().ownIssues}
          label={(b().ownIssues ? "✓ " : "") + "Include my issues"}
          on={() => change("ownIssues")}
        />
        <Button
          active={b().syncDone}
          label={(b().syncDone ? "✓ " : "") + "Confirm Done on GitHub"}
          on={() => change("syncDone")}
        />
      </View>
      <Label
        color={muted}
        text="Include your open work even without feedback. Confirm Done on GitHub also offers to clear the matching notification when you finish an item."
      />
      <Label strong size={16} text="Inbox groups" />
      <Label
        color={muted}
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
      <View style={row}>
        <Field id="group-name" fill value={name()} change={name.set} placeholder="Group name" />
        <Button
          label={editing() < 0 ? "Add rule" : "Update rule"}
          disabled={!name().trim() || !pattern().trim()}
          on={add}
        />
        <If when={editing() >= 0}>
          <Button label="Cancel" on={clear} />
        </If>
      </View>
      <Field
        id="rule"
        value={pattern()}
        change={pattern.set}
        placeholder="org:studio type:pr review:changes_requested"
      />
      <Each of={b().groups}>
        {(g, k) => (
          <View style={{ ...rule, paddingBottom: 12, gap: 6 }}>
            <View style={row}>
              <Label text={g().name} fill strong />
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
                  editing.set(k())
                  name.set(g().name)
                  pattern.set(g().pattern)
                }}
              />
              <Button
                small
                red
                label="Remove"
                on={() => {
                  b().groups.splice(k(), 1)
                  clear()
                  s.touch()
                }}
              />
            </View>
            <Label text={g().pattern} code color={muted} size={12} />
            <View style={wrap}>
              <Button label={g().hidden ? "Unhide" : "Hide"} on={() => toggle(g(), "hidden")} />
              <Button
                label={g().notify === false ? "Notify off" : "Notify on"}
                disabled={g().hidden}
                active={g().notify !== false && !g().hidden}
                on={() => toggle(g(), "notify")}
              />
              <Button
                label={g().count === false ? "Count off" : "Count on"}
                disabled={g().hidden}
                active={g().count !== false && !g().hidden}
                on={() => toggle(g(), "count")}
              />
            </View>
          </View>
        )}
      </Each>
      <Label text="Offline review" size={16} strong />
      <Label
        color={muted}
        text="Keep up to ten PR snapshots including private code on this device. Turning this off removes cached snapshots, preserving drafts and review history."
      />
      <View style={row}>
        <Button
          label={b().cacheDiffs ? "Remove offline snapshots" : "Prefetch PR diffs"}
          on={() => change("cacheDiffs")}
        />
      </View>
    </View>
  )
}
