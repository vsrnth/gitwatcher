import { TextAttributes } from "@opentui/core";
import type { ReviewComment, ReviewThread } from "../github/reviewThreads";
import { commentTarget, parseCommentDiff, parseDiffHunk } from "../github/reviewThreads";
import { renderLinkedMarkdownNode } from "./markdownLinks";
import { githubHtmlToMarkdown } from "./githubHtml";
import { MARKDOWN_SYNTAX_STYLE } from "./syntaxTheme";
import { C, displayWidth, truncate } from "./theme";
import { timeLabel } from "./relative";
import { useNow } from "./useNow";
import { useState } from "react";

const THREAD_BORDER = "#6f685d";
const CODE_CONTEXT = "#8c867b";
const TARGET_BG = "#33452f";
const TARGET_FG = "#f4f7df";
const ADDITION_FG = "#7dd3a3";
const DELETION_FG = "#f28b82";

function firstTarget(thread: ReviewThread) {
  for (const comment of thread.comments) {
    const target = commentTarget(comment);
    if (target) return target;
  }
  return null;
}

function targetLabel(thread: ReviewThread): string {
  const target = firstTarget(thread);
  if (!target) return "Comment on file";
  const sign = target.side === "LEFT" ? "-" : "+";
  if (target.startLine === target.endLine) return `Comment on line ${sign}${target.startLine}`;
  return `Comment on lines ${sign}${target.startLine} to ${sign}${target.endLine}`;
}

function lineText(
  oldLine: number | null,
  newLine: number | null,
  marker: string,
  text: string,
  width: number,
  lineNumberWidth: number,
): string {
  const oldColumn = oldLine === null ? " ".repeat(lineNumberWidth) : String(oldLine).padStart(lineNumberWidth, " ");
  const newColumn = newLine === null ? " ".repeat(lineNumberWidth) : String(newLine).padStart(lineNumberWidth, " ");
  const prefix = `${oldColumn} ${newColumn} ${marker} `;
  return `${prefix}${truncate(text, Math.max(1, width - displayWidth(prefix)))}`;
}

function DiffHunk(props: { comment: ReviewComment; width: number }) {
  const parsed = parseCommentDiff(props.comment);
  if (!parsed.valid) {
    return (
      <box style={{ flexDirection: "column", flexShrink: 0, paddingLeft: 1, backgroundColor: C.bg }}>
        <text selectable={false} bg={C.bg} fg={C.dimmer} content="context unavailable" />
      </box>
    );
  }

  const maxLine = parsed.rows.reduce(
    (max, row) => Math.max(max, row.oldLine ?? 0, row.newLine ?? 0),
    0,
  );
  const lineNumberWidth = Math.max(1, String(maxLine).length);
  const codeWidth = Math.max(1, props.width - 3);
  return (
    <box style={{ flexDirection: "column", flexShrink: 0, paddingLeft: 1, backgroundColor: C.bg }}>
      <text selectable={false} bg={C.bg} fg={C.dimmer} content={truncate(parsed.header ?? "", codeWidth)} />
      {parsed.rows.map((row, index) => {
        const fg = row.target
          ? TARGET_FG
          : row.kind === "addition"
            ? ADDITION_FG
            : row.kind === "deletion"
              ? DELETION_FG
              : row.kind === "context"
                ? CODE_CONTEXT
                : C.dimmer;
        const marker = row.target ? "▶" : row.marker || " ";
        return (
          <box key={`${index}-${row.oldLine ?? ""}-${row.newLine ?? ""}`} style={{ height: 1, flexShrink: 0, backgroundColor: C.bg }}>
            <text
              fg={fg}
              bg={row.target ? TARGET_BG : undefined}
              attributes={row.target ? TextAttributes.BOLD : undefined}
              content={lineText(row.oldLine, row.newLine, marker, row.text, codeWidth, lineNumberWidth)}
            />
          </box>
        );
      })}
    </box>
  );
}

function CommentBody(props: { comment: ReviewComment; width: number }) {
  return (
    <box style={{ flexDirection: "column", flexShrink: 0, paddingLeft: 4, paddingRight: 1 }}>
      <markdown
        content={githubHtmlToMarkdown(props.comment.body || "(empty comment)")}
        syntaxStyle={MARKDOWN_SYNTAX_STYLE}
        renderNode={renderLinkedMarkdownNode}
      />
    </box>
  );
}

