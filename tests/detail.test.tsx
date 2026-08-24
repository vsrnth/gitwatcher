import { afterEach, expect, test } from "bun:test";
import { CodeRenderable, ScrollBoxRenderable, TextRenderable } from "@opentui/core";
import { testRender } from "@opentui/react/test-utils";
import { PRDetail } from "../src/ui/PRDetail";
import { MARKDOWN_SYNTAX_STYLE } from "../src/ui/syntaxTheme";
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

function findCodeRenderable(node: { getChildren?: () => unknown[] }): CodeRenderable | null {
  for (const child of node.getChildren?.() ?? []) {
    if (child instanceof CodeRenderable) return child;
    const nested = findCodeRenderable(child as { getChildren?: () => unknown[] });
    if (nested) return nested;
  }
  return null;
}

test("PRDetail configures wrapped markdown within a narrow pane", async () => {
  const width = 30;
  const body =
    "This is a long conversation body that must wrap across several rows instead of overflowing past the reader pane.";
  const setup = await testRender(
    <PRDetail
      {...detailProps()}
      width={width}
      entries={[{ ...ENTRIES[0]!, text: body }]}
    />,
    { width, height: 20 },
  );
  cleanups.push(() => setup.renderer.destroy());

  await setup.flush();
  const code = findCodeRenderable(setup.renderer.root);
  expect(code).not.toBeNull();
  expect(code!.content).toBe(body);
  expect(code!.wrapMode).toBe("word");
  expect(code!.width).toBeLessThanOrEqual(width - 3);
  expect(code!.syntaxStyle).toBe(MARKDOWN_SYNTAX_STYLE);
});

test("PRDetail gives inline and fenced code a shared syntax palette", async () => {
  const setup = await testRender(
    <PRDetail
      {...detailProps()}
      entries={[{
        ...ENTRIES[0]!,
        text: "Use `const answer = 42`:\n\n```typescript\nconst answer: number = 42\n```",
      }]}
    />,
    { width: 100, height: 20 },
  );
  cleanups.push(() => setup.renderer.destroy());
  await setup.flush();

  const codeNodes: CodeRenderable[] = [];
  const visit = (node: { getChildren?: () => unknown[] }) => {
    if (node instanceof CodeRenderable) codeNodes.push(node);
    for (const child of node.getChildren?.() ?? []) visit(child as { getChildren?: () => unknown[] });
  };
  visit(setup.renderer.root);

  expect(codeNodes.some((node) => node.filetype === "typescript")).toBe(true);
  expect(codeNodes.every((node) => node.syntaxStyle === MARKDOWN_SYNTAX_STYLE)).toBe(true);
  expect(MARKDOWN_SYNTAX_STYLE.getStyle("keyword")?.bold).toBe(true);
  expect(MARKDOWN_SYNTAX_STYLE.getStyle("markup.raw")?.bg).toBeDefined();
});

test("PRDetail configures link decoration and links the subject header", async () => {
  const url = "https://github.com/o/r/pull/42";
  const setup = await testRender(
    <PRDetail
      {...detailProps()}
      htmlUrl={url}
      entries={[{ ...ENTRIES[0]!, text: "See [docs](https://example.com/docs) or https://example.com/raw." }]}
    />,
    { width: 100, height: 20 },
  );
  cleanups.push(() => setup.renderer.destroy());

  await setup.flush();
  expect(findCodeRenderable(setup.renderer.root)?.onChunks).toBeFunction();

  const scroll = setup.renderer.root.getChildren()[0]!;
  const metadata = scroll.getChildren()[1]!;
  const links = metadata
    .getChildren()
    .flatMap((child) => {
      const textNode = (child as unknown as { textNode?: { getChildren?: () => Array<{ link?: { url: string } }> } }).textNode;
      return textNode?.getChildren ? textNode.getChildren().flatMap((node) => (node.link ? [node.link.url] : [])) : [];
    });
  expect(links).toEqual([url, url]);
});

test("PRDetail renders header line and separators with authors and kinds", async () => {
  const setup = await renderDetailNode(<PRDetail {...detailProps()} />);
  const frame = await setup.waitForFrame((f) => f.includes("carol · review (APPROVED)"));

  expect(frame).toContain("#42");
  expect(frame).toContain("o/r");
  expect(frame).toContain("Fix the widget thing");
  expect(frame).toContain("── alice · body ·");
  expect(frame).toContain("── unknown · comment ·");
  expect(frame).toContain("── carol · review (APPROVED) ·");
});

test("PRDetail keeps the vertical scrollbar beside the viewport", async () => {
  const width = 100;
  const height = 30;
  const setup = await renderDetailNode(<PRDetail {...detailProps()} />);
  await setup.flush();
  const scroll = setup.renderer.root.getChildren()[0];

  expect(scroll).toBeInstanceOf(ScrollBoxRenderable);
  const vertical = (scroll as ScrollBoxRenderable).verticalScrollBar;
  expect({ x: vertical.x, y: vertical.y, width: vertical.width, height: vertical.height }).toEqual({
    x: width - 1,
    y: 0,
    width: 1,
    height,
  });
});

// NOTE: the test renderer's char-frame capture cannot show <markdown> output,
// so body text visibility is not asserted here (see task report, Deferred).
test("PRDetail renders all three entry separators with kinds and authors", async () => {
  const setup = await renderDetailNode(<PRDetail {...detailProps()} />);
  const frame = await setup.waitForFrame((f) => f.includes("carol · review (APPROVED)"));

  expect(frame).toContain("── alice · body");
  expect(frame).toContain("── unknown · comment");
  expect(frame).toContain("── carol · review (APPROVED)");
  expect(frame).not.toContain("[APPROVED]");
});

