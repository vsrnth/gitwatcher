import { List, View, signal } from "nsh"
import { colors, Button, Field, Label, rule, scrollbar, wrap, Pill } from "./ui"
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
    <List
      each={repos().filter(
        (r) =>
          (!privateOnly() || r.private) && r.full_name.toLowerCase().includes(filter().toLowerCase()),
      )}
      style={{ flex: 1 }}
      testID="repositories"
      scrollbar={scrollbar("Scroll repositories")}
      contentStyle={{ padding: 20 }}
      estimatedItemSize={58}
      header={
        <View style={{ gap: 14, paddingBottom: 14 }}>
          <View style={wrap}>
            <View style={{ flexGrow: 1, maxWidth: "100%" }}>
              <Label text="Repositories" strong size={22} />
            </View>
            <Button label="Back" on={() => s.panel.set("")} />
          </View>
          <View style={wrap}>
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 170 }}>
              <Field
                value={filter()}
                change={filter.set}
                label="Filter loaded repositories"
                placeholder="Filter loaded repos…"
              />
            </View>
            <Button label="Private only" active={privateOnly()} on={() => privateOnly.set(!privateOnly())} />
          </View>
          <Label
            text="Browse PRs or watch a repository to check for new feedback in the background."
            color={colors().muted}
          />
          <If when={error()}>
            <View role="alert" accessibilityLiveRegion="assertive">
              <Label color={colors().danger} text={error()} />
            </View>
          </If>
        </View>
      }
      footer={
        <If when={next()}>
          <Button
            label={busy() ? "Loading…" : error() ? "Retry" : "Load more repositories"}
            disabled={busy()}
            on={more}
          />
        </If>
      }
      empty={
        <If when={!busy() && !error()}>
          <Label
            color={colors().muted}
            text={
              filter()
                ? `No loaded repositories match “${filter()}”.`
                : privateOnly()
                  ? "No private repositories loaded."
                  : "No repositories found. Check your GitHub account and access."
            }
          />
          <If when={filter() || privateOnly()}>
            <Button
              label="Clear filters"
              on={() => {
                filter.set("")
                privateOnly.set(false)
              }}
            />
          </If>
        </If>
      }
    >
      {(r) => (
        <View style={{ ...wrap, ...rule(), paddingVertical: 12 }}>
          <View style={{ ...wrap, flexGrow: 1, flexShrink: 1, flexBasis: 170 }}>
            <Label grow strong text={r().full_name} />
            <If when={r().private}>
              <Pill text="Private" />
            </If>
          </View>
          <View style={{ ...wrap, maxWidth: "100%" }}>
            <Button label="Open PRs" on={() => s.find("is:open repo:" + r().full_name)} />
            <Button label="Open issues" on={() => s.find("is:issue is:open repo:" + r().full_name)} />
            <Button label="Closed PRs" on={() => s.find("is:closed repo:" + r().full_name)} />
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
        </View>
      )}
    </List>
  )
}
