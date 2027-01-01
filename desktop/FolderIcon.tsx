import { Canvas, Path2D, fontScale } from "nsh"
import { colors } from "./ui"

// SVG paths on a 16-point grid. The first path is the silhouette, the
// optional second path keeps interior details legible against an active fill.
const circle = "M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0Z"
const icons = {
  Inbox: ["M1.5 9 4 3h8l2.5 6v4h-13Z", "M1.5 9H6l1 1.5h2L10 9h4.5"],
  Comments: ["M4 2.5h8q2 0 2 2v5q0 2-2 2H7L3 14v-2.7q-1-.5-1-1.8v-5q0-2 2-2Z", "M5 6h6M5 8.5h4"],
  Mentions: ["M11.5 13A6.2 6.2 0 1 1 14 8c0 4-4 4-4 1V5.5M10 8a2.4 2.4 0 1 1-4.8 0 2.4 2.4 0 1 1 4.8 0"],
  "Review requests": ["M1 7.5Q8-3 15 7.5Q8 18 1 7.5Z", "M10 7.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0"],
  "My pull requests": [
    "M3.5 6v4M5 4a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0M5 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0M14 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0M12.5 10V6q0-2-2-2H8m2-2L8 4l2 2",
  ],
  Watching: ["M7 14h2M2 11.5h12l-1.5-2V7a4.5 4.5 0 0 0-9 0v2.5Z"],
  Saved: ["M3.5 2h9v12L8 11l-4.5 3Z"],
  Snoozed: [circle, "M8 4.5V8l2.5 1.5"],
  "GitHub unread": ["M2 3.5h12v9H2Z", "M2 4l6 5 6-5"],
  Muted: ["M2 2l12 12M6.5 3a4.5 4.5 0 0 1 6 4v1.5M3.5 6v3.5L2 11.5h9M7 14h2"],
  Done: [circle, "M5 8l2 2 4-4"],
  "All activity": ["M1.5 8h3l2-6 3 12 2-6h3"],
  "My issues": [circle, "M8 5v3M8 11v.1"],
  Later: ["M2 4h5q5 0 5 5v4m-3-3 3 3 3-3"],
  Hidden: ["M2 2l12 12M3.5 5.5 1 8q4 6 9 4M6 4q5-2 9 4l-2 2"],
} as const
type Folder = keyof typeof icons
export const folders = Object.keys(icons) as Folder[]

export function FolderIcon(p: { name: Folder; active: boolean; label?: string }) {
  const size = () => 16 * Math.max(1, fontScale())
  return (
    <Canvas
      style={{ width: size(), height: size(), flexShrink: 0 }}
      accessibilityLabel={p.label}
      accessible={!!p.label}
      draw={(ctx, { width }) => {
        const [shape, detail] = icons[p.name]
        const path = new Path2D(shape)
        const filled = p.active && shape.endsWith("Z")
        ctx.scale(width / 16, width / 16)
        ctx.lineCap = "round"
        ctx.lineJoin = "round"
        ctx.lineWidth = p.active ? 2 : 1.5
        ctx.strokeStyle = colors().accent
        if (filled) {
          ctx.fillStyle = colors().accent
          ctx.fill(path)
        }
        ctx.stroke(path)
        if (detail) {
          ctx.lineWidth = 1.5
          ctx.strokeStyle = filled ? colors().onAccent : colors().accent
          ctx.stroke(new Path2D(detail))
        }
      }}
    />
  )
}
