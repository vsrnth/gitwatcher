import { useState } from "react";
import { FEEDS, type Feed } from "../types";
import type { Store } from "../db/store";
import { C } from "./theme";
import { SectionTitle } from "./primitives";

const LABELS: Record<Feed, string> = {
  review_requested: "Review",
  mentions: "Mentions",
  mine: "Mine",
  involves: "Involves",
  all: "All",
};

export function FeedTabs(props: {
  store: Store;
  active: Feed;
  listsVersion: number;
  onSelect(f: Feed): void;
}) {
  const [hovered, setHovered] = useState<Feed | null>(null);
  return (
    <box style={{ flexDirection: "column", flexShrink: 0 }}>
      <SectionTitle title="Pull requests" />
      <box style={{ flexDirection: "row", gap: 1, height: 1, flexShrink: 0 }}>
        {FEEDS.map((feed) => {
          const active = feed === props.active;
          const highlighted = active || hovered === feed;
          return (
            <box
              key={feed}
              style={{
                backgroundColor: highlighted ? C.selBg : undefined,
                paddingLeft: 1,
                paddingRight: 1,
              }}
              onMouseDown={() => props.onSelect(feed)}
              onMouseOver={() => setHovered(feed)}
              onMouseOut={() => setHovered(null)}
            >
              <text
                fg={active ? C.accent : highlighted ? C.fg : C.dim}
                attributes={active ? 1 : undefined}
                content={`${LABELS[feed]}·${props.store.unreadCount(feed)}`}
              />
            </box>
          );
        })}
      </box>
    </box>
  );
}
