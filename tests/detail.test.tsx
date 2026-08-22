import { afterEach, expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { PRDetail } from "../src/ui/PRDetail";
import type { TimelineEntry } from "../src/types";

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

const ENTRIES: TimelineEntry[] = [
  {
    id: "body",
    kind: "body",
    author: "alice",
    submittedAt: "2026-01-01T00:00:00Z",
    text: "Fixes the `code` path with **bold** claims",
  },
  {
    id: "comment:1",
    kind: "comment",
    author: "",
    submittedAt: "2026-01-02T00:00:00Z",
    text: "plain remark from an anonymous ghost",
  },
  {
    id: "review:1",
    kind: "review",
    author: "carol",
    submittedAt: "2026-01-03T00:00:00Z",
    text: "[APPROVED] looks great to me",
  },
];

function detailProps() {
  return {
    repo: "o/r",
    number: 42,
    title: "Fix the widget thing",
    htmlUrl: "https://github.com/o/r/pull/42",
    entries: ENTRIES,
    loading: false,
    error: null,
    width: 100,
  };
}

async function renderDetailNode(node: React.ReactNode) {
  const setup = await testRender(node, { width: 100, height: 30 });
  cleanups.push(() => setup.renderer.destroy());
  return setup;
}

test("PRDetail renders header line and separators with authors and kinds", async () => {
  const setup = await renderDetailNode(<PRDetail {...detailProps()} />);
  const frame = await setup.waitForFrame((f) => f.includes("carol · review"));

  expect(frame).toContain("#42");
  expect(frame).toContain("o/r");
  expect(frame).toContain("Fix the widget thing");
  expect(frame).toContain("── alice · body · 2026-01-01T00:00:00Z");
  expect(frame).toContain("── OP · comment · 2026-01-02T00:00:00Z");
  expect(frame).toContain("── carol · review · 2026-01-03T00:00:00Z");
});

// NOTE: the test renderer's char-frame capture cannot show <markdown> output,
// so body text visibility is not asserted here (see task report, Deferred).
test("PRDetail renders all three entry separators with kinds and authors", async () => {
  const setup = await renderDetailNode(<PRDetail {...detailProps()} />);
  const frame = await setup.waitForFrame((f) => f.includes("carol · review"));

  expect(frame).toContain("── alice · body");
  expect(frame).toContain("── OP · comment");
  expect(frame).toContain("── carol · review");
});

test("PRDetail shows loading line while loading", async () => {
  const setup = await renderDetailNode(
    <PRDetail {...detailProps()} loading={true} entries={[]} />,
  );
  const frame = await setup.waitForFrame((f) => f.includes("loading conversation"));
  expect(frame).toContain("loading conversation…");
  expect(frame).toContain("#42");
  expect(frame).toContain("Fix the widget thing");
});

test("PRDetail shows error strip on failure", async () => {
  const setup = await renderDetailNode(
    <PRDetail {...detailProps()} error="api exploded" />,
  );
  const frame = await setup.waitForFrame((f) => f.includes("api exploded"));
  expect(frame).toContain("api exploded");
});
