import type { Store } from "./db/store";
import type { Feed, FeedDelta } from "./types";

export let _spawnImpl: typeof Bun.spawn = Bun.spawn;
export function setSpawnImplForTests(fn: typeof Bun.spawn): void {
  _spawnImpl = fn;
}

const defaultWriteBell = (): void => {
  process.stdout.write("\x07");
};

export let _writeBell: () => void = defaultWriteBell;
export function setWriteBellForTests(fn: () => void): void {
  _writeBell = fn;
}

export function notificationsEnabled(store: Store): boolean {
  return store.getMeta("notifications_enabled") !== "0";
}

export async function toggleNotifications(store: Store): Promise<boolean> {
  const next = notificationsEnabled(store) ? "0" : "1";
  store.setMeta("notifications_enabled", next);
  return next === "1";
}

export function collectDeltas(map: Partial<Record<Feed, FeedDelta>>): {
  count: number;
  lines: string[];
} {
  let count = 0;
  const seen = new Set<string>();
  for (const feed of Object.keys(map) as Feed[]) {
    const d = map[feed];
    if (!d) continue;
    count += d.newCount + d.bumpedCount;
    for (const s of d.samples) seen.add(s);
  }
  return { count, lines: [...seen].slice(0, 3) };
}

export async function notifyDeltas(
  store: Store,
  map: Partial<Record<Feed, FeedDelta>>,
): Promise<boolean> {
  if (!notificationsEnabled(store)) return false;
  const { count, lines } = collectDeltas(map);
  if (count === 0) return false;

  try {
    _writeBell();
  } catch {
    // bell is best-effort
  }
  try {
    _spawnImpl(["notify-send", "-a", "gitwatcher", "gitwatcher", `${count} updated:\n${lines.join("\n")}`]);
  } catch {
    // notify-send may be absent (ENOENT); best-effort
  }
  return true;
}
