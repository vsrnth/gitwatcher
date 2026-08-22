export const C = {
  fg: "#c9d1d9",
  dim: "#7d8590",
  dimmer: "#484f58",
  blue: "#58a6ff",
  green: "#3fb950",
  purple: "#bc8cff",
  red: "#f85149",
  selBg: "#293134",
} as const;

const BOLD = "\x1b[1m";
const PLAIN = "\x1b[22m";

export function bold(s: string): string {
  return `${BOLD}${s}${PLAIN}`;
}

export function truncate(s: string, max: number): string {
  if (max <= 0) return "";
  return s.length <= max ? s : `${s.slice(0, Math.max(0, max - 1))}…`;
}
