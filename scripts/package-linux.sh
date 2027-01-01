#!/bin/sh
# Run on the target Linux architecture with the GTK distribution of NSH.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
out=${1:-$root/build}
mkdir -p "$out"
out=$(cd "$out" && pwd)
cd "$root/desktop"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
nsh package --target linux --format deb --icon Icon.svg -o "$work"
set -- "$work"/gitwatcher_*.deb
arch=$(dpkg-deb -f "$1" Architecture)
version=$(dpkg-deb -f "$1" Version)

# NSH only declares the runtime libraries. Include the GitHub client, WebKitGTK and
# the glibc baseline of this release of NSH as installation dependencies.
dpkg-deb -R "$1" "$work/package"
sed -i -e '/^Depends:/s/libc6 (>= [^)]*)/libc6 (>= 2.39)/' \
       -e '/^Depends:/s/$/, gh, libwebkitgtk-6.0-4/' \
       -e 's/^Description:.*/Description: Desktop inbox for GitHub pull requests, issues and notifications/' \
       "$work/package/DEBIAN/control"
dpkg-deb --root-owner-group -Zgzip -b "$work/package" "$out/$(basename "$1")"
cp "$work/gitwatcher.tar.gz" "$out/gitwatcher-$version-linux-$arch.tar.gz"
