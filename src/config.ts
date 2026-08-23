import { existsSync, readFileSync } from "node:fs";
import { configPath, macConfigPath } from "./paths";

export const POLL_INTERVAL_MS = 300_000;

export type GitWatcherConfig = {
  repos: string[];
};

export const MAX_CONFIG_REPOS = 16;
const REPO_NAME = /^[^/\s]+\/[^/\s]+$/;

function parseConfig(text: string): GitWatcherConfig {
  const parsed: unknown = JSON.parse(text);
  if (parsed === null || typeof parsed !== "object" || !Array.isArray((parsed as { repos?: unknown }).repos)) {
    throw new Error("config must be an object with a repos array");
  }
  const repos = (parsed as { repos: unknown[] }).repos;
  const invalid = repos.find((repo) => typeof repo !== "string" || !REPO_NAME.test(repo));
  if (invalid !== undefined) throw new Error(`invalid repository name in config: ${String(invalid)}`);
  if (repos.length > MAX_CONFIG_REPOS) {
    throw new Error(`config lists ${repos.length} repositories; maximum is ${MAX_CONFIG_REPOS}`);
  }
  return { repos: [...new Set(repos as string[])] };
}

/**
 * Read the optional JSON config. Missing config intentionally means no
 * allowlist, preserving the four account-scoped feeds' existing queries.
 * The All feed discovers the authenticated user's accessible repositories
 * when this list is empty.
 * A macOS Application Support file is accepted as a migration-friendly
 * fallback when the XDG-style file is absent.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): GitWatcherConfig {
  const candidates = [configPath(env), macConfigPath(env)];
  const path = candidates.find((candidate) => existsSync(candidate));
  if (!path) return { repos: [] };
  try {
    return parseConfig(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export const CONFIG_EXAMPLE = '{"repos":["owner/name","another/repository"]}';
