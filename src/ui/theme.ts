export const C = {
  bg: "#111018",
  panel: "#1a1a2e",
  fg: "#ede7da",
  dim: "#9f9788",
  dimmer: "#6f685d",
  separator: "#6f685d",
  accent: "#f4a51c",
  count: "#d7c5a1",
  blue: "#7fb4ca",
  green: "#7dd3a3",
  purple: "#93c5fd",
  red: "#f97316",
  selBg: "#1d2430",
  selFg: "#f8fafc",
  repoBlue: "#60a5fa",
  repoGreen: "#34d399",
  repoPink: "#f472b6",
  repoGold: "#f59e0b",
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