function Thread(props: {
  thread: ReviewThread;
  width: number;
  index: number;
  selected: boolean;
  collapsed: boolean;
  onToggle?: () => void;
  now: number;
  onSelect?: (thread: ReviewThread) => void;
}) {
  const root = props.thread.comments.find((comment) => comment.id === props.thread.rootId)
    ?? props.thread.comments[0];
  const hunkComment = [
    root,
    ...props.thread.comments.filter((comment) => comment !== root),
  ].find((comment) => comment && parseCommentDiff(comment).valid)
    ?? (props.thread.diffHunk !== null && root
      ? { ...root, diffHunk: props.thread.diffHunk }
      : root ?? props.thread.comments[0]);
  const path = props.thread.path ?? "(file comment)";
  const threadWidth = Math.max(1, props.width - 2);
  const status = props.thread.isOutdated === true
    ? "Outdated"
    : props.thread.isResolved === true
      ? "Resolved"
      : "status unavailable";
  const longThread = props.thread.comments.length > 3;
  const affordance = longThread ? (props.collapsed ? "▸ " : "▾ ") : props.selected ? "▸ " : "◆ ";
  return (
    <box
      id={`thread:${props.thread.rootId}`}
      key={`${props.thread.rootId}-${props.index}`}
      style={{
        flexDirection: "column",
        flexShrink: 0,
        paddingTop: 1,
        paddingBottom: 1,
        backgroundColor: props.selected ? C.selBg : C.bg,
      }}
      onMouseDown={() => {
        props.onSelect?.(props.thread);
        if (longThread) props.onToggle?.();
      }}
    >
      <box style={{ height: 1, flexShrink: 0, flexDirection: "row", backgroundColor: props.selected ? C.selBg : C.bg }}>
        <text selectable={false} bg={props.selected ? C.selBg : C.bg} fg={props.selected ? C.accent : C.dimmer} content={affordance} />
        <text
          selectable={false}
          bg={props.selected ? C.selBg : C.bg}
          fg={C.blue}
          attributes={TextAttributes.BOLD}
          content={truncate(path, Math.max(1, threadWidth - 2 - displayWidth(status) - 3))}
        />
        <text selectable={false} bg={props.selected ? C.selBg : C.bg} fg={props.thread.orphaned ? C.red : C.dim} content={` [${props.thread.orphaned ? "root unavailable" : status}]`} />
      </box>
      <box style={{ height: 1, flexShrink: 0, paddingLeft: 2, backgroundColor: props.selected ? C.selBg : C.bg }}>
        <text selectable={false} bg={props.selected ? C.selBg : C.bg} fg={C.dim} content={truncate(targetLabel(props.thread), Math.max(1, threadWidth - 2))} />
      </box>
      {longThread && props.collapsed && (
        <box style={{ height: 1, flexShrink: 0, paddingLeft: 2, backgroundColor: props.selected ? C.selBg : C.bg }}>
          <text selectable={false} bg={props.selected ? C.selBg : C.bg} fg={C.dimmer} content={`${props.thread.comments.length} comments · click to expand`} />
        </box>
      )}
      {!props.collapsed && hunkComment && <DiffHunk comment={hunkComment} width={threadWidth} />}
      {!props.collapsed && !hunkComment && (
        <box style={{ flexDirection: "column", flexShrink: 0, paddingLeft: 1, backgroundColor: props.selected ? C.selBg : C.bg }}>
          <text selectable={false} bg={props.selected ? C.selBg : C.bg} fg={C.dimmer} content="context unavailable" />
        </box>
      )}
      {!props.collapsed && <box style={{ flexDirection: "column", flexShrink: 0, paddingLeft: 1, backgroundColor: props.selected ? C.selBg : C.bg }}>
        {props.thread.comments.map((comment, commentIndex) => {
          const isRoot = comment.id === props.thread.rootId || (commentIndex === 0 && !comment.inReplyToId);
          const branch = isRoot ? "◆" : "└─";
          const author = comment.author || "unknown";
          const meta = `${author} · ${comment.createdAt ? timeLabel(comment.createdAt, props.now) : "unknown time"}`;
          return (
              <box key={comment.id} style={{ flexDirection: "column", flexShrink: 0, paddingTop: commentIndex ? 1 : 0, backgroundColor: props.selected ? C.selBg : C.bg }}>
              <box style={{ height: 1, flexShrink: 0, flexDirection: "row", backgroundColor: props.selected ? C.selBg : C.bg }}>
                <text selectable={false} bg={props.selected ? C.selBg : C.bg} fg={isRoot ? C.green : THREAD_BORDER} content={`${isRoot ? "" : "│ "}${branch} `} />
                <text selectable={false} bg={props.selected ? C.selBg : C.bg} fg={C.count} attributes={TextAttributes.BOLD} content={truncate(meta, Math.max(1, threadWidth - 5))} />
              </box>
              <CommentBody comment={comment} width={Math.max(1, threadWidth - (isRoot ? 2 : 5))} />
            </box>
          );
        })}
      </box>}
    </box>
  );
}

/** Renders independent GitHub inline-review conversations, each with its own hunk. */
export function ReviewThreads(props: {
  threads: ReviewThread[];
  width?: number;
  selectedRootId?: number | null;
  onSelectThread?: (thread: ReviewThread) => void;
}) {
  const width = Math.max(1, props.width ?? 80);
  const now = useNow();
  // Long conversations are collapsed by default even when they arrive after
  // the component's first render. Track only explicit expansions so async
  // detail loading cannot accidentally render every reply at once.
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());
  return (
    <box style={{ flexDirection: "column", flexShrink: 0, backgroundColor: C.bg }}>
      <box style={{ height: 1, flexShrink: 0, paddingLeft: 1, backgroundColor: C.bg }}>
        <text selectable={false} bg={C.bg} fg={C.accent} attributes={TextAttributes.BOLD} content="REVIEW THREADS" />
      </box>
      {props.threads.length === 0 ? (
        <box style={{ height: 1, flexShrink: 0, paddingLeft: 1, backgroundColor: C.bg }}>
          <text selectable={false} bg={C.bg} fg={C.dimmer} content="No inline review threads" />
        </box>
      ) : (
        props.threads.map((thread, index) => (
          <Thread
            key={`${thread.rootId}-${index}`}
            thread={thread}
            width={width}
            index={index}
            selected={props.selectedRootId === thread.rootId}
            collapsed={thread.comments.length > 3 && !expanded.has(thread.rootId)}
            now={now}
            onToggle={() => setExpanded((current) => {
              const next = new Set(current);
              if (next.has(thread.rootId)) next.delete(thread.rootId);
              else next.add(thread.rootId);
              return next;
            })}
            onSelect={props.onSelectThread}
          />
        ))
      )}
    </box>
  );
}
