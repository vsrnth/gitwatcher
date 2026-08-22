import { afterEach, expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { FeedTabs } from "../src/ui/FeedTabs";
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
  expect(frame).toContain("2");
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

test("PRList renders row format with unread marker and selection highlight", async () => {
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

  const frame = await render(<PRList rows={rows} selectedIndex={0} />, 4);
  expect(frame).toContain("* o/r#1");
  expect(frame).not.toContain("* o/r#2");
  expect(frame).toContain("o/r#2");
  expect(frame).toContain("First change");

  const setup = await testRender(<PRList rows={rows} selectedIndex={0} />, { width: 80, height: 4 });
  cleanups.push(() => setup.renderer.destroy());
  await setup.renderOnce();
  const lines = setup.captureSpans().lines;
  const bgOf = (lineIndex: number) => lines[lineIndex]?.spans[0]?.bg?.buffer;
  expect(Array.from(bgOf(0) ?? [])).toEqual([51, 68, 85, 255]);
  expect(Array.from(bgOf(1) ?? [])).not.toEqual([51, 68, 85, 255]);
});
test("StatusBar shows keybinding hints, notify state, api budget, updated freshness, error", async () => {
  const now = Date.now();
  const frame = await render(
    <StatusBar lastPollAt={now} rateRemaining={12} notifsOn={true} sweeping={false} error={null} />,
    1,
  );
  expect(frame).toContain("r refresh");
  expect(frame).toContain("enter open");
  expect(frame).toContain("o web");
  expect(frame).toContain("n notify:on");
  expect(frame).toContain("updated");
  expect(frame).toContain("api 12");

  const errFrame = await render(
    <StatusBar lastPollAt={now} rateRemaining={null} notifsOn={false} sweeping={false} error="boom" />,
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
