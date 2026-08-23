import { CodeRenderable, RGBA, SyntaxStyle, TextAttributes } from "@opentui/core";
import type { MarkdownOptions } from "@opentui/core";
import type { ScrollBoxRenderable } from "@opentui/core";
import type { RefObject } from "react";
import type { TimelineEntry, TimelineEntryKind } from "../types";
import { parsePRStack, type PRStack } from "../github/stack";
import type { ReviewThread } from "../github/reviewThreads";
import { styleLinkedChunks } from "./markdownLinks";
import { ReviewThreads } from "./ReviewThreads";
import { C, truncate } from "./theme";

const DEFAULT_SYNTAX_STYLE = SyntaxStyle.fromStyles({ default: {} });

const KIND_FG: Record<TimelineEntryKind, string> = {
  body: C.blue,
  comment: C.green,
  review: C.purple,
};

const KIND_MARKER: Record<TimelineEntryKind, string> = {
  body: "●",
  comment: "◆",
  review: "✦",
};

const DETAIL_META = "#d7c5a1";
const DETAIL_SEPARATOR = "#6f685d";
const LINK_COLOR = RGBA.fromHex(C.blue);

type ReviewPresentation = { state: string; body: string };

function reviewPresentation(entry: TimelineEntry): ReviewPresentation | null {
  if (entry.kind !== "review") return null;
  const match = /^\[([A-Z_]+)\](?:\s+([\s\S]*))?$/.exec(entry.text);
  if (!match) return null;
  return {
    state: match[1]!.replaceAll("_", " "),
    body: match[2] ?? "",
  };
}

function entryHeader(entry: TimelineEntry, review: ReviewPresentation | null): string {
  const who = entry.author || (entry.kind === "body" ? "OP" : "unknown");
  const kind = review === null ? entry.kind : `review (${review.state})`;
  return `${who} · ${kind} · ${entry.submittedAt}`;
}

const wrapMarkdownNode: NonNullable<MarkdownOptions["renderNode"]> = (_token, context) => {
  const renderable = context.defaultRender();
  if (renderable instanceof CodeRenderable) {
    renderable.wrapMode = "word";
    const detectLinks = renderable.onChunks;
    renderable.onChunks = async (chunks, chunkContext) => {
      const linked = detectLinks ? await detectLinks(chunks, chunkContext) : chunks;
      return styleLinkedChunks(linked ?? chunks, LINK_COLOR);
    };
  }
  return renderable;
};

export function PRDetail(props: {
  repo: string;
  number: number;
  title: string;
  htmlUrl: string;
  stack?: PRStack | null;
  entries: TimelineEntry[];
  reviewThreads?: ReviewThread[];
  selectedThreadRootId?: number | null;
  onSelectThread?: (rootId: number) => void;
  loading: boolean;
  error: string | null;
  width: number;
  scrollRef?: RefObject<ScrollBoxRenderable | null>;
}) {
  const stack = parsePRStack(props.stack);
  // OpenTUI's scrollbox reserves one column beside its viewport for the
  // vertical scrollbar, whether or not the bar is currently visible.
  const contentWidth = Math.max(1, props.width - 1);
  const reviewThreads = props.reviewThreads ?? [];
  const bodyEntries = props.entries.filter((entry) => entry.kind === "body");
  const activityEntries = props.entries.filter((entry) => entry.kind !== "body");
  const renderEntry = (entry: TimelineEntry) => {
    const review = reviewPresentation(entry);
    const body = review?.body ?? entry.text;
    const mid = ` ${entryHeader(entry, review)} `;
    const midWidth = Math.max(0, contentWidth - 7);
    const shown = truncate(mid, midWidth).padEnd(midWidth);
    return (
      <box key={entry.id} style={{ flexDirection: "column", flexShrink: 0 }}>
        <box style={{ height: 1, flexShrink: 0, flexDirection: "row" }}>
          <text fg={KIND_FG[entry.kind]} content={KIND_MARKER[entry.kind]} />
          <text fg={DETAIL_SEPARATOR} content="├──" />
          <text fg={DETAIL_META} content={shown} />
          <text fg={DETAIL_SEPARATOR} content="──┤" />
        </box>
        {body.trim().length > 0 && (
          <box style={{ flexDirection: "column", flexShrink: 0, paddingLeft: 2, paddingRight: 1 }}>
            <markdown content={body} syntaxStyle={DEFAULT_SYNTAX_STYLE} renderNode={wrapMarkdownNode} />
          </box>
        )}
      </box>
    );
  };
  return (
    <scrollbox ref={props.scrollRef} style={{ flexGrow: 1 }}>
      <box style={{ height: 1, flexShrink: 0, paddingLeft: 1 }}>
        <text attributes={1} content={truncate(props.title, Math.max(0, contentWidth - 2))} />
      </box>
      <box style={{ height: 1, flexShrink: 0, flexDirection: "row", paddingLeft: 1 }}>
        <text fg={C.blue} attributes={TextAttributes.BOLD | TextAttributes.UNDERLINE}>
          <span link={{ url: props.htmlUrl }}>{`#${props.number}`}</span>
        </text>
        <text content=" " />
        <text fg={C.blue} attributes={TextAttributes.UNDERLINE}>
          <span link={{ url: props.htmlUrl }}>{props.repo}</span>
        </text>
      </box>
      {stack !== null && (
        <box style={{ height: 1, flexShrink: 0, paddingLeft: 1 }}>
          <text
            fg={C.accent}
            content={truncate(
              `⛓ stack #${stack.number} · layer ${stack.position}/${stack.size} · base ${stack.base.ref}`,
              Math.max(0, contentWidth - 2),
            )}
          />
        </box>
      )}
      {props.error !== null && (
        <box style={{ height: 1, flexShrink: 0, paddingLeft: 1 }}>
          <text fg={C.red} content={props.error} />
        </box>
      )}
      {props.loading && (
        <box style={{ height: 1, flexShrink: 0, paddingLeft: 1 }}>
          <text fg={C.dimmer} content="loading conversation…" />
        </box>
      )}
      {bodyEntries.map(renderEntry)}
      {reviewThreads.length > 0 && (
        <ReviewThreads
          threads={reviewThreads}
          width={contentWidth}
          selectedRootId={props.selectedThreadRootId}
          onSelectThread={(thread) => props.onSelectThread?.(thread.rootId)}
        />
      )}
      {reviewThreads.length > 0 && activityEntries.length > 0 && (
        <box style={{ height: 1, flexShrink: 0, paddingLeft: 1, paddingTop: 1 }}>
          <text fg={C.accent} attributes={TextAttributes.BOLD} content="ACTIVITY" />
        </box>
      )}
      {activityEntries.map(renderEntry)}
    </scrollbox>
  );
}
