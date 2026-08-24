import type { ScrollBoxRenderable } from "@opentui/core";
import { HunkReviewStream, type HunkDiffFile, type HunkDiffSelection } from "hunkdiff/opentui";
import type { RefObject } from "react";
import { HintRow } from "./primitives";
import { C, truncate } from "./theme";

export function DiffViewer(props: {
  repo: string;
  number: number;
  title: string;
  files: HunkDiffFile[] | null;
  selection?: HunkDiffSelection;
  onSelectionChange: (selection: HunkDiffSelection) => void;
  horizontalOffset: number;
  width: number;
  scrollRef: RefObject<ScrollBoxRenderable | null>;
}) {
  // OpenTUI reserves one column in a scrollbox for its vertical scrollbar.
  const contentWidth = Math.max(1, props.width - 1);
  const layout = contentWidth >= 100 ? "split" : "stack";

  return (
    <box style={{ flexDirection: "column", flexGrow: 1, backgroundColor: C.bg }}>
      <box style={{ height: 1, flexShrink: 0, flexDirection: "row", paddingLeft: 1, paddingRight: 1 }}>
        <text fg={C.accent} attributes={1} content={`DIFF · ${props.repo}#${props.number}`} />
        <text fg={C.dim} content={` · ${truncate(props.title, Math.max(1, contentWidth - props.repo.length - String(props.number).length - 12))}`} />
      </box>
      <scrollbox ref={props.scrollRef} style={{ flexGrow: 1, backgroundColor: C.bg }} scrollY viewportCulling>
        {props.files === null ? (
          <box style={{ paddingLeft: 1 }}>
            <text fg={C.dimmer} content="loading diff…" />
          </box>
        ) : (
          <HunkReviewStream
            files={props.files}
            width={contentWidth}
            layout={layout}
            theme="github-dark-default"
            selection={props.selection}
            onSelectionChange={props.onSelectionChange}
            horizontalOffset={props.horizontalOffset}
          />
        )}
      </scrollbox>
      <box style={{ height: 1, flexShrink: 0, paddingLeft: 1, paddingRight: 1, backgroundColor: C.bg }}>
        <HintRow items={[
          { key: "j/k", label: "scroll" },
          { key: "pgup/dn", label: "page" },
          { key: "←/→", label: "pan" },
          { key: "esc", label: "back" },
        ]} />
      </box>
    </box>
  );
}
