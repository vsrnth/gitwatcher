import { TextAttributes } from "@opentui/core";
import React from "react";
import { C, displayWidth } from "./theme";

export function fitCell(text: string, width: number, align: "left" | "right" = "left"): string {
  if (width <= 0) return "";
  const fitted = displayWidth(text) > width ? truncateCell(text, width) : text;
  const padding = " ".repeat(Math.max(0, width - displayWidth(fitted)));
  return align === "right" ? `${padding}${fitted}` : `${fitted}${padding}`;
}

function truncateCell(text: string, width: number): string {
  if (width <= 0) return "";
  if (width === 1) return "…";
  // Importing truncate here would make this primitive depend on its own
  // padding helper. Keep the grapheme-safe implementation local.
  const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  let result = "";
  let used = 0;
  for (const { segment } of segments.segment(text)) {
    const segmentWidth = displayWidth(segment);
    if (used + segmentWidth > width - 1) break;
    result += segment;
    used += segmentWidth;
  }
  return `${result}…`;
}

export function TextLine(props: { children: React.ReactNode; width?: number; fg?: string; bg?: string }) {
  return (
    <box style={{ height: 1, width: props.width, flexShrink: 0 }}>
      <text fg={props.fg ?? C.fg} bg={props.bg}>{props.children}</text>
    </box>
  );
}

export function SectionTitle(props: { title: string; width?: number }) {
  return (
    <box style={{ height: 1, width: props.width, flexShrink: 0 }}>
      <text fg={C.accent} attributes={TextAttributes.BOLD} content={props.title.toUpperCase()} />
    </box>
  );
}

export type HintItem = { key: string; label: string; color?: string; when?: boolean };

export function HintRow(props: { items: HintItem[] }) {
  const visible = props.items.filter((item) => item.when !== false);
  return (
    <text>
      {visible.map((item, index) => (
        <React.Fragment key={`${item.key}-${item.label}`}>
          <span fg={item.color ?? C.accent}>{item.key}</span>
          <span fg={C.dim}>{` ${item.label}${index < visible.length - 1 ? "  " : ""}`}</span>
        </React.Fragment>
      ))}
    </text>
  );
}
