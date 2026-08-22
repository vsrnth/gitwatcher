import type { PRRow } from "../types";
import { relTime } from "./relative";
import { useNow } from "./useNow";
import { C, truncate } from "./theme";

function rightPart(r: PRRow, now: number): string {
  return `@${truncate(r.author, 12)} ${relTime(r.updatedAt, now)} (${r.comments})`;
}

export function PRList(props: { rows: PRRow[]; selectedIndex: number; width: number }) {
  const now = useNow();

  if (props.rows.length === 0) {
    return (
      <box style={{ paddingLeft: 2 }}>
        <text fg={C.dimmer} content="no pull requests" />
      </box>
    );
  }

  const groups: Array<{ repo: string; rows: PRRow[] }> = [];
  for (const row of props.rows) {
    const last = groups[groups.length - 1];
    if (last && last.repo === row.repo) last.rows.push(row);
    else groups.push({ repo: row.repo, rows: [row] });
  }

  let rowIndex = -1;
  return (
    <box style={{ flexDirection: "column" }}>
      {groups.map((group) => {
        const seen = group.rows.filter((r) => !r.unread).length;
        const label = truncate(` ▸ ${group.repo}`, Math.max(0, props.width - 5));
        const counts = `${seen}/${group.rows.length}`;
        return (
          <box key={group.repo} style={{ flexDirection: "column", flexShrink: 0 }}>
            <box
              style={{
                height: 1,
                flexShrink: 0,
                flexDirection: "row",
                width: props.width,
                paddingLeft: 1,
              }}
            >
              <text fg={C.green} attributes={1} content={label} />
              <box style={{ flexGrow: 1 }} />
              <text fg={C.dim} content={counts} />
            </box>
            {group.rows.map((row) => {
              rowIndex++;
              const selected = rowIndex === props.selectedIndex;
              const num = `#${row.number}`;
              const right = rightPart(row, now);
              const titleMax = props.width - 4 - num.length - right.length;
              const title = truncate(row.title, titleMax).padEnd(titleMax);
              const bodyFg = selected ? C.fg : row.unread ? C.dim : C.dimmer;
              return (
                <box
                  key={`${row.repo}#${row.number}`}
                  style={{
                    height: 1,
                    flexShrink: 0,
                    flexDirection: "row",
                    width: props.width,
                    paddingLeft: 1,
                    backgroundColor: selected ? C.selBg : undefined,
                  }}
                >
                  <text fg={selected ? C.blue : C.green} content={row.unread ? "●" : " "} />
                  <text content=" " />
                  <text fg={C.blue} attributes={selected ? 1 : undefined} content={num} />
                  <text content=" " />
                  <text fg={bodyFg} attributes={selected ? 1 : undefined} content={title} />
                  <text fg={C.dim} content={` ${right}`} />
                </box>
              );
            })}
          </box>
        );
      })}
    </box>
  );
}
