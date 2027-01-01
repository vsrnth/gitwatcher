// Only the current patch, file summaries and review markers cross into WebKit.
export type ReviewPage = {
  files: {
    path: string
    status: string
    additions: number
    deletions: number
    reviewed: boolean
  }[]
  path: string
  previous?: string
  patch?: string
  sections: { reviewed: boolean; visible: boolean }[]
  readOnly: boolean
  selection?: { section: number; side: "LEFT" | "RIGHT"; start: number; end: number }
}
