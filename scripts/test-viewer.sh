#!/bin/sh
# Exercise the real WebKit bridge. The platform-independent NSH runner has no DOM.
set -eu
cd "$(dirname "$0")/../desktop"
nsh test Demo.tsx --target "${1:-macos}" --headless <<'EOF'
await app.press("Code")
await app.press("Open diff")
await app.waitFor("id:review-ready", {timeout:12000})
await app.press("Mark reviewed")
await app.waitFor("Unmark file")
await app.press("Basic view")
await app.waitFor("Unmark section")
await app.press("Tree view")
await app.waitFor("id:review-ready", {timeout:12000})
await app.press("id:item-studio/tools#142")
await app.press("Code")
await app.press("Open diff")
await app.press("Basic view")
await app.press("Mark reviewed")
await app.press("text:src/timing.ts")
await app.press("Mark reviewed")
await app.press("Reviewed")
await app.press("Tree view")
await app.waitFor("id:review-ready", {timeout:12000})
await app.press("Unmark file")
await app.waitFor("1 / 2 reviewed")
await app.waitFor("id:review-ready", {timeout:12000})
await app.press("Unmark file")
await app.waitFor("No reviewed files.")
await app.press("Reviewed")
await app.waitFor("id:review-ready", {timeout:12000})
EOF
