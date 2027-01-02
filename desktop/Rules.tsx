import { Canvas, computed, fontScale, signal, View } from "nsh"
import { MenuButton, type MenuButtonItem } from "nsh/base"
import type { JSX } from "nsh/types"
import { Button, colors, Field, focusRing, Label, row, wrap } from "./ui"
import { AddCondition, Chips, Destination, RuleEditor } from "./RuleEditor"
import { FolderIcon } from "./FolderIcon"
import { PresetEditor, presetNames } from "./PresetEditor"
import { emptyRouting, presetRouting, type Preset } from "./inboxPresets"
import { groupCounts, ruleTerms, OTHER, type Group, type Rule } from "./model"
import type { Store } from "./store"

function Step(p: { label: string; first?: boolean; last?: boolean }) {
  return (
    <View style={{ alignSelf: "stretch", justifyContent: "center", minHeight: 24 }}>
      <View
        accessible={false}
        style={{
          position: "absolute",
          start: 11,
          width: 1,
          top: p.first ? "50%" : -10,
          bottom: p.last ? "50%" : -10,
          backgroundColor: colors().edge,
        }}
      />
      <View
        style={{
          minWidth: 24,
          minHeight: 24,
          paddingHorizontal: 3,
          borderWidth: 1,
          borderColor: colors().edge,
          backgroundColor: colors().surface,
          borderRadius: 15,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Label text={p.label} size={12} strong color={colors().muted} />
      </View>
    </View>
  )
}

function OrderRow(p: {
  kind: "group" | "rule"
  label: string
  index: number
  length: number
  stacked: boolean
  move: (from: number, to: number) => void
  actions: MenuButtonItem[]
  select: (id: string) => void
  children: JSX.Element
}) {
  const over = signal(false)
  const deletion = () => p.actions.find((action) => action.id === "delete")!
  const dragKey = () => p.kind + "-"
  return (
    <View
      testID={p.kind + "-row-" + p.index}
      canDrop={(value) => typeof value === "string" && value.startsWith(dragKey())}
      onDragEnter={() => over.set(true)}
      onDragLeave={() => over.set(false)}
      onDrop={({ value }) => {
        over.set(false)
        p.move(Number(String(value).slice(dragKey().length)), p.index)
      }}
      style={{
        ...row,
        gap: p.stacked ? 4 : 10,
        paddingTop: p.stacked ? 34 : p.kind === "rule" ? 9 : 6,
        paddingBottom: p.kind === "rule" ? 9 : 6,
        paddingHorizontal: 7,
        borderTopWidth: p.index || p.kind === "group" ? 1 : 0,
        borderTopColor: colors().edge,
        backgroundColor: over() ? colors().soft : colors().surface,
      }}
    >
      <View
        testID={p.kind + "-handle-" + p.index}
        dragValue={dragKey() + p.index}
        dragPreview={
          <View style={{ padding: 8, backgroundColor: colors().pale, borderRadius: 6 }}>
            <Label text={p.label} />
          </View>
        }
        style={p.stacked ? { position: "absolute", top: 2, start: 4 } : {}}
      >
        <MenuButton
          accessibilityLabel={"Manage " + p.label}
          testID={p.kind + "-actions-" + p.index}
          items={[
            { id: "up", label: "Move up", disabled: !p.index },
            { id: "down", label: "Move down", disabled: p.index === p.length - 1 },
            ...p.actions,
          ]}
          onSelect={({ id }) => {
            if (id === "up" || id === "down") p.move(p.index, p.index + (id === "up" ? -1 : 1))
            else p.select(id)
          }}
          accessibilityHint="Drag to reorder or open the row menu."
          style={{ padding: 6, borderRadius: 6, cursor: "grab" }}
          hoverStyle={{ backgroundColor: colors().hover }}
          focusVisibleStyle={focusRing()}
        >
          <Canvas
            accessible={false}
            style={{ width: 10, height: 18 }}
            draw={(ctx) => {
              ctx.fillStyle = colors().muted
              for (const x of [2, 7])
                for (const y of [3, 8, 13]) {
                  ctx.beginPath()
                  ctx.arc(x, y, 1.3, 0, Math.PI * 2)
                  ctx.fill()
                }
            }}
          />
        </MenuButton>
      </View>
      <If when={p.kind === "rule" && !p.stacked}>
        <Step label={String(p.index + 1)} first={!p.index} />
      </If>
      <View style={{ ...wrap, flex: 1, gap: 10 }}>
        <If when={p.kind === "rule" && p.stacked}>
          <Label size={12} text={"Rule " + (p.index + 1)} color={colors().muted} />
        </If>
        {p.children}
      </View>
      <View
        role="button"
        focusable={!deletion().disabled}
        disabled={!!deletion().disabled}
        accessibilityLabel={(p.kind === "group" ? "Delete " : "Remove ") + p.label}
        onPress={() => p.select("delete")}
        style={{
          padding: 6,
          borderRadius: 6,
          cursor: "pointer",
          opacity: deletion().disabled ? 0.45 : 1,
          ...(p.stacked ? { position: "absolute" as const, top: 2, end: 4 } : {}),
        }}
        hoverStyle={{ backgroundColor: colors().dangerSurface }}
        focusVisibleStyle={focusRing()}
      >
        <FolderIcon name="Trash" />
      </View>
    </View>
  )
}

function Delivery(p: {
  label: string
  group: string
  active: boolean
  toggle: () => void
  compact: boolean
}) {
  return (
    <View
      role="switch"
      focusable
      accessibilityLabel={p.label + " for " + p.group}
      accessibilityHint={
        p.label === "Notify" ? "Allow notification banners" : "Include unseen activity in the badge"
      }
      accessibilityState={{ checked: p.active }}
      onPress={p.toggle}
      style={{
        ...row,
        justifyContent: "center",
        width: p.compact ? "auto" : 70,
        padding: 6,
        cursor: "pointer",
        borderRadius: 7,
      }}
      hoverStyle={{ backgroundColor: colors().hover }}
      focusVisibleStyle={focusRing()}
    >
      <If when={p.compact}>
        <Label text={p.label} size={12} />
      </If>
      <View
        accessible={false}
        style={{
          ...row,
          width: 28,
          padding: 2,
          borderRadius: 8,
          justifyContent: p.active ? "flex-end" : "flex-start",
          backgroundColor: p.active ? colors().accentFill : colors().fieldBorder,
        }}
      >
        <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: colors().onFill }} />
      </View>
    </View>
  )
}

