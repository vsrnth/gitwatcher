import { platform, mount, Notifications, effect, cleanup, computed, signal } from "nsh"
import { Application, Window, Tray } from "nsh/desktop"
import { createStore } from "./store"
import { Workspace } from "./Workspace"
import tray from "./tray.svg"
import linuxIcon from "./Icon.svg"

function App() {
  const s = createStore()
  void s.restoreAppearance()
  const show = () => {
    const main = Window.get("main")
    main?.show()
    main?.focus()
  }
  Application.setQuitMode("explicit")
  Application.launchAtLogin()
    .then((v) => s.launch.set(v))
    .catch(() => {})
  cleanup(Application.on("reopen", show))
  cleanup(Application.on("quit", () => s.save()))
  const waiting = signal("")
  effect(() => {
    const selected = s.box().items[waiting()]
    if (selected) {
      waiting.set("")
      s.select(selected)
    }
  })
  cleanup(
    Notifications.on("press", ({ id }) => {
      show()
      waiting.set(id)
    }),
  )
  const badge = computed(s.total)
  effect(() => {
    const n = badge()
    Tray.set({
      icon: platform.os === "linux" ? linuxIcon : tray,
      title: [{ text: String(n) }],
      tooltip: "gitwatcher · " + n + " unseen",
      onClick: show,
      menu: [
        {
          label: "Open inbox",
          onSelect: () => {
            s.panel.set("")
            s.folder.set("Inbox")
            s.query.set("")
            s.pane.set("List")
            show()
          },
        },
        { label: "Sync now", onSelect: () => s.sync(true) },
        { type: "separator" },
        { role: "quit" },
      ],
    })
    if (platform.os === "macos") Notifications.setBadge(n).catch(() => {})
  })
  const timer = setInterval(() => {
    s.now.set(Date.now())
    if (s.now() >= s.box().nextPoll || s.now() - s.box().lastScan > 90000) void s.sync()
  }, 10000)
  cleanup(() => clearInterval(timer))
  void s.sync(true)
  return (
    <Window
      id="main"
      title={platform.os === "linux" && badge() ? "gitwatcher · " + badge() + " unseen" : "gitwatcher"}
      minSize={{ width: 320, height: 680 }}
      defaultSize={{ width: 1320, height: 840 }}
      restoreBounds
      closeOnPress={false}
      onClosePress={() => Window.get("main")?.hide()}
    >
      <Workspace s={s} />
    </Window>
  )
}
mount(App)
