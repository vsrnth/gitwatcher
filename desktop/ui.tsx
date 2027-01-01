import { colorScheme, context, fontScale, Text, View } from "nsh"
import { Input, type ScrollbarTheme } from "nsh/base"
import { defaultTheme, themes, type ThemeName } from "./colors"

export const Theme = context<() => ThemeName>(() => defaultTheme)
export const colors = () => themes[Theme()()][colorScheme()]

// Inset the outline so the edge of a scroll viewport cannot clip it.
export const focusRing = () => ({ outlineColor: colors().accent, outlineWidth: 2, outlineOffset: -2 } as const)
export const row = { flexDirection: "row", alignItems: "center", gap: 8 } as const
export const rule = () => ({ borderBottomColor: colors().edge, borderBottomWidth: 1 } as const)
export const pad = { paddingHorizontal: 20, paddingVertical: 14 } as const
export const wrap = { ...row, flexWrap: "wrap", gap: 6 } as const
export function scrollbar(label: string): ScrollbarTheme {
  return {
    mode: "always",
    vertical: {
      accessibilityLabel: label,
      style: { position: "absolute", end: 0, top: 0, bottom: 0, width: 9, padding: 2 },
      thumbStyle: { borderRadius: 3, backgroundColor: colors().handle },
    },
  }
}
export function Label(p: {
  text: string
  strong?: boolean
  color?: string
  size?: number
  fill?: boolean
  grow?: boolean
  lines?: number
  code?: boolean
}) {
  return (
    <Text
      style={{
        fontSize: p.size || 13,
        fontWeight: p.strong ? 600 : 400,
        color: p.color || colors().ink,
        flex: p.fill ? 1 : p.grow ? "auto" : undefined,
        maxWidth: p.grow ? "100%" : undefined,
        numberOfLines: p.lines,
        fontFamily: p.code ? "Menlo" : undefined,
      }}
    >
      {p.text}
    </Text>
  )
}
export function Button(p: {
  label: string
  on: () => void
  primary?: boolean
  active?: boolean
  kind?: "tab"
  red?: boolean
  disabled?: boolean
  id?: string
  small?: boolean
  hint?: string
}) {
  return (
    <View
      role={p.kind === "tab" ? "tab" : "button"}
      disabled={!!p.disabled}
      focusable={!p.disabled}
      accessibilityState={p.kind === "tab" ? { selected: !!p.active } : { pressed: p.active }}
      testID={p.id}
      accessibilityHint={p.hint}
      accessibilityLabel={p.label}
      onPress={() => p.on()}
      style={{
        cursor: p.disabled ? "default" : "pointer",
        maxWidth: "100%",
        backgroundColor: p.primary
          ? p.red
            ? colors().dangerFill
            : colors().accentFill
          : p.active
            ? colors().soft
            : p.small
              ? "transparent"
              : colors().pale,
        paddingHorizontal: p.small ? 5 : 10,
        paddingVertical: p.small ? 5 : 7,
        borderRadius: 6,
        borderBottomWidth: p.kind === "tab" ? 2 : 0,
        borderBottomColor: p.kind === "tab" && p.active ? colors().accent : "transparent",
        opacity: p.disabled ? 0.45 : 1,
      }}
      hoverStyle={{
        backgroundColor: p.primary ? (p.red ? colors().dangerHover : colors().accentHover) : colors().hover,
      }}
      focusVisibleStyle={
        p.primary ? { ...focusRing(), outlineColor: colors().onFill, outlineOffset: -3 } : focusRing()
      }
    >
      <Text
        style={{
          color: p.primary
            ? colors().onFill
            : p.red
              ? colors().danger
              : p.active
                ? colors().accent
                : p.small
                  ? colors().muted
                  : colors().ink,
          fontSize: 12,
          fontWeight: 550,
        }}
      >
        {(p.active && p.kind !== "tab" ? "✓ " : "") + p.label}
      </Text>
    </View>
  )
}
export function Field(p: {
  value: string
  change: (s: string) => void
  placeholder: string
  label?: string
  error?: string
  id?: string
  multi?: boolean
  submit?: () => void
  fill?: boolean
}) {
  return (
    <Input
      testID={p.id}
      accessibilityLabel={p.label || p.placeholder}
      accessibilityDescription={p.error}
      accessibilityState={{ invalid: !!p.error }}
      value={p.value}
      onChange={(e) => p.change(e.value)}
      onSubmit={() => p.submit?.()}
      placeholder={p.placeholder}
      multiline={p.multi}
      autoCapitalize="none"
      autoCorrect={false}
      style={{
        flex: p.fill ? 1 : undefined,
        backgroundColor: colors().surface,
        color: colors().ink,
        placeholderColor: colors().muted,
        fontSize: 13,
        height: p.multi ? 84 : Math.max(33, Math.ceil(17 * fontScale()) + 16),
        paddingHorizontal: 10,
        paddingVertical: 7,
        borderRadius: 7,
        borderWidth: 1,
        borderColor: p.error ? colors().danger : colors().fieldBorder,
      }}
      focusStyle={{ ...focusRing(), outlineColor: p.error ? colors().danger : colors().accent }}
    />
  )
}
const pillColors = {
  neutral: { text: "muted", background: "pale" },
  success: { text: "success", background: "successSurface" },
  pending: { text: "pending", background: "pendingSurface" },
  failure: { text: "danger", background: "dangerSurface" },
} as const

export function checkTone(state: string): keyof typeof pillColors {
  switch (state) {
    case "SUCCESS":
      return "success"
    case "FAILURE":
    case "ERROR":
    case "TIMED_OUT":
    case "ACTION_REQUIRED":
    case "STARTUP_FAILURE":
      return "failure"
    case "PENDING":
    case "EXPECTED":
    case "QUEUED":
    case "WAITING":
    case "REQUESTED":
    case "IN_PROGRESS":
      return "pending"
    default:
      return "neutral"
  }
}

export function Pill(p: { text: string; tone?: keyof typeof pillColors }) {
  const palette = () => pillColors[p.tone || "neutral"]
  return (
    <View
      style={{
        backgroundColor: colors()[palette().background],
        borderRadius: 5,
        paddingHorizontal: 7,
        paddingVertical: 3,
      }}
    >
      <Label text={p.text} color={colors()[palette().text]} strong size={11} />
    </View>
  )
}
