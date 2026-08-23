import { relTime } from "./relative";
import { useNow } from "./useNow";
import { C, displayWidth, truncate } from "./theme";

export function Header(props: { width: number; lastPollAt: number | null; staleFeeds?: string[] }) {
  const now = useNow();
  const updated =
    props.lastPollAt === null ? "not synced" : `updated ${relTime(new Date(props.lastPollAt).toISOString(), now)} ago`;
  const stale = props.staleFeeds?.length ? ` · stale ${props.staleFeeds.join(",")}` : "";
  const right = `${updated}${stale}`;
  const brand = truncate("GITWATCHER", Math.max(0, props.width - displayWidth(right) - 4));
  return (
    <box
      style={{
        height: 2,
        flexShrink: 0,
        flexDirection: "column",
        backgroundColor: C.bg,
      }}
    >
      <box style={{ height: 1, flexShrink: 0, flexDirection: "row", paddingLeft: 1, paddingRight: 2 }}>
        <text fg={C.accent} attributes={1} content={` ${brand}`} />
        <box style={{ flexGrow: 1 }} />
        <text fg={props.staleFeeds?.length ? C.repoGold : C.dim} content={truncate(right, Math.max(1, props.width - displayWidth(brand) - 3))} />
      </box>
      <text fg={C.separator} content={"─".repeat(Math.max(1, props.width))} />
    </box>
  );
}
