import type { Feed } from "../types";

export type AppState = {
  activeFeed: Feed;
  mode: "list" | "detail";
  selected: Partial<Record<Feed, number>>;
  listsVersion: number;
  lastPollAt: number | null;
  error: string | null;
  notifsOn: boolean;
  sweeping: boolean;
};

export type AppAction =
  | { type: "set_feed"; feed: Feed }
  | { type: "mode"; mode: "list" | "detail" }
  | { type: "move"; delta: number; len: number }
  | { type: "poll_done"; at: number; error: string | null }
  | { type: "bump_lists" }
  | { type: "sweeping"; sweeping: boolean }
  | { type: "toggle_notifs" };

export function initialState(notifsOn: boolean): AppState {
  return {
    activeFeed: "review_requested",
    mode: "list",
    selected: {},
    listsVersion: 0,
    lastPollAt: null,
    error: null,
    notifsOn,
    sweeping: false,
  };
}

export function clampIndex(i: number, len: number): number {
  if (len <= 0) return 0;
  return Math.min(Math.max(i, 0), len - 1);
}

export function reducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case "set_feed":
      return { ...state, activeFeed: action.feed };
    case "mode":
      return { ...state, mode: action.mode };
    case "move": {
      const current = state.selected[state.activeFeed] ?? 0;
      return {
        ...state,
        selected: { ...state.selected, [state.activeFeed]: clampIndex(current + action.delta, action.len) },
      };
    }
    case "poll_done":
      return { ...state, lastPollAt: action.at, error: action.error };
    case "bump_lists":
      return { ...state, listsVersion: state.listsVersion + 1 };
    case "sweeping":
      return { ...state, sweeping: action.sweeping };
    case "toggle_notifs":
      return { ...state, notifsOn: !state.notifsOn };
  }
}
