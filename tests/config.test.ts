import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG_EXAMPLE, loadConfig, MAX_CONFIG_REPOS } from "../src/config";
import { configPath, macConfigPath } from "../src/paths";

const dirs: string[] = [];

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe("config", () => {
  test("missing config leaves repositories unscoped", () => {
    const home = mkdtempSync(join(tmpdir(), "gw-config-"));
    dirs.push(home);
    expect(loadConfig({ HOME: home, XDG_CONFIG_HOME: join(home, "xdg") })).toEqual({ repos: [] });
  });

  test("loads and de-duplicates a human-editable repository allowlist", () => {
    const home = mkdtempSync(join(tmpdir(), "gw-config-"));
    dirs.push(home);
    const path = configPath({ HOME: home, XDG_CONFIG_HOME: join(home, "xdg") });
    mkdirSync(join(home, "xdg", "gitwatcher"), { recursive: true });
    writeFileSync(path, JSON.stringify({ repos: ["octo/widget", "octo/widget", "acme/portal"] }));

    expect(loadConfig({ HOME: home, XDG_CONFIG_HOME: join(home, "xdg") })).toEqual({
      repos: ["octo/widget", "acme/portal"],
    });
  });

  test("reads macOS Application Support as a fallback", () => {
    const home = mkdtempSync(join(tmpdir(), "gw-config-"));
    dirs.push(home);
    mkdirSync(join(home, "Library", "Application Support", "gitwatcher"), { recursive: true });
    writeFileSync(macConfigPath({ HOME: home }), CONFIG_EXAMPLE);

    expect(loadConfig({ HOME: home, XDG_CONFIG_HOME: join(home, "xdg") })).toEqual({
      repos: ["owner/name", "another/repository"],
    });
  });

  test("rejects malformed repository names", () => {
    const home = mkdtempSync(join(tmpdir(), "gw-config-"));
    dirs.push(home);
    const path = configPath({ HOME: home, XDG_CONFIG_HOME: join(home, "xdg") });
    mkdirSync(join(home, "xdg", "gitwatcher"), { recursive: true });
    writeFileSync(path, JSON.stringify({ repos: ["not-a-repo"] }));

    expect(() => loadConfig({ HOME: home, XDG_CONFIG_HOME: join(home, "xdg") })).toThrow("invalid repository");
  });

  test("limits repository allowlists to a query-safe size", () => {
    const home = mkdtempSync(join(tmpdir(), "gw-config-"));
    dirs.push(home);
    const path = configPath({ HOME: home, XDG_CONFIG_HOME: join(home, "xdg") });
    mkdirSync(join(home, "xdg", "gitwatcher"), { recursive: true });
    writeFileSync(
      path,
      JSON.stringify({ repos: Array.from({ length: MAX_CONFIG_REPOS + 1 }, (_, i) => `owner/repo-${i}`) }),
    );

    expect(() => loadConfig({ HOME: home, XDG_CONFIG_HOME: join(home, "xdg") })).toThrow("maximum");
  });
});
