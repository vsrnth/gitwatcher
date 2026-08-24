import { afterEach, expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import type { GitHubClient } from "../src/github/client";
import type { Store } from "../src/db/store";
import { App } from "../src/App";
import { fakeGitHubClient, pr, seedRows, tmpStore } from "./helpers";

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

type RowOpts = Parameters<typeof pr>[0];

async function renderApp(
  client: GitHubClient | null,
  opts?: { rows?: RowOpts[]; width?: number; height?: number },
): Promise<{ setup: Awaited<ReturnType<typeof testRender>>; store: Store }> {
  const store = tmpStore();
  cleanups.push(() => store.close());
  const rows = (opts?.rows ?? [
    {
      number: 7,
      title: "Add widget support",
      author: "dana",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    },
  ]).map((over) => pr(over));
  seedRows(store, "review_requested", rows);
  const setup = await testRender(<App client={client} store={store} />, {
    width: opts?.width ?? 100,
    height: opts?.height ?? 30,
  });
  cleanups.push(() => setup.renderer.destroy());
  return { setup, store };
}

const press = async (setup: { mockInput: { pressKey(key: string): void } }, key: string): Promise<void> => {
  setup.mockInput.pressKey(key);
  await Bun.sleep(25);
};

// Detail loads resolve on real async time, which can outlive the render
// scheduler's idle detection; poll the char frame on a wall clock instead.
async function waitForKeyword(
  setup: { captureCharFrame(): string },
  needle: string,
  tries = 120,
): Promise<string> {
  let frame = setup.captureCharFrame();
  for (let i = 0; i < tries && !frame.includes(needle); i++) {
    await Bun.sleep(25);
    frame = setup.captureCharFrame();
  }
  return frame;
}

const TWO_ROWS: RowOpts[] = [
  { number: 7, title: "Alpha change", author: "dana", updatedAt: "2026-01-05T00:00:00Z" },
  { number: 8, title: "Beta change", author: "hana", updatedAt: "2026-01-04T00:00:00Z" },
];

function longTimelineClient(rows: ReturnType<typeof pr>[]): GitHubClient {
  return {
    graphql: async (query: string) => {
      if (query.includes("UnresolvedPullRequests")) return { search: { nodes: [] } };
      throw new Error("unexpected GraphQL query in longTimelineClient");
    },
    api: async (path: string) => {
      if (path.startsWith("/user/repos")) return [{ full_name: "o/r" }];
      if (path.startsWith("/search/issues")) {
        return {
          items: rows.map((r) => ({
            number: r.number,
            title: r.title,
            user: { login: r.author },
            comments: r.comments,
            html_url: r.htmlUrl,
            created_at: r.createdAt,
            updated_at: r.updatedAt,
            repository_url: `https://api.github.com/repos/${r.repo}`,
            pull_request: {},
          })),
        };
      }
      if (path.includes("/reviews")) return [];
      if (path.includes("/pulls/") && path.includes("/comments")) return [];
      const number = Number(path.match(/\/(?:issues|pulls)\/(\d+)/)?.[1] ?? 0);
      if (path.includes("/comments")) {
        return Array.from({ length: 20 }, (_, i) => ({
          id: `${number}-${i}`,
          user: { login: `commenter-${number}` },
          body: `comment ${number}-${i}`,
          created_at: `2026-02-${String(i + 1).padStart(2, "0")}T00:00:00Z`,
        }));
      }
      const row = rows.find((r) => r.number === number);
      return {
        user: { login: row?.author ?? "op" },
        body: `body ${number}`,
        created_at: row?.createdAt ?? "2026-01-01T00:00:00Z",
        updated_at: row?.updatedAt ?? "2026-01-02T00:00:00Z",
      };
    },
    rateLimit: { remaining: 5000, resetEpochSec: Math.floor(Date.now() / 1000) + 3600 },
  } as unknown as GitHubClient;
}

test("split view shows seeded list row alongside auto-loaded detail", async () => {
  const rows = [pr({ number: 7, title: "Add widget support", author: "dana" })];
  const { setup } = await renderApp(fakeGitHubClient(rows));

  // selection auto-loads the conversation into the right pane
  const frame = await waitForKeyword(setup, "── finn · comment");
  // left pane: grouped list row
  expect(frame).toContain("▸ o/r");
  expect(frame).toContain("#7");
  expect(frame).toContain("Add widget support");
  // right pane: header + full timeline
  expect(frame).toContain("#7 o/r");
  expect(frame).toContain("── dana · body ·");
  expect(frame).toContain("── finn · comment");
});

test("split view shows authoritative native PR stack metadata", async () => {
  const rows = [pr({ number: 7, title: "Stacked change", author: "dana" })];
  const { setup } = await renderApp(fakeGitHubClient(rows, { number: 7, size: 3, position: 2, base: { ref: "main" } }), {
    rows,
  });

  const frame = await waitForKeyword(setup, "⛓ stack #7");
  expect(frame).toContain("⛓ stack #7 · layer 2/3 · base main");
});

test("refreshes stack metadata for a fresh conversation from before stack support", async () => {
  const rows = [pr({ number: 7, title: "Stacked change", author: "dana" })];
  const store = tmpStore();
  cleanups.push(() => store.close());
  seedRows(store, "review_requested", rows);
  store.saveTimeline("o/r", 7, rows[0]!.updatedAt, [
    { id: "body", kind: "body", author: "dana", submittedAt: rows[0]!.createdAt, text: "cached body" },
  ]);

  const setup = await testRender(<App client={fakeGitHubClient(rows, { number: 7, size: 3, position: 2, base: { ref: "main" } })} store={store} />, {
    width: 100,
    height: 30,
  });
  cleanups.push(() => setup.renderer.destroy());

  const frame = await waitForKeyword(setup, "⛓2/3");
  expect(frame).toContain("⛓2/3");
  expect(store.cachedStackInfo("o/r", 7)).toEqual({
    known: true,
    value: { number: 7, size: 3, position: 2, base: { ref: "main" } },
  });
});

test("split view remains bounded and responsive across terminal resizes", async () => {
  const rows = [pr({ number: 7, title: "Add widget support", author: "dana" })];
  const { setup } = await renderApp(fakeGitHubClient(rows));
  await waitForKeyword(setup, "root body of #7");

  for (const width of [60, 220, 30]) {
    setup.resize(width, 24);
    await setup.flush();
    const frame = setup.captureCharFrame();
    expect(frame).toContain("#7");
    expect(frame.split("\n").every((line) => [...line].length <= width)).toBe(true);
  }
});

function dividerColumn(frame: string): number {
  for (const line of frame.split("\n")) {
    const column = line.indexOf("│");
    if (column >= 0) return column;
  }
  return -1;
}

test("mouse drag resizes the split divider and clamps both panes", async () => {
  const { setup } = await renderApp(fakeGitHubClient([pr({ number: 7 })]));
  await waitForKeyword(setup, "root body of #7");

  expect(dividerColumn(setup.captureCharFrame())).toBe(55);

  await setup.mockMouse.drag(55, 10, 75, 10);
  await setup.flush();
  expect(dividerColumn(setup.captureCharFrame())).toBe(75);

  // At width 100, the detail pane's 24-column minimum caps the divider at 75.
  await setup.mockMouse.drag(75, 10, 99, 10);
  await setup.flush();
  expect(dividerColumn(setup.captureCharFrame())).toBe(75);

  // The list pane's 32-column minimum applies when dragging left.
  await setup.mockMouse.drag(75, 10, 1, 10);
  await setup.flush();
  expect(dividerColumn(setup.captureCharFrame())).toBe(32);
});

test("mouse-selected pane width survives rerenders and is clamped across resizes", async () => {
  const { setup } = await renderApp(fakeGitHubClient([pr({ number: 7 })]));
  await waitForKeyword(setup, "root body of #7");

  await setup.mockMouse.drag(55, 10, 70, 10);
  await setup.flush();
  expect(dividerColumn(setup.captureCharFrame())).toBe(70);

  setup.resize(60, 24);
  await setup.flush();
  expect(dividerColumn(setup.captureCharFrame())).toBe(35);

  setup.resize(30, 24);
  await setup.flush();
  const narrowFrame = setup.captureCharFrame();
  expect(dividerColumn(narrowFrame)).toBe(-1);
  expect(narrowFrame).toContain("#7");

  setup.resize(100, 24);
  await setup.flush();
  expect(dividerColumn(setup.captureCharFrame())).toBe(70);
});

test("j/k moves selection and the detail pane follows", async () => {
  const { setup } = await renderApp(fakeGitHubClient(TWO_ROWS.map((o) => pr(o))), { rows: TWO_ROWS });

  await waitForKeyword(setup, "── dana · body");
  await press(setup, "j");
  await waitForKeyword(setup, "── hana · body");
  const frame = setup.captureCharFrame();
  expect(frame).not.toContain("── dana · body"); // #7 timeline replaced
  // left pane still shows both rows
  expect(frame).toContain("#7");
  expect(frame).toContain("#8");

  // k returns to #7
  await press(setup, "k");
  await waitForKeyword(setup, "── dana · body");
});

test("d opens the selected pull request in the embedded Hunk viewer and escape returns", async () => {
  const rows = [pr({ number: 7, title: "Add widget support", author: "dana" })];
  const requested: string[] = [];
  const base = fakeGitHubClient(rows);
  const client = {
    ...base,
    text: async (path: string) => {
      requested.push(path);
      return [
        "diff --git a/src/widget.ts b/src/widget.ts",
        "index 1111111..2222222 100644",
        "--- a/src/widget.ts",
        "+++ b/src/widget.ts",
        "@@ -1 +1,2 @@",
        "-export const widget = false;",
        "+export const widget = true;",
        "+export const widgetName = 'terminal';",
        "",
      ].join("\n");
    },
  } as unknown as GitHubClient;
  const { setup } = await renderApp(client, { rows });
  await waitForKeyword(setup, "root body of #7");

  await press(setup, "d");
  const diff = await waitForKeyword(setup, "widgetName");

  expect(requested).toEqual(["/repos/o/r/pulls/7"]);
  expect(diff).toContain("DIFF · o/r#7");
  expect(diff).toContain("widget.ts");
  expect(diff).toContain("export const widget");
  expect(diff).toContain("esc back");
  expect(diff).not.toContain("root body of #7");

  await press(setup, "\x1b");
  const detail = await waitForKeyword(setup, "root body of #7");
  expect(detail).not.toContain("DIFF · o/r#7");
});

test("a failed embedded diff load returns to the queue and surfaces the error", async () => {
  const rows = [pr({ number: 7, title: "Add widget support", author: "dana" })];
  const base = fakeGitHubClient(rows);
  const client = {
    ...base,
    text: async () => { throw new Error("patch unavailable"); },
  } as unknown as GitHubClient;
  const { setup } = await renderApp(client, { rows });
  await waitForKeyword(setup, "root body of #7");

  await press(setup, "d");
  const frame = await waitForKeyword(setup, "patch unavailable");

  expect(frame).toContain("root body of #7");
  expect(frame).not.toContain("DIFF · o/r#7");
});

test("escaping a loading diff prevents its late response from reopening the viewer", async () => {
  const rows = [pr({ number: 7, title: "Add widget support", author: "dana" })];
  const { promise, resolve } = Promise.withResolvers<string>();
  const base = fakeGitHubClient(rows);
  const client = { ...base, text: async () => promise } as unknown as GitHubClient;
  const { setup } = await renderApp(client, { rows });
  await waitForKeyword(setup, "root body of #7");

  await press(setup, "d");
  expect(await waitForKeyword(setup, "loading diff…")).toContain("DIFF · o/r#7");
  await press(setup, "\x1b");
  expect(await waitForKeyword(setup, "root body of #7")).not.toContain("DIFF · o/r#7");

  resolve([
    "diff --git a/a.ts b/a.ts",
    "--- a/a.ts",
    "+++ b/a.ts",
    "@@ -1 +1 @@",
    "-old",
    "+late response",
    "",
  ].join("\n"));
  await Bun.sleep(50);

  const frame = setup.captureCharFrame();
  expect(frame).toContain("root body of #7");
  expect(frame).not.toContain("late response");
  expect(frame).not.toContain("DIFF · o/r#7");
});

test("5 opens the unresolved queue", async () => {
  const { setup } = await renderApp(fakeGitHubClient([pr({ number: 7 })]));
  await waitForKeyword(setup, "root body of #7");

  await press(setup, "5");

  const frame = await waitForKeyword(setup, "no unresolved pull requests");
  expect(frame).toContain("no unresolved pull requests");
});

test("detail scroll position is restored per PR after navigating away and back", async () => {
  const rows = [
    pr({ number: 7, title: "Alpha change", author: "dana" }),
    pr({ number: 8, title: "Beta change", author: "hana" }),
  ];
  const { setup } = await renderApp(longTimelineClient(rows), { rows });

  await waitForKeyword(setup, "── dana · body");
  await setup.mockMouse.drag(55, 10, 32, 10);
  await setup.flush();
  expect(setup.captureCharFrame()).toContain("Feb 1, 2026");

  await press(setup, "\x1b[6~");
  const scrolled = setup.captureCharFrame();
  expect(scrolled).not.toContain("── dana · body");
  expect(scrolled).not.toContain("Feb 1, 2026");
  expect(scrolled).toContain("Feb 8, 2026");

  await press(setup, "j");
  await waitForKeyword(setup, "── hana · body");
  await press(setup, "k");
  const restored = await waitForKeyword(setup, "Feb 8, 2026");
  expect(restored).not.toContain("── dana · body");
  expect(restored).not.toContain("Feb 1, 2026");
});

test("App toggles notifications with n and persists meta", async () => {
  const { setup, store } = await renderApp(fakeGitHubClient([pr({})]));

  await setup.waitForFrame((f) => f.includes("notify:on"));
  setup.mockInput.pressKey("n");
  const offFrame = await setup.waitForFrame((f) => f.includes("notify:off"));
  expect(offFrame).toContain("notify:off");
  expect(store.getMeta("notifications_enabled")).toBe("0");
});

test("App initializes notifications from persisted meta", async () => {
  const store = tmpStore();
  cleanups.push(() => store.close());
  store.setMeta("notifications_enabled", "0");
  const rows = [pr({})];
  seedRows(store, "review_requested", rows);
  const setup = await testRender(<App client={fakeGitHubClient(rows)} store={store} />, {
    width: 100,
    height: 30,
  });
  cleanups.push(() => setup.renderer.destroy());

  const frame = await setup.waitForFrame((f) => f.includes("notify:off"));
  expect(frame).toContain("notify:off");
});

test("App composes, confirms, and posts one pull request comment", async () => {
  const posted: Array<{ path: string; body: unknown }> = [];
  const base = fakeGitHubClient([pr({})]);
  const client = {
    ...base,
    post: async (path: string, body: unknown) => {
      posted.push({ path, body });
      return { id: 99, body: (body as { body: string }).body };
    },
  } as unknown as GitHubClient;
  const { setup } = await renderApp(client);

  await waitForKeyword(setup, "── a · body");
  setup.mockInput.pressKey("c");
  await setup.waitForFrame((frame) => frame.includes("NEW COMMENT · o/r#1"));
  await setup.mockInput.typeText("Looks good from the terminal.");
  setup.mockInput.pressKey("s", { ctrl: true });
  const confirmation = await setup.waitForFrame((frame) => frame.includes("CONFIRM COMMENT · o/r#1"));
  expect(confirmation).toContain("Looks good from the terminal.");

  setup.mockInput.pressKey("y");
  for (let i = 0; i < 40 && posted.length === 0; i++) await Bun.sleep(10);
  expect(posted).toEqual([{
    path: "/repos/o/r/issues/1/comments",
    body: { body: "Looks good from the terminal." },
  }]);
  await setup.waitForFrame((frame) => !frame.includes("CONFIRM COMMENT"));
});

test("App replies to the selected inline review thread", async () => {
  const posted: Array<{ path: string; body: unknown }> = [];
  const base = fakeGitHubClient([pr({})]);
  const client = {
    ...base,
    api: async (path: string) => {
      if (path.includes("/pulls/1/comments?")) {
        return [{
          id: 77,
          user: { login: "reviewer" },
          body: "Could this be clearer?",
          created_at: "2026-02-03T00:00:00Z",
          path: "src/widget.ts",
          diff_hunk: "@@ -1 +1 @@\n-old\n+new",
          line: 1,
          side: "RIGHT",
        }];
      }
      return base.api(path);
    },
    post: async (path: string, body: unknown) => {
      posted.push({ path, body });
      return { id: 100, body: (body as { body: string }).body };
    },
  } as unknown as GitHubClient;
  const { setup } = await renderApp(client);

  await waitForKeyword(setup, "REVIEW THREADS");
  setup.mockInput.pressKey("t");
  await setup.waitForFrame((frame) => frame.includes("thread src/widget.ts"));
  await setup.mockInput.typeText("Yes, updated now.");
  setup.mockInput.pressKey("s", { ctrl: true });
  await setup.waitForFrame((frame) => frame.includes("CONFIRM COMMENT"));
  setup.mockInput.pressKey("y");
  for (let i = 0; i < 40 && posted.length === 0; i++) await Bun.sleep(10);

  expect(posted).toEqual([{
    path: "/repos/o/r/pulls/1/comments/77/replies",
    body: { body: "Yes, updated now." },
  }]);
});

test("failed load keeps unread; retrying preserves it until explicitly marked read", async () => {
  const rows = TWO_ROWS.map((o) => pr(o));
  const base = fakeGitHubClient(rows);
  let commentCalls = 0;
  const flaky: GitHubClient = {
    ...base,
    api: async (path: string) => {
      if (path.includes("/comments")) {
        commentCalls++;
        if (commentCalls === 1) throw new Error("network down");
      }
      return base.api(path);
    },
  } as unknown as GitHubClient;

  const { setup, store } = await renderApp(flaky, { rows: TWO_ROWS });

  // initial auto-load of #7 fails: error strip shown, unread preserved
  await waitForKeyword(setup, "network down");
  expect(store.feedPRs("review_requested")[0]!.unread).toBe(true);

  // move to #8 (loads fine), then back to #7 (retry succeeds)
  await press(setup, "j");
  await press(setup, "k");
  await waitForKeyword(setup, "── dana · body");
  expect(store.feedPRs("review_requested")[0]!.unread).toBe(true);
  await press(setup, "m");
  expect(store.feedPRs("review_requested")[0]!.unread).toBe(false);
  const frame = setup.captureCharFrame();
  expect(frame).toContain("── dana · body"); // #7 timeline finally rendered
});

test("late response for superseded PR does not clobber the open detail", async () => {
  const { promise: slowComments, resolve: resolveSlow } = Promise.withResolvers<unknown>();
  const client: GitHubClient = {
    graphql: async (query: string) => {
      if (query.includes("UnresolvedPullRequests")) return { search: { nodes: [] } };
      throw new Error("unexpected GraphQL query in late-response client");
    },
    api: async (path: string) => {
      if (path.startsWith("/user/repos")) return [{ full_name: "o/r" }];
      if (path.startsWith("/search/issues")) {
        return {
          items: TWO_ROWS.map((r) => ({
            number: r.number!,
            title: r.title!,
            user: { login: r.author! },
            comments: 1,
            html_url: `https://github.com/o/r/pull/${r.number}`,
            created_at: "2026-01-01T00:00:00Z",
            updated_at: r.updatedAt!,
            repository_url: "https://api.github.com/repos/o/r",
            pull_request: {},
          })),
        };
      }
      if (path.includes("/reviews")) return [];
      if (path.includes("/pulls/") && path.includes("/comments")) return [];
      if (path.includes("/comments")) {
        if (path.includes("/issues/7/")) {
          return await slowComments.then(() => [
            { id: 1, user: { login: "alfa" }, body: "alpha remark", created_at: "2026-02-01T00:00:00Z" },
          ]);
        }
        return [
          { id: 2, user: { login: "bravo" }, body: "beta remark", created_at: "2026-02-02T00:00:00Z" },
        ];
      }
      // /pulls/N root
      return {
        user: { login: "dana" },
        body: "root body",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-02T00:00:00Z",
      };
    },
    rateLimit: { remaining: 5000, resetEpochSec: Math.floor(Date.now() / 1000) + 3600 },
  } as unknown as GitHubClient;
  const { setup } = await renderApp(client, { rows: TWO_ROWS });

  // #7 selected automatically; its comments hang. Move to #8.
  await Bun.sleep(30);
  await press(setup, "j");
  await waitForKeyword(setup, "── bravo · comment");
  // give any late #7 response a chance to (wrongly) clobber the pane
  await Bun.sleep(60);
  const frame = setup.captureCharFrame();
  expect(frame).toContain("── bravo · comment");
  expect(frame).not.toContain("── alfa · comment");
  resolveSlow(null);
  await Bun.sleep(30);
  expect(setup.captureCharFrame()).not.toContain("── alfa · comment");
});
