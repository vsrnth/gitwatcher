import { computed, signal, View } from "nsh"
import { appendPreset, emptyRouting, presetRouting, type Preset } from "./inboxPresets"
import { groupCounts, groupName, type Box } from "./model"
import { Button, colors, Field, Label, row, wrap } from "./ui"

export const presetNames = {
  developer: "Developer inbox",
  pings: "Requires me",
  organizations: "Work and OSS",
  review: "Review requests only",
}

export function PresetEditor(p: {
  box: Box
  now: number
  preset: Preset
  close: () => void
  apply: (routing: ReturnType<typeof presetRouting>) => void
}) {
  const work = signal(""),
    oss = signal("")
  const orgs = () => p.preset === "organizations"
  const valid = (v: string) => /^[a-z0-9][a-z0-9-]*$/i.test(v.trim())
  const invalid = () =>
    orgs() &&
    (!valid(work()) || !valid(oss()) || work().trim().toLowerCase() === oss().trim().toLowerCase())
  const routing = computed(() => presetRouting(p.box, p.preset, work(), oss()))
  const counts = computed(() => groupCounts({ ...p.box, ...routing() }, p.now))
  const added = () => routing().rules.filter((r) => !p.box.rules.includes(r))
  const placement = () => (appendPreset(p.box, p.preset) ? "below" : "above")
  return (
    <View style={{ backgroundColor: colors().surface, borderRadius: 10, padding: 12, gap: 10 }}>
      <Label strong text={presetNames[p.preset]} />
      <Label
        grow
        color={colors().muted}
        text={
          orgs()
            ? "New mentions and review requests come first. Route the rest by GitHub organization."
            : p.preset === "developer"
              ? "Catch replies and reviews on your PRs, requests for your review, and mentions across all repositories."
              : p.preset === "pings"
                ? "Keep mentions of you or your team and review requests together until you mark them Done."
                : "Prioritize PRs that still need your review."
        }
      />
      <If when={orgs()}>
        <View style={wrap}>
          <Each
            of={[
              { label: "Work organization", value: work, hint: "acme" },
              { label: "OSS organization", value: oss, hint: "oss" },
            ]}
          >
            {(f) => (
              <View style={{ gap: 6, flexGrow: 1, flexBasis: 150, maxWidth: "100%" }}>
                <Label text={f().label} strong size={12} />
                <Field
                  label={f().label}
                  value={f().value()}
                  change={f().value.set}
                  placeholder={f().hint}
                />
              </View>
            )}
          </Each>
        </View>
        <If when={invalid()}>
          <Label
            size={12}
            text="Enter two different organization names without @ or a repository path."
            color={colors().muted}
          />
        </If>
      </If>
      <If when={!invalid()}>
        <Each of={added()}>
          {(r) => (
            <View style={row}>
              <Label fill strong text={groupName(routing(), r().target)} />
              <Label text={String(counts().get(r().target) || 0)} color={colors().muted} />
            </View>
          )}
        </Each>
        <Label
          grow
          size={12}
          color={colors().muted}
          text={
            !added().length
              ? "These filters are already configured."
              : !emptyRouting(p.box)
                ? "Preset rules go " +
                  placement() +
                  " other rules. Existing destinations, group preferences and the fallback stay in place."
                : orgs()
                  ? "All other items go to Work. All groups allow banners and count in the badge."
                  : p.preset === "review"
                    ? "Can wait counts in the badge without sending banners."
                    : "Other activity stays visible in Can wait, without banners or badge counts."
          }
        />
      </If>
      <View style={wrap}>
        <Button
          primary
          label="Apply preset"
          disabled={invalid() || !added().length}
          on={() => p.apply(routing())}
        />
        <Button label="Cancel" on={p.close} />
      </View>
    </View>
  )
}
