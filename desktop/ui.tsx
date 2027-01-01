import { Text, View } from "nsh"
import { Input } from "nsh/base"
export const ink = "#1a2d2a",
  muted = "#596a67",
  edge = "#dce4e1",
  accent = "#087058",
  soft = "#e0f2eb",
  pale = "#f4f7f6",
  danger = "#ac4140"
export const row = { flexDirection: "row", alignItems: "center", gap: 8 } as const
export const rule = { borderBottomColor: edge, borderBottomWidth: 1 } as const
export const pad = { paddingHorizontal: 20, paddingVertical: 14 } as const
export const wrap = { ...row, flexWrap: "wrap", gap: 6 } as const
export function Label(p: {
  text: string
  strong?: boolean
  color?: string
  size?: number
  fill?: boolean
  lines?: number
  code?: boolean
}) {
  return (
    <Text
      style={{
        fontSize: p.size || 13,
        fontWeight: p.strong ? 600 : 400,
        color: p.color || ink,
        flex: p.fill ? 1 : undefined,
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
  red?: boolean
  disabled?: boolean
  id?: string
  small?: boolean
  hint?: string
}) {
  return (
    <View
      role="button"
      focusable
      testID={p.id}
      accessibilityHint={p.hint}
      accessibilityLabel={p.label}
      onPress={() => {
        if (!p.disabled) p.on()
      }}
      style={{
        cursor: p.disabled ? "default" : "pointer",
        backgroundColor: p.primary
          ? p.red
            ? danger
            : accent
          : p.active
            ? soft
            : p.small
              ? "transparent"
              : pale,
        paddingHorizontal: p.small ? 5 : 10,
        paddingVertical: p.small ? 5 : 7,
        borderRadius: 6,
        opacity: p.disabled ? 0.45 : 1,
      }}
      hoverStyle={{ backgroundColor: p.primary ? (p.red ? "#882c2c" : "#045642") : "#e4ece9" }}
      focusVisibleStyle={{ borderColor: accent, borderWidth: 1 }}
    >
      <Text
        style={{
          color: p.primary ? "#ffffff" : p.red ? danger : p.active ? accent : p.small ? muted : ink,
          fontSize: 12,
          fontWeight: 550,
        }}
      >
        {p.label}
      </Text>
    </View>
  )
}
export function Field(p: {
  value: string
  change: (s: string) => void
  placeholder: string
  id?: string
  multi?: boolean
  submit?: () => void
  fill?: boolean
}) {
  return (
    <Input
      testID={p.id}
      accessibilityLabel={p.placeholder}
      value={p.value}
      onChange={(e) => p.change(e.value)}
      onSubmit={() => p.submit?.()}
      placeholder={p.placeholder}
      multiline={p.multi}
      autoCapitalize="none"
      autoCorrect={false}
      style={{
        flex: p.fill ? 1 : undefined,
        backgroundColor: "#ffffff",
        color: ink,
        placeholderColor: "#71807c",
        fontSize: 13,
        height: p.multi ? 84 : 33,
        paddingHorizontal: 10,
        paddingVertical: 7,
        borderRadius: 7,
        borderWidth: 1,
        borderColor: "#d0dbd7",
      }}
      focusStyle={{ borderColor: accent }}
    />
  )
}
export function Pill(p: { text: string; bad?: boolean }) {
  return (
    <View
      style={{
        backgroundColor: p.bad ? "#fff0ed" : soft,
        borderRadius: 5,
        paddingHorizontal: 7,
        paddingVertical: 3,
      }}
    >
      <Label text={p.text} color={p.bad ? danger : accent} strong size={11} />
    </View>
  )
}
