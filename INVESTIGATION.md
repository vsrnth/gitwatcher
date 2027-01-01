# gitwatcher · Catch private PR feedback before opening GitHub

Build a macOS menu-bar inbox with Native Shell 0.12 and the user's existing GitHub CLI login. Start with comments on PRs I wrote, PRs that request my review, and PRs I pin. Include mentions and review requests from the GitHub inbox. No clone, hosted backend, separate access token, or write permission is needed for this workflow.

[Chonk](https://chonk.gg/) already supports private repositories on its paid plan and [connects with gh](https://chonk.gg/docs/getting-started). Its [inbox](https://chonk.gg/docs/inbox) depends on GitHub notification settings. The feature worth building here is a second way to find comments plus an independent record of which ones I handled.

## What I verified

- On this Apple silicon Mac, gh 2.105.0 had an active github.com login. Read-only GraphQL queries confirmed access to a private repository and a private PR, including the conversation, reviews and inline review thread connections. I requested no source, titles or comment bodies in those queries.
- The [NSH probe](investigation/gh-probe/App.tsx) launched gh via [process.run](https://nsh.dev/modules/standard-modules/#processes) with a fixed argument array. The authenticated notifications endpoint returned HTTP 200 and a 60-second polling interval. The probe discards the response body via gh's silent flag. No GitHub state changed.
- The [offline model](investigation/gh-probe/Comments.test.ts) passed three synthetic cases covering grouped replies, a missing notification, repeated pages, self-comments and acknowledgement during a new arrival. The model assumes complete input after initial setup. It does not establish real-world delivery, persistence or wake behavior.
- The [NSH MCP server](https://nsh.dev/docs/mcp/) provided versioned documentation. Only public framework topics went to MCP. Keep private payloads out of remote previews, traces and test failure output.

## What the user sees

The menu-bar number counts unseen feedback. Opening it shows one group per PR, newest activity first. Each entry has an author, excerpt, time, optional file and line, and a link to the exact comment. Give direct mentions and replies priority. Keep review requests separate from comment counts. Make bot filtering optional.

Show a generic system banner such as “3 new comments across 2 pull requests” by default. The click opens the local inbox. Allow private excerpts in banners only by opt-in. **Done** acknowledges exactly the displayed IDs locally. A fresh reply brings the PR back. Opening GitHub or reading email leaves this queue intact. A stale-sync indicator and last successful sync time make failures visible.

## Two ways to discover feedback

1. **Fast path.** Use [gh api](https://cli.github.com/manual/gh_api) to read [notifications](https://docs.github.com/en/rest/activity/notifications#list-notifications-for-the-authenticated-user) including read threads. Keep a stable query, for example `notifications?all=true&per_page=50`. Use the server's Last-Modified value as If-Modified-Since, obey X-Poll-Interval on every response, and handle 304 without clearing the inbox. Page through changes since the last completed sync with overlap. A notification identifies a conversation. Fetch all new activity for that PR, even if the notification reason is just “author” or “subscribed”.
2. **Independent backstop.** Every few minutes and after wake, refresh the tracked set using `gh api graphql` with separate searches for `is:pr is:open author:@me` and `is:pr is:open review-requested:@me`, plus local pins. Retain recently closed or merged PRs for a grace period and do a final catch-up. Scan tracked PRs on a rotating schedule even if the notification feed returned 304. Keep a direct PR URL entry point for cases where search lags. PRs outside this set depend on GitHub's subscriptions.

For each candidate read the following via gh, with pagination. Use GitHub node IDs consistently across REST and GraphQL.

| Feedback | GitHub REST path under `repos/{owner}/{repo}` | Detail |
| --- | --- | --- |
| [Conversation](https://docs.github.com/en/rest/issues/comments#list-issue-comments) | `issues/{number}/comments` | General PR discussion uses the issue endpoint. |
| [Inline comments and replies](https://docs.github.com/en/rest/pulls/comments#list-review-comments-on-a-pull-request) | `pulls/{number}/comments` | Include replies to older threads. Use the returned permalink. |
| [Submitted reviews](https://docs.github.com/en/rest/pulls/reviews#list-reviews-for-a-pull-request) | `pulls/{number}/reviews` | Include written summaries and changes requested. Skip pending reviews and avoid counting an empty summary as another comment. |

For a small tracked set, use conditional GETs. For many PRs, batch checks and stagger requests. Respect [rate limits and backoff](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api). Never advance a failed page's checkpoint. Use overlapping time windows and occasional full reconciliation to catch late submissions. On first launch, establish a baseline and show recent activity quietly. Persist pending IDs and checkpoints together, partitioned by host and authenticated user. Keep previews in memory initially. Re-check identity on resume and hide stale private data on lost access or account switch.

The Notifications API excludes fine-grained PATs and GitHub App tokens. If the user's gh credential or organization policy prevents inbox access, show a degraded state and continue direct scans of permitted PRs. Check [organization authorization](https://docs.github.com/en/rest/authentication/authenticating-to-the-rest-api) on 403 or ambiguous 404 errors. Never silently broaden scopes. Confirm [GitHub delivery settings](https://github.com/settings/notifications) for participating and mentions. The app cannot tell why an earlier alert was missed from current access alone.

## NSH implementation and remaining checks

Use TSX, [Tray.set](https://nsh.dev/modules/nsh-desktop/#tray) and an app-level sync loop that survives window closure. Declare the exact path to gh in process.execute. The probe uses the Homebrew path on this machine. Handle other installations explicitly when distributing. Keep arguments constrained and credentials inside gh. An executable grant allows other gh subcommands too, so avoid untrusted code or arbitrary command inputs.

[Notifications](https://nsh.dev/modules/nsh/#notifications) needs the notifications capability. macOS Notification Center requires a signed app bundle and permission. The unbundled development host cannot demonstrate banners. Test a signed build with alerts allowed and denied, a hidden window, sleep and wake, and an expired login. Polling pauses when the machine sleeps or the app quits. Catch up on restart. A local-only app cannot deliver while the Mac is off.

**First end-to-end acceptance test** — On a controlled private PR, have a second account submit two inline replies and a review summary between polls. Read it on GitHub before the next poll. All three items should appear once locally, point to the right anchors and survive restart. Repeat with notifications muted on a pinned PR and verify recovery on the next direct scan.

## Reproduce the probe

Use the [NSH 0.12.0 CLI](https://nsh.dev/docs/installation/) and an existing gh login. The [test runner](https://nsh.dev/docs/testing-and-trace/) supports offline fixtures and a hidden macOS host. The last command below makes one live GitHub API read. The probe does not install a watcher.

```sh
cd investigation/gh-probe
nsh check
nsh test Comments.test.ts
nsh test App.test.tsx --target macos --headless --trace
```
