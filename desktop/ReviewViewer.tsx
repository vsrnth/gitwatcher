import { cleanup, effect, signal, WebView } from "nsh"
import type { WebViewRef } from "nsh/types"
import asset from "./review.html?url"
import { reviewAction } from "./reviewBridge"
import type { ReviewPage } from "./reviewPage"
import { colors, Label } from "./ui"

export function ReviewViewer(props: {
  page: () => ReviewPage
  act: (action: NonNullable<ReturnType<typeof reviewAction>>) => void
  fallback: () => void
}) {
  const html = signal("")
  const ready = signal(false)
  const rendered = signal(false)
  let view: WebViewRef | undefined
  let revision = 0
  let sent = ""
  let disposed = false
  function fail() {
    if (!disposed) props.fallback()
  }
  // An unavailable WebKitGTK installation can leave a placeholder without an error.
  const timer = setTimeout(fail, 10000)
  cleanup(() => {
    disposed = true
    clearTimeout(timer)
  })
  async function load() {
    if (!(await WebView.available())) return fail()
    const page = await (await fetch(asset)).text()
    if (!disposed) html.set(page)
  }
  load().catch(fail)

  effect(() => {
    if (!ready() || !view) return
    const data = JSON.stringify(props.page())
    if (data === sent) return
    sent = data
    view.postMessage('{"revision":' + ++revision + ',"page":' + data + "}")
  })

  function receive(data: string) {
    if (disposed) return
    let message
    try {
      message = JSON.parse(data)
    } catch {
      return
    }
    if (message?.type === "ready") {
      ready.set(true)
      return
    }
    if (message?.revision !== revision) return
    if (message.type === "failed") return fail()
    if (message.type === "rendered") {
      clearTimeout(timer)
      rendered.set(true)
      return
    }
    // Ignore clicks from a different file, filter, comparison or review state.
    const current = props.page()
    if (JSON.stringify(current) !== sent) return
    const action = reviewAction(message, revision, current)
    if (action) props.act(action)
  }

  return (
    <If when={html()} else={<Label text="Loading changes…" color={colors().muted} />}>
      <WebView
        ref={(node) => {
          view = node
        }}
        testID={rendered() ? "review-ready" : "review-loading"}
        html={html()}
        allowNavigation={[]}
        incognito
        onError={fail}
        onMessage={(event) => receive(event.data)}
        style={{ flex: 1, minHeight: 260 }}
      />
    </If>
  )
}
