import { useKeyboard, useRenderer } from "@opentui/react";

export function SetupScreen() {
  const renderer = useRenderer();

  useKeyboard((key) => {
    if (key.name === "q" && !key.ctrl) renderer.destroy();
  });

  return (
    <box style={{ flexGrow: 1, justifyContent: "center", alignItems: "center", flexDirection: "column" }}>
      <box style={{ flexDirection: "column", gap: 1 }}>
        <text fg="#ffffff" attributes={1} content="gitwatcher needs GitHub credentials" />
        <text content="" />
        <text content="Run `gh auth login`, or export GH_TOKEN=<a GitHub token>." />
        <text content="" />
        <text fg="#888888" content="Press q to quit." />
      </box>
    </box>
  );
}
