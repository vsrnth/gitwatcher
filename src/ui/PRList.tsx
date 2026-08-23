import { TextAttributes } from "@opentui/core";
import { useState } from "react";
import type { Feed, PRLabel, PRRow } from "../types";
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

function labelBackground(color: string): string {
  const normalized = color.startsWith("#") ? color : `#${color}`;
  return /^#[0-9a-f]{6}$/i.test(normalized) ? normalized : C.panel;
}

function labelForeground(background: string): string {
  if (background === C.panel) return C.fg;
  const value = Number.parseInt(background.slice(1), 16);
  const red = (value >> 16) & 0xff;
  const green = (value >> 8) & 0xff;
  const blue = value & 0xff;
  return red * 299 + green * 587 + blue * 114 >= 150000 ? "#111018" : "#ffffff";
}

type LabelBadge = PRLabel & { width: number };

function labelBadges(labels: PRLabel[], width: number): LabelBadge[] {
  if (width <= 0) return [];
  const result: LabelBadge[] = [];
  let used = 0;
  for (const label of labels) {
    const separator = result.length ? 1 : 0;
    const fullWidth = label.name.length + 2 + separator;
    const remaining = width - used - separator;
    if (remaining < 3) break;
    const shownName = label.name.length + 2 <= remaining
      ? label.name
      : truncate(label.name, Math.max(1, remaining - 2));
    const badgeWidth = shownName.length + 2 + separator;
    result.push({ ...label, name: shownName, width: badgeWidth });
    used += badgeWidth;
    if (fullWidth > remaining) break;
  }
  return result;
}

function naturalLabelWidth(labels: PRLabel[]): number {
  return labels.reduce((total, label) => total + label.name.length + 2 + (total ? 1 : 0), 0);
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

  // Columns must be sized for the whole pane, not independently per repo.
  // Otherwise a larger PR number or a stack in one group shifts only that
  // group's rows and produces a visibly jagged queue.
  const numberWidth = Math.max(4, ...props.rows.map((row) => `#${row.number}`.length + 1));
  const metaWidth = Math.max(12, ...props.rows.map((row) => rightPart(row, now).length));
  const stackWidth = 7;
  const hasStack = props.rows.some((row) => row.stack !== null && row.stack !== undefined);
  const stackColumns = hasStack ? stackWidth + 1 : 0;
  const fixedWidth = 1 + 1 + numberWidth + 1 + stackColumns + metaWidth + 1;

  let rowIndex = -1;
  return (
    <box style={{ flexDirection: "column" }}>
      {groups.map((group) => {
        const seen = group.rows.filter((r) => !r.unread).length;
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
              const availableWidth = Math.max(1, props.width - fixedWidth - 2);
              const maxLabelWidth = Math.max(0, Math.min(30, availableWidth - 8));
              const labelWidth = Math.min(maxLabelWidth, naturalLabelWidth(row.labels));
              const badges = labelBadges(row.labels, labelWidth);
              const shownLabelWidth = badges.reduce((total, badge) => total + badge.width, 0);
              const labelColumns = badges.length > 0 ? shownLabelWidth + 1 : 0;
              const title = fitCell(row.title, Math.max(1, availableWidth - labelColumns));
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
                  {badges.length > 0 && <text> {badges.map((badge, badgeIndex) => {
                    const background = labelBackground(badge.color);
                    return (
                      <span
                        key={`${badge.name}-${badgeIndex}`}
                        fg={labelForeground(background)}
                        bg={background}
                      >{`${badgeIndex === 0 ? "" : " "}[${badge.name}]`}</span>
                    );
                  })}</text>}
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
