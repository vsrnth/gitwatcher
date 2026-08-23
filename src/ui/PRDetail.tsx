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

function entryHeader(entry: TimelineEntry): string {
  const who = entry.author || "OP";
  return `${who} · ${entry.kind} · ${entry.submittedAt}`;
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
  const reviewThreads = props.reviewThreads ?? [];
  const bodyEntries = props.entries.filter((entry) => entry.kind === "body");
  const activityEntries = props.entries.filter((entry) => entry.kind !== "body");
  const renderEntry = (entry: TimelineEntry) => {
    const mid = ` ${entryHeader(entry)} `;
    const midWidth = Math.max(0, props.width - 7);
    const shown = truncate(mid, midWidth).padEnd(midWidth);
    return (
      <box key={entry.id} style={{ flexDirection: "column", flexShrink: 0 }}>
        <box style={{ height: 1, flexShrink: 0, flexDirection: "row" }}>
          <text fg={KIND_FG[entry.kind]} content={KIND_MARKER[entry.kind]} />
          <text fg={DETAIL_SEPARATOR} content="├──" />
          <text fg={DETAIL_META} content={shown} />
          <text fg={DETAIL_SEPARATOR} content="──┤" />
        </box>
        <box style={{ flexDirection: "column", flexShrink: 0, paddingLeft: 2, paddingRight: 1 }}>
          <markdown content={entry.text} syntaxStyle={DEFAULT_SYNTAX_STYLE} renderNode={wrapMarkdownNode} />
        </box>
      </box>
    );
  };
  return (
    <scrollbox ref={props.scrollRef} style={{ flexDirection: "column", flexGrow: 1 }}>
      <box style={{ height: 1, flexShrink: 0, paddingLeft: 1 }}>
        <text attributes={1} content={truncate(props.title, Math.max(0, props.width - 2))} />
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
              Math.max(0, props.width - 2),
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
          width={props.width}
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
