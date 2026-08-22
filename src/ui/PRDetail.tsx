import { SyntaxStyle } from "@opentui/core";
import type { ScrollBoxRenderable } from "@opentui/core";
import type { RefObject } from "react";
import type { TimelineEntry, TimelineEntryKind } from "../types";
import { C, truncate } from "./theme";

const DEFAULT_SYNTAX_STYLE = SyntaxStyle.fromStyles({ default: {} });

const KIND_FG: Record<TimelineEntryKind, string> = {
  body: C.blue,
  comment: C.green,
  review: C.purple,
};

function entryHeader(entry: TimelineEntry): string {
  const who = entry.author || "OP";
  return `${who} · ${entry.kind} · ${entry.submittedAt}`;
}

export function PRDetail(props: {
  repo: string;
  number: number;
  title: string;
  htmlUrl: string;
  entries: TimelineEntry[];
  loading: boolean;
  error: string | null;
  width: number;
  scrollRef?: RefObject<ScrollBoxRenderable | null>;
}) {
  return (
    <scrollbox ref={props.scrollRef} style={{ flexDirection: "column", flexGrow: 1 }}>
      <box style={{ height: 1, flexShrink: 0, flexDirection: "row", paddingLeft: 1 }}>
        <text fg={C.blue} attributes={1} content={`#${props.number}`} />
        <text content=" " />
        <text fg={C.dim} content={props.repo} />
      </box>
      <box style={{ height: 1, flexShrink: 0, paddingLeft: 1 }}>
        <text attributes={1} content={truncate(props.title, Math.max(0, props.width - 2))} />
      </box>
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
      {props.entries.map((entry) => {
        const mid = ` ${entryHeader(entry)} `;
        const midWidth = Math.max(0, props.width - 4);
        const shown = truncate(mid, midWidth).padEnd(midWidth);
        return (
          <box key={entry.id} style={{ flexDirection: "column", flexShrink: 0 }}>
            <box style={{ height: 1, flexShrink: 0, flexDirection: "row" }}>
              <text fg={C.dimmer} content="──" />
              <text fg={KIND_FG[entry.kind]} content={shown} />
              <text fg={C.dimmer} content="──" />
            </box>
            <markdown content={entry.text} syntaxStyle={DEFAULT_SYNTAX_STYLE} />
          </box>
        );
      })}
    </scrollbox>
  );
}
