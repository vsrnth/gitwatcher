import { FEEDS, type Feed } from "../types";
import type { Store } from "../db/store";

const LABELS: Record<Feed, string> = {
  review_requested: "Review requested",
  mentions: "Mentions",
  mine: "Mine",
  involves: "Involves",
};

export function FeedTabs(props: {
  store: Store;
  active: Feed;
  listsVersion: number;
  onSelect(f: Feed): void;
}) {
  return (
    <box style={{ flexDirection: "row", gap: 2 }}>
      {FEEDS.map((feed) => {
        const active = feed === props.active;
        return (
          <box
            key={feed}
            style={{ backgroundColor: active ? "#334455" : undefined }}
          >
            <text
              fg={active ? "#ffffff" : "#888888"}
              attributes={active ? 1 : undefined}
              content={`[${LABELS[feed]} ${props.store.unreadCount(feed)}]`}
            />
          </box>
        );
      })}
    </box>
  );
}
