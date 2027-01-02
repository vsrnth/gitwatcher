import { computed, signal, View } from "nsh"
import { MenuButton } from "nsh/base"
import { Button, colors, Field, focusRing, Label, row, wrap } from "./ui"
import { FolderIcon } from "./FolderIcon"
import { directPings } from "./inboxPresets"
import { countText } from "./countText"
import { HIDDEN, OTHER, previewRule, ruleTerms, type Box, type Rule } from "./model"

const conditions = [
  ["is:my_pr", "My pull request"],
  ["has:feedback", "Feedback since Done"],
  ["is:review_requested", "Review requested now"],
  ["new:comment", "New comments"],
  ["type:pr", "Pull request"],
  ["type:issue", "Issue"],
  ["state:draft", "Draft"],
  ["state:open", "Open"],
  ["state:merged", "Merged"],
  ["state:closed", "Closed"],
  ["review:approved", "Approved"],
  ["review:changes_requested", "Changes requested"],
  ["review:review_required", "Review required"],
]
const pingFields = [
  ["since", "New activity → Ping", "Any selected ping since you last marked the item Done."],
  ["ping", "Item → Ping", "Any selected ping ever observed, including before you marked the item Done."],
]
const pings = [
  ["mention", "Mention"],
  ["team_mention", "Team mention"],
  ["review_requested", "Review request"],
]
const fields = [
  ["repo", "Repository", "studio/app"],
  ["org", "Organization", "studio"],
  ["label", "Label", "needs review"],
  ["author", "Author", "@me or octocat"],
  ["reviewer", "Reviewer", "team/design"],
  ["reason", "Notification reason", "subscribed"],
]

export function Destination(p: {
  box: Box
  disabled?: boolean
  label: string
  target: string
  change: (id: string) => void
}) {
  const name = () => choices().find((item) => item.id === p.target)?.label ?? "Other"
  const choices = () => [
    ...p.box.groups.map((g) => ({
      id: g.id,
      label: g.name + (g.hidden ? " (hidden)" : ["Other", "Hidden"].includes(g.name) ? " (group)" : ""),
    })),
    { id: OTHER, label: "Other" },
    { id: HIDDEN, label: "Hidden" },
  ]
  return (
    <MenuButton
      disabled={p.disabled}
      accessibilityLabel={p.label}
      accessibilityHint={name()}
      items={choices().map((item) => ({ ...item, checked: item.id === p.target }))}
      onSelect={({ id }) => p.change(id)}
      style={{
        ...row,
        width: 176,
        maxWidth: "100%",
        paddingHorizontal: 9,
        paddingVertical: 5,
        borderWidth: 1,
        borderColor: colors().edge,
        borderRadius: 7,
        backgroundColor: colors().secondarySurface,
        cursor: "pointer",
      }}
      hoverStyle={{ backgroundColor: colors().hover }}
      focusVisibleStyle={focusRing()}
    >
      <FolderIcon name={p.target === HIDDEN ? "Hidden" : "Inbox"} />
      <Label fill strong text={name()} />
      <FolderIcon name="Chevron" />
    </MenuButton>
  )
}

function describe(term: string) {
  const preset = conditions.find(([id]) => id === term)
  if (preset) return preset[1]
  const scope = pingFields.find(([key]) => term.startsWith(key + ":"))
  if (scope) {
    const values = term.slice(scope[0].length + 1).split(",")
    const names = values.map((v) => pings.find(([key]) => key === v)?.[1] || v)
    return (scope[0] === "since" ? "New · " : "Any · ") + names.join(" or ")
  }
  const field = fields.find(([key]) => term.startsWith(key + ":"))
  return field ? field[1] + " · " + term.slice(field[0].length + 1).replaceAll('"', "") : term
}

