import { useKeyboard, useRenderer } from "@opentui/react";
import { CONFIG_EXAMPLE } from "../config";
import { configPath } from "../paths";
import { C, truncate } from "./theme";

export function SetupScreen(props: { configError?: string | null } = {}) {
  const renderer = useRenderer();

  useKeyboard((key) => {
    if (key.name === "q" && !key.ctrl) renderer.destroy();
  });

  return (
    <box style={{ flexGrow: 1, justifyContent: "center", alignItems: "center", flexDirection: "column" }}>
      <box style={{ flexDirection: "column", gap: 1 }}>
        <text fg={C.fg} attributes={1} content={props.configError ? "gitwatcher could not start" : "gitwatcher needs GitHub credentials"} />
        {props.configError && <text fg={C.red} content={truncate(`Config error: ${props.configError}`, 76)} />}
        <text content="" />
        <text content="Run `gh auth login`, or export GH_TOKEN=<a GitHub token>." />
        <text content="" />
        <text content={`Optional repo allowlist: ${configPath()}`} />
        <text content={`Example: ${CONFIG_EXAMPLE}`} />
        <text content="" />
        <text fg="#888888" content="Press q to quit." />
      </box>
    </box>
  );
}
