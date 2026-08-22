import { relTime } from "./relative";
import { useNow } from "./useNow";
import { C, truncate } from "./theme";

export function Header(props: { width: number; lastPollAt: number | null }) {
  const now = useNow();
  const updated =
    props.lastPollAt === null ? "not synced" : `updated ${relTime(new Date(props.lastPollAt).toISOString(), now)} ago`;
  const brand = truncate(" gitwatcher", Math.max(0, props.width - updated.length - 4));
  return (
    <box
      style={{
        height: 1,
        flexShrink: 0,
        flexDirection: "row",
        paddingLeft: 1,
        paddingRight: 2,
        backgroundColor: "#161b22",
      }}
    >
      <text fg={C.blue} attributes={1} content={brand} />
      <box style={{ flexGrow: 1 }} />
      <text fg={C.dim} content={updated} />
    </box>
  );
}