export function Chips(p: {
  disabled?: boolean
  pattern: string
  edit?: () => void
  remove: (index: number) => void
  compact?: boolean
}) {
  return (
    <Each of={ruleTerms(p.pattern)} key="index">
      {(term, index) => {
        const org = () => term().startsWith("org:")
        const special = () => !p.compact && term() === directPings
        return (
          <View
            style={{ ...row, gap: 0, maxWidth: "100%", backgroundColor: colors().pale, borderRadius: 6 }}
          >
            <View
              role={p.edit ? "button" : "text"}
              disabled={!!p.disabled}
              focusable={!!p.edit && !p.disabled}
              accessibilityLabel={p.edit ? "Edit " + describe(term()) : describe(term())}
              onPress={p.edit}
              style={{
                ...row,
                gap: 4,
                paddingStart: 8,
                paddingVertical: 5,
                flexShrink: 1,
                borderRadius: 6,
                cursor: p.edit ? "pointer" : "default",
              }}
              hoverStyle={p.edit ? { backgroundColor: colors().hover } : {}}
              focusVisibleStyle={focusRing()}
            >
              <If
                when={special()}
                else={
                  <View style={{ ...row, gap: 4, flexShrink: 1 }}>
                    <If when={org()}>
                      <FolderIcon name="Organization" />
                    </If>
                    <If when={term().includes("review_requested")}>
                      <FolderIcon name="Review requests" />
                    </If>
                    <If when={term() === "is:my_pr"}>
                      <FolderIcon name="My pull requests" />
                    </If>
                    <If when={term() === "has:feedback"}>
                      <FolderIcon name="Comments" />
                    </If>
                    <If when={term().includes("mention") && /^(ping|since):/.test(term())}>
                      <FolderIcon name="Mentions" />
                    </If>
                    <View style={{ flexShrink: 1 }}>
                      <Label strong size={12} text={org() ? term().slice(4) : describe(term())} />
                    </View>
                  </View>
                }
              >
                <Label strong size={12} color={colors().accent} text="New" />
                <FolderIcon name="Mentions" />
                <FolderIcon name="Review requests" />
                <Label strong size={12} text="Me" />
              </If>
            </View>
            <View
              role="button"
              focusable={!p.disabled}
              disabled={!!p.disabled}
              accessibilityLabel={(p.edit ? "Remove condition " : "Remove ") + describe(term())}
              onPress={() => p.remove(index())}
              style={{ paddingHorizontal: 7, paddingVertical: 4, cursor: "pointer", borderRadius: 6 }}
              hoverStyle={{ backgroundColor: colors().hover }}
              focusVisibleStyle={focusRing()}
            >
              <Label text="×" color={colors().muted} size={14} />
            </View>
          </View>
        )
      }}
    </Each>
  )
}

const options = [
  { id: "newActivity", label: "New activity", items: [{ id: "since", label: "Ping" }] },
  { id: "item", label: "Item", items: [{ id: "ping", label: "Ping" }] },
  ...[...conditions, ...fields].map(([id, label]) => ({ id, label })),
]
export function AddCondition(p: {
  label: string
  disabled: boolean
  select: (id: string) => void
  small?: boolean
}) {
  return (
    <MenuButton
      accessibilityLabel={p.label}
      disabled={p.disabled}
      items={options}
      onSelect={({ id }) => p.select(id)}
      style={{
        ...row,
        maxWidth: "100%",
        paddingHorizontal: 6,
        paddingVertical: p.small ? 3 : 6,
        borderRadius: 6,
        backgroundColor: p.small ? "transparent" : colors().surface,
        cursor: "pointer",
      }}
      hoverStyle={{ backgroundColor: colors().hover }}
      focusVisibleStyle={focusRing()}
    >
      <Label
        grow
        text={p.small ? "+" : "+ Add condition"}
        strong
        size={p.small ? 16 : 12}
        color={p.small ? colors().ink : colors().accent}
      />
    </MenuButton>
  )
}

