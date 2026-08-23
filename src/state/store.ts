import type { Feed } from "../types";

export type AppState = {
  activeFeed: Feed;
  selected: Partial<Record<Feed, number>>;
  /** Stable repository/PR identity for each feed; the index is only a view hint. */
  selectedKeys: Partial<Record<Feed, string>>;
  listsVersion: number;
  lastPollAt: number | null;
  error: string | null;
  notifsOn: boolean;
  sweeping: boolean;
  feedStatus: Partial<Record<Feed, FeedStatus>>;
};

export type FeedStatus = {
  loading: boolean;
  error: string | null;
  lastSuccessAt: number | null;
};

export type AppAction =
  | { type: "set_feed"; feed: Feed }
  | { type: "move"; delta: number; len: number }
  | { type: "move_with_keys"; delta: number; keys: string[] }
  | { type: "select_index"; index: number; keys: string[] }
  | { type: "sync_selection"; feed: Feed; keys: string[] }
  | { type: "poll_done"; at: number | null; error: string | null }
  | { type: "bump_lists" }
  | { type: "sweeping"; sweeping: boolean }
  | { type: "feed_status"; feed: Feed; loading: boolean; error?: string | null; at?: number }
  | { type: "toggle_notifs" };

export function initialState(notifsOn: boolean, lastPollAt: number | null = null): AppState {
  return {
    activeFeed: "review_requested",
    selected: {},
    selectedKeys: {},
    listsVersion: 0,
    lastPollAt,
    error: null,
    notifsOn,
    sweeping: false,
    feedStatus: {},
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
    case "move": {
      const current = state.selected[state.activeFeed] ?? 0;
      return {
        ...state,
        selected: { ...state.selected, [state.activeFeed]: clampIndex(current + action.delta, action.len) },
      };
    }
    case "move_with_keys": {
      const feed = state.activeFeed;
      const currentKey = state.selectedKeys[feed];
      const current = currentKey === undefined ? (state.selected[feed] ?? 0) : Math.max(0, action.keys.indexOf(currentKey));
      const index = clampIndex(current + action.delta, action.keys.length);
      return {
        ...state,
        selected: { ...state.selected, [feed]: index },
        selectedKeys: { ...state.selectedKeys, [feed]: action.keys[index] },
      };
    }
    case "select_index": {
      const index = clampIndex(action.index, action.keys.length);
      return {
        ...state,
        selected: { ...state.selected, [state.activeFeed]: index },
        selectedKeys: { ...state.selectedKeys, [state.activeFeed]: action.keys[index] },
      };
    }
    case "sync_selection": {
      const oldIndex = state.selected[action.feed] ?? 0;
      const oldKey = state.selectedKeys[action.feed];
      const found = oldKey === undefined ? -1 : action.keys.indexOf(oldKey);
      const index = found >= 0 ? found : clampIndex(oldIndex, action.keys.length);
      return {
        ...state,
        selected: { ...state.selected, [action.feed]: index },
        selectedKeys: { ...state.selectedKeys, [action.feed]: action.keys[index] },
      };
    }
    case "poll_done":
      return { ...state, lastPollAt: action.at === null ? state.lastPollAt : action.at, error: action.error };
    case "bump_lists":
      return { ...state, listsVersion: state.listsVersion + 1 };
    case "sweeping":
      return { ...state, sweeping: action.sweeping };
    case "feed_status": {
      const previous = state.feedStatus[action.feed] ?? { loading: false, error: null, lastSuccessAt: null };
      return {
        ...state,
        feedStatus: {
          ...state.feedStatus,
          [action.feed]: {
            loading: action.loading,
            error: action.error === undefined ? previous.error : action.error,
            lastSuccessAt: action.loading ? previous.lastSuccessAt : action.error ? previous.lastSuccessAt : (action.at ?? Date.now()),
          },
        },
      };
    }
    case "toggle_notifs":
      return { ...state, notifsOn: !state.notifsOn };
  }
}
