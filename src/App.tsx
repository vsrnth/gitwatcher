import { useEffect, useReducer, useRef, useState } from "react";
import { useKeyboard, useOnResize, useRenderer } from "@opentui/react";
import type { MouseEvent, ScrollBoxRenderable } from "@opentui/core";
import type { Store } from "./db/store";
import type { GitHubClient } from "./github/client";
import { fetchConversation, fetchPullStack } from "./github/pr";
import type { ReviewThread } from "./github/reviewThreads";
import { postGeneralComment, replyToReviewThread } from "./github/comments";
import type { PRStack } from "./github/stack";
import { findHunk, launchHunkPatch } from "./hunk";
import { autoPollDelayMs, sweep } from "./poller";
import { notificationsEnabled, toggleNotifications } from "./notify";
import { POLL_INTERVAL_MS } from "./config";
import type { GitWatcherConfig } from "./config";
import { FEEDS, type Feed, type PRRow, type TimelineEntry } from "./types";
import { initialState, reducer } from "./state/store";
import { Header } from "./ui/Header";
import { FeedTabs } from "./ui/FeedTabs";
import { PRList } from "./ui/PRList";
import { PRDetail } from "./ui/PRDetail";
import { StatusBar } from "./ui/StatusBar";
import { CommentComposer, type CommentComposerState } from "./ui/CommentComposer";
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

