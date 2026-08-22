import { afterEach, expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { FeedTabs } from "../src/ui/FeedTabs";
import { Header } from "../src/ui/Header";
import { PRList } from "../src/ui/PRList";
import { StatusBar } from "../src/ui/StatusBar";
import { SetupScreen } from "../src/ui/SetupScreen";
import type { PRRow } from "../src/types";
import { pr, seedRows, tmpStore } from "./helpers";

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

async function render(node: React.ReactNode, height: number): Promise<string> {
  const setup = await testRender(node, { width: 80, height });
  cleanups.push(() => setup.renderer.destroy());
  await setup.renderOnce();
  return setup.captureCharFrame();
}

test("FeedTabs shows all four labels with unread counts, active highlighted", async () => {
  const store = tmpStore();
  cleanups.push(() => store.close());
  seedRows(store, "review_requested", [pr({ number: 1 }), pr({ number: 2 })]);

  const frame = await render(
    <FeedTabs store={store} active="review_requested" listsVersion={0} onSelect={() => {}} />,
    3,
  );
  for (const label of ["Review requested", "Mentions", "Mine", "Involves"]) {
    expect(frame).toContain(label);
  }
  expect(frame).toContain("·2");
});

test("FeedTabs active highlight differs between feeds", async () => {
  const store = tmpStore();
  cleanups.push(() => store.close());
  seedRows(store, "mentions", [pr({ number: 7 })]);

  const setupA = await testRender(
    <FeedTabs store={store} active="review_requested" listsVersion={0} onSelect={() => {}} />,
    { width: 80, height: 3 },
  );
  cleanups.push(() => setupA.renderer.destroy());
  await setupA.renderOnce();
  const spansA = JSON.stringify(setupA.captureSpans());

  const setupB = await testRender(
    <FeedTabs store={store} active="mentions" listsVersion={0} onSelect={() => {}} />,
    { width: 80, height: 3 },
  );
  cleanups.push(() => setupB.renderer.destroy());
  await setupB.renderOnce();
  const spansB = JSON.stringify(setupB.captureSpans());

  expect(spansA).not.toBe(spansB);
});

test("Header shows brand and updated freshness", async () => {
  const now = Date.now();
  const frame = await render(<Header width={80} lastPollAt={now} />, 1);
  expect(frame).toContain("gitwatcher");
  expect(frame).toContain("updated");
});

test("Header shows not synced before first poll", async () => {
  const frame = await render(<Header width={80} lastPollAt={null} />, 1);
  expect(frame).toContain("not synced");
});

test("PRList groups by repo with unread markers and selection highlight", async () => {
  const store = tmpStore();
  cleanups.push(() => store.close());
  seedRows(store, "mine", [
    pr({ number: 1, title: "First change" }),
    pr({ number: 2, title: "Second change" }),
  ]);
  store.markSeen("o/r", 2);
  const rows: PRRow[] = store.feedPRs("mine");
  expect(rows[0]!.unread).toBe(true);
  expect(rows[1]!.unread).toBe(false);

  const frame = await render(<PRList rows={rows} selectedIndex={0} width={80} />, 4);
  // repo group header with seen/total counts
  expect(frame).toContain("▸ o/r");
  expect(frame).toContain("1/2");
  const lines = frame.split("\n");
  const rowLine = (needle: string) => lines.find((l) => l.includes(needle)) ?? "";
  // unread row carries the dot; read row does not
  expect(rowLine("#1 First")).toContain("●");
  expect(rowLine("#2 Second")).not.toContain("●");

  const setup = await testRender(<PRList rows={rows} selectedIndex={0} width={80} />, {
    width: 80,
    height: 4,
  });
  cleanups.push(() => setup.renderer.destroy());
  await setup.renderOnce();
  const spansLines = setup.captureSpans().lines;
  const bgOf = (lineIndex: number) => spansLines[lineIndex]?.spans[0]?.bg?.buffer;
  // line 0 is the repo header; line 1 is the selected data row
  const selBg = bgOf(1);
  expect(Array.from(selBg ?? [])).toEqual([41, 49, 52, 255]);
  expect(Array.from(bgOf(2) ?? [])).not.toEqual([41, 49, 52, 255]);
});

test("StatusBar shows keybinding hints, notify state, api budget, error", async () => {
  const frame = await render(
    <StatusBar rateRemaining={12} notifsOn={true} sweeping={false} error={null} />,
    1,
  );
  expect(frame).toContain("r refresh");
  expect(frame).toContain("enter open");
  expect(frame).toContain("notify:on");
  expect(frame).toContain("api 12");

  const errFrame = await render(
    <StatusBar rateRemaining={null} notifsOn={false} sweeping={false} error="boom" />,
    1,
  );
  expect(errFrame).toContain("notify:off");
  expect(errFrame).toContain("api ?");
  expect(errFrame).toContain("boom");
});

test("SetupScreen shows auth instructions", async () => {
  const frame = await render(<SetupScreen />, 10);
  expect(frame).toContain("gh auth login");
  expect(frame).toContain("GH_TOKEN");
});
