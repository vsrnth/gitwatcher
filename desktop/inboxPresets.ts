import { HIDDEN, OTHER, type Box, type Group, type Rule } from "./model"

export type Preset = "developer" | "pings" | "review" | "organizations"
export const directPings = "since:mention,team_mention,review_requested"

export function emptyRouting(b: Box) {
  return !b.groups.length && !b.rules.length && b.fallback === OTHER
}

// Broad organization rules belong below existing action rules. Never
// silently promote new rules above a user's explicit suppressions.
export function appendPreset(b: Box, preset: Preset) {
  return (
    preset === "organizations" ||
    b.rules.some(
      (rule) => rule.target === HIDDEN || b.groups.some((g) => g.hidden && g.id === rule.target),
    )
  )
}

// Preserve existing destinations and their settings. Never replace a custom
// fallback or move an existing rule to a different group when adding a preset.
export function presetRouting(b: Box, preset: Preset, work = "", oss = "") {
  const groups: Group[] = []
  const rules: Rule[] = []
  const append = appendPreset(b, preset)
  let fallback = b.fallback
  function group(name: string, notify = true, count = true) {
    const existing = b.groups.find((g) => g.name === name)
    if (existing) return existing.id
    const id = crypto.randomUUID()
    groups.push({ id, name, notify, count })
    return id
  }
  function route(name: string, pattern: string) {
    const existing = b.rules.find((r) => r.pattern === pattern)
    if (existing) {
      // Upgrading the review preset should still put requests before mentions.
      if (!append) rules.push(existing)
      return
    }
    rules.push({ id: crypto.randomUUID(), pattern, target: group(name) })
  }
  if (preset === "organizations") {
    route("Requires me", directPings)
    route("Work", "org:" + work.trim())
    route("OSS", "org:" + oss.trim())
    if (emptyRouting(b)) fallback = groups.find((g) => g.name === "Work")!.id
  } else {
    if (preset === "pings") route("Requires me", directPings)
    else {
      if (preset === "developer") route("My PR feedback", "is:my_pr has:feedback")
      route("Needs my review", "is:review_requested")
      if (preset === "developer") route("Mentions", "since:mention,team_mention")
    }
    if (emptyRouting(b)) fallback = group("Can wait", false, preset === "review")
  }
  if (rules.every((r) => b.rules.includes(r))) {
    return { groups: b.groups, rules: b.rules, fallback: b.fallback }
  }
  return {
    groups: append ? [...b.groups, ...groups] : [...groups, ...b.groups],
    rules: append ? [...b.rules, ...rules] : [...rules, ...b.rules.filter((r) => !rules.includes(r))],
    fallback,
  }
}
