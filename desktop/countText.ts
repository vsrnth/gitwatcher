// Messages are English even when the device uses a different number format.
// Native Shell 0.12 has NumberFormat but may lack PluralRules.
const plurals = typeof Intl.PluralRules === "function" ? new Intl.PluralRules("en") : undefined
const numbers = new Intl.NumberFormat()

export function countText(n: number, one: string, other: string) {
  const singular = plurals ? plurals.select(n) === "one" : n === 1
  return (singular ? one : other).replace("{count}", numbers.format(n))
}
