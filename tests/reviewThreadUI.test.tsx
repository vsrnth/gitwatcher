import { afterEach, expect, test } from "bun:test";
import { CodeRenderable, type TextChunk } from "@opentui/core";
import { testRender } from "@opentui/react/test-utils";
import { normalizeReviewComment, groupReviewThreads, type PullReviewCommentDto } from "../src/github/reviewThreads";
import { ReviewThreads } from "../src/ui/ReviewThreads";
import { MARKDOWN_SYNTAX_STYLE } from "../src/ui/syntaxTheme";

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

function dto(id: number, extra: Partial<PullReviewCommentDto> = {}): PullReviewCommentDto {
  return {
    id,
    user: { login: id === 1 ? "alice" : "bob" },
    body: id === 1 ? "Please keep this branch-specific change." : "Good call, I updated it.",
    created_at: `2026-01-0${id}T00:00:00Z`,
    path: "src/widget.ts",
    diff_hunk: [
      "@@ -10,4 +10,5 @@ function widget()",
      " context",
      "-old value",
      "+new value",
      "+another value",
      " context after",
    ].join("\n"),
    line: 12,
    start_line: 11,
    side: "RIGHT",
    subject_type: "line",
    ...extra,
  };
}

test("renders a dedicated thread with highlighted target lines and a connected reply", async () => {
  const threads = groupReviewThreads([
    dto(1),
    dto(2, { in_reply_to_id: 1 }),
  ]);
  const setup = await testRender(<ReviewThreads threads={threads} width={100} />, { width: 100, height: 30 });
  cleanups.push(() => setup.renderer.destroy());

  const frame = await setup.waitForFrame((value) => value.includes("REVIEW THREADS"));
  expect(frame).toContain("REVIEW THREADS");
  expect(frame).toContain("src/widget.ts");
  expect(frame).toContain("Comment on lines +11 to +12");
  expect(frame).toContain("▶");
  expect(frame).toContain("alice");
  expect(frame).toContain("│ └─");
  expect(frame).toContain("bob");
  expect(frame).toContain("new value");
});

test("keeps separate threads separate and labels left-side comments", async () => {
  const threads = groupReviewThreads([
    dto(1, { path: "src/one.ts", line: 4, start_line: 4, original_line: 4, side: "LEFT" }),
    dto(3, { path: "src/two.ts", line: null, start_line: null, side: null, subject_type: "file", diff_hunk: null }),
  ]);
  const setup = await testRender(<ReviewThreads threads={threads} width={100} />, { width: 100, height: 30 });
  cleanups.push(() => setup.renderer.destroy());

  const frame = await setup.waitForFrame((value) => value.includes("src/two.ts"));
  expect(frame).toContain("Comment on line -4");
  expect(frame).toContain("src/one.ts");
  expect(frame).toContain("src/two.ts");
  expect(frame).toContain("Comment on file");
  expect(frame.indexOf("src/one.ts")).toBeLessThan(frame.indexOf("src/two.ts"));
});

test("marks the selected thread and reports mouse selection", async () => {
  const threads = groupReviewThreads([
    dto(1, { path: "src/one.ts" }),
    dto(3, { path: "src/two.ts" }),
  ]);
  const selection = { rootId: null as number | null };
  const setup = await testRender(
    <ReviewThreads
      threads={threads}
      width={100}
      selectedRootId={3}
      onSelectThread={(thread) => { selection.rootId = thread.rootId; }}
    />,
    { width: 100, height: 30 },
  );
  cleanups.push(() => setup.renderer.destroy());

  const frame = await setup.waitForFrame((value) => value.includes("src/two.ts"));
  expect(frame).toContain("▸ src/two.ts");
  expect(frame).toContain("◆ src/one.ts");

  // The first thread starts below the section header and its top padding.
  await setup.mockMouse.click(4, 2);
  expect(selection.rootId).toBe(1);
});

test("uses intrinsic height so following activity is not pushed below empty space", async () => {
  const threads = groupReviewThreads([dto(1)]);
  const setup = await testRender(
    <box style={{ flexDirection: "column" }}>
      <ReviewThreads threads={threads} width={100} />
      <text content="FOLLOWING ACTIVITY" />
    </box>,
    { width: 100, height: 40 },
  );
  cleanups.push(() => setup.renderer.destroy());

  const frame = await setup.waitForFrame((value) => value.includes("FOLLOWING ACTIVITY"));
  const lines = frame.split("\n");
  const lastDiffLine = lines.findIndex((line) => line.includes("context after"));
  const followingActivity = lines.findIndex((line) => line.includes("FOLLOWING ACTIVITY"));

  expect(lastDiffLine).toBeGreaterThanOrEqual(0);
  expect(followingActivity - lastDiffLine).toBeLessThan(8);
});

test("shows a safe fallback when a comment has no usable diff hunk", async () => {
  const threads = groupReviewThreads([dto(1, { diff_hunk: "not a diff" })]);
  const setup = await testRender(<ReviewThreads threads={threads} width={40} />, { width: 40, height: 20 });
  cleanups.push(() => setup.renderer.destroy());

  const frame = await setup.waitForFrame((value) => value.includes("context unavailable"));
  expect(frame).toContain("context unavailable");
  expect(frame.split("\n").some((line) => line.length > 40)).toBe(false);
});

test("collapses long conversations by default and expands them on click", async () => {
  const threads = groupReviewThreads([
    dto(1),
    dto(2, { in_reply_to_id: 1, body: "reply two" }),
    dto(3, { in_reply_to_id: 1, body: "reply three" }),
    dto(4, { in_reply_to_id: 1, body: "reply four" }),
  ]);
  const setup = await testRender(<ReviewThreads threads={threads} width={80} />, { width: 80, height: 30 });
  cleanups.push(() => setup.renderer.destroy());

  const collapsed = await setup.waitForFrame((value) => value.includes("4 comments · click to expand"));
  expect(collapsed).not.toContain("reply four");

  await setup.mockMouse.click(4, 2);
  const expanded = await setup.waitForFrame((value) => value.includes("▾ src/widget.ts"));
  expect(expanded).not.toContain("click to expand");
  expect(expanded).toContain("Jan 4, 2026");
});

test("wraps comment markdown instead of flattening it into the hunk", async () => {
  const comments = [normalizeReviewComment(dto(1, { body: "A long comment with **markdown** that should remain in the comment body." }))];
  const setup = await testRender(<ReviewThreads threads={groupReviewThreads(comments)} width={40} />, { width: 40, height: 30 });
  cleanups.push(() => setup.renderer.destroy());

  await setup.flush();
  const find = (node: { getChildren?: () => unknown[] }): unknown[] => [
    node,
    ...(node.getChildren?.() ?? []).flatMap((child) => find(child as { getChildren?: () => unknown[] })),
  ];
  const markdown = setup.renderer.root.getChildren().flatMap(find)
    .find((node) => node instanceof CodeRenderable) as CodeRenderable | undefined;
  expect(markdown?.content).toContain("markdown");
  expect(markdown?.wrapMode).toBe("word");
  expect(markdown?.syntaxStyle).toBe(MARKDOWN_SYNTAX_STYLE);
  expect(markdown?.onChunks).toBeFunction();
  const linked = await markdown!.onChunks!(
    [{ __isChunk: true, text: "See https://example.com/review." } as TextChunk],
    {
      content: markdown!.content,
      filetype: "markdown",
      syntaxStyle: MARKDOWN_SYNTAX_STYLE,
      highlights: [],
    },
  );
  expect(linked?.find((chunk) => chunk.link)?.link).toEqual({ url: "https://example.com/review" });
});
