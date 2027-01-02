import type { ThemeName } from "./colors"

// Send the resolved appearance because WebKit's system preference can differ from NSH's.
export type ReviewPage = {
  scheme: "light" | "dark"
  theme: ThemeName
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
