import type { PRRow } from "../types";
import { relTime } from "./relative";

function rowText(r: PRRow): string {
  return `${r.unread ? "*" : " "} ${r.repo}#${r.number}  ${r.title.slice(0, 40)}  @${r.author}  ${relTime(r.updatedAt, Date.now())} (${r.comments})`;
}

export function PRList(props: { rows: PRRow[]; selectedIndex: number }) {
  return (
    <scrollbox style={{ flexGrow: 1, flexDirection: "column" }}>
      {props.rows.map((row, i) => (
        <box
          key={`${row.repo}#${row.number}`}
          style={{ height: 1, flexShrink: 0, backgroundColor: i === props.selectedIndex ? "#334455" : undefined }}
        >
          <text fg={row.unread ? undefined : "#888888"} content={rowText(row)} />
        </box>
      ))}
    </scrollbox>
  );
}
