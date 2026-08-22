import { useEffect, useReducer, useRef, useState } from "react";
import { useKeyboard, useRenderer } from "@opentui/react";
import type { ScrollBoxRenderable } from "@opentui/core";
import type { Store } from "./db/store";
import type { GitHubClient } from "./github/client";
import { fetchConversation } from "./github/pr";
import { autoPollDelayMs, sweep } from "./poller";
import { notificationsEnabled, toggleNotifications } from "./notify";
import { POLL_INTERVAL_MS } from "./config";
import { FEEDS, type Feed, type PRRow, type TimelineEntry } from "./types";
import { initialState, reducer } from "./state/store";
import { FeedTabs } from "./ui/FeedTabs";
import { PRList } from "./ui/PRList";
import { PRDetail } from "./ui/PRDetail";
import { StatusBar } from "./ui/StatusBar";

type DetailTarget = {
  repo: string;
  number: number;
  title: string;
  htmlUrl: string;
};

export function App(props: { client: GitHubClient | null; store: Store }) {
  const [state, dispatch] = useReducer(reducer, undefined, () =>
    initialState(notificationsEnabled(props.store)),
  );
  const renderer = useRenderer();

  const [detail, setDetail] = useState<DetailTarget | null>(null);
  const [entries, setEntries] = useState<TimelineEntry[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const rows: PRRow[] = props.store.feedPRs(state.activeFeed);
  const selectedIndex = state.selected[state.activeFeed] ?? 0;

  // Mirrors consumed inside the useKeyboard callback to avoid stale closures.
  const stateRef = useRef(state);
  stateRef.current = state;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const detailRef = useRef(detail);
  detailRef.current = detail;
  // Synchronous mirror of the open detail target: updated in openDetail/closeDetail
  // so late async results can be dropped without waiting for a re-render.
  const openTargetRef = useRef<DetailTarget | null>(null);
  const detailScrollRef = useRef<ScrollBoxRenderable | null>(null);

  function selectFeed(feed: Feed): void {
    dispatch({ type: "set_feed", feed });
    dispatch({ type: "mode", mode: "list" });
  }

  async function openDetail(target: DetailTarget): Promise<void> {
    openTargetRef.current = target;
    setDetail(target);
    setEntries([]);
    setDetailError(null);
    setDetailLoading(true);
    dispatch({ type: "mode", mode: "detail" });
    try {
      const cached = props.store.cachedTimeline(target.repo, target.number);
      let loaded = cached.entries;
      if (!cached.fresh && props.client !== null) {
        const conv = await fetchConversation(props.client, target.repo, target.number);
        // Another open (or a close) superseded this one: drop the late result.
        if (openTargetRef.current !== target) return;
        props.store.saveTimeline(target.repo, target.number, conv.updatedAt, conv.entries, conv.body);
        loaded = conv.entries;
      }
      setEntries(loaded);
      props.store.markSeen(target.repo, target.number);
      dispatch({ type: "bump_lists" });
    } catch (e) {
      if (openTargetRef.current === target) {
        setDetailError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (openTargetRef.current === target) setDetailLoading(false);
    }
  }
  function closeDetail(): void {
    openTargetRef.current = null;
    setDetail(null);
    setEntries([]);
    setDetailError(null);
    dispatch({ type: "mode", mode: "list" });
  }

  async function runSweep(suppressNotify: boolean): Promise<void> {
    if (props.client === null) return;
    dispatch({ type: "sweeping", sweeping: true });
    try {
      const result = await sweep(props.client, props.store, { suppressNotify });
      const errors = Object.values(result.errors);
      dispatch({ type: "poll_done", at: Date.now(), error: errors.length ? errors.join("; ") : null });
      dispatch({ type: "bump_lists" });
    } finally {
      dispatch({ type: "sweeping", sweeping: false });
    }
  }

  useEffect(() => {
    if (props.client === null) return;
    void runSweep(true);
    const timer = setInterval(() => {
      if (autoPollDelayMs(props.client!) > 0) return;
      void runSweep(false);
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openInBrowser(): void {
    const url =
      detailRef.current?.htmlUrl ??
      rowsRef.current[(stateRef.current.selected[stateRef.current.activeFeed] ?? 0)]?.htmlUrl;
    if (!url) return;
    try {
      Bun.spawn(["xdg-open", url], { stdout: "ignore", stderr: "ignore" });
    } catch {
      // best-effort only
    }
  }

  useKeyboard((key) => {
    const st = stateRef.current;
    const currentRows = rowsRef.current;
    const len = currentRows.length;

    if (key.name >= "1" && key.name <= "4" && key.name.length === 1) {
      selectFeed(FEEDS[Number(key.name) - 1]);
      return;
    }
    switch (key.name) {
      case "left":
        selectFeed(FEEDS[(FEEDS.indexOf(st.activeFeed) + FEEDS.length - 1) % FEEDS.length]);
        return;
      case "right":
        selectFeed(FEEDS[(FEEDS.indexOf(st.activeFeed) + 1) % FEEDS.length]);
        return;
      case "j":
      case "down":
        if (st.mode === "detail") detailScrollRef.current?.scrollBy(5);
        else dispatch({ type: "move", delta: 1, len });
        return;
      case "k":
      case "up":
        if (st.mode === "detail") detailScrollRef.current?.scrollBy(-5);
        else dispatch({ type: "move", delta: -1, len });
        return;
      case "return":
        if (st.mode === "detail") closeDetail();
        else {
          const row = currentRows[st.selected[st.activeFeed] ?? 0];
          if (row) void openDetail(row);
        }
        return;
      case "escape":
      case "q":
        if (st.mode === "detail") closeDetail();
        else renderer.destroy();
        return;
      case "r":
        void runSweep(false);
        return;
      case "o":
        openInBrowser();
        return;
      case "n":
        void toggleNotifications(props.store).then(() => dispatch({ type: "toggle_notifs" }));
        return;
    }
  });

  const rateRemaining = props.client?.rateLimit?.remaining ?? null;

  return (
    <box style={{ flexDirection: "column", flexGrow: 1 }}>
      <FeedTabs
        store={props.store}
        active={state.activeFeed}
        listsVersion={state.listsVersion}
        onSelect={selectFeed}
      />
      {state.mode === "detail" && detail !== null ? (
        <PRDetail
          repo={detail.repo}
          number={detail.number}
          title={detail.title}
          htmlUrl={detail.htmlUrl}
          entries={entries}
          loading={detailLoading}
          error={detailError}
          scrollRef={detailScrollRef}
        />
      ) : (
        <PRList rows={rows} selectedIndex={selectedIndex} />
      )}
      <StatusBar
        lastPollAt={state.lastPollAt}
        rateRemaining={rateRemaining}
        notifsOn={state.notifsOn}
        sweeping={state.sweeping}
        error={state.error}
      />
    </box>
  );
}
