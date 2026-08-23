import { localTime } from "./theme";

// Relative age of an ISO timestamp against a reference clock.
// "<1m" under a minute; whole minutes/hours/days; capped at "30d+"; unparsable input -> "?".
export function relTime(iso: string, nowMs: number): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "?";
  const diff = Math.max(0, nowMs - t);
  if (diff < 60_000) return "<1m";
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(diff / 3_600_000);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(diff / 86_400_000);
  if (days > 30) return "30d+";
  return `${days}d`;
}

export function timeLabel(iso: string, nowMs: number): string {
  const relative = relTime(iso, nowMs);
  return relative === "?" ? localTime(iso) : `${relative} ago · ${localTime(iso)}`;
}
