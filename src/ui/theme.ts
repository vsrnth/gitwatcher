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

/** Number of terminal cells occupied by a string (not UTF-16 code units). */
export function displayWidth(s: string): number {
  return Bun.stringWidth(s);
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function truncate(s: string, max: number): string {
  if (max <= 0) return "";
  if (displayWidth(s) <= max) return s;
  if (max === 1) return "…";
  let result = "";
  let used = 0;
  for (const { segment } of graphemes.segment(s)) {
    const width = displayWidth(segment);
    if (used + width > max - 1) break;
    result += segment;
    used += width;
  }
  return `${result}…`;
}

/** A compact timestamp that gives both a relative age and local wall time. */
export function localTime(iso: string): string {
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) return "unknown time";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(timestamp);
}
