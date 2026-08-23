import { homedir } from "node:os";
import { join } from "node:path";

export function dbPath(env: Record<string, string | undefined> = process.env): string {
  const base = env.XDG_STATE_HOME?.trim() || join(homedir(), ".local", "state");
  return join(base, "gitwatcher", "gitwatcher.db");
}

/** The primary user-editable configuration file location. */
export function configPath(env: Record<string, string | undefined> = process.env): string {
  const home = env.HOME?.trim() || homedir();
  const base = env.XDG_CONFIG_HOME?.trim() || join(home, ".config");
  return join(base, "gitwatcher", "config.json");
}

/** macOS's conventional application-support location, kept as a read fallback. */
export function macConfigPath(env: Record<string, string | undefined> = process.env): string {
  const home = env.HOME?.trim() || homedir();
  return join(home, "Library", "Application Support", "gitwatcher", "config.json");
}
