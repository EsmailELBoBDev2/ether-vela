#!/bin/sh
set -eu

app=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
output=${1:-"$PWD/vela-roku.zip"}
case "$output" in /*) ;; *) output="$PWD/$output" ;; esac

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/channel/fonts"
cp "$app/manifest" "$stage/channel/"
cp -R "$app/source" "$app/components" "$stage/channel/"
cp "$app/../vela/assets/fonts/InstrumentSerif-Regular.ttf" "$app/../vela/assets/fonts/OFL.txt" "$stage/channel/fonts/"
(cd "$stage/channel" && zip -q -r "$stage/channel.zip" manifest source components fonts)
unzip -tq "$stage/channel.zip"
mv -f "$stage/channel.zip" "$output"
printf '%s\n' "$output"
