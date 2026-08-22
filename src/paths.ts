import { homedir } from "node:os";
import { join } from "node:path";

export function dbPath(env: Record<string, string | undefined> = process.env): string {
  const base = env.XDG_STATE_HOME?.trim() || join(homedir(), ".local", "state");
  return join(base, "gitwatcher", "gitwatcher.db");
}
