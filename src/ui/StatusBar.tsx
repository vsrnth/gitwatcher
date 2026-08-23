import { C } from "./theme";
import { HintRow, type HintItem } from "./primitives";

export function StatusBar(props: {
  rateRemaining: number | null;
  notifsOn: boolean;
  sweeping: boolean;
  error: string | null;
}) {
  const items: HintItem[] = [
    { key: "j/k", label: "move" },
    { key: "enter", label: "open" },
    { key: "r", label: "refresh" },
    { key: "d", label: "diff" },
    { key: "c", label: "comment" },
    { key: "n", label: `notify:${props.notifsOn ? "on" : "off"}` },
    { key: `api ${props.rateRemaining ?? "?"}`, label: "" },
    { key: "↻", label: "syncing…", when: props.sweeping, color: C.repoGold },
  ];

  return (
    <box style={{ height: 1, flexShrink: 0, flexDirection: "row", paddingLeft: 1, paddingRight: 1, backgroundColor: C.bg }}>
      {props.error ? <text fg={C.red} content={`${props.error} · `} /> : null}
      <HintRow items={items} />
    </box>
  );
}
