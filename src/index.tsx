import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { GitHubClient, NoAuthError } from "./github/client";
import { Store } from "./db/store";
import { dbPath } from "./paths";
import { loadConfig } from "./config";
import { App } from "./App";
import { SetupScreen } from "./ui/SetupScreen";

const store = Store.open(dbPath());
const config = loadConfig();

let client: GitHubClient | null = null;
try {
  client = new GitHubClient(await GitHubClient.resolveToken());
} catch (e) {
  if (!(e instanceof NoAuthError)) throw e;
}

const renderer = await createCliRenderer({ exitOnCtrlC: true });
createRoot(renderer).render(client ? <App client={client} store={store} config={config} /> : <SetupScreen />);
