import { TextAttributes } from "@opentui/core";
import type { ScrollBoxRenderable } from "@opentui/core";
import type { RefObject } from "react";
import type { TimelineEntry, TimelineEntryKind } from "../types";
import { parsePRStack, type PRStack } from "../github/stack";
import type { ReviewThread } from "../github/reviewThreads";
import { renderLinkedMarkdownNode } from "./markdownLinks";
import { githubHtmlToMarkdown } from "./githubHtml";
import { ReviewThreads } from "./ReviewThreads";
import { MARKDOWN_SYNTAX_STYLE } from "./syntaxTheme";
import { fitCell } from "./primitives";
import { C, displayWidth, truncate } from "./theme";
import { timeLabel } from "./relative";
import { useNow } from "./useNow";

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

function entryHeader(entry: TimelineEntry, review: ReviewPresentation | null, now: number): string {
  const who = entry.author || (entry.kind === "body" ? "OP" : "unknown");
  const kind = review === null ? entry.kind : `review (${review.state})`;
  const timestamp = entry.submittedAt ? timeLabel(entry.submittedAt, now) : "unknown time";
  return `${who} · ${kind} · ${timestamp}`;
}

function isDuplicateInlineReviewSummary(entry: TimelineEntry): boolean {
  const review = reviewPresentation(entry);
  return review?.state === "COMMENTED" && review.body.trim().length === 0;
}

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
  const now = useNow();
  const stack = parsePRStack(props.stack);
  // OpenTUI's scrollbox reserves one column beside its viewport for the
  // vertical scrollbar, whether or not the bar is currently visible.
  const contentWidth = Math.max(1, props.width - 1);
  const reviewThreads = props.reviewThreads ?? [];
  const bodyEntries = props.entries.filter((entry) => entry.kind === "body");
  // Apply this at render time as well as ingestion so conversations cached by
  // older versions stop showing duplicate status-only COMMENTED reviews.
  const activityEntries = props.entries.filter(
    (entry) => entry.kind !== "body" && !isDuplicateInlineReviewSummary(entry),
  );
  const renderEntry = (entry: TimelineEntry) => {
    const review = reviewPresentation(entry);
    const body = review?.body ?? entry.text;
    const mid = ` ${entryHeader(entry, review, now)} `;
    const midWidth = Math.max(0, contentWidth - 7);
    const shown = fitCell(truncate(mid, midWidth), midWidth);
    return (
      <box key={entry.id} style={{ flexDirection: "column", flexShrink: 0 }}>
        <box style={{ height: 1, flexShrink: 0, flexDirection: "row", backgroundColor: C.bg }}>
          <text selectable={false} bg={C.bg} fg={KIND_FG[entry.kind]} content={KIND_MARKER[entry.kind]} />
          <text selectable={false} bg={C.bg} fg={DETAIL_SEPARATOR} content="├──" />
          <text selectable={false} bg={C.bg} fg={DETAIL_META} content={shown} />
          <text selectable={false} bg={C.bg} fg={DETAIL_SEPARATOR} content="──┤" />
        </box>
        {body.trim().length > 0 && (
          <box style={{ flexDirection: "column", flexShrink: 0, paddingLeft: 2, paddingRight: 1 }}>
            <markdown content={githubHtmlToMarkdown(body)} syntaxStyle={MARKDOWN_SYNTAX_STYLE} renderNode={renderLinkedMarkdownNode} />
          </box>
        )}
      </box>
    );
  };
  return (
    <scrollbox ref={props.scrollRef} style={{ flexGrow: 1, backgroundColor: C.bg }}>
      <box style={{ height: 1, flexShrink: 0, paddingLeft: 1, backgroundColor: C.bg }}>
        <text selectable={false} bg={C.bg} attributes={TextAttributes.BOLD} content={truncate(props.title, Math.max(0, contentWidth - 2))} />
      </box>
      <box style={{ height: 1, flexShrink: 0, flexDirection: "row", paddingLeft: 1, backgroundColor: C.bg }}>
        <text selectable={false} bg={C.bg} fg={C.blue} attributes={TextAttributes.BOLD | TextAttributes.UNDERLINE}>
          <span link={{ url: props.htmlUrl }}>{`#${props.number}`}</span>
        </text>
        <text selectable={false} bg={C.bg} content=" " />
        <text selectable={false} bg={C.bg} fg={C.blue} attributes={TextAttributes.UNDERLINE}>
          <span link={{ url: props.htmlUrl }}>{truncate(props.repo, Math.max(1, contentWidth - displayWidth(`#${props.number}`) - 3))}</span>
        </text>
      </box>
      {stack !== null && (
        <box style={{ height: 1, flexShrink: 0, paddingLeft: 1, backgroundColor: C.bg }}>
          <text
            selectable={false}
            bg={C.bg}
            fg={C.accent}
            content={truncate(
              `⛓ stack #${stack.number} · layer ${stack.position}/${stack.size} · base ${stack.base.ref}`,
              Math.max(0, contentWidth - 2),
            )}
          />
        </box>
      )}
      {props.error !== null && (
        <box style={{ height: 1, flexShrink: 0, paddingLeft: 1, backgroundColor: C.bg }}>
          <text selectable={false} bg={C.bg} fg={C.red} content={truncate(props.error, Math.max(0, contentWidth - 2))} />
        </box>
      )}
      {props.loading && (
        <box style={{ height: 1, flexShrink: 0, paddingLeft: 1, backgroundColor: C.bg }}>
          <text selectable={false} bg={C.bg} fg={C.dimmer} content="loading conversation…" />
        </box>
      )}
      <box style={{ height: 1, flexShrink: 0, paddingLeft: 1, backgroundColor: C.bg }}>
        <text selectable={false} bg={C.bg} fg={C.accent} attributes={TextAttributes.BOLD} content="DESCRIPTION" />
      </box>
      {bodyEntries.length > 0 && bodyEntries.some((entry) => entry.text.trim().length > 0)
        ? bodyEntries.map(renderEntry)
        : <box style={{ height: 1, flexShrink: 0, paddingLeft: 2, backgroundColor: C.bg }}><text selectable={false} bg={C.bg} fg={C.dimmer} content="No description" /></box>}
      <ReviewThreads
        key={`${props.repo}#${props.number}`}
        threads={reviewThreads}
        width={contentWidth}
        selectedRootId={props.selectedThreadRootId}
        onSelectThread={(thread) => props.onSelectThread?.(thread.rootId)}
      />
      <box style={{ height: 1, flexShrink: 0, paddingLeft: 1, backgroundColor: C.bg }}>
        <text selectable={false} bg={C.bg} fg={C.accent} attributes={TextAttributes.BOLD} content="ACTIVITY" />
      </box>
      {activityEntries.length > 0
        ? activityEntries.map(renderEntry)
        : <box style={{ height: 1, flexShrink: 0, paddingLeft: 2, backgroundColor: C.bg }}><text selectable={false} bg={C.bg} fg={C.dimmer} content="No activity yet" /></box>}
    </scrollbox>
  );
}
