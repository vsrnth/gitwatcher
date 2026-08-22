import { afterEach, expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import type { GitHubClient } from "../src/github/client";
import { App } from "../src/App";
import { pr, seedRows, tmpStore } from "./helpers";

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

function fakeClient(): GitHubClient {
  return {
    api: async (path: string) => {
      if (path.startsWith("/search/issues"))
        return {
          items: [
            {
              number: 7,
              title: "Add widget support",
              user: { login: "dana" },
              comments: 0,
              html_url: "https://github.com/o/r/pull/7",
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
              repository_url: "https://api.github.com/repos/o/r",
              pull_request: {},
            },
          ],
        };
      if (path.endsWith("/reviews"))
        return [
          { id: 1, user: { login: "erin" }, body: "ship it", submitted_at: "2026-02-03T00:00:00Z", state: "APPROVED" },
        ];
      if (path.includes("/comments"))
        return [{ id: 2, user: { login: "finn" }, body: "a **bold** remark", created_at: "2026-02-02T00:00:00Z" }];
      // /pulls/7
      return {
        user: { login: "dana" },
        body: "root body text",
        created_at: "2026-02-01T00:00:00Z",
        updated_at: "2026-02-03T00:00:00Z",
      };
    },
    rateLimit: { remaining: 5000, resetEpochSec: Math.floor(Date.now() / 1000) + 3600 },
  } as unknown as GitHubClient;
}

async function renderApp(client: GitHubClient | null) {
  const store = tmpStore();
  cleanups.push(() => store.close());
  seedRows(store, "review_requested", [
    pr({
      number: 7,
      title: "Add widget support",
      author: "dana",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    }),
  ]);
  const setup = await testRender(<App client={client} store={store} />, {
    width: 100,
    height: 30,
  });
  cleanups.push(() => setup.renderer.destroy());
  return { setup, store };
}

test("App lists seeded rows, opens detail on enter, escape returns to list", async () => {
  const { setup } = await renderApp(fakeClient());

  // list frame shows the seeded row
  const listFrame = await setup.waitForFrame((f) => f.includes("o/r#7") && f.includes("Add widget"));
  expect(listFrame).toContain("@dana");
  // distinct keypresses need a gap or the parser concatenates them
  const press = async (key: string): Promise<void> => {
    setup.mockInput.pressKey(key);
    await Bun.sleep(25);
  };

  await press("\r");
  await setup.waitForFrame((f) => f.includes("── finn · comment"));
  await setup.flush();
  const detailFrame = setup.captureCharFrame();
  expect(detailFrame).toContain("o/r#7 — Add widget support");
  expect(detailFrame).toContain("── dana · body · 2026-02-01T00:00:00Z");
  expect(detailFrame).toContain("── finn · comment · 2026-02-02T00:00:00Z");
  expect(detailFrame).toContain("── erin · review · 2026-02-03T00:00:00Z");

  // back to list (mock stdin drops a lone ESC byte; this is its CSI encoding)
  await press("\x1b[27;1;27~");
  await setup.waitForFrame((f) => !f.includes("── finn · comment"));
  await setup.flush();
  expect(setup.captureCharFrame()).toContain("o/r#7");
});

test("App toggles notifications with n and persists meta", async () => {
  const { setup, store } = await renderApp(fakeClient());

  await setup.waitForFrame((f) => f.includes("notify:on"));
  setup.mockInput.pressKey("n");
  const offFrame = await setup.waitForFrame((f) => f.includes("notify:off"));
  expect(offFrame).toContain("notify:off");
  expect(store.getMeta("notifications_enabled")).toBe("0");
});