export function RuleEditor(p: {
  stacked: boolean
  box: Box
  draft: Rule
  initialField?: string
  now: number
  save: (rule: Rule) => void
  cancel: () => void
}) {
  const pattern = signal(p.draft.pattern)
  const target = signal(p.draft.target)
  const findField = (id?: string) => [...fields, ...pingFields].find(([key]) => key === id)
  const field = signal(findField(p.initialField))
  const choosingPing = () => pingFields.some(([key]) => key === field()?.[0])
  const currentPing = () => {
    if (!choosingPing()) return ""
    const prefix = field()![0] + ":"
    return (
      ruleTerms(pattern())
        .find((term) => term.startsWith(prefix))
        ?.slice(prefix.length) || ""
    )
  }
  const value = signal(currentPing())
  const raw = signal(false)
  const repositories = computed(() => {
    const recent = Object.values(p.box.items).sort((a, b) => b.updated.localeCompare(a.updated))
    return [...new Set([...p.box.repos, ...recent.map((i) => i.repo)])]
  })
  const values = () =>
    value()
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean)
  function togglePing(id: string) {
    const selected = new Set(values())
    if (selected.has(id)) selected.delete(id)
    else selected.add(id)
    value.set(
      pings
        .map(([key]) => key)
        .filter((key) => selected.has(key))
        .join(","),
    )
  }
  const suggestions = computed(() => {
    const key = field()?.[0]
    if (key !== "repo" && key !== "org") return []
    const options =
      key === "org" ? [...new Set(repositories().map((r) => r.split("/")[0]))] : repositories()
    const query = value().split(",").at(-1)!.trim().toLowerCase()
    return options.filter((v) => !values().includes(v) && v.toLowerCase().includes(query)).slice(0, 6)
  })
  function pick(v: string) {
    const selected = values()
    if (!value().trim().endsWith(",") && !repositories().includes(selected.at(-1)!)) selected.pop()
    value.set([...selected, v].join(", ") + ", ")
  }
  const error = computed(() => {
    if (pattern().trim() === "*" && p.draft.pattern.trim() !== "*")
      return "Choose a destination for All other items instead."
    if (pattern().split('"').length % 2 === 0) return "Close the quotation marks."
    if (ruleTerms(pattern()).some((term) => /^[a-z]+:$/i.test(term)))
      return "Enter a value after the colon."
    return ""
  })
  const matches = computed(() => previewRule(p.box, { ...p.draft, pattern: pattern().trim() }, p.now))
  function append(term: string) {
    pattern.set([pattern().trim(), term].filter(Boolean).join(" "))
    field.set(undefined)
    value.set("")
  }
  function addValue() {
    const key = field()?.[0]
    if (!key || !values().length || value().includes('"')) return
    const choices = values().map((v) => (/\s/.test(v) ? '"' + v + '"' : v))
    // Two repo predicates joined with AND can never match. Extend the
    // existing list of alternatives when adding another repo or owner.
    const terms = ruleTerms(pattern())
    const index = terms.findIndex((term) => term.startsWith(key + ":"))
    if (index >= 0 && (choosingPing() || ["repo", "org"].includes(key))) {
      const previous = choosingPing() ? [] : terms[index].slice(key.length + 1).split(",")
      terms[index] = key + ":" + [...new Set([...previous, ...choices])].join(",")
      pattern.set(terms.join(" "))
      field.set(undefined)
      value.set("")
    } else append(key + ":" + choices.join(","))
  }
  return (
    <View
      style={{
        padding: p.stacked ? 4 : 12,
        gap: 10,
        backgroundColor: colors().secondarySurface,
        borderRadius: 8,
      }}
      ref={(node) => node.reveal({ vertical: "nearest", animated: false })}
    >
      <View style={wrap}>
        <Label strong text={p.draft.id ? "Edit rule" : "New rule"} />
        <Label grow size={12} text="All conditions must match." color={colors().muted} />
      </View>
      <View style={wrap}>
        <Chips
          compact={p.stacked}
          pattern={pattern()}
          remove={(index) => {
            const terms = ruleTerms(pattern())
            terms.splice(index, 1)
            pattern.set(terms.join(" "))
          }}
        />
        <AddCondition
          label="Add condition"
          disabled={!!field()}
          select={(id) => {
            if (id.includes(":")) append(id)
            else {
              field.set(findField(id))
              value.set(currentPing())
            }
          }}
        />
        <Button small label={raw() ? "Hide filter" : "Edit filter"} on={() => raw.set(!raw())} />
      </View>
      <If when={field()}>
        {(f) => (
          <View style={{ gap: 6 }}>
            <Label strong size={12} text={f()[1]} />
            <If
              when={choosingPing()}
              else={
                <View style={{ gap: 6 }}>
                  <Field
                    id="condition-value"
                    label={f()[1]}
                    placeholder={f()[2]}
                    value={value()}
                    change={value.set}
                    submit={addValue}
                  />
                  <If when={suggestions().length}>
                    <View style={wrap}>
                      <Each of={suggestions()}>{(v) => <Button label={v()} on={() => pick(v())} />}</Each>
                    </View>
                  </If>
                  <Label
                    size={12}
                    color={colors().muted}
                    text="Separate alternatives with commas. Omit quotation marks."
                  />
                </View>
              }
            >
              <Label size={12} color={colors().muted} text={f()[2]} />
              <View style={wrap}>
                <Each of={pings}>
                  {(ping) => (
                    <Button
                      active={values().includes(ping()[0])}
                      label={ping()[1]}
                      on={() => togglePing(ping()[0])}
                    />
                  )}
                </Each>
              </View>
            </If>
            <View style={wrap}>
              <Button
                label="Apply condition"
                disabled={!value().replaceAll(",", "").trim() || value().includes('"')}
                on={addValue}
              />
              <Button small label="Discard condition" on={() => field.set(undefined)} />
            </View>
          </View>
        )}
      </If>
      <If when={raw()}>
        <View style={{ gap: 6 }}>
          <Label strong size={12} text="Filter" />
          <Field
            id="rule"
            label="Filter"
            placeholder="org:studio type:pr"
            value={pattern()}
            change={pattern.set}
            error={error()}
          />
          <Label
            size={12}
            color={colors().muted}
            text="Use spaces for AND and commas for alternatives within one condition."
          />
        </View>
      </If>
      <If when={error()}>
        <View role="alert">
          <Label text={error()} color={colors().danger} />
        </View>
      </If>
      <If when={!!pattern().trim() && !error()}>
        <View role="status">
          <Label
            size={12}
            color={colors().muted}
            text={countText(
              matches(),
              "{count} inbox item matches after earlier rules.",
              "{count} inbox items match after earlier rules.",
            )}
          />
        </View>
      </If>
      <View style={wrap}>
        <Label text="Send to" size={12} />
        <Destination box={p.box} label="Rule destination" target={target()} change={target.set} />
        <View style={{ flexGrow: 1 }} />
        <Button label="Cancel" small on={p.cancel} />
        <Button
          primary
          label="Save rule"
          disabled={!pattern().trim() || !!error() || !!field()}
          on={() => p.save({ ...p.draft, pattern: pattern().trim(), target: target() })}
        />
      </View>
    </View>
  )
}
