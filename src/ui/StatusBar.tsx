import { C } from "./theme";

export function StatusBar(props: {
  rateRemaining: number | null;
  notifsOn: boolean;
  sweeping: boolean;
  error: string | null;
}) {
  let line = `j/k move · enter open · o web · r refresh · notify:${props.notifsOn ? "on" : "off"} · api ${props.rateRemaining ?? "?"}`;
  if (props.sweeping) line += " · syncing…";

  return (
    <box style={{ height: 1, flexShrink: 0 }}>
      <text fg={props.error ? C.red : C.dim} content={props.error ? `${props.error} · ${line}` : line} />
    </box>
  );
}
