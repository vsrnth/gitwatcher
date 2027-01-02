# gitwatcher 0.2.0

A native inbox, issue tracker and PR review client for github.com on Linux and macOS, including private repositories available to your active GitHub CLI account. Built in [Native Shell 0.12.0](https://nsh.dev/docs/) with TSX and [gh api](https://cli.github.com/manual/gh_api).

## Start

gitwatcher uses your existing GitHub CLI login on each machine. Run `gh auth status --hostname github.com` to check the active account, or `gh auth login --hostname github.com` to sign in. GitHub permissions, SSO and repository policies still apply. gitwatcher does not sync drafts or local read history between devices.

### Linux

Use an x86-64 (amd64) or ARM64 desktop with [GTK 4.14+ and glibc 2.39+](https://nsh.dev/docs/installation/), such as Ubuntu 24.04 or Debian 13. The packages include the NSH runtime. The Debian installer includes dependencies on GitHub CLI and WebKitGTK 6.0. On other distributions, install WebKitGTK 6.0 for the file tree and highlighted diffs. gitwatcher falls back to **Basic view** if WebKit is unavailable.

**Debian or Ubuntu** — from the project root, install the matching package and launch it from your application menu or terminal.

```sh
cd build/linux
sudo apt install "./gitwatcher_0.2.0_$(dpkg --print-architecture).deb"
gh auth status --hostname github.com
gitwatcher
```

**Other distributions** — install GTK 4 and GitHub CLI through your package manager. Choose the `amd64` archive for `uname -m` output `x86_64`, or `arm64` for `aarch64`. Extract the archive to a permanent location, keeping the executable and its `nsh` directory together. For example, on x86-64 run the following.

```sh
mkdir -p "$HOME/.local/opt"
tar -xzf build/linux/gitwatcher-0.2.0-linux-amd64.tar.gz -C "$HOME/.local/opt"
"$HOME/.local/opt/gitwatcher/gitwatcher"
```

The app checks `/usr/bin/gh`, `/usr/local/bin/gh` and then the desktop session's PATH. Use **Settings → Show notification banners** and **Send a test notification**. Banners use the desktop notification service on the session bus. The window title shows the unseen count. Tray support varies by panel. On GNOME, the AppIndicator extension can display the tray icon. If there is no icon, launch gitwatcher again to restore the hidden window. Use Ctrl in place of ⌘ below, and Shift for ⇧. Press Ctrl+Q or use **Settings → Quit gitwatcher** to stop polling.

### macOS

Open `build/gitwatcher.app`. This is a locally signed Apple silicon build. gitwatcher checks Homebrew paths and then PATH for GitHub CLI. Use **Settings → Show notification banners** to request notification permission. The menu bar and Dock show the unseen count. Click the menu-bar icon to reopen. Quit with ⌘Q to stop polling.

On both platforms, closing the window keeps syncing. Private previews, launch at login and system banners start off.

By default, gitwatcher uses the [**Blume**](https://t3themes.com/themes/blume/) theme adapted from chrislaupama and follows your system appearance. Choose **Light** or **Dark** under **Settings → Appearance** to override it on this device, or choose **System** to follow it again. Under **Settings → Theme**, you can switch to **Classic** (the original green), **Iris** (indigo), **Copper** (warm orange) or **Lagoon** (cyan). Each theme works in both appearances and both diff views.

In narrow windows or at larger text sizes, switch between **Folders**, **List** and **Reader** at the top of the window. Select a conversation to open it in **Reader**.

## Catch comments before opening a PR

1. In [GitHub notification settings](https://github.com/settings/notifications), enable delivery on GitHub for the activity you care about. Use **Participating and @mentions** for most repositories. Choose **All Activity** for projects you triage. For path-specific reviews, ask the maintainers to include you or your team in CODEOWNERS. gitwatcher checks conversations separately to catch replies even when you read the GitHub notification elsewhere.
2. In **Settings**, enable banners and send a test. Leave previews off to keep private text out of system notifications. Choose whether to include bot comments. Use **Include my PRs** and **Include my issues** to see open work even when nobody has replied.
3. Open **Comments** for unseen feedback. Choose **Summary → Filter → New** on a PR or **Discussion → New** on an issue to move through replies and reviews. **Seen** clears one comment from that queue. The PR stays in **Inbox** even after the last comment is Seen. Mark it **Done** when you have replied, submitted a review or decided it needs no action. A new reply can bring it back.
4. **Later** moves an item to the bottom of its group until you move it up, finish it or get new activity. There is no timer. **Save** bookmarks it independently. On a PR, find **Save**, **Keep tab** and **Manage** under **•••**. Use **Manage** to snooze for a fixed time, watch an item, mute it locally or change its GitHub subscription.

### Sort and silence notifications

Press ⌘T and choose **Inbox settings**, or open **Settings** in the sidebar. Under **Inbox groups → Presets**, choose **Developer inbox**. Preview the group counts before applying. On a fresh setup, three rules work across every repository you follow.

| Priority | Group | What goes here |
| --- | --- | --- |
| 1 | My PR feedback | Your PRs with comments, inline replies or reviews since Done. Your own comments are excluded. **Include bot comments** controls bot feedback. |
| 2 | Needs my review | Inbox PRs with an outstanding request for your review, even when another notification comes in. |
| 3 | Mentions | New mentions of you or your team since Done. |
| Fallback | Can wait | Other activity stays visible without banners or badge counts. |

Each conversation appears once. If someone mentions you in a comment on your PR, it goes to **My PR feedback**. Marking it **Done** clears the handled feedback. A new reply brings it back. **Review requests** in the sidebar also shows outstanding requests you have already marked Done. A request that disappears from a successful search and then returns can bring a PR back to the inbox.

**Requires me** combines new mentions and review requests in one group and keeps other activity quiet on a fresh setup. **Work and OSS** uses two organization names and sends new mentions and review requests to **Requires me**. **Review requests only** separates requests from quieter activity. Adding a preset preserves your existing fallback and delivery preferences. Organization rules go below existing rules. If you already hide items with an explicit rule, presets append their new rules to preserve that priority. Review the order after applying.

1. Choose **New group** to create a destination. Drag groups to change display order. Click the six dots for rename, hide and keyboard move options. The number beside a group counts active conversations. **Count** controls the badge, where two pending replies on one PR count twice. **Notify** allows banners when enabled in the app and OS.
2. Choose **Add rule → Add condition**, select a destination, then **Save rule**. All conditions must match. Pick several repositories in one condition to match any of them. Several rules can send items to one group. The first matching rule wins. Put action rules above broad repository or organization rules. The editor previews how many items reach each rule.
3. Use **+** to add a condition, **×** to remove one, or the trash icon to remove a row. Removing the last condition removes the rule. **Undo** restores the last removal. Reassign rules and the fallback before deleting a group.
4. Choose **Hidden** as a destination to suppress banners and badge counts without marking items done. A pending item leaves **Hidden** after seven days without activity. Its local history and drafts remain in **All activity**. New activity restarts the seven days. Changing the destination or unhiding the group can bring the item back.

Choose the scope that fits the job.

- **New activity → Ping** matches any of the selected pings since Done. For example, select **Mention** and **Review request** to catch either. Add **Team mention** if you want those too.
- **Item → Ping** also matches pings from before Done. Use this when you want to keep following a conversation you were once asked to review.
- **Review requested now** uses the same outstanding status as the Review requests folder. Rules only organize pending work.

GitHub supplies one reason per notification thread. It can persist across updates. A repeated reason alone does not count as a new ping. gitwatcher also looks for personal mentions in incoming feedback and checks for renewed review requests. Ping history is limited to what gitwatcher has observed. Repeated team mentions and changes between polls can be missed.

Select a condition chip to edit its rule. **Edit filter** accepts text filters. Spaces combine conditions and commas offer alternatives within a condition. Some fields depend on the next metadata refresh.

| Destination | Filter |
| --- | --- |
| My PR feedback | `is:my_pr has:feedback` |
| Feedback in two repos | `is:my_pr has:feedback repo:studio/web,studio/api` |
| Needs my review | `is:review_requested` |
| Needs me | `since:mention,team_mention,review_requested` |
| Unseen feedback | `new:comment` |
| Changes requested | `org:studio type:pr review:changes_requested` |
| Triage | `repo:studio/app type:issue label:"needs review"` |

Older settings migrate automatically on account load. A final `*` becomes the fallback. Earlier wildcards keep their priority. Existing `new:review_requested` filters still check the latest ping. Use `ping:review_requested` for any observed request. You can also filter by `author`, `state`, `reviewer` and notification `reason`. Collapse a group by its header or use **Done group** to finish it.

**Read all ↗** marks GitHub threads read for the filtered list, leaving local replies intact. **Done all** offers local completion or a separate GitHub confirmation. Check the scope and count before confirming. If the filter or affected items change, select the action again. **Confirm Done on GitHub** offers to clear the matching notification when finishing one item. **Restore** and **Mark unread** apply locally. GitHub subscription changes affect other clients too.

## Work with PRs and issues

- **Find work.** Browse **Repositories** or use ⌘T and **Watch and open** to add a PR or issue to **Watching** in gitwatcher. Filter the current list as you type. **Search GitHub** runs searches such as `is:open involves:@me` and `is:issue is:open repo:owner/repo`. Enter `owner/repo` to watch open PRs locally. Use **New issue** to create an issue or **New PR** for a branch already pushed to GitHub.
- **Discuss and triage.** Preview Markdown, reply, resolve or reopen review threads, edit titles and descriptions, close or reopen items, and manage labels, assignees and milestones. Use a milestone number. PRs also support requesting and removing reviewers.
- **Read a PR.** Open the PR number on GitHub or use **Check out** to copy a GitHub CLI command. **Summary** shows reviewers, labels, the description, checks and comments. **Timeline** combines PR events, commits and feedback. Select a commit hash to inspect its patch. **Artifacts** lists GitHub Actions artifacts for the current head commit.
- **Browse changes.** In **Code**, mark files **Viewed** or choose a file to open its diff. **All commits** lists individual commits. In the diff, choose another file in the tree or use **All files** to return to the list. Drag the divider to resize it or use **Files** to toggle the tree. Switch between **Unified** and **Split**, and use **Find** inside the current patch. **Files or patch text** filters across files. **Basic view** switches to the native list with keyboard-focusable lines.
- **Review.** Mark files or sections reviewed and filter by review progress. **Full file** opens source, history and blame. Inspect individual commit patches or use **Since Done** after a push to compare with your last completed review. Return to **Full PR** to comment. Click a line to comment, or drag across line numbers on one side of a section to select a range. Draft a multiline comment or **Suggest edit**. Edit, reposition or remove drafts under **Review** (use **Undo** there to restore a removed draft), then submit a comment, approval or change request.
- **Merge.** Inspect checks and review status, update the branch, convert to draft or mark ready. Choose a merge method, toggle auto-merge or join or leave a merge queue where available. Stack auto-merge checks each listed head before requesting GitHub auto-merge. Individual requests can succeed or fail separately.
- **Drafts.** Unsent replies, new issue and PR forms, and unfinished inline comments stay available as you navigate until you quit or switch accounts. Reopen the same form or line to resume. Choose **Add to review** to keep an inline draft on this device across restarts. Changing the review cancels its pending confirmation.
- **Recover.** Confirm writes before sending. GitHub permissions and repository policies determine which actions succeed. **Outbox** preserves failed and interrupted submissions. Inspect the full text and inline comments and check GitHub before retrying, especially after a timeout.
- **Navigate.** Outside text fields, J and K select conversations. S toggles the preview. D opens the summary or discussion, where N and P jump between unseen comments and reviews. Return keeps a tab and C opens a PR diff in a tab. The Inbox tab takes you back, as does closing the last active tab. ⇧L defers and ⇧D marks done. ⌃Tab switches tabs and ⌘⇧T restores one. ⌘R refreshes subject to GitHub's polling interval.

## Coverage and limits

This release targets the GitHub workflows in Chonk's [inbox](https://chonk.gg/docs/inbox), [PR review guide](https://chonk.gg/docs/reviewing-pull-requests) and [v0.8.0 release notes](https://chonk.gg/docs/release-notes). It does not have exact feature parity. Local changes and coding agents are outside the selected scope.

- **Delivery.** The app reads [GitHub notifications](https://docs.github.com/en/rest/activity/notifications) with conditional requests and the server's polling interval (at least 60 seconds). Initial history covers recent pages back through a week. It also searches authored issues, authored PRs and review-requested PRs every three minutes and rotates through up to 12 conversations per sync. Watched PRs and open PRs in watched repos participate in those scans. Large accounts take longer. GitHub notification delivery settings and token support affect coverage. The first scan establishes a baseline. The app cannot alert while quit, offline or asleep.
- **Review accuracy.** GitHub supplies patches, source, history and blame. Large or binary diffs, older activity and some checks may be incomplete. Review tracking uses patch sections. **Since Done** requires a direct forward comparison. Rebase or force-push may require a fresh review. Search covers patches. Open the PR number on GitHub for missing details.
- **Suggestions.** Apply one current suggestion at a time to a small UTF-8 file on a branch in the same repository. The app checks the original lines and expected head before committing. Stale suggestions require a new review.
- **Offline access.** **Prefetch PR diffs** is opt-in. It stores up to ten snapshots, skips snapshots over 1.5 million serialized characters and prefetches up to two per sync. The app needs to identify the active GitHub account before loading saved data on a fresh launch. Turning off prefetch removes snapshots and preserves drafts and review history.
- **Privacy.** Local data is partitioned by GitHub user ID. gitwatcher keeps the original app ID so existing drafts and read history remain available. Linux uses `$XDG_DATA_HOME/dev.localgit.desktop/accounts` (by default `~/.local/share/dev.localgit.desktop/accounts`), created with owner-only access. macOS uses `~/Library/Application Support/dev.localgit.desktop`. It includes private titles, descriptions, feedback, drafts, pending requests and reviewed sections and any enabled snapshots in local JSON, without separate app-level encryption. It does not copy gh credentials. For removal, quit first and back up unsent work before removing the app data. The [Trees](https://trees.software/docs) and [Diffs](https://diffs.com/docs) viewer runs in a local WebView with bundled syntax grammars and network access blocked. No remote preview service is used by the app. The native Markdown reader formats basic HTML, including collapsible sections, without running scripts or loading remote images. The Mac build is ad hoc signed and has not been notarized.

## Develop and verify

Install [NSH 0.12.0](https://nsh.dev/docs/installation/) for your host OS. This workspace also has a Mac CLI in `.tools/nsh/bin`. Tests use synthetic data and stub writes. Use `nsh run` for the live client. Avoid tracing a live private session.

Build the viewer from the project root using Node.js 22+ and npm before running NSH. Repeat the build after changes in `viewer/` or the shared palette in `desktop/colors.ts`. NSH packages the generated `desktop/review.html` asset. Installed apps do not require Node.js.

```sh
npm ci --prefix viewer
npm run build --prefix viewer
cd desktop
nsh check
nsh test
nsh test App.test.tsx --trace
nsh run Demo.tsx
```

To test the bundled page in WebKit, run the following from `viewer`. The tests use synthetic patches, including a 2,000-line file. The NSH tests exercise the native review controls and fallback. The separate bridge test requires a real WebView.

```sh
npx playwright install webkit
npm test
```

On Linux, run the GTK tests in a graphical session. For headless CI, use the following from `desktop` with Xvfb, xauth and D-Bus installed. Package on each target architecture with `dpkg-deb` available. The script creates a Debian installer and a portable archive in `build`.

```sh
dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" nsh test --target linux --headless
dbus-run-session -- xvfb-run -a ../scripts/test-viewer.sh linux
../scripts/package-linux.sh ../build/linux
```

On macOS, run the following from `desktop`.

```sh
nsh test --target macos --headless
../scripts/test-viewer.sh macos
nsh package --target macos --sign - --icon Icon.svg -o ../build
codesign --verify --deep --strict ../build/gitwatcher.app
open ../build/gitwatcher.app
```
