import { List, View, signal } from "nsh"
import { Button, Field, Label, muted, row, rule, Pill } from "./ui"
import { type Store, message } from "./store"
import { api } from "./github"

type Repo = { full_name: string; private: boolean }

export function Repos(props: { s: Store }) {
  const s = props.s,
    repos = signal<Repo[]>([]),
    filter = signal(""),
    privateOnly = signal(false),
    next = signal(1),
    busy = signal(false),
    error = signal("")
  async function more() {
    if (busy() || !next()) return
    busy.set(true)
    error.set("")
    try {
      if (s.demo) {
        repos.set([
          { full_name: "studio/desktop", private: true },
          { full_name: "studio/tools", private: false },
        ])
        next.set(0)
        return
      }
      const r = await api("user/repos?sort=pushed&direction=desc&per_page=100&page=" + next())
      repos.set([
        ...repos(),
        ...r.data.map((repo: Repo) => ({ full_name: repo.full_name, private: repo.private })),
      ])
      next.set(r.headers.link?.includes('rel="next"') ? next() + 1 : 0)
    } catch (e) {
      error.set(message(e))
    } finally {
      busy.set(false)
    }
  }
  void more()
  return (
    <View style={{ flex: 1, padding: 20, gap: 14 }}>
      <View style={row}>
        <Label fill text="Repositories" strong size={22} />
        <Button label="Back" on={() => s.panel.set("")} />
      </View>
      <View style={row}>
        <Field fill value={filter()} change={filter.set} placeholder="Filter loaded repositories…" />
        <Button label="Private only" active={privateOnly()} on={() => privateOnly.set(!privateOnly())} />
      </View>
      <Label
        text="Browse PRs or watch a repository to check for new feedback in the background."
        color={muted}
      />
      <If when={error()}>
        <Label text={error()} />
      </If>
      <List
        each={repos().filter(
          (r) =>
            (!privateOnly() || r.private) && r.full_name.toLowerCase().includes(filter().toLowerCase()),
        )}
        style={{ flex: 1 }}
        estimatedItemSize={58}
      >
        {(r) => (
          <View style={{ ...row, ...rule, paddingVertical: 12 }}>
            <Label fill strong text={r().full_name} />
            <If when={r().private}>
              <Pill text="Private" />
            </If>
            <Button label="Open PRs" on={() => s.find("is:open repo:" + r().full_name)} />
            <Button label="Issues" on={() => s.find("is:issue is:open repo:" + r().full_name)} />
            <Button label="Closed" on={() => s.find("is:closed repo:" + r().full_name)} />
            <Button
              label={s.box().repos.includes(r().full_name) ? "Unwatch" : "Watch"}
              on={() => {
                const name = r().full_name,
                  b = s.box()
                if (b.repos.includes(name)) b.repos = b.repos.filter((x) => x !== name)
                else {
                  b.repos.push(name)
                  b.lastSearch = 0
                }
                s.touch()
                void s.sync(true)
              }}
            />
          </View>
        )}
      </List>
      <If when={next()}>
        <Button label={busy() ? "Loading…" : "Load more repositories"} disabled={busy()} on={more} />
      </If>
    </View>
  )
}
