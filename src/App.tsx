import { useEffect, useReducer, useRef, useState } from "react";
import { useKeyboard, useOnResize, useRenderer } from "@opentui/react";
import type { MouseEvent, ScrollBoxRenderable } from "@opentui/core";
import type { Store } from "./db/store";
import type { GitHubClient } from "./github/client";
import { fetchConversation, fetchPullStack } from "./github/pr";
import type { ReviewThread } from "./github/reviewThreads";
import { postGeneralComment, replyToReviewThread } from "./github/comments";
import type { PRStack } from "./github/stack";
import { createHunkDiffFilesFromPatch, type HunkDiffFile, type HunkDiffSelection } from "hunkdiff/opentui";
import { autoPollDelayMs, sweep } from "./poller";
import { notificationsEnabled, toggleNotifications } from "./notify";
import { POLL_INTERVAL_MS } from "./config";
import type { GitWatcherConfig } from "./config";
import { FEEDS, type Feed, type PRRow, type TimelineEntry } from "./types";
import { initialState, reducer } from "./state/store";
import { Header } from "./ui/Header";
import { FeedTabs } from "./ui/FeedTabs";
import { groupQueueRows, PRList } from "./ui/PRList";
import { PRDetail } from "./ui/PRDetail";
import { StatusBar } from "./ui/StatusBar";
import { CommentComposer, type CommentComposerState } from "./ui/CommentComposer";
import { DiffViewer } from "./ui/DiffViewer";
import { C } from "./ui/theme";

type DetailTarget = {
  repo: string;
  number: number;
  title: string;
  htmlUrl: string;
};

type CommentTarget = DetailTarget & {
  reviewRootId: number | null;
  label: string;
};

type DiffScreen = {
  target: DetailTarget;
  files: HunkDiffFile[] | null;
  selection?: HunkDiffSelection;
};

