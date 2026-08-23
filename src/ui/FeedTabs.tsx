import { useState } from "react";
import { useTerminalDimensions } from "@opentui/react";
import { FEEDS, type Feed } from "../types";
import type { Store } from "../db/store";
import type { FeedStatus } from "../state/store";
import { C, truncate } from "./theme";
import { SectionTitle } from "./primitives";

const LABELS: Record<Feed, string> = {
  review_requested: "Review",
  mentions: "Mentions",
  mine: "Mine",
  involves: "Involves",
  unresolved: "Unresolved",
};

const COMPACT_LABELS: Record<Feed, string> = {
  review_requested: "Review",
  mentions: "Mentions",
  mine: "Mine",
  involves: "Involve",
  unresolved: "Unresolve",
};

const MINI_LABELS: Record<Feed, string> = {
  review_requested: "R",
  mentions: "M",
  mine: "Mi",
  involves: "I",
  unresolved: "U",
};

export function FeedTabs(props: {
  store: Store;
  active: Feed;
  listsVersion: number;
  onSelect(f: Feed): void;
  disabled?: boolean;
  statuses?: Partial<Record<Feed, FeedStatus>>;
  /** Width of the pane containing the tabs, in terminal cells. */
  width?: number;
}) {
  const [hovered, setHovered] = useState<Feed | null>(null);
  const terminal = useTerminalDimensions();
  const width = Math.max(1, props.width ?? terminal.width);
  const tabWidth = Math.max(1, Math.floor((width - (FEEDS.length - 1)) / FEEDS.length));
  return (
    <box style={{ flexDirection: "column", flexShrink: 0 }}>
      <SectionTitle title="Pull requests" />
      <box style={{ flexDirection: "row", gap: 1, height: 1, flexShrink: 0, width }}>
        {FEEDS.map((feed) => {
          const active = feed === props.active;
          const highlighted = active || hovered === feed;
          const status = props.statuses?.[feed];
          const marker = status?.loading ? "↻" : status?.error ? "!" : "";
          const baseLabel = tabWidth >= 12 ? LABELS[feed] : tabWidth >= 9 ? COMPACT_LABELS[feed] : MINI_LABELS[feed];
          const content = truncate(`${baseLabel}${marker}·${props.store.unreadCount(feed)}`, tabWidth);
          const tabPadding = tabWidth >= 6 ? 1 : 0;
          return (
            <box
              key={feed}
              style={{
                backgroundColor: highlighted ? C.selBg : undefined,
                paddingLeft: tabPadding,
                paddingRight: tabPadding,
                width: tabWidth,
                minWidth: tabWidth,
                maxWidth: tabWidth,
                flexShrink: 0,
              }}
              onMouseDown={(event) => {
                if (props.disabled) {
                  event.preventDefault();
                  return;
                }
                props.onSelect(feed);
              }}
              onMouseOver={() => !props.disabled && setHovered(feed)}
              onMouseOut={() => setHovered(null)}
            >
              <text
                fg={active ? C.accent : highlighted ? C.fg : C.dim}
                attributes={active ? 1 : undefined}
                content={content}
              />
            </box>
          );
        })}
      </box>
    </box>
  );
}
