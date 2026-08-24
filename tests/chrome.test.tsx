import { afterEach, expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { FeedTabs } from "../src/ui/FeedTabs";
import { Header } from "../src/ui/Header";
import { PRList } from "../src/ui/PRList";
import { StatusBar } from "../src/ui/StatusBar";
import { SetupScreen } from "../src/ui/SetupScreen";
import type { Feed, PRRow } from "../src/types";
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

test("FeedTabs shows all five labels with unread counts, active highlighted", async () => {
  const store = tmpStore();
  cleanups.push(() => store.close());
  seedRows(store, "review_requested", [pr({ number: 1 }), pr({ number: 2 })]);

  const frame = await render(
    <FeedTabs store={store} active="review_requested" listsVersion={0} onSelect={() => {}} />,
    3,
  );
  for (const label of ["Review", "Mentions", "Mine", "Involves", "Unresolved"]) {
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

test("FeedTabs compacts labels to fit a narrow queue pane", async () => {
  const store = tmpStore();
  cleanups.push(() => store.close());

  const frame = await render(
    <FeedTabs store={store} active="review_requested" listsVersion={0} onSelect={() => {}} width={28} />,
    3,
  );

  expect(frame).toContain("R·0");
  expect(frame).toContain("M·0");
  expect(frame).toContain("Mi·0");
  expect(frame).toContain("I·0");
  expect(frame).toContain("U·0");
  expect(frame).not.toContain("All");
});

test("Header shows brand and updated freshness", async () => {
  const now = Date.now();
  const frame = await render(<Header width={80} lastPollAt={now} />, 1);
  expect(frame).toContain("GITWATCHER");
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

  const frame = await render(<PRList rows={rows} selectedIndex={0} width={80} feed="mine" />, 4);
  // repo group header with seen/total counts
  expect(frame).toContain("▸ o/r");
  expect(frame).toContain("1/2");
  const lines = frame.split("\n");
  const rowLine = (needle: string) => lines.find((l) => l.includes(needle)) ?? "";
  // unread row carries the dot; read row does not
  expect(rowLine("#1 First")).toContain("●");
  expect(rowLine("#2 Second")).not.toContain("●");

  let clickedIndex = -1;
  const setup = await testRender(
    <PRList
      rows={rows}
      selectedIndex={0}
      width={80}
      feed="mine"
      onSelectIndex={(index) => { clickedIndex = index; }}
    />,
    {
    width: 80,
    height: 4,
    },
  );
  cleanups.push(() => setup.renderer.destroy());
  await setup.renderOnce();
  const spansLines = setup.captureSpans().lines;
  const bgOf = (lineIndex: number) => spansLines[lineIndex]?.spans[0]?.bg?.buffer;
  // line 0 is the repo header; line 1 is the selected data row
  const selBg = bgOf(1);
  expect(Array.from(selBg ?? [])).toEqual([29, 36, 48, 255]);
  expect(Array.from(bgOf(2) ?? [])).not.toEqual([29, 36, 48, 255]);

  await setup.mockMouse.moveTo(10, 2);
  await setup.flush();
  await setup.mockMouse.click(10, 2);
  expect(clickedIndex).toBe(1);
});

test("PRList makes native stack membership visible on the row", async () => {
  const store = tmpStore();
  cleanups.push(() => store.close());
  seedRows(store, "mine", [
    pr({ number: 42, title: "Stacked change", stack: { number: 42, size: 3, position: 2, base: { ref: "main" } } }),
    pr({ number: 43, title: "Standalone change" }),
  ]);

  const frame = await render(<PRList rows={store.feedPRs("mine")} selectedIndex={0} width={80} feed="mine" />, 4);
  expect(frame).toContain("⛓2/3");
  const standaloneLine = frame.split("\n").find((line) => line.includes("#43")) ?? "";
  expect(standaloneLine).not.toContain("⛓");
});

test("PRList explains why pull requests are in the unresolved queue", async () => {
  const store = tmpStore();
  cleanups.push(() => store.close());
  seedRows(store, "unresolved", [
    pr({ number: 40, title: "Fix checks", attention: { unresolvedThreads: 0, failingCI: true } }),
    pr({ number: 41, title: "Answer review", attention: { unresolvedThreads: 2, failingCI: false } }),
    pr({ number: 42, title: "Fix both", attention: { unresolvedThreads: 1, failingCI: true } }),
  ]);

  const frame = await render(<PRList rows={store.feedPRs("unresolved")} selectedIndex={0} width={100} feed="unresolved" />, 5);
  expect(frame).toContain("CI failing");
  expect(frame).toContain("2 threads");
  expect(frame).toContain("CI failing+1 thread");
});

test("PRList shows aggregate CI state on pull request rows", async () => {
  const store = tmpStore();
  cleanups.push(() => store.close());
  seedRows(store, "mine", [
    pr({ number: 61, title: "Passing checks", ciStatus: "SUCCESS" }),
    pr({ number: 62, title: "Failing checks", ciStatus: "FAILURE" }),
    pr({ number: 63, title: "Checks running", ciStatus: "PENDING" }),
    pr({ number: 64, title: "No checks", ciStatus: null }),
  ]);

  const frame = await render(<PRList rows={store.feedPRs("mine")} selectedIndex={0} width={79} feed="mine" />, 6);
  expect(frame).toContain("CI ✓");
  expect(frame).toContain("CI ✕");
  expect(frame).toContain("CI …");
  expect(frame).toContain("CI –");
  const ciColumn = (number: number) => frame.split("\n").find((line) => line.includes(`#${number}`))?.indexOf("CI ") ?? -1;
  expect(new Set([61, 62, 63, 64].map(ciColumn)).size).toBe(1);
  // The test renderer pads captured lines to its 80-column viewport.
  expect(frame.split("\n").every((line) => [...line].length <= 80)).toBe(true);
});

test("PRList keeps unresolved reasons inside a narrow pane", async () => {
  const store = tmpStore();
  cleanups.push(() => store.close());
  seedRows(store, "unresolved", [
    pr({ number: 42, title: "Fix both", attention: { unresolvedThreads: 12, failingCI: true } }),
  ]);
  const setup = await testRender(
    <PRList rows={store.feedPRs("unresolved")} selectedIndex={0} width={40} feed="unresolved" />,
    { width: 40, height: 3 },
  );
  cleanups.push(() => setup.renderer.destroy());
  await setup.renderOnce();
  const frame = setup.captureCharFrame();
  expect(frame).toContain("Fix bo");
  expect(frame.split("\n").every((line) => [...line].length <= 40)).toBe(true);
});

test("PRList aligns number and stack columns across repository groups", async () => {
  const store = tmpStore();
  cleanups.push(() => store.close());
  seedRows(store, "mine", [
    pr({ repo: "one/repo", number: 12345, title: "Wide number" }),
    pr({ repo: "one/repo", number: 2379, title: "Regular number" }),
    pr({
      repo: "two/repo",
      number: 2323,
      title: "Stacked elsewhere",
      labels: [{ name: "release", color: "95b43b" }],
      stack: { number: 2323, size: 4, position: 2, base: { ref: "main" } },
    }),
    pr({ repo: "three/repo", number: 2179, title: "Standalone elsewhere" }),
  ]);

  const frame = await render(<PRList rows={store.feedPRs("mine")} selectedIndex={0} width={80} feed="mine" />, 8);
  const lines = frame.split("\n");
  const numberColumn = (number: number) => lines.find((line) => line.includes(`#${number}`))?.indexOf("#") ?? -1;
  const columns = [2379, 2323, 2179].map(numberColumn);

  expect(columns.every((column) => column >= 0)).toBe(true);
  expect(new Set(columns).size).toBe(1);
  const stackedTitleColumn = lines.find((line) => line.includes("Stacked elsewhere"))?.indexOf("Stacked elsewhere");
  const standaloneTitleColumn = lines.find((line) => line.includes("Standalone elsewhere"))?.indexOf("Standalone elsewhere");
  expect(standaloneTitleColumn).toBe(stackedTitleColumn);
});

test("PRList shows colored labels and truncates them to row width", async () => {
  const store = tmpStore();
  cleanups.push(() => store.close());
  seedRows(store, "mine", [pr({
    number: 44,
    title: "Labelled change",
    labels: [{ name: "bug", color: "b60205" }, { name: "very-long-label-name", color: "0e8a16" }],
  })]);

  const frame = await render(<PRList rows={store.feedPRs("mine")} selectedIndex={0} width={80} feed="mine" />, 3);
  expect(frame).toContain("[bug]");
  expect(frame).toContain("[very-long-label-name]");

  const narrow = await render(<PRList rows={store.feedPRs("mine")} selectedIndex={0} width={50} feed="mine" />, 3);
  expect(narrow).toContain("[bug]");
  expect(narrow).toContain("…");
});

test("PRList keeps the label column aligned for every row", async () => {
  const store = tmpStore();
  cleanups.push(() => store.close());
  seedRows(store, "mine", [
    pr({ number: 51, title: "First labelled change", labels: [{ name: "bug", color: "b60205" }] }),
    pr({ number: 52, title: "Second labelled change", labels: [{ name: "release", color: "95b43b" }] }),
  ]);

  const frame = await render(<PRList rows={store.feedPRs("mine")} selectedIndex={0} width={80} feed="mine" />, 4);
  const lines = frame.split("\n");
  const labelStart = (label: string) => lines.find((line) => line.includes(`[${label}]`))?.indexOf(`[${label}]`) ?? -1;

  expect(labelStart("bug")).toBeGreaterThanOrEqual(0);
  expect(labelStart("release")).toBe(labelStart("bug"));
});

test("PRList shows a concise empty hint for each feed", async () => {
  const hints: Record<Feed, string> = {
    review_requested: "nothing needs review",
    mentions: "no mentions",
    mine: "no pull requests authored by you",
    involves: "no pull requests involving you",
    unresolved: "no unresolved pull requests",
  };

  for (const feed of Object.keys(hints) as Feed[]) {
    const frame = await render(<PRList rows={[]} selectedIndex={0} width={80} feed={feed} />, 1);
    expect(frame).toContain(hints[feed]);
    expect(frame).not.toContain("no pull requests\n");
  }
});

test("StatusBar shows keybinding hints, notify state, api budget, error", async () => {
  const frame = await render(
    <StatusBar width={80} rateRemaining={12} notifsOn={true} sweeping={false} error={null} />,
    1,
  );
  expect(frame).toContain("r sync");
  expect(frame).toContain("d Hunk");
  expect(frame).toContain("enter open");
  expect(frame).toContain("n on");
  expect(frame).toContain("api12");

  const errFrame = await render(
    <StatusBar width={80} rateRemaining={null} notifsOn={false} sweeping={false} error="boom" />,
    1,
  );
  expect(errFrame).toContain("n off");
  expect(errFrame).toContain("api?");
  expect(errFrame).toContain("boom");
});

test("SetupScreen shows auth instructions and q quits", async () => {
  const setup = await testRender(<SetupScreen />, { width: 80, height: 10 });
  cleanups.push(() => setup.renderer.destroy());
  await setup.renderOnce();
  const frame = setup.captureCharFrame();
  expect(frame).toContain("gh auth login");
  expect(frame).toContain("GH_TOKEN");
  setup.mockInput.pressKey("q");
  expect(setup.renderer.isDestroyed).toBe(true);
});
