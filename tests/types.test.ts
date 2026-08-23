import { describe, expect, test } from "bun:test";
import { FEEDS } from "../src/types";
import { dbPath } from "../src/paths";

describe("contracts", () => {
  test("five feeds in display order", () => {
    expect([...FEEDS]).toEqual(["review_requested", "mentions", "mine", "involves", "unresolved"]);
  });
  test("dbPath honors XDG_STATE_HOME", () => {
    expect(dbPath({ XDG_STATE_HOME: "/tmp/state" })).toBe("/tmp/state/gitwatcher/gitwatcher.db");
  });
  test("dbPath falls back to ~/.local/state", () => {
    expect(dbPath({})).toContain(".local/state/gitwatcher/gitwatcher.db");
  });
});
