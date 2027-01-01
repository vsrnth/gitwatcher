import { View, Scroll, List, signal, computed } from "nsh"
import { Buffer } from "buffer"
import { api, graph } from "./github"
import { type Store, message } from "./store"
import { Button, Field, Label, muted, accent, danger, pale, rule, row, pad, wrap } from "./ui"

type Commit = { sha: string; title: string; url: string }

export function Source(p: { s: Store; filename: string; close: () => void }) {
  const s = p.s,
    repo = s.picked().repo,
    head = s.detail()!.head,
    path = p.filename
  const content = signal<string[]>([]),
    query = signal(""),
    error = signal(""),
    loading = signal(""),
    mode = signal("File")
  const history = signal<Commit[]>([]),
    blame = signal<Record<number, Commit>>({})
  async function load(view: string) {
    const target = path.split("/").map(encodeURIComponent).join("/")
    loading.set("Loading " + view.toLowerCase() + "…")
    mode.set(view)
    error.set("")
    try {
      if (s.demo) {
        content.set(["function save() {", "  persistDraft()", "}"])
        const c = s.detail()?.commits[0]
        if (c) {
          history.set([c])
          blame.set({ 1: c, 2: c, 3: c })
        }
      } else if (view === "History") {
        const data = (
          await api(
            "repos/" + repo + "/commits?sha=" + head + "&per_page=100&path=" + encodeURIComponent(path),
          )
        ).data
        history.set(
          data.map((c: any) => ({
            sha: c.sha,
            title: c.commit.message.split("\n")[0],
            url: c.html_url,
          })),
        )
      } else if (view === "Blame") {
        const [owner, name] = repo.split("/")
        const data = await graph(
          `query($owner:String!,$name:String!,$sha:GitObjectID!,$path:String!){
        repository(owner:$owner,name:$name){object(oid:$sha){...on Commit{blame(path:$path){ranges{startingLine endingLine commit{abbreviatedOid messageHeadline url}}}}}}}`,
          { owner, name, sha: head, path },
        )
        const byLine: Record<number, Commit> = {}
        for (const range of data.repository.object.blame.ranges) {
          const c = range.commit,
            commit = { sha: c.abbreviatedOid, title: c.messageHeadline, url: c.url }
          for (let n = range.startingLine; n <= range.endingLine && n <= content().length; n++)
            byLine[n] = commit
        }
        blame.set(byLine)
      } else if (!content().length) {
        const f = (await api("repos/" + repo + "/contents/" + target + "?ref=" + head)).data
        if (f.encoding !== "base64" || (!f.content && f.size)) throw Error("Large file. View on GitHub.")
        const text = Buffer.from(f.content, "base64").toString("utf8")
        if (text.includes("\0")) throw Error("Binary file. View on GitHub.")
        content.set(text.split(/\r?\n/))
      }
    } catch (e) {
      error.set(message(e))
    } finally {
      loading.set("")
    }
  }
  void load("File")
  const visible = computed(() =>
    content()
      .map((line, k) => ({ n: k + 1, line }))
      .filter((l) => l.line.toLowerCase().includes(query().toLowerCase())),
  )
  const visibleHistory = computed(() =>
    history().filter((c) => c.title.toLowerCase().includes(query().toLowerCase())),
  )
  return (
    <View style={{ flexGrow: 1, gap: 10 }}>
      <View style={{ ...wrap, ...pad }}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 140 }}>
          <Label code text={path} size={12} />
        </View>
        <Button label="Back to patch" on={p.close} />
      </View>
      <View style={{ ...wrap, paddingHorizontal: 14 }}>
        <View role="tablist" accessibilityLabel="Source view" style={{ ...wrap, maxWidth: "100%" }}>
          <Each of={["File", "Blame", "History"]}>
            {(v) => (
              <Button
                kind="tab"
                label={v()}
                active={mode() === v()}
                disabled={!!loading() || (v() === "Blame" && !content().length)}
                on={() => load(v())}
              />
            )}
          </Each>
        </View>
        <View style={{ flex: 1, minWidth: 110 }}>
          <Field value={query()} change={query.set} placeholder="Find…" />
        </View>
      </View>
      <If when={loading() || error()}>
        <View style={pad} role={error() ? "alert" : "status"} accessibilityLiveRegion="polite">
          <Label color={error() ? danger : muted} text={error() || loading()} />
        </View>
      </If>
      <If
        when={
          query() &&
          !loading() &&
          !error() &&
          !(mode() === "History" ? visibleHistory() : visible()).length
        }
      >
        <View style={{ ...wrap, paddingHorizontal: 14 }}>
          <Label fill color={muted} text="No matches. Try a different search." />
          <Button label="Clear search" on={() => query.set("")} />
        </View>
      </If>
      <If
        when={mode() === "History"}
        else={
          <List style={{ flex: 1, minHeight: 144 }} each={visible()} estimatedItemSize={24}>
            {(l) => (
              <View style={{ ...row, paddingHorizontal: 12, paddingVertical: 3 }}>
                <If when={mode() === "Blame" ? blame()[l().n] : undefined}>
                  {(c) => (
                    <Button
                      small
                      hint={c().title}
                      label={c().sha.slice(0, 8)}
                      on={() => s.open(c().url)}
                    />
                  )}
                </If>
                <Label color={muted} code size={11} text={String(l().n)} />
                <Label fill code text={l().line || " "} size={12} />
              </View>
            )}
          </List>
        }
      >
        <Scroll style={{ flex: 1, minHeight: 144 }} contentStyle={{ ...pad, gap: 12 }}>
          <Each of={visibleHistory()}>
            {(c) => (
              <View style={{ ...row, ...rule, paddingBottom: 10 }}>
                <Label fill text={c().title} />
                <Button label={c().sha.slice(0, 8) + " ↗"} on={() => s.open(c().url)} />
              </View>
            )}
          </Each>
        </Scroll>
      </If>
    </View>
  )
}
export function Commits(p: { s: Store }) {
  const s = p.s,
    rows = signal<{ filename: string; patch?: string }[]>([]),
    chosen = signal(""),
    status = signal("")
  async function inspect(sha: string) {
    if (chosen() === sha) {
      chosen.set("")
      rows.set([])
      status.set("")
      return
    }
    chosen.set(sha)
    status.set("Loading…")
    rows.set([])
    try {
      const result = s.demo
        ? { data: { files: s.detail()?.files }, headers: {} as Record<string, string> }
        : await api("repos/" + s.picked().repo + "/commits/" + sha + "?per_page=100")
      if (chosen() !== sha) return
      rows.set(result.data.files || [])
      status.set(
        result.headers.link?.includes('rel="next"')
          ? "Showing the first 100 files. Open GitHub for more."
          : "",
      )
    } catch (e) {
      if (chosen() === sha) status.set(message(e))
    }
  }
  return (
    <Scroll style={{ flex: 1 }} contentStyle={{ ...pad, gap: 14 }}>
      <Each of={s.detail()?.commits}>
        {(c) => (
          <View style={{ ...rule, paddingBottom: 10, gap: 8 }}>
            <View style={wrap}>
              <Button
                active={chosen() === c().sha}
                label={c().sha.slice(0, 8)}
                on={() => inspect(c().sha)}
              />
              <View style={{ flex: 1, minWidth: 135 }}>
                <Label text={c().title} />
              </View>
              <Button small label="GitHub ↗" on={() => s.open(c().url)} />
            </View>
            <If when={chosen() === c().sha}>
              <If when={status()}>
                <Label color={muted} text={status()} />
              </If>
              <Each of={rows()}>
                {(f) => (
                  <View selectable style={{ backgroundColor: pale, padding: 10, gap: 6 }}>
                    <Label text={f().filename} color={accent} code />
                    <Label text={f().patch || "No patch available"} code size={12} />
                  </View>
                )}
              </Each>
            </If>
          </View>
        )}
      </Each>
    </Scroll>
  )
}
