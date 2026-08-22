import { useEffect, useState } from "react";
import { relTime } from "./relative";

export function StatusBar(props: {
  lastPollAt: number | null;
  rateRemaining: number | null;
  notifsOn: boolean;
  sweeping: boolean;
  error: string | null;
}) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);

  const updated =
    props.lastPollAt === null ? "?" : relTime(new Date(props.lastPollAt).toISOString(), now);

  let line = `r refresh · enter open · o web · n notify:${props.notifsOn ? "on" : "off"} · updated ${updated} ago · api ${props.rateRemaining ?? "?"}`;
  if (props.sweeping) line += " · syncing…";
  if (props.error) line += ` · ${props.error}`;

  return (
    <box style={{ height: 1, flexShrink: 0 }}>
      <text fg={props.error ? "#ff6666" : "#aaaaaa"} content={line} />
    </box>
  );
}
