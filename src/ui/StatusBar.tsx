import { C, truncate } from "./theme";
import { HintRow, type HintItem } from "./primitives";

export function StatusBar(props: {
  rateRemaining: number | null;
  notifsOn: boolean;
  sweeping: boolean;
  error: string | null;
  width?: number;
  rateResetAt?: number | null;
  feedback?: string | null;
  narrow?: boolean;
}) {
  const width = props.width ?? 120;
  const compact = width < 100;
  const minimal = width < 56;
  const pause = props.rateResetAt !== undefined && props.rateResetAt !== null
    ? `paused until ${new Date(props.rateResetAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
    : null;
  const items: HintItem[] = [
    { key: "j/k", label: "move" },
    { key: "m", label: compact ? "read" : "read/unread" },
    { key: "enter", label: "open" },
    { key: "r", label: compact ? "sync" : "refresh", when: !minimal },
    { key: "d", label: "diff", when: !minimal },
    { key: "c/t", label: "post", when: !compact },
    { key: "n", label: compact ? (props.notifsOn ? "on" : "off") : `notify:${props.notifsOn ? "on" : "off"}`, when: !minimal },
    { key: compact ? `api${props.rateRemaining ?? "?"}` : `api ${props.rateRemaining ?? "?"}`, label: pause ?? "", when: !minimal },
    { key: "↻", label: "syncing…", when: props.sweeping, color: C.repoGold },
    { key: "?", label: "help" },
    { key: "narrow", label: "enter detail", when: props.narrow === true },
  ];

  return (
    <box style={{ height: 1, flexShrink: 0, flexDirection: "row", paddingLeft: 1, paddingRight: 1, backgroundColor: C.bg }}>
      {props.error ? <text fg={C.red} content={`${truncate(props.error, Math.max(1, Math.floor(width / 2)))} · `} /> : null}
      {props.feedback ? <text fg={C.green} content={`${truncate(props.feedback, Math.max(1, Math.floor(width / 2)))} · `} /> : null}
      <HintRow items={items} />
    </box>
  );
}
