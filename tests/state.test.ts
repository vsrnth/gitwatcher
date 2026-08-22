import { describe, expect, test } from "bun:test";
import { clampIndex, initialState, reducer } from "../src/state/store";
import { relTime } from "../src/ui/relative";
import type { Feed } from "../src/types";

const NOW = Date.parse("2026-01-01T12:00:00Z");

function iso(secondsAgo: number): string {
  return new Date(NOW - secondsAgo * 1000).toISOString();
}

describe("clampIndex", () => {
  test("empty list clamps to 0 regardless of input", () => {
    expect(clampIndex(5, 0)).toBe(0);
    expect(clampIndex(5, -3)).toBe(0);
    expect(clampIndex(-1, 0)).toBe(0);
  });

  test("clamps into [0, len-1]", () => {
    expect(clampIndex(-2, 4)).toBe(0);
    expect(clampIndex(0, 4)).toBe(0);
    expect(clampIndex(3, 4)).toBe(3);
    expect(clampIndex(9, 4)).toBe(3);
  });
});

describe("reducer", () => {
  const s0 = initialState(true);

  test("initial state", () => {
    expect(s0.activeFeed).toBe("review_requested");
    expect(s0.mode).toBe("list");
    expect(s0.selected).toEqual({});
    expect(s0.listsVersion).toBe(0);
    expect(s0.lastPollAt).toBeNull();
    expect(s0.error).toBeNull();
    expect(s0.notifsOn).toBe(true);
    expect(s0.sweeping).toBe(false);
  });

  test("move updates selection and clamps at 0", () => {
    let s = s0;
    s = reducer(s, { type: "move", delta: 2, len: 5 });
    expect(s.selected.review_requested).toBe(2);
    s = reducer(s, { type: "move", delta: -10, len: 5 });
    expect(s.selected.review_requested).toBe(0);
  });

  test("move clamps at len-1 and empty list stays 0", () => {
    let s = s0;
    s = reducer(s, { type: "move", delta: 99, len: 5 });
    expect(s.selected.review_requested).toBe(4);
    s = reducer(s, { type: "move", delta: 1, len: 0 });
    expect(s.selected.review_requested).toBe(0);
  });

  test("selections are per-feed", () => {
    let s = s0;
    s = reducer(s, { type: "move", delta: 3, len: 10 });
    s = reducer(s, { type: "set_feed", feed: "mentions" });
    expect(s.activeFeed).toBe("mentions");
    s = reducer(s, { type: "move", delta: 1, len: 10 });
    expect(s.selected.review_requested).toBe(3);
    expect(s.selected.mentions).toBe(1);
  });

  test("set_feed keeps mode and preserves selection map", () => {
    let s = s0;
    s = reducer(s, { type: "mode", mode: "detail" });
    s = reducer(s, { type: "move", delta: 7, len: 20 });
    s = reducer(s, { type: "set_feed", feed: "involves" });
    expect(s.mode).toBe("detail");
    expect(s.selected.review_requested).toBe(7);
    expect(s.activeFeed).toBe("involves");
  });

  test("bump_lists increments listsVersion", () => {
    let s = s0;
    s = reducer(s, { type: "bump_lists" });
    s = reducer(s, { type: "bump_lists" });
    expect(s.listsVersion).toBe(2);
  });

  test("poll_done sets lastPollAt and error", () => {
    let s = reducer(s0, { type: "poll_done", at: 12345, error: null });
    expect(s.lastPollAt).toBe(12345);
    expect(s.error).toBeNull();
    s = reducer(s, { type: "poll_done", at: 99999, error: "boom" });
    expect(s.lastPollAt).toBe(99999);
    expect(s.error).toBe("boom");
  });

  test("toggle_notifs flips, sweeping sets flag", () => {
    expect(s0.notifsOn).toBe(true);
    let s = reducer(s0, { type: "toggle_notifs" });
    expect(s.notifsOn).toBe(false);
    s = reducer(s, { type: "toggle_notifs" });
    expect(s.notifsOn).toBe(true);
    s = reducer(s, { type: "sweeping", sweeping: true });
    expect(s.sweeping).toBe(true);
    s = reducer(s, { type: "sweeping", sweeping: false });
    expect(s.sweeping).toBe(false);
  });

  test("initialState reflects persisted notification preference", () => {
    expect(initialState(false).notifsOn).toBe(false);
    expect(initialState(true).notifsOn).toBe(true);
  });
});

describe("relTime", () => {
  test("boundaries", () => {
    expect(relTime(iso(59), NOW)).toBe("<1m");
    expect(relTime(iso(60), NOW)).toBe("1m");
    expect(relTime(iso(61), NOW)).toBe("1m");
    expect(relTime(iso(119), NOW)).toBe("1m");
    expect(relTime(iso(120), NOW)).toBe("2m");
    expect(relTime(iso(3599), NOW)).toBe("59m");
    expect(relTime(iso(3600), NOW)).toBe("1h");
    expect(relTime(iso(86399), NOW)).toBe("23h");
    expect(relTime(iso(86400), NOW)).toBe("1d");
    expect(relTime(iso(5 * 86400), NOW)).toBe("5d");
    expect(relTime(iso(30 * 86400), NOW)).toBe("30d");
    expect(relTime(iso(31 * 86400), NOW)).toBe("30d+");
  });

  test("invalid or empty iso -> ?", () => {
    expect(relTime("", NOW)).toBe("?");
    expect(relTime("not-a-date", NOW)).toBe("?");
    expect(relTime("garbage", NaN)).toBe("?");
  });
});
