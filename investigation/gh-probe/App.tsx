import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { run } from "process";

function App() {
  const status = signal("Ready");
  const delay = signal("Unknown");

  async function check() {
    if (status() === "Checking") return;
    delay.set("Unknown");
    status.set("Checking");
    try {
      const result = await run("/opt/homebrew/bin/gh", [
        "api", "--hostname", "github.com", "--include", "--silent",
        "notifications?all=true&per_page=1"
      ], { timeoutMs: 12000 });
      const interval = /^x-poll-interval:\s*(\d+)/im.exec(result.stdout);
      status.set(result.code === 0 && /^HTTP\/\S+ 200\b/.test(result.stdout)
        ? "Connected" : "Access check failed");
      if (interval && status() === "Connected") delay.set(interval[1] + " s");
    } catch (error) {
      status.set((error as {code?: string}).code ?? "Could not launch gh");
    }
  }

  return (
    <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 14 }}>
      <Text class="text-foreground" style={{ fontSize: 22 }}>GitHub notifications</Text>
      <Text class="text-foreground">{status()}</Text>
      <Text class="text-foreground">{"Polling interval · " + delay()}</Text>
      <View onPress={check} style={{ padding: 12, borderRadius: 8, backgroundColor: "#22644b" }}>
        <Text style={{ color: "#ffffff" }}>Check access</Text>
      </View>
    </View>
  );
}
mount(() => <Window id="main">{App}</Window>);