const LIST_MIN_WIDTH = 32;
const DETAIL_MIN_WIDTH = 24;
const DIVIDER_WIDTH = 1;
const GHUI_SEPARATOR = "#6f685d";

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function App(props: { client: GitHubClient | null; store: Store; config?: GitWatcherConfig }) {
  const [state, dispatch] = useReducer(reducer, undefined, () =>
    initialState(notificationsEnabled(props.store)),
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
  const [commentError, setCommentError] = useState<string | null>(null);
  const [composer, setComposer] = useState<CommentComposerState | null>(null);
  const [commentTarget, setCommentTarget] = useState<CommentTarget | null>(null);
  const [listWidthOverride, setListWidthOverride] = useState<number | null>(null);
  const [dividerHovered, setDividerHovered] = useState(false);
  const [dividerDragging, setDividerDragging] = useState(false);

  const rows: PRRow[] = props.store.feedPRs(state.activeFeed);
  const selectedIndex = state.selected[state.activeFeed] ?? 0;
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
  const composerRef = useRef<CommentComposerState | null>(null);
  composerRef.current = composer;
  const commentTargetRef = useRef<CommentTarget | null>(null);
  commentTargetRef.current = commentTarget;
  // Synchronous mirror of the loaded target: updated when a load starts so late
  // async results can be dropped without waiting for a re-render.
  const loadedTargetRef = useRef<string | null>(null);

  const totalWidth = renderer.width;
  const canFitMinimumPanes = totalWidth >= LIST_MIN_WIDTH + DIVIDER_WIDTH + DETAIL_MIN_WIDTH;
  const minListWidth = canFitMinimumPanes ? LIST_MIN_WIDTH : Math.max(0, totalWidth - DIVIDER_WIDTH);
  const maxListWidth = canFitMinimumPanes
    ? totalWidth - DIVIDER_WIDTH - DETAIL_MIN_WIDTH
    : Math.max(0, totalWidth - DIVIDER_WIDTH);
  const fallbackListWidth = Math.floor(totalWidth * 0.55);
  const listWidth = clamp(listWidthOverride ?? fallbackListWidth, minListWidth, maxListWidth);
  const detailWidth = Math.max(0, totalWidth - listWidth - DIVIDER_WIDTH);
  const dividerHeight = Math.max(1, renderer.height - 3);

  function selectFeed(feed: Feed): void {
    dispatch({ type: "set_feed", feed });
  }

  async function loadDetail(target: DetailTarget, force = false): Promise<void> {
    const key = `${target.repo}#${target.number}`;
    loadedTargetRef.current = key;
    setEntries([]);
    setReviewThreads([]);
    setSelectedThreadRootId(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const cached = props.store.cachedTimeline(target.repo, target.number);
      const cachedStack = cached.fresh ? props.store.cachedStackInfo(target.repo, target.number) : { known: false, value: null };
      setDetailStack(cachedStack.value);
      let loaded = cached.entries;
      let loadedThreads = cached.reviewThreads;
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
      props.store.markSeen(target.repo, target.number);
      dispatch({ type: "bump_lists" });
    } catch (e) {
      if (loadedTargetRef.current === key) {
        setDetailError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (loadedTargetRef.current === key) setDetailLoading(false);
    }
  }

  const rowKey = selectedRow ? `${selectedRow.repo}#${selectedRow.number}` : null;
  const rowRef = useRef(selectedRow);
  rowRef.current = selectedRow;

  useEffect(() => {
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
    dispatch({ type: "sweeping", sweeping: true });
    try {
      const result = await sweep(props.client, props.store, { suppressNotify, config: props.config });
      const errors = Object.values(result.errors);
      dispatch({ type: "poll_done", at: Date.now(), error: errors.length ? errors.join("; ") : null });
      dispatch({ type: "bump_lists" });
    } finally {
      dispatch({ type: "sweeping", sweeping: false });
    }
  }

  function openInBrowser(): void {
    const url =
      rowRef.current?.htmlUrl ??
      rowsRef.current[(stateRef.current.selected[stateRef.current.activeFeed] ?? 0)]?.htmlUrl;
    if (!url) return;
    try {
      Bun.spawn(["xdg-open", url], { stdout: "ignore", stderr: "ignore" });
    } catch {
      // best-effort only
    }
  }

  async function openDiff(): Promise<void> {
    if (props.client === null || rowRef.current === null || diffOpeningRef.current) return;
    const binary = findHunk();
    if (binary === null) {
      setDiffError("hunk is not installed");
      return;
    }

    const target = rowRef.current;
    diffOpeningRef.current = true;
    setDiffError(null);
    try {
      const patch = await props.client.text(`/repos/${target.repo}/pulls/${target.number}`);
      await launchHunkPatch(patch, renderer, binary);
    } catch (error) {
      setDiffError(error instanceof Error ? error.message : String(error));
    } finally {
      diffOpeningRef.current = false;
    }
  }

  function reviewComment(body: string): void {
    const trimmed = body.trim();
    if (!trimmed) {
      setCommentError("comment cannot be empty");
      return;
    }
    setCommentError(null);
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
    const current = rowRef.current;
    if (current?.repo === target.repo && current.number === target.number) {
      await loadDetail(target, true);
    }
  }

  function beginDividerDrag(event: MouseEvent): void {
    if (event.button !== 0) return;
    dividerDraggingRef.current = true;
    setDividerDragging(true);
    event.preventDefault();
  }

  function updateDividerDrag(event: MouseEvent): void {
    if (!dividerDraggingRef.current || event.button !== 0) return;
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

    if (key.name >= "1" && key.name <= "5" && key.name.length === 1 && !key.ctrl) {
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
        dispatch({ type: "move", delta: 1, len });
        return;
      case "k":
      case "up":
        dispatch({ type: "move", delta: -1, len });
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
      case "q":
        renderer.destroy();
        return;
      case "return":
      case "o":
        openInBrowser();
        return;
      case "r":
        void runSweep(false);
        return;
      case "n":
        void toggleNotifications(props.store).then(() => dispatch({ type: "toggle_notifs" }));
        return;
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
      <Header width={totalWidth} lastPollAt={state.lastPollAt} />
      <box style={{ flexDirection: "row", flexGrow: 1 }}>
        <box style={{ flexDirection: "column", flexShrink: 0, width: listWidth }}>
          <FeedTabs
            store={props.store}
            active={state.activeFeed}
            listsVersion={state.listsVersion}
            onSelect={selectFeed}
          />
          <scrollbox style={{ flexGrow: 1, flexDirection: "column" }}>
            <PRList
              rows={rows}
              selectedIndex={selectedIndex}
              width={listWidth}
              feed={state.activeFeed}
              onSelectIndex={(index) => dispatch({ type: "move", delta: index - selectedIndex, len: rows.length })}
            />
          </scrollbox>
        </box>
        <box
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
        </box>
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
              width={detailWidth}
              scrollRef={detailScrollRef}
            />
          ) : (
            <box style={{ paddingLeft: 2 }}>
              <text fg={C.dimmer} content="no pull request selected" />
            </box>
          )}
        </box>
      </box>
      {composer !== null && commentTarget !== null && (
        <CommentComposer
          target={commentTarget.label}
          state={composer}
          width={totalWidth}
          error={commentError}
          onReview={reviewComment}
        />
      )}
      <StatusBar
        rateRemaining={rateRemaining}
        notifsOn={state.notifsOn}
        sweeping={state.sweeping}
        error={diffError ?? commentError ?? state.error}
      />
    </box>
  );
}
