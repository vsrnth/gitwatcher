import { SyntaxStyle } from "@opentui/core";
import type { ScrollBoxRenderable } from "@opentui/core";
import type { RefObject } from "react";
import type { TimelineEntry } from "../types";


const DEFAULT_SYNTAX_STYLE = SyntaxStyle.fromStyles({ default: {} });

export function PRDetail(props: {
  repo: string;
  number: number;
  title: string;
  htmlUrl: string;
  entries: TimelineEntry[];
  loading: boolean;
  error: string | null;
  scrollRef?: RefObject<ScrollBoxRenderable | null>;
}) {
  return (
    <scrollbox ref={props.scrollRef} style={{ flexDirection: "column", flexGrow: 1 }}>
      <box style={{ height: 1, flexShrink: 0 }}>
        <text attributes={1} content={`${props.repo}#${props.number} — ${props.title}`} />
      </box>
      {props.error !== null && (
        <box style={{ height: 1, flexShrink: 0 }}>
          <text fg="#ff5555" content={props.error} />
        </box>
      )}
      {props.loading && (
        <box style={{ height: 1, flexShrink: 0 }}>
          <text fg="#888888" content="loading conversation…" />
        </box>
      )}
      {props.entries.map((entry) => (
        <box key={entry.id} style={{ flexDirection: "column", flexShrink: 0 }}>
          <box style={{ height: 1, flexShrink: 0 }}>
            <text
              fg="#666666"
              content={`── ${entry.author || "OP"} · ${entry.kind} · ${entry.submittedAt}`}
            />
          </box>
          <markdown content={entry.text} syntaxStyle={DEFAULT_SYNTAX_STYLE} />
        </box>
      ))}
    </scrollbox>
  );
}
