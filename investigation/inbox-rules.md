# GitWatcher inbox rules

This investigation describes the original behavior at `cfc5a7d`. See the [current setup instructions](../README.md#sort-and-silence-notifications) for the implemented editor.

GitWatcher 0.2.0 can approximate the two groups in the screenshot today. The main design change is to separate **where a conversation appears** from **which rule wins**. There is also a data gap for review requests that a visual editor alone would leave unresolved.

## Try the screenshot setup

In **Settings → Inbox groups**, use **Add rule** for each row in order. Leave both groups visible.

| Group name | Group filter | Notify | Count |
| --- | --- | --- | --- |
| Needs my review | `new:review_requested` | On | On |
| Can wait | `*` | Off | On |

Keep `*` last. If you already have a catch-all, edit it. Any earlier matching rule takes precedence. Enable **Show notification banners** and allow OS notifications for alerts. Both groups contribute to the unseen badge. A PR with two pending replies contributes two, while the Inbox sidebar counts it once.

This assumes “Review request” means a new ping. The screenshot doesn't show which scope was selected. For a list of outstanding requests, use the built-in **Review requests** folder. Neither the **Needs me** template (also includes mentions) nor `reason:review_requested` (can persist after Done) is an exact substitute.

## What the filters actually see

[Chonk's inbox guide](https://chonk.gg/docs/inbox#groups-and-rules) distinguishes pings across the item's history from pings since the last Done. [GitHub's notifications API](https://docs.github.com/en/rest/activity/notifications#about-notification-reasons) supplies a single prioritized reason per thread. A review request may be for you or your team.

| GitWatcher control | Evidence used | Consequence |
| --- | --- | --- |
| `new:review_requested` | Latest local ping | A later mention can replace it before Done. Completing the item clears the ping. |
| `reason:review_requested` | Last GitHub notification reason | A comment found by a direct scan after Done can bring the PR back with the old reason. |
| **Review requests** folder | Review-request search flag, falling back to the reason on unfinished items when the flag is unknown | A known PR can be requested without a new ping. The folder can also contain items outside the active Inbox. |

The [sync code](../desktop/store.ts#L235) sets a review ping only for newly discovered search results. The [notification handler](../desktop/model.ts#L284) overwrites the ping on qualifying updates. A rule changes routing for existing inbox activity. It cannot create a new notification or make a quiet PR unread.

## Recommended design

1. **Groups** control display order, name, Notify and Count. Keep collapse and Done group. Give each group a stable ID so renaming it preserves selection and rule targets.
2. **Rules** have their own priority order. Each row has conditions and a destination. Allow several rules to target one group. For example, route review requests and issues labeled `triage` in one repository to the same group using two rules. Reordering groups must leave that routing unchanged.
3. **All other items** is a fixed final row with a destination picker. Offer **Hidden** as a destination for any row, including the fallback. Preserve local feedback and suppress banners and badges while hidden. Keep GitWatcher's retention behavior unless a separate decision is made about [Chonk's seven-day expiry](https://chonk.gg/docs/inbox#hidden-items).
4. **Conditions** can reuse the [existing matcher](../desktop/model.ts#L452). All conditions must match, and any value within one condition can match. Offer condition chips for recognized filters and retain an editable raw pattern for free text and complex expressions. Keep keyboard Up/Down controls alongside drag handles. Preview how many active conversations reach each destination after earlier rules run.
5. **Review requested now** should share the folder predicate for items eligible for the Inbox. Keep **New review request** separate. To offer “since Done”, accumulate observed ping types until successful completion, preserving concurrent arrivals. Historical matching would need a separate record. Neither can recover events GitHub never delivered. Keep existing text filters compatible.

Preserve GitWatcher's [badge semantics](../desktop/model.ts#L498) and label the control **Count in badge**. [Chonk's Count switch](https://chonk.gg/docs/inbox#system-notifications) affects the inbox tab total. GitWatcher's [sidebar](../desktop/Sidebar.tsx#L244) shows visible conversations independently of badge preferences.

## Migration and checks

- At [account load](../desktop/store.ts#L199), convert each legacy group into a group and one ordered rule targeting its ID. Preserve names, flags, collapse state and raw patterns. Use the existing **Other** behavior when no rule matches. Only promote a final `*` to the fallback. Moving an earlier `*` would silently activate previously unreachable rules.
- Use one resolver for [inbox sections and bulk actions](../desktop/Workspace.tsx#L417), sidebar membership, banner decisions and badges. Update [metadata loading](../desktop/store.ts#L357) to inspect rule conditions. Require reassignment before deleting a referenced group. Recheck bulk targets after edits.
- Test independent reordering, shared destinations, rename and delete, hidden fallback, old settings after restart, and a review request followed by a mention, Done and a fresh reply. Confirm that changing rules alone sends no banners and marks nothing read.

## Verification

At `cfc5a7d`, `nsh check` and all 79 headless tests passed after building the viewer. Additional synthetic checks reproduced the three filter behaviors above. In [Demo](../desktop/Demo.tsx#L23), PR #142 has a review request flag and no ping. The two rules above put all six inbox items in **Can wait**, while **Review requests** still shows #142. A simulated review notification and an unrelated PR routed to separate groups, with only the review eligible for a banner.

These checks used local fixtures. Live GitHub delivery and OS banners were outside the test.
