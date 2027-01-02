import type { App } from "nsh/test"

export async function choose(app: App, button: string, item: string) {
  await app.press(button)
  await app.waitUntil(() => !!app.menu())
  await app.chooseMenuItem(item)
  // AppKit finishes dismissing its menu after the selection event.
  await app.wait(180)
}
