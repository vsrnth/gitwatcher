import { TextAttributes, type TextareaRenderable } from "@opentui/core";
import { useRef } from "react";
import { C, truncate } from "./theme";

const SUBMIT_BINDINGS = [
  { name: "s", ctrl: true, action: "submit" as const },
  { name: "return", ctrl: true, action: "submit" as const },
  { name: "kpenter", ctrl: true, action: "submit" as const },
];

export type CommentComposerState =
  | { stage: "compose"; body: string }
  | { stage: "confirm"; body: string }
  | { stage: "posting"; body: string };

export function CommentComposer(props: {
  target: string;
  state: CommentComposerState;
  width: number;
  error: string | null;
  onReview: (body: string) => void;
}) {
  const editorRef = useRef<TextareaRenderable | null>(null);
  const innerWidth = Math.max(1, props.width - 4);

  if (props.state.stage === "confirm" || props.state.stage === "posting") {
    const posting = props.state.stage === "posting";
    const previewLines = props.state.body.split("\n");
    return (
      <box
        style={{
          height: 8,
          flexShrink: 0,
          flexDirection: "column",
          border: true,
          borderColor: C.accent,
          paddingLeft: 1,
          paddingRight: 1,
          backgroundColor: C.panel,
        }}
      >
        <text
          fg={C.accent}
          attributes={TextAttributes.BOLD}
          content={truncate(`${posting ? "POSTING" : "CONFIRM COMMENT"} · ${props.target}`, innerWidth)}
        />
        <scrollbox style={{ height: 4, flexShrink: 0 }}>
          {previewLines.map((line, index) => (
            <text key={index} fg={C.fg} content={truncate(line || " ", innerWidth)} />
          ))}
        </scrollbox>
        <text
          fg={C.dim}
          content={posting
            ? "Sending once; this request is not retried…"
            : `y post · e edit · esc cancel · ${previewLines.length} line${previewLines.length === 1 ? "" : "s"}`}
        />
        {props.error !== null && <text fg={C.red} content={truncate(props.error, innerWidth)} />}
      </box>
    );
  }

  return (
    <box
      style={{
        height: 8,
        flexShrink: 0,
        flexDirection: "column",
        border: true,
        borderColor: C.blue,
        paddingLeft: 1,
        paddingRight: 1,
        backgroundColor: C.panel,
      }}
    >
      <text
        fg={C.blue}
        attributes={TextAttributes.BOLD}
        content={truncate(`NEW COMMENT · ${props.target}`, innerWidth)}
      />
      <textarea
        key={props.state.body}
        ref={editorRef}
        focused
        initialValue={props.state.body}
        placeholder="Write a PR comment…"
        keyBindings={SUBMIT_BINDINGS}
        onSubmit={() => props.onReview(editorRef.current?.plainText ?? "")}
        onKeyDown={(event) => {
          if (event.ctrl && ["s", "return", "kpenter", "linefeed"].includes(event.name)) {
            event.preventDefault();
            event.stopPropagation();
            props.onReview(editorRef.current?.plainText ?? "");
          }
        }}
        style={{
          height: 4,
          flexShrink: 0,
          wrapMode: "word",
          backgroundColor: C.bg,
          focusedBackgroundColor: C.bg,
          textColor: C.fg,
          focusedTextColor: C.fg,
        }}
      />
      <text fg={C.dim} content="ctrl+s review · enter newline · esc cancel" />
      {props.error !== null && <text fg={C.red} content={truncate(props.error, innerWidth)} />}
    </box>
  );
}
