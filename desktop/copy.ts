import type { Action } from "./model"

// Keep persisted action names and GitHub merge methods independent of UI copy.
export function actionLabel(action: string) {
  switch (action) {
    case "Rebase":
      return "Rebase and merge"
    case "Squash":
      return "Squash and merge"
    default:
      return action
  }
}

const confirmations: Partial<Record<Action, string>> = {
  Comment: "Post comment",
  Reply: "Post reply",
  Resolve: "Resolve thread",
  Approve: "Approve PR",
  "Submit review": "Post review",
  "Request changes": "Request changes on GitHub",
  "Request review": "Send review request",
  "Remove reviewers": "Remove requested reviewers",
  "Update branch": "Update PR branch",
  "Close issue": "Close issue on GitHub",
  "Reopen issue": "Reopen issue on GitHub",
  "Close PR": "Close PR on GitHub",
  "Reopen PR": "Reopen PR on GitHub",
  "Convert to draft": "Convert PR to draft",
  "Reopen thread": "Reopen review thread",
  "Disable auto-merge": "Disable auto-merge for PR",
  "Edit PR": "Save PR changes",
  "Edit issue": "Save issue changes",
  Merge: "Merge PR",
  Squash: "Squash and merge PR",
  Rebase: "Rebase and merge PR",
  "Ready for review": "Mark ready for review",
  "Read on GitHub": "Mark read on GitHub",
  "Done on GitHub": "Mark done on GitHub",
  "Auto-merge stack": "Enable stack auto-merge",
  "Join queue": "Join merge queue",
  "Leave queue": "Leave merge queue",
  Mute: "Mute on GitHub",
  Unmute: "Unmute on GitHub",
  Subscribe: "Subscribe on GitHub",
  Unsubscribe: "Unsubscribe on GitHub",
}

export function confirmLabel(action: Action, body: string) {
  if (action === "Labels") return body.trim() ? "Update labels" : "Clear labels"
  if (action === "Assignees") return /[^,\s]/.test(body) ? "Update assignees" : "Clear assignees"
  if (action === "Milestone") return body ? "Update milestone" : "Clear milestone"
  return confirmations[action] ?? action
}