const LIST_MIN_WIDTH = 32;
const DETAIL_MIN_WIDTH = 24;
const DIVIDER_WIDTH = 1;
const GHUI_SEPARATOR = "#6f685d";

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function App(props: { client: GitHubClient | null; store: Store; config?: GitWatcherConfig }) {
  const [state, dispatch] = useReducer(reducer, undefined, () =>
    initialState(notificationsEnabled(props.store), props.store.lastCompletePollAt()),
  );
  const renderer = useRenderer();
  const [, forceResizeRender] = useState(0);
  useOnResize(() => forceResizeRender((version) => version + 1));

  const [entries, setEntries] = useState<TimelineEntry[]>([]);
  const [reviewThreads, setReviewThreads] = useState<ReviewThread[]>([]);
  const [selectedThreadRootId, setSelectedThreadRootId] = useState<number | null>(null);
  const [detailStack, setDetailStack] = useState<PRStack | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [diffScreen, setDiffScreen] = useState<DiffScreen | null>(null);
  const [diffHorizontalOffset, setDiffHorizontalOffset] = useState(0);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [composer, setComposer] = useState<CommentComposerState | null>(null);
  const [commentTarget, setCommentTarget] = useState<CommentTarget | null>(null);
  const [commentSuccess, setCommentSuccess] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [filter, setFilter] = useState<string | null>(null);
  const [narrowDetail, setNarrowDetail] = useState(false);
  const [listWidthOverride, setListWidthOverride] = useState<number | null>(null);
  const [dividerHovered, setDividerHovered] = useState(false);
  const [dividerDragging, setDividerDragging] = useState(false);

  const allRows: PRRow[] = props.store.feedPRs(state.activeFeed);
  const filterNeedle = filter?.trim().toLocaleLowerCase() ?? "";
  const filteredRows: PRRow[] = filterNeedle.length === 0
    ? allRows
    : allRows.filter((row) => [row.repo, row.title, row.author, ...row.labels.map((label) => label.name)]
      .some((field) => field.toLocaleLowerCase().includes(filterNeedle)));
  const rows = groupQueueRows(filteredRows);
  const selectedKey = state.selectedKeys[state.activeFeed];
  const keyIndex = selectedKey === undefined ? -1 : rows.findIndex((row) => `${row.repo}#${row.number}` === selectedKey);
  const selectedIndex = keyIndex >= 0 ? keyIndex : clamp(state.selected[state.activeFeed] ?? 0, 0, Math.max(0, rows.length - 1));
  const selectedRow = rows[selectedIndex] ?? null;

  // Mirrors consumed inside the useKeyboard callback to avoid stale closures.
  const stateRef = useRef(state);
  stateRef.current = state;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const reviewThreadsRef = useRef(reviewThreads);
  reviewThreadsRef.current = reviewThreads;
  const selectedThreadRootIdRef = useRef(selectedThreadRootId);
  selectedThreadRootIdRef.current = selectedThreadRootId;
  const detailScrollRef = useRef<ScrollBoxRenderable | null>(null);
  const detailScrollOffsetsRef = useRef(new Map<string, number>());
  const activeDetailKeyRef = useRef<string | null>(null);
  const dividerDraggingRef = useRef(false);
  const diffOpeningRef = useRef(false);
  const diffRequestIdRef = useRef(0);
  const diffScreenRef = useRef<DiffScreen | null>(null);
  diffScreenRef.current = diffScreen;
  const diffScrollRef = useRef<ScrollBoxRenderable | null>(null);
  const composerRef = useRef<CommentComposerState | null>(null);
  composerRef.current = composer;
  const commentTargetRef = useRef<CommentTarget | null>(null);
  commentTargetRef.current = commentTarget;
  // Synchronous mirror of the loaded target: updated when a load starts so late
  // async results can be dropped without waiting for a re-render.
  const loadedTargetRef = useRef<string | null>(null);
  const sweepInFlightRef = useRef(false);
  const filterRef = useRef(filter);
  filterRef.current = filter;
  const listScrollRef = useRef<ScrollBoxRenderable | null>(null);

  const totalWidth = renderer.width;
  const canFitMinimumPanes = totalWidth >= LIST_MIN_WIDTH + DIVIDER_WIDTH + DETAIL_MIN_WIDTH;
  const minListWidth = canFitMinimumPanes ? LIST_MIN_WIDTH : Math.max(0, totalWidth - DIVIDER_WIDTH);
  const maxListWidth = canFitMinimumPanes
    ? totalWidth - DIVIDER_WIDTH - DETAIL_MIN_WIDTH
    : Math.max(0, totalWidth - DIVIDER_WIDTH);
  const fallbackListWidth = Math.floor(totalWidth * 0.55);
  const listWidth = clamp(listWidthOverride ?? fallbackListWidth, minListWidth, maxListWidth);
  const detailWidth = Math.max(0, totalWidth - listWidth - DIVIDER_WIDTH);
  const composerHeight = composer === null ? 0 : 8;
  const dividerHeight = Math.max(1, renderer.height - 3 - composerHeight);
  const narrow = totalWidth < LIST_MIN_WIDTH + DIVIDER_WIDTH + DETAIL_MIN_WIDTH;

  function feedback(message: string): void {
    setActionMessage(message);
    setTimeout(() => setActionMessage((current) => current === message ? null : current), 2500);
  }

  function selectFeed(feed: Feed): void {
    if (composerRef.current !== null) {
      feedback("finish or cancel the comment before changing feeds");
      return;
    }
    dispatch({ type: "set_feed", feed });
    setNarrowDetail(false);
  }

  const rowKey = selectedRow ? `${selectedRow.repo}#${selectedRow.number}` : null;

  useEffect(() => {
    const keys = rows.map((row) => `${row.repo}#${row.number}`);
    dispatch({ type: "sync_selection", feed: state.activeFeed, keys });
    // A filtered view is a projection of the feed; preserve the stable PR key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.activeFeed, state.listsVersion, filter, allRows.length, rows.map((row) => `${row.repo}#${row.number}`).join("|")]);

  useEffect(() => {
    if (rowKey !== null) listScrollRef.current?.scrollChildIntoView(`pr:${rowKey}`);
  }, [selectedIndex, rowKey]);

  useEffect(() => {
    if (selectedThreadRootId === null || reviewThreads.length === 0) return;
    detailScrollRef.current?.scrollChildIntoView(`thread:${selectedThreadRootId}`);
  }, [selectedThreadRootId, reviewThreads.length]);

  async function loadDetail(target: DetailTarget, force = false): Promise<void> {
    const key = `${target.repo}#${target.number}`;
    loadedTargetRef.current = key;
    setSelectedThreadRootId(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      // Render stale cached data immediately. A refresh can then replace it,
      // while a failed refresh leaves the useful conversation on screen.
      const cached = props.store.cachedTimeline(target.repo, target.number, true);
      const cachedStack = props.store.cachedStackInfo(target.repo, target.number);
      setDetailStack(cachedStack.value);
      let loaded = cached.entries;
      let loadedThreads = cached.reviewThreads;
      setEntries(loaded);
      setReviewThreads(loadedThreads);
      if ((!cached.fresh || force) && props.client !== null) {
        const conv = await fetchConversation(props.client, target.repo, target.number);
        // Another selection superseded this one: drop the late result.
        if (loadedTargetRef.current !== key) return;
        props.store.saveTimeline(
          target.repo,
          target.number,
          conv.updatedAt,
          conv.entries,
          conv.body,
          conv.stack,
          conv.reviewThreads,
        );
        loaded = conv.entries;
        loadedThreads = conv.reviewThreads;
        setDetailStack(conv.stack);
      } else if (cached.fresh && props.client !== null && !cachedStack.known) {
        // Older fresh conversations predate stack metadata. Refresh only the
        // pull resource once; fetching the full timeline would be wasteful.
        try {
          const stack = await fetchPullStack(props.client, target.repo, target.number);
          if (loadedTargetRef.current !== key) return;
          props.store.saveStack(target.repo, target.number, stack);
          setDetailStack(stack);
        } catch {
          // Keep the cached conversation usable if the preview stack field is
          // unavailable or the one-shot refresh fails.
        }
      }
      setEntries(loaded);
      setReviewThreads(loadedThreads);
      setSelectedThreadRootId(loadedThreads[0]?.rootId ?? null);
    } catch (e) {
      if (loadedTargetRef.current === key) {
        setDetailError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (loadedTargetRef.current === key) setDetailLoading(false);
    }
  }

  const rowRef = useRef(selectedRow);
  rowRef.current = selectedRow;

  useEffect(() => {
    renderer.clearSelection();
    const previousKey = activeDetailKeyRef.current;
    if (previousKey !== null && previousKey !== rowKey) {
      const previousOffset = detailScrollRef.current?.scrollTop;
      if (previousOffset !== undefined) detailScrollOffsetsRef.current.set(previousKey, previousOffset);
    }
    activeDetailKeyRef.current = rowKey;

    if (!rowKey || !rowRef.current) return;
    detailScrollRef.current?.scrollTo?.(0);
    void loadDetail(rowRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowKey]);

  // Loading a new conversation replaces the scrollbox content asynchronously.
  // Restore after each content-changing render so the saved offset is applied
  // against the selected PR's actual content, not the previous PR's height.
  useEffect(() => {
    if (!rowKey) return;
    detailScrollRef.current?.scrollTo?.(detailScrollOffsetsRef.current.get(rowKey) ?? 0);
  }, [rowKey, entries, reviewThreads, detailLoading, detailError]);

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

  async function runSweep(suppressNotify: boolean): Promise<void> {
    if (props.client === null) return;
    if (sweepInFlightRef.current) {
      feedback("refresh already running");
      return;
    }
    const pauseMs = autoPollDelayMs(props.client);
    if (pauseMs > 0) {
      feedback("refresh paused by GitHub rate limit");
      dispatch({ type: "poll_done", at: null, error: "rate limit pause" });
      return;
    }
    sweepInFlightRef.current = true;
    dispatch({ type: "sweeping", sweeping: true });
    for (const feed of FEEDS) dispatch({ type: "feed_status", feed, loading: true });
    try {
      const result = await sweep(props.client, props.store, { suppressNotify, config: props.config });
      const errors = Object.entries(result.errors);
      const errorText = errors.map(([feed, message]) => `${feed}: ${message}`).join("; ");
      dispatch({ type: "poll_done", at: errors.length ? null : Date.now(), error: errors.length ? errorText : null });
      for (const feed of FEEDS) {
        dispatch({ type: "feed_status", feed, loading: false, error: result.errors[feed] ?? null, at: Date.now() });
      }
      dispatch({ type: "bump_lists" });
    } finally {
      sweepInFlightRef.current = false;
      dispatch({ type: "sweeping", sweeping: false });
    }
  }

  async function openInBrowser(): Promise<void> {
    const url =
      rowRef.current?.htmlUrl ??
      rowsRef.current[(stateRef.current.selected[stateRef.current.activeFeed] ?? 0)]?.htmlUrl;
    if (!url) {
      feedback("no pull request selected");
      return;
    }
    const command = process.platform === "darwin" ? ["open", url] : process.platform === "win32" ? ["cmd", "/c", "start", "", url] : ["xdg-open", url];
    try {
      const processHandle = Bun.spawn(command, { stdout: "ignore", stderr: "ignore" });
      const exitCode = await processHandle.exited;
      if (exitCode !== 0) throw new Error(`browser opener exited ${exitCode}`);
      feedback("opened in browser");
    } catch (error) {
      setDiffError(null);
      feedback(`could not open browser: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async function openDiff(): Promise<void> {
    if (props.client === null || rowRef.current === null || diffOpeningRef.current) {
      feedback(props.client === null ? "GitHub is not connected" : "no pull request selected");
      return;
    }
    const target = rowRef.current;
    const requestId = ++diffRequestIdRef.current;
    diffOpeningRef.current = true;
    setDiffError(null);
    setDiffHorizontalOffset(0);
    setDiffScreen({ target, files: null });
    try {
      const patch = await props.client.text(`/repos/${target.repo}/pulls/${target.number}`);
      if (diffRequestIdRef.current !== requestId) return;
      const files = createHunkDiffFilesFromPatch(patch, `${target.repo}#${target.number}`);
      setDiffScreen({
        target,
        files,
        selection: files[0] ? { fileId: files[0].id, hunkIndex: 0 } : undefined,
      });
    } catch (error) {
      if (diffRequestIdRef.current === requestId) {
        setDiffScreen(null);
        setDiffError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (diffRequestIdRef.current === requestId) diffOpeningRef.current = false;
    }
  }

  function closeDiff(): void {
    diffRequestIdRef.current++;
    diffOpeningRef.current = false;
    setDiffScreen(null);
    setDiffHorizontalOffset(0);
  }

  function reviewComment(body: string): void {
    const trimmed = body.trim();
    if (!trimmed) {
      setCommentError("comment cannot be empty");
      return;
    }
    setCommentError(null);
    setCommentSuccess(null);
    setComposer({ stage: "confirm", body: trimmed });
  }

  async function submitComment(body: string): Promise<void> {
    const target = commentTargetRef.current;
    if (props.client === null || target === null || composerRef.current?.stage === "posting") return;
    const posting = { stage: "posting" as const, body };
    composerRef.current = posting;
    setComposer(posting);
    setCommentError(null);
    try {
      if (target.reviewRootId === null) {
        await postGeneralComment(props.client, target.repo, target.number, body);
      } else {
        await replyToReviewThread(props.client, target.repo, target.number, target.reviewRootId, body);
      }
    } catch (error) {
      setCommentError(error instanceof Error ? error.message : String(error));
      const retry = { stage: "compose" as const, body };
      composerRef.current = retry;
      setComposer(retry);
      return;
    }
    composerRef.current = null;
    setComposer(null);
    commentTargetRef.current = null;
    setCommentTarget(null);
    setCommentSuccess("comment posted");
    setTimeout(() => setCommentSuccess(null), 2500);
    const current = rowRef.current;
    if (current?.repo === target.repo && current.number === target.number) {
      await loadDetail(target, true);
    }
  }

  function beginDividerDrag(event: MouseEvent): void {
    if (event.button !== 0 || composerRef.current !== null) {
      if (composerRef.current !== null) feedback("finish or cancel the comment before resizing");
      return;
    }
    dividerDraggingRef.current = true;
    setDividerDragging(true);
    event.preventDefault();
  }

  function updateDividerDrag(event: MouseEvent): void {
    if (!dividerDraggingRef.current || event.button !== 0 || composerRef.current !== null) return;
    setListWidthOverride(event.x);
    event.preventDefault();
  }

  function endDividerDrag(): void {
    if (!dividerDraggingRef.current) return;
    dividerDraggingRef.current = false;
    setDividerDragging(false);
  }

  useKeyboard((key) => {
    const st = stateRef.current;
    const len = rowsRef.current.length;
    const activeComposer = composerRef.current;

    if (activeComposer !== null) {
      if (activeComposer.stage !== "posting" && key.name === "escape") {
        setComposer(null);
        commentTargetRef.current = null;
        setCommentTarget(null);
        setCommentError(null);
      } else if (activeComposer.stage === "confirm" && key.name === "y") {
        void submitComment(activeComposer.body);
      } else if (activeComposer.stage === "confirm" && key.name === "e") {
        setComposer({ stage: "compose", body: activeComposer.body });
      }
      return;
    }

    if (diffScreenRef.current !== null) {
      switch (key.name) {
        case "escape":
          closeDiff();
          return;
        case "q":
          renderer.destroy();
          return;
        case "j":
        case "down":
          diffScrollRef.current?.scrollBy(1);
          return;
        case "k":
        case "up":
          diffScrollRef.current?.scrollBy(-1);
          return;
        case "d":
          if (key.ctrl) diffScrollRef.current?.scrollBy(10);
          return;
        case "u":
          if (key.ctrl) diffScrollRef.current?.scrollBy(-10);
          return;
        case "pagedown":
          diffScrollRef.current?.scrollBy(10);
          return;
        case "pageup":
          diffScrollRef.current?.scrollBy(-10);
          return;
        case "left":
          setDiffHorizontalOffset((offset) => Math.max(0, offset - 4));
          return;
        case "right":
          setDiffHorizontalOffset((offset) => offset + 4);
          return;
        default:
          return;
      }
    }

    if (helpOpen) {
      if (key.name === "?" || key.name === "escape") setHelpOpen(false);
      return;
    }

    if (filterRef.current !== null) {
      if (key.name === "escape") {
        setFilter(null);
        feedback("queue filter cleared");
      } else if (key.name === "backspace") {
        setFilter((value) => value === null ? null : value.slice(0, -1));
      } else if (!key.ctrl && !key.meta && key.name.length === 1) {
        setFilter((value) => `${value ?? ""}${key.name}`);
      }
      return;
    }

    if (key.name >= "1" && key.name <= "9" && key.name.length === 1 && !key.ctrl && Number(key.name) <= FEEDS.length) {
      selectFeed(FEEDS[Number(key.name) - 1]!);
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
        if (len === 0) {
          feedback(filterNeedle ? "no queue rows match the filter" : "queue is empty");
          return;
        }
        dispatch({ type: "move_with_keys", delta: 1, keys: rowsRef.current.map((row) => `${row.repo}#${row.number}`) });
        return;
      case "k":
      case "up":
        if (len === 0) {
          feedback(filterNeedle ? "no queue rows match the filter" : "queue is empty");
          return;
        }
        dispatch({ type: "move_with_keys", delta: -1, keys: rowsRef.current.map((row) => `${row.repo}#${row.number}`) });
        return;
      case "/":
        setFilter("");
        feedback("filter: type repo, title, author, or label · esc clears");
        return;
      case "d":
        if (key.ctrl) detailScrollRef.current?.scrollBy(10);
        else void openDiff();
        return;
      case "u":
        if (key.ctrl) detailScrollRef.current?.scrollBy(-10);
        return;
      case "pagedown":
        detailScrollRef.current?.scrollBy(10);
        return;
      case "pageup":
        detailScrollRef.current?.scrollBy(-10);
        return;
      case "escape":
        if (narrow && narrowDetail) {
          setNarrowDetail(false);
          return;
        }
        setHelpOpen(false);
        return;
      case "?":
        setHelpOpen((open) => !open);
        return;
      case "q":
        renderer.destroy();
        return;
      case "return":
        if (narrow && !narrowDetail) {
          setNarrowDetail(true);
          return;
        }
      case "o":
        void openInBrowser();
        return;
      case "r":
        void runSweep(false);
        return;
      case "n":
        void toggleNotifications(props.store).then(() => dispatch({ type: "toggle_notifs" }));
        return;
      case "m": {
        const current = rowRef.current;
        if (!current) {
          feedback("no pull request selected");
          return;
        }
        if (current.unread) props.store.markSeen(current.repo, current.number);
        else props.store.markUnread(current.repo, current.number);
        dispatch({ type: "bump_lists" });
        feedback(`marked ${current.repo}#${current.number} ${current.unread ? "read" : "unread"}`);
        return;
      }
      case "c":
        if (props.client !== null && rowRef.current !== null) {
          const target = {
            ...rowRef.current,
            reviewRootId: null,
            label: `${rowRef.current.repo}#${rowRef.current.number}`,
          };
          commentTargetRef.current = target;
          setCommentTarget(target);
          setCommentError(null);
          setComposer({ stage: "compose", body: "" });
        } else {
          feedback("no pull request selected");
        }
        return;
      case "t": {
        const row = rowRef.current;
        const thread = reviewThreadsRef.current.find(
          (candidate) => candidate.rootId === selectedThreadRootIdRef.current,
        );
        if (props.client !== null && row !== null && thread !== undefined) {
          if (thread.orphaned) {
            setCommentError("cannot reply to a thread whose root comment is unavailable");
            return;
          }
          const target = {
            ...row,
            reviewRootId: thread.rootId,
            label: `${row.repo}#${row.number} · thread ${thread.path ?? thread.rootId}`,
          };
          commentTargetRef.current = target;
          setCommentTarget(target);
          setCommentError(null);
          setComposer({ stage: "compose", body: "" });
        } else {
          feedback(thread === undefined ? "no review thread selected" : "no pull request selected");
        }
        return;
      }
      case "[":
      case "]": {
        const threads = reviewThreadsRef.current;
        if (threads.length === 0) return;
        const index = Math.max(0, threads.findIndex((thread) => thread.rootId === selectedThreadRootIdRef.current));
        const delta = key.name === "]" ? 1 : -1;
        const next = (index + delta + threads.length) % threads.length;
        selectedThreadRootIdRef.current = threads[next]!.rootId;
        setSelectedThreadRootId(threads[next]!.rootId);
        return;
      }
    }
  });

  const rateRemaining = props.client?.rateLimit?.remaining ?? null;

  return (
    <box
      style={{ flexDirection: "column", flexGrow: 1, backgroundColor: C.bg }}
      onMouseDrag={updateDividerDrag}
      onMouseDragEnd={endDividerDrag}
      onMouseUp={endDividerDrag}
    >
      <Header
        width={totalWidth}
        lastPollAt={state.lastPollAt}
        staleFeeds={FEEDS.filter((feed) => state.feedStatus[feed]?.error).map((feed) => feed)}
      />
      {diffScreen !== null ? (
        <DiffViewer
          repo={diffScreen.target.repo}
          number={diffScreen.target.number}
          title={diffScreen.target.title}
          files={diffScreen.files}
          selection={diffScreen.selection}
          onSelectionChange={(selection) => setDiffScreen((screen) => screen === null ? null : { ...screen, selection })}
          horizontalOffset={diffHorizontalOffset}
          width={totalWidth}
          scrollRef={diffScrollRef}
        />
      ) : narrow && !narrowDetail ? (
        <box style={{ flexDirection: "column", flexGrow: 1 }}>
          <FeedTabs
            store={props.store}
            active={state.activeFeed}
            listsVersion={state.listsVersion}
            onSelect={selectFeed}
            disabled={composer !== null || helpOpen}
            statuses={state.feedStatus}
            width={totalWidth}
          />
          {filter !== null && <text fg={C.accent} content={`filter /${filter}  · esc clears`} />}
          <scrollbox ref={listScrollRef} style={{ flexGrow: 1 }}>
            <PRList
              rows={rows}
              selectedIndex={selectedIndex}
              width={Math.max(1, listWidth - 1)}
              feed={state.activeFeed}
              onSelectIndex={composer === null && !helpOpen ? (index) => dispatch({ type: "select_index", index, keys: rows.map((row) => `${row.repo}#${row.number}`) }) : undefined}
            />
          </scrollbox>
        </box>
      ) : (
      <box style={{ flexDirection: "row", flexGrow: 1 }}>
        {!narrow && <box style={{ flexDirection: "column", flexShrink: 0, width: listWidth }}>
          <FeedTabs store={props.store} active={state.activeFeed} listsVersion={state.listsVersion} onSelect={selectFeed} disabled={composer !== null || helpOpen} statuses={state.feedStatus} width={listWidth} />
          {filter !== null && <text fg={C.accent} content={`filter /${filter}  · esc clears`} />}
          <scrollbox ref={listScrollRef} style={{ flexGrow: 1 }}>
            <PRList rows={rows} selectedIndex={selectedIndex} width={Math.max(1, listWidth - 1)} feed={state.activeFeed} onSelectIndex={composer === null && !helpOpen ? (index) => dispatch({ type: "select_index", index, keys: rows.map((row) => `${row.repo}#${row.number}`) }) : undefined} />
          </scrollbox>
        </box>}
        {!narrow && <box
          style={{
            width: DIVIDER_WIDTH,
            height: dividerHeight,
            flexShrink: 0,
            flexDirection: "column",
          }}
          onMouseDown={beginDividerDrag}
          onMouseOver={() => setDividerHovered(true)}
          onMouseOut={() => setDividerHovered(false)}
        >
          {Array.from({ length: dividerHeight }, (_, index) => (
            <text
              key={index}
              fg={dividerDragging ? C.blue : dividerHovered ? C.fg : GHUI_SEPARATOR}
              content="│"
            />
          ))}
        </box>}
        <box style={{ flexGrow: 1 }}>
          {selectedRow ? (
            <PRDetail
              repo={selectedRow.repo}
              number={selectedRow.number}
              title={selectedRow.title}
              htmlUrl={selectedRow.htmlUrl}
              stack={detailStack}
              entries={entries}
              reviewThreads={reviewThreads}
              selectedThreadRootId={selectedThreadRootId}
              onSelectThread={setSelectedThreadRootId}
              loading={detailLoading}
              error={detailError}
              width={narrow ? totalWidth : detailWidth}
              scrollRef={detailScrollRef}
            />
          ) : (
            <box style={{ paddingLeft: 2 }}>
              <text fg={C.dimmer} content="no pull request selected" />
            </box>
          )}
        </box>
      </box>
      )}
      {composer !== null && commentTarget !== null && (
        <CommentComposer
          target={commentTarget.label}
          state={composer}
          width={totalWidth}
          error={commentError}
          onReview={reviewComment}
        />
      )}
      {diffScreen === null && <StatusBar
        rateRemaining={rateRemaining}
        notifsOn={state.notifsOn}
        sweeping={state.sweeping}
        error={diffError ?? commentError ?? state.error}
        feedback={commentSuccess ?? actionMessage}
        width={totalWidth}
        rateResetAt={props.client?.rateLimit && autoPollDelayMs(props.client) > 0 ? props.client.rateLimit.resetEpochSec * 1000 : null}
        narrow={narrow && !narrowDetail}
      />}
      {diffScreen === null && helpOpen && (
        <box style={{ position: "absolute", top: 3, left: 2, width: Math.max(20, Math.min(64, totalWidth - 4)), flexDirection: "column", border: true, borderColor: C.accent, paddingLeft: 1, paddingRight: 1, backgroundColor: C.panel }}>
          <text fg={C.accent} content="HELP · ? closes" />
          <text content="j/k move · 1-5 feeds · / filter queue" />
          <text content="enter open detail/browser · d open diff · r refresh" />
          <text content="c comment · t reply · ctrl+s review" />
          <text content="m toggles read/unread (selection is preview-only)" />
        </box>
      )}
    </box>
  );
}
