import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { GitHubClient, NoAuthError } from "./github/client";
import { Store } from "./db/store";
import { dbPath } from "./paths";
import { loadConfig } from "./config";
import { App } from "./App";
import { SetupScreen } from "./ui/SetupScreen";

const store = Store.open(dbPath());
let config: ReturnType<typeof loadConfig> | undefined;
let configError: string | null = null;
try {
  config = loadConfig();
} catch (error) {
  configError = error instanceof Error ? error.message : String(error);
}

let client: GitHubClient | null = null;
try {
  client = new GitHubClient(await GitHubClient.resolveToken());
} catch (e) {
  if (!(e instanceof NoAuthError)) throw e;
}

const renderer = await createCliRenderer({ exitOnCtrlC: true });
createRoot(renderer).render(
  client && configError === null
    ? <App client={client} store={store} config={config} />
    : <SetupScreen configError={configError} />,
);
