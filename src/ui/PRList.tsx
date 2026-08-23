import { TextAttributes } from "@opentui/core";
import { useState } from "react";
import type { Feed, PRRow } from "../types";
import { relTime } from "./relative";
import { useNow } from "./useNow";
import { fitCell } from "./primitives";
import { C, truncate } from "./theme";

function rightPart(r: PRRow, now: number): string {
  return `@${truncate(r.author, 12)} ${relTime(r.updatedAt, now)} (${r.comments})`;
}

function repoColor(repo: string): string {
  let hash = 0;
  for (const char of repo) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return [C.repoBlue, C.repoGreen, C.repoPink, C.repoGold][hash % 4]!;
}

const EMPTY_HINTS: Record<Feed, string> = {
  review_requested: "nothing needs review",
  mentions: "no mentions",
  mine: "no pull requests authored by you",
  involves: "no pull requests involving you",
  all: "no open pull requests in accessible repositories",
};

export function PRList(props: {
  rows: PRRow[];
  selectedIndex: number;
  width: number;
  feed: Feed;
  onSelectIndex?: (index: number) => void;
}) {
  const now = useNow();
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  if (props.rows.length === 0) {
    return (
      <box style={{ paddingLeft: 2 }}>
        <text fg={C.dimmer} content={EMPTY_HINTS[props.feed]} />
      </box>
    );
  }

  const groups: Array<{ repo: string; rows: PRRow[] }> = [];
  for (const row of props.rows) {
    const last = groups[groups.length - 1];
    if (last && last.repo === row.repo) last.rows.push(row);
    else groups.push({ repo: row.repo, rows: [row] });
  }

  let rowIndex = -1;
  return (
    <box style={{ flexDirection: "column" }}>
      {groups.map((group) => {
        const seen = group.rows.filter((r) => !r.unread).length;
        const numberWidth = Math.max(4, ...group.rows.map((r) => `#${r.number}`.length + 1));
        const metaWidth = Math.max(12, ...group.rows.map((r) => rightPart(r, now).length));
        const stackWidth = 7;
        const hasStack = group.rows.some((r) => r.stack !== null && r.stack !== undefined);
        const stackColumns = hasStack ? stackWidth + 1 : 0;
        const fixedWidth = 1 + 1 + numberWidth + 1 + stackColumns + metaWidth + 1;
        const titleWidth = Math.max(8, props.width - fixedWidth - 2);
        const groupLabel = truncate(` ▸ ${group.repo}`, Math.max(0, props.width - 8));
        const color = repoColor(group.repo);
        return (
          <box key={group.repo} style={{ flexDirection: "column", flexShrink: 0 }}>
            <box style={{ height: 1, flexShrink: 0, flexDirection: "row", width: props.width, paddingLeft: 1 }}>
              <text fg={color} attributes={TextAttributes.BOLD} content={groupLabel} />
              <box style={{ flexGrow: 1 }} />
              <text fg={C.count} content={`${seen}/${group.rows.length}`} />
            </box>
            {group.rows.map((row) => {
              const index = ++rowIndex;
              const selected = index === props.selectedIndex;
              const hovered = index === hoveredIndex;
              const marker = row.unread ? "●" : "·";
              const number = fitCell(`#${row.number}`, numberWidth, "right");
              const stackBadge = row.stack ? `⛓${row.stack.position}/${row.stack.size}` : "";
              const title = fitCell(row.title, titleWidth);
              const meta = fitCell(rightPart(row, now), metaWidth, "right");
              return (
                <box
                  key={`${row.repo}#${row.number}`}
                  style={{
                    height: 1,
                    flexShrink: 0,
                    flexDirection: "row",
                    width: props.width,
                    paddingLeft: 1,
                    paddingRight: 1,
                    backgroundColor: selected ? C.selBg : hovered ? C.panel : undefined,
                  }}
                  onMouseDown={() => props.onSelectIndex?.(index)}
                  onMouseOver={() => setHoveredIndex(index)}
                  onMouseOut={() => setHoveredIndex((current) => (current === index ? null : current))}
                >
                  <text fg={row.unread ? C.accent : C.dimmer} content={marker} />
                  <text content=" " />
                  <text fg={selected ? C.accent : C.count} attributes={selected ? TextAttributes.BOLD : undefined} content={number} />
                  <text content=" " />
                  {hasStack && <text fg={row.stack ? C.accent : C.dim} content={fitCell(stackBadge, stackWidth)} />}
                  {hasStack && <text content=" " />}
                  <text fg={selected ? C.selFg : row.unread ? C.fg : C.dim} attributes={selected ? TextAttributes.BOLD : undefined} content={title} />
                  <text fg={C.dim} content={` ${meta}`} />
                </box>
              );
            })}
          </box>
        );
      })}
    </box>
  );
}
