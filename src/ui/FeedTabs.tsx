import { FEEDS, type Feed } from "../types";
import type { Store } from "../db/store";
import { C } from "./theme";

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
    <box style={{ flexDirection: "row", gap: 1 }}>
      {FEEDS.map((feed) => {
        const active = feed === props.active;
        return (
          <box
            key={feed}
            style={{
              backgroundColor: active ? "#1f3a52" : undefined,
              paddingLeft: 1,
              paddingRight: 1,
            }}
          >
            <text
              fg={active ? "#ffffff" : C.dim}
              attributes={active ? 1 : undefined}
              content={`${LABELS[feed]}·${props.store.unreadCount(feed)}`}
            />
          </box>
        );
      })}
    </box>
  );
}
