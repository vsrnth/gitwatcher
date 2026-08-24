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

type NotificationTarget = { key: string; url: string };

function notificationTarget(key: string): NotificationTarget | null {
  const match = /^([^/\s]+\/[^#\s]+)#([1-9]\d*)$/.exec(key);
  if (!match) return null;
  return { key, url: `https://github.com/${match[1]}/pull/${match[2]}` };
}

function openCommand(url: string): string[] {
  return process.platform === "darwin" ? ["open", url] : ["xdg-open", url];
}

/** Open a notification target only when the desktop invokes its default action. */
export function handleNotificationAction(action: string, url: string): boolean {
  if (action.trim() !== "default") return false;
  try {
    _spawnImpl(openCommand(url), { stdout: "ignore", stderr: "ignore" });
    return true;
  } catch {
    // Opening a browser is best-effort, like displaying the notification.
    return false;
  }
}

async function watchNotificationAction(
  process: ReturnType<typeof Bun.spawn>,
  url: string,
): Promise<void> {
  if (!(process.stdout instanceof ReadableStream)) return;
  const action = await Bun.readableStreamToText(process.stdout);
  handleNotificationAction(action, url);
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
  const targets = lines.map(notificationTarget).filter((target): target is NotificationTarget => target !== null);
  for (const [index, target] of targets.entries()) {
    const remaining = index === targets.length - 1 ? Math.max(0, count - targets.length) : 0;
    const body = `${target.key} updated${remaining > 0 ? ` · ${remaining} more` : ""}`;
    try {
      const process = _spawnImpl(
        ["notify-send", "-a", "gitwatcher", "-A", "default=Open on GitHub", "gitwatcher", body],
        { stdout: "pipe", stderr: "ignore" },
      );
      // notify-send waits for activation when an action is present. Observe it
      // in the background so polling never waits for user input.
      void watchNotificationAction(process, target.url).catch(() => {
        // notify-send may be absent or the notification daemon may close it.
      });
    } catch {
      // notify-send may be absent (ENOENT); best-effort
    }
  }
  return true;
}