export function Rules(props: { s: Store }) {
  const s = props.s,
    b = s.box
  const width = signal(0)
  const compact = () => width() < 440 * fontScale()
  const stacked = () => width() < 240 * fontScale()
  const counts = computed(() => groupCounts(b(), s.now()))
  const editing = signal<string | null>(null)
  const name = signal("")
  const draft = signal<Rule | null>(null)
  const initialField = signal("")
  const setup = signal<Preset | null>(null)
  const removed = signal<{ label: string; undo: () => void } | null>(null)
  const error = signal("")
  const nameError = computed(() =>
    b().groups.some((g) => g.id !== editing() && g.name === name().trim())
      ? "Choose a unique group name."
      : "",
  )
  const table = () => ({
    borderWidth: 1,
    borderColor: colors().edge,
    borderRadius: 10,
    backgroundColor: colors().surface,
    overflow: "hidden" as const,
  })
  function editGroup(g?: Group) {
    setup.set(null)
    error.set("")
    name.set(g?.name ?? "")
    editing.set(g?.id ?? "")
  }
  function saveGroup() {
    if (!name().trim() || nameError() || editing() === null) return
    const id = editing() || crypto.randomUUID()
    const groups = b().groups
    b().groups = editing()
      ? groups.map((g) => (g.id === id ? { ...g, name: name().trim() } : g))
      : [...groups, { id, name: name().trim() }]
    editing.set(null)
    s.touch()
  }
  function applyPreset(routing: ReturnType<typeof presetRouting>) {
    Object.assign(b(), routing)
    removed.set(null)
    error.set("")
    setup.set(null)
    s.touch()
  }
  function toggle(g: Group, key: "notify" | "count" | "hidden") {
    b().groups = b().groups.map((x) =>
      x.id === g.id ? { ...g, [key]: key === "hidden" ? !g.hidden : g[key] === false } : x,
    )
    if (key === "hidden" && s.folder() === "• " + g.id) s.folder.set("Inbox")
    s.touch()
  }
  function move<T>(list: T[], from: number, to: number) {
    const next = list.slice()
    if (next[from] && next[to]) next.splice(to, 0, ...next.splice(from, 1))
    return next
  }
  function deleteGroup(g: Group, index: number) {
    if (b().fallback === g.id || b().rules.some((r) => r.target === g.id))
      return error.set(
        "Change the destination of rules and All other items before deleting " + g.name + ".",
      )
    b().groups = b().groups.filter((x) => x.id !== g.id)
    if (s.folder() === "• " + g.id) s.folder.set("Inbox")
    removed.set({
      label: "Group deleted · " + g.name,
      undo: () => {
        if (b().groups.some((x) => x.name === g.name))
          return error.set("Rename the existing group before restoring " + g.name + ".")
        b().groups.splice(index, 0, g)
        removed.set(null)
        s.touch()
      },
    })
    error.set("")
    s.touch()
  }
  function editRule(rule?: Rule, field = "") {
    setup.set(null)
    initialField.set(field)
    draft.set(rule ?? { id: "", pattern: "", target: b().groups[0]?.id ?? OTHER })
  }
  function saveRule(rule: Rule) {
    b().rules = rule.id
      ? b().rules.map((r) => (r.id === rule.id ? rule : r))
      : [...b().rules, { ...rule, id: crypto.randomUUID() }]
    draft.set(null)
    error.set("")
    s.touch()
  }
  function removeCondition(rule: Rule, index: number, term: number) {
    const terms = ruleTerms(rule.pattern)
    if (terms.length === 1) return deleteRule(rule, index)
    const [removedTerm] = terms.splice(term, 1)
    const pattern = terms.join(" ")
    saveRule({ ...rule, pattern })
    removed.set({
      label: "Condition removed · " + removedTerm,
      undo: () => {
        const current = b().rules.find((r) => r.id === rule.id)
        if (current) {
          const next = ruleTerms(current.pattern)
          next.splice(term, 0, removedTerm)
          saveRule({ ...current, pattern: next.join(" ") })
        }
        removed.set(null)
      },
    })
  }
  function deleteRule(rule: Rule, index: number) {
    b().rules = b().rules.filter((r) => r.id !== rule.id)
    removed.set({
      label: "Rule removed · " + rule.pattern,
      undo: () => {
        b().rules.splice(index, 0, rule)
        removed.set(null)
        s.touch()
      },
    })
    error.set("")
    s.touch()
  }
  return (
    <View style={{ gap: 10 }} onLayout={({ bounds }) => width.set(bounds.size.width)}>
      <View style={{ ...wrap, alignItems: "flex-end" }}>
        <View style={{ flexGrow: 1, flexBasis: 240, maxWidth: "100%", gap: 8 }}>
          <View role="header">
            <Label text="Inbox groups" size={16} strong />
          </View>
          <Label text="Each group appears separately in your inbox." color={colors().muted} />
        </View>
        <MenuButton
          accessibilityLabel="Inbox presets"
          disabled={!!draft() || editing() !== null}
          items={Object.entries(presetNames).map(([id, label]) => ({ id, label }))}
          onSelect={({ id }) => setup.set(id as Preset)}
          style={{ ...row, padding: 7, borderRadius: 6, cursor: "pointer" }}
          hoverStyle={{ backgroundColor: colors().hover }}
          focusVisibleStyle={focusRing()}
        >
          <Label text="Presets ▾" size={12} strong />
        </MenuButton>
        <View
          role="button"
          accessibilityLabel="New group"
          disabled={editing() !== null || !!setup()}
          focusable={editing() === null && !setup()}
          onPress={() => editGroup()}
          style={{
            ...row,
            gap: 4,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: colors().edge,
            paddingVertical: 5,
            paddingHorizontal: 9,
            cursor: "pointer",
            backgroundColor: colors().surface,
          }}
          hoverStyle={{ backgroundColor: colors().hover }}
          focusVisibleStyle={focusRing()}
        >
          <FolderIcon name="Open" />
          <Label text="New group" strong />
        </View>
      </View>
      <If when={setup()}>
        {(kind) => (
          <PresetEditor
            box={b()}
            now={s.now()}
            preset={kind()}
            close={() => setup.set(null)}
            apply={applyPreset}
          />
        )}
      </If>
      <If when={emptyRouting(b()) && editing() === null && !draft() && !setup()}>
        <View style={{ gap: 9, padding: 12, backgroundColor: colors().surface, borderRadius: 8 }}>
          <Label strong text="Prioritize your work across repositories" />
          <Label
            grow
            text="Separate feedback on your PRs, reviews you owe and new mentions. Keep other activity quiet."
            color={colors().muted}
          />
          <View style={wrap}>
            <Button primary label="Preview developer inbox" on={() => setup.set("developer")} />
            <Button
              small
              label="Use review preset"
              on={() => applyPreset(presetRouting(b(), "review"))}
            />
          </View>
        </View>
      </If>
      <If when={b().groups.length}>
        <View style={table()}>
          <If when={!compact()}>
            <View
              style={{
                ...row,
                gap: 6,
                paddingStart: 39,
                paddingEnd: 45,
                paddingVertical: 8,
                backgroundColor: colors().surface,
              }}
            >
              <Label fill strong size={12} color={colors().muted} text="Name" />
              <Each of={["Notify", "Count"]}>
                {(title) => (
                  <View style={{ width: 70, alignItems: "center" }}>
                    <Label text={title()} size={12} strong color={colors().muted} />
                  </View>
                )}
              </Each>
            </View>
          </If>
          <Each of={b().groups} key={(g) => g.id}>
            {(g, k) => (
              <OrderRow
                stacked={stacked()}
                kind="group"
                label={"group " + g().name}
                index={k()}
                length={b().groups.length}
                move={(from, to) => {
                  b().groups = move(b().groups, from, to)
                  s.touch()
                }}
                actions={[
                  { id: "rename", label: "Rename group", disabled: editing() !== null },
                  { id: "hide", label: g().hidden ? "Unhide" : "Hide" },
                  {
                    id: "delete",
                    label: "Delete group",
                    destructive: true,
                    disabled: editing() !== null || !!draft(),
                  },
                ]}
                select={(id) => {
                  if (id === "rename") editGroup(g())
                  if (id === "hide") toggle(g(), "hidden")
                  if (id === "delete") deleteGroup(g(), k())
                }}
              >
                <View
                  style={{ ...row, flexGrow: 1, flexBasis: compact() ? "100%" : 100, maxWidth: "100%" }}
                >
                  <View style={{ flexShrink: 1 }}>
                    <Label strong text={g().name} />
                  </View>
                  <Label text={String(counts().get(g().id) ?? 0)} color={colors().muted} />
                </View>
                <If
                  when={g().hidden}
                  else={
                    <View style={{ ...wrap, maxWidth: "100%" }}>
                      <Delivery
                        label="Notify"
                        group={g().name}
                        compact={compact()}
                        active={g().notify !== false}
                        toggle={() => toggle(g(), "notify")}
                      />
                      <Delivery
                        label="Count"
                        group={g().name}
                        compact={compact()}
                        active={g().count !== false}
                        toggle={() => toggle(g(), "count")}
                      />
                    </View>
                  }
                >
                  <Label text="Hidden" color={colors().muted} />
                </If>
              </OrderRow>
            )}
          </Each>
        </View>
      </If>
      <If when={editing() !== null}>
        <View style={{ gap: 7 }} ref={(node) => node.reveal({ vertical: "nearest", animated: false })}>
          <Label text="Group name" size={12} strong />
          <Field
            id="group-name"
            value={name()}
            change={name.set}
            label="Group name"
            placeholder="e.g. Triage"
            error={nameError()}
            submit={saveGroup}
          />
          <If when={nameError()}>
            <View role="alert">
              <Label color={colors().danger} text={nameError()} />
            </View>
          </If>
          <View style={wrap}>
            <Button
              primary
              label={editing() ? "Save name" : "Create group"}
              disabled={!name().trim() || !!nameError()}
              on={saveGroup}
            />
            <Button label="Cancel" on={() => editing.set(null)} />
          </View>
        </View>
      </If>
      <If when={error()}>
        <View role="alert">
          <Label text={error()} color={colors().danger} />
        </View>
      </If>
      <If when={removed()}>
        {(last) => (
          <View style={wrap} ref={(node) => node.reveal({ vertical: "nearest", animated: false })}>
            <Label grow text={last().label} />
            <Button label="Undo" disabled={editing() !== null || !!draft()} on={() => last().undo()} />
          </View>
        )}
      </If>
      <View role="header" style={{ paddingTop: 24 }}>
        <Label text="Rules" strong size={16} />
      </View>
      <Label
        color={colors().muted}
        text="The first matching rule wins. Put feedback, mentions and review requests above broader repository or organization rules."
      />
      <View style={table()}>
        <Each of={b().rules} key={(r) => r.id}>
          {(r, k) => (
            <OrderRow
              stacked={stacked()}
              kind="rule"
              label={"rule " + (k() + 1)}
              index={k()}
              length={b().rules.length}
              move={(from, to) => {
                b().rules = move(b().rules, from, to)
                s.touch()
              }}
              actions={[
                { id: "edit", label: "Edit rule", disabled: !!draft() },
                { id: "delete", label: "Remove rule", destructive: true, disabled: !!draft() },
              ]}
              select={(id) => (id === "edit" ? editRule(r()) : deleteRule(r(), k()))}
            >
              <View style={{ ...wrap, flexGrow: 1, flexBasis: 175, maxWidth: "100%" }}>
                <Chips
                  pattern={r().pattern}
                  compact={stacked()}
                  disabled={!!draft()}
                  edit={() => editRule(r())}
                  remove={(term) => removeCondition(r(), k(), term)}
                />
                <AddCondition
                  label={"Add condition to rule " + (k() + 1)}
                  small
                  disabled={!!draft()}
                  select={(id) => {
                    if (!id.includes(":")) return editRule(r(), id)
                    editRule({ ...r(), pattern: r().pattern + " " + id })
                  }}
                />
              </View>
              <If when={!compact()}>
                <FolderIcon name="Arrow" />
              </If>
              <Destination
                label={"Destination for rule " + (k() + 1)}
                box={b()}
                target={r().target}
                disabled={draft()?.id === r().id}
                change={(target) => {
                  b().rules = b().rules.map((rule) => (rule.id === r().id ? { ...rule, target } : rule))
                  error.set("")
                  s.touch()
                }}
              />
            </OrderRow>
          )}
        </Each>
        <If
          when={draft()}
          else={
            <View
              role="button"
              focusable
              accessibilityLabel="Add rule"
              onPress={() => editRule()}
              style={{
                ...row,
                gap: 10,
                paddingVertical: 8,
                paddingStart: stacked() ? 6 : 39,
                borderTopColor: colors().edge,
                borderTopWidth: b().rules.length ? 1 : 0,
                cursor: "pointer",
              }}
              hoverStyle={{ backgroundColor: colors().rowHover }}
              focusVisibleStyle={focusRing()}
            >
              <Step label="+" first={!b().rules.length} />
              <Label fill text="Add rule" color={colors().muted} />
            </View>
          }
        >
          {(d) => (
            <View style={{ padding: stacked() ? 2 : 8 }}>
              <RuleEditor
                stacked={stacked()}
                box={b()}
                draft={d()}
                initialField={initialField()}
                now={s.now()}
                save={saveRule}
                cancel={() => draft.set(null)}
              />
            </View>
          )}
        </If>
        <View
          style={{
            ...row,
            gap: 10,
            paddingVertical: 9,
            paddingStart: stacked() ? 6 : 39,
            paddingEnd: compact() ? 6 : 45,
            borderTopWidth: 1,
            borderTopColor: colors().edge,
          }}
        >
          <If when={!stacked()}>
            <Step label="↳" last />
          </If>
          <View style={{ ...wrap, flex: 1, gap: 10 }}>
            <View style={{ flexGrow: 1, flexBasis: 110, maxWidth: "100%" }}>
              <Label text="All other items" strong />
            </View>
            <If when={!compact()}>
              <FolderIcon name="Arrow" />
            </If>
            <Destination
              label="Destination for all other items"
              box={b()}
              target={b().fallback}
              change={(target) => {
                b().fallback = target
                error.set("")
                s.touch()
              }}
            />
          </View>
        </View>
      </View>
      <Label
        size={12}
        color={colors().muted}
        text="Hidden items stay quiet and leave Hidden after seven days without activity. Changing a rule can bring them back. GitHub stays unchanged."
      />
    </View>
  )
}