test("PRDetail keeps status-only reviews to one compact row", async () => {
  const setup = await renderDetailNode(
    <PRDetail
      {...detailProps()}
      entries={[{
        id: "review:2",
        kind: "review",
        author: "dana",
        submittedAt: "2026-01-04T00:00:00Z",
        text: "[CHANGES_REQUESTED]",
      }]}
    />,
  );
  const frame = await setup.waitForFrame((f) => f.includes("dana · review (CHANGES REQUESTED)"));
  const eventLines = frame.split("\n").filter((line) => line.includes("dana"));

  expect(eventLines).toHaveLength(1);
  expect(eventLines[0]).toContain("dana · review (CHANGES REQUESTED) ·");
  expect(frame).not.toContain("[CHANGES_REQUESTED]");
});

test("PRDetail hides status-only COMMENTED reviews from older cached conversations", async () => {
  const setup = await renderDetailNode(
    <PRDetail
      {...detailProps()}
      entries={[
        {
          id: "review:commented",
          kind: "review",
          author: "srinath",
          submittedAt: "2026-08-19T14:55:00Z",
          text: "[COMMENTED]",
        },
        {
          id: "review:approved",
          kind: "review",
          author: "james",
          submittedAt: "2026-08-20T14:55:00Z",
          text: "[APPROVED]",
        },
      ]}
    />,
  );
  const frame = await setup.waitForFrame((current) => current.includes("james · review (APPROVED)"));

  expect(frame).not.toContain("srinath · review (COMMENTED)");
  expect(frame).toContain("james · review (APPROVED)");
});

test("PRDetail review headers cannot retain a text-selection caret", async () => {
  const setup = await renderDetailNode(
    <PRDetail
      {...detailProps()}
      entries={[{
        id: "review:3",
        kind: "review",
        author: "sheminanto",
        submittedAt: "2026-08-04T05:53:23Z",
        text: "[COMMENTED] review-level summary",
      }]}
    />,
  );
  await setup.waitForFrame((frame) => frame.includes("sheminanto · review (COMMENTED)"));

  const textNodes: TextRenderable[] = [];
  const visit = (node: { getChildren?: () => unknown[] }) => {
    if (node instanceof TextRenderable) textNodes.push(node);
    for (const child of node.getChildren?.() ?? []) visit(child as { getChildren?: () => unknown[] });
  };
  visit(setup.renderer.root);
  const reviewHeader = textNodes.filter((node) =>
    ["✦", "├──", "──┤"].includes(node.plainText) || node.plainText.includes("sheminanto"),
  );

  expect(reviewHeader).toHaveLength(4);
  expect(reviewHeader.every((node) => node.selectable === false)).toBe(true);
  expect(reviewHeader.every((node) => node.bg.a === 1)).toBe(true);
});

test("PRDetail paints empty sections over stale terminal cells", async () => {
  const setup = await renderDetailNode(<PRDetail {...detailProps()} entries={[]} />);
  const frame = await setup.waitForFrame((current) => current.includes("No activity yet"));

  expect(frame).toContain("DESCRIPTION");
  expect(frame).toContain("No description");
  expect(frame).toContain("REVIEW THREADS");
  expect(frame).toContain("No inline review threads");
  expect(frame).toContain("ACTIVITY");
  expect(frame).toContain("No activity yet");
  expect(frame).not.toContain("DNoCdescription");
  expect(frame).not.toContain("ANoIactivity yet");

  const staticNodes: TextRenderable[] = [];
  const visit = (node: { getChildren?: () => unknown[] }) => {
    if (node instanceof TextRenderable && [
      "DESCRIPTION",
      "No description",
      "REVIEW THREADS",
      "No inline review threads",
      "ACTIVITY",
      "No activity yet",
    ].includes(node.plainText)) staticNodes.push(node);
    for (const child of node.getChildren?.() ?? []) visit(child as { getChildren?: () => unknown[] });
  };
  visit(setup.renderer.root);

  expect(staticNodes).toHaveLength(6);
  expect(staticNodes.every((node) => node.selectable === false && node.bg.a === 1)).toBe(true);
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

test("PRDetail shows native stack membership and ignores malformed metadata", async () => {
  const setup = await renderDetailNode(
    <PRDetail
      {...detailProps()}
      stack={{ number: 42, size: 3, position: 2, base: { ref: "main" } }}
      entries={[]}
    />,
  );
  const frame = await setup.waitForFrame((f) => f.includes("⛓ stack #42"));
  expect(frame).toContain("⛓ stack #42 · layer 2/3 · base main");

  const malformed = await renderDetailNode(
    <PRDetail {...detailProps()} stack={{ number: 42, size: 3, position: 4, base: { ref: "main" } }} entries={[]} />,
  );
  const malformedFrame = await malformed.waitForFrame((f) => f.includes("#42"));
  expect(malformedFrame).not.toContain("stack #42");

  const longBase = await testRender(
    <PRDetail
      {...detailProps()}
      width={30}
      stack={{ number: 42, size: 3, position: 2, base: { ref: "a-very-long-stacked-feature-branch" } }}
      entries={[]}
    />,
    { width: 30, height: 20 },
  );
  cleanups.push(() => longBase.renderer.destroy());
  const longBaseFrame = await longBase.waitForFrame((f) => f.includes("stack #42"));
  const stackLine = longBaseFrame.split("\n").find((line) => line.includes("stack #42"))!;
  expect([...stackLine.trimEnd()].length).toBeLessThanOrEqual(30);
  expect(stackLine).toContain("…");
});

test("PRDetail shows error strip on failure", async () => {
  const setup = await renderDetailNode(
    <PRDetail {...detailProps()} error="api exploded" />,
  );
  const frame = await setup.waitForFrame((f) => f.includes("api exploded"));
  expect(frame).toContain("api exploded");
});
