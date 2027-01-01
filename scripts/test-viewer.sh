#!/bin/sh
# Exercise the real WebKit bridge. The platform-independent NSH runner has no DOM.
set -eu
cd "$(dirname "$0")/../desktop"
nsh test Demo.tsx --target "${1:-macos}" --headless <<'EOF'
await app.press("Changes 1")
await app.waitFor("id:review-ready", {timeout:12000})
await app.press("Mark reviewed")
await app.waitFor("Unmark file")
await app.press("Basic view")
await app.waitFor("Unmark section")
await app.press("Tree view")
await app.waitFor("id:review-ready", {timeout:12000})
EOF
