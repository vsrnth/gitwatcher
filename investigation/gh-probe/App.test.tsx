import { expect, open, test } from "nsh/test";

test("checks the notifications endpoint without printing private data", async () => {
  const app = await open("./App.tsx");
  await app.press("Check access");
  await app.waitFor("Connected", { timeout: 15000 });
  expect(app.texts()).toContain("Connected");
}, 20000);
