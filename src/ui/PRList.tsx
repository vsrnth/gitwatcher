import { TextAttributes } from "@opentui/core";
import { useState } from "react";
import type { CIStatus, Feed, PRLabel, PRRow } from "../types";
import { relTime } from "./relative";
import { useNow } from "./useNow";
import { fitCell } from "./primitives";
import { C, displayWidth, truncate } from "./theme";

function rightPart(r: PRRow, now: number): string {
  return `@${truncate(r.author, 12)} ${relTime(r.updatedAt, now)} (${r.comments})`;
}

function attentionText(row: PRRow): string {
  const attention = row.attention;
  if (!attention) return "";
  const parts: string[] = [];
  if (attention.failingCI) parts.push("CI failing");
  if (attention.unresolvedThreads > 0) {
    parts.push(`${attention.unresolvedThreads} thread${attention.unresolvedThreads === 1 ? "" : "s"}`);
  }
  return parts.join("+");
}

export function ciStatusText(status: CIStatus | undefined): string {
  if (status === "SUCCESS") return "CI ✓";
  if (status === "FAILURE" || status === "ERROR") return "CI ✕";
  if (status === "PENDING" || status === "EXPECTED") return "CI …";
  return status === null ? "CI –" : "CI ?";
}

function ciStatusColor(status: CIStatus | undefined): string {
  if (status === "SUCCESS") return C.green;
  if (status === "FAILURE" || status === "ERROR") return C.red;
  if (status === "PENDING" || status === "EXPECTED") return C.accent;
  return C.dimmer;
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
  const channel = (component: number) => {
    const normalized = component / 255;
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
  const contrast = (foreground: number) => {
    const lighter = Math.max(foreground, luminance);
    const darker = Math.min(foreground, luminance);
    return (lighter + 0.05) / (darker + 0.05);
  };
  // Pick the candidate with the strongest actual contrast. This keeps label
  // text readable for mid-tone custom GitHub labels where luminance cutoffs
  // are not sufficient.
  return contrast(0.006) >= contrast(1) ? "#111018" : "#ffffff";
}

type LabelBadge = PRLabel & { width: number };

function labelBadges(labels: PRLabel[], width: number): LabelBadge[] {
  if (width <= 0) return [];
  const result: LabelBadge[] = [];
  let used = 0;
  for (const label of labels) {
    const separator = result.length ? 1 : 0;
    const fullWidth = displayWidth(label.name) + 2 + separator;
    const remaining = width - used - separator;
    if (remaining < 3) break;
    const shownName = displayWidth(label.name) + 2 <= remaining
      ? label.name
      : truncate(label.name, Math.max(1, remaining - 2));
    const badgeWidth = displayWidth(shownName) + 2 + separator;
    result.push({ ...label, name: shownName, width: badgeWidth });
    used += badgeWidth;
    if (fullWidth > remaining) break;
  }
  return result;
}

function naturalLabelWidth(labels: PRLabel[]): number {
  return labels.reduce((total, label) => total + displayWidth(label.name) + 2 + (total ? 1 : 0), 0);
}

const EMPTY_HINTS: Record<Feed, string> = {
  review_requested: "nothing needs review",
  mentions: "no mentions",
  mine: "no pull requests authored by you",
  involves: "no pull requests involving you",
  unresolved: "no unresolved pull requests",
};

/** Keep repositories together while preserving first-seen repo and row order. */
export function groupQueueRows(rows: PRRow[]): PRRow[] {
  const groups = new Map<string, PRRow[]>();
  for (const row of rows) {
    const group = groups.get(row.repo);
    if (group) group.push(row);
    else groups.set(row.repo, [row]);
  }
  return [...groups.values()].flat();
}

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
    const last = groups.at(-1);
    if (last?.repo === row.repo) last.rows.push(row);
    else groups.push({ repo: row.repo, rows: [row] });
  }

  // Columns must be sized for the whole pane, not independently per repo.
  // Otherwise a larger PR number or a stack in one group shifts only that
  // group's rows and produces a visibly jagged queue.
  const numberWidth = Math.max(4, ...props.rows.map((row) => displayWidth(`#${row.number}`) + 1));
  const metaWidth = Math.max(12, ...props.rows.map((row) => displayWidth(rightPart(row, now))));
  const stackWidth = 7;
  const hasStack = props.rows.some((row) => row.stack !== null && row.stack !== undefined);
  const stackColumns = hasStack ? stackWidth + 1 : 0;
  const ciWidth = props.width >= 48 ? 4 : 0;
  const ciColumns = ciWidth > 0 ? ciWidth + 1 : 0;
  const baseFixedWidth = 1 + 1 + numberWidth + 1 + stackColumns + ciColumns + metaWidth + 1;
  const attentionRoom = Math.max(0, props.width - baseFixedWidth - 8 - 2);
  const attentionWidth = props.feed === "unresolved" && attentionRoom >= 4
    ? Math.min(20, attentionRoom, Math.max(0, ...props.rows.map((row) => displayWidth(attentionText(row)))))
    : 0;
  const attentionColumns = attentionWidth > 0 ? attentionWidth + 1 : 0;
  const fixedWidth = baseFixedWidth + attentionColumns;
  const availableWidth = Math.max(1, props.width - fixedWidth - 2);
  const labelWidth = Math.min(
    30,
    Math.max(0, availableWidth - 8),
    Math.max(0, ...props.rows.map((row) => naturalLabelWidth(row.labels))),
  );
  const labelColumns = labelWidth > 0 ? labelWidth + 1 : 0;
  const titleWidth = Math.max(1, availableWidth - labelColumns);

  let rowIndex = -1;
  return (
    <box style={{ flexDirection: "column" }}>
      {groups.map((group) => {
        const seen = group.rows.filter((r) => !r.unread).length;
        const countLabel = `read ${seen}/${group.rows.length}`;
        const groupLabel = truncate(` ▸ ${group.repo}`, Math.max(0, props.width - displayWidth(countLabel) - 2));
        const color = repoColor(group.repo);
        return (
          <box key={`repo:${group.repo}`} style={{ flexDirection: "column", flexShrink: 0 }}>
            <box style={{ height: 1, flexShrink: 0, flexDirection: "row", width: props.width, paddingLeft: 1 }}>
              <text selectable={false} fg={color} attributes={TextAttributes.BOLD} content={groupLabel} />
              <box style={{ flexGrow: 1 }} />
              <text selectable={false} fg={C.count} content={countLabel} />
            </box>
            {group.rows.map((row) => {
              const index = ++rowIndex;
              const selected = index === props.selectedIndex;
              const hovered = index === hoveredIndex;
              const marker = row.unread ? "●" : "·";
              const number = fitCell(`#${row.number}`, numberWidth, "right");
              const stackBadge = row.stack ? `⛓${row.stack.position}/${row.stack.size}` : "";
              const attention = attentionText(row);
              const badges = labelBadges(row.labels, labelWidth);
              const title = fitCell(row.title, titleWidth);
              const meta = fitCell(rightPart(row, now), metaWidth, "right");
              return (
                <box
                  id={`pr:${row.repo}#${row.number}`}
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
                  <text selectable={false} fg={row.unread ? C.accent : C.dimmer} content={marker} />
                  <text selectable={false} content=" " />
                  <text selectable={false} fg={selected ? C.accent : C.count} attributes={selected ? TextAttributes.BOLD : undefined} content={number} />
                  <text selectable={false} content=" " />
                  {hasStack && <text selectable={false} fg={row.stack ? C.accent : C.dim} content={fitCell(stackBadge, stackWidth)} />}
                  {hasStack && <text selectable={false} content=" " />}
                  {attentionWidth > 0 && <text selectable={false} fg={row.attention?.failingCI ? C.red : C.accent} content={fitCell(attention, attentionWidth)} />}
                  {attentionWidth > 0 && <text selectable={false} content=" " />}
                  <text selectable={false} fg={selected ? C.selFg : row.unread ? C.fg : C.dim} attributes={selected ? TextAttributes.BOLD : undefined} content={title} />
                  {labelWidth > 0 && <text selectable={false} content=" " />}
                  {labelWidth > 0 && <box style={{ width: labelWidth, height: 1, flexShrink: 0 }}><text selectable={false}>{badges.map((badge, badgeIndex) => {
                    const background = labelBackground(badge.color);
                    return (
                      <span
                        key={`${badge.name}-${badgeIndex}`}
                        fg={labelForeground(background)}
                        bg={background}
                      >{`${badgeIndex === 0 ? "" : " "}[${badge.name}]`}</span>
                    );
                  })}</text></box>}
                  {ciWidth > 0 && <text selectable={false} fg={ciStatusColor(row.ciStatus)} content={` ${fitCell(ciStatusText(row.ciStatus), ciWidth)}`} />}
                  <text selectable={false} fg={C.dim} content={` ${meta}`} />
                </box>
              );
            })}
          </box>
        );
      })}
    </box>
  );
}
