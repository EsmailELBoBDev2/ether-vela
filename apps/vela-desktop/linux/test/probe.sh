#!/usr/bin/env bash
# Runs `vela-mpv --probe` against real X servers: no compositor (10), an ordinary
# compositor (0), and reported compositors that ignore the X stacking order (12).
# Needs Xvfb, xcompmgr, cc and libx11-dev. Usage: probe.sh <path to vela-mpv>
set -euo pipefail
here=$(dirname "$(realpath "$0")")
helper=$(realpath "$1")
# The host starts the helper with its bundled libraries on this path (linux/host.js).
libraries=$(dirname "$helper")/lib
scratch=$(mktemp -d)
server= owner=
cleanup() {
  [[ -z $owner ]] || kill "$owner" 2>/dev/null || true
  [[ -z $server ]] || kill "$server" 2>/dev/null || true
  rm -rf "${scratch:?}"
}
trap cleanup EXIT

cc -o "$scratch/owner" "$here/compositor-owner.c" -lX11

export DISPLAY=:97
Xvfb :97 -screen 0 640x480x24 >/dev/null 2>&1 & server=$!

expect() {
  local want=$1 label=$2 got=
  # The server and the owner start in the background, so allow them ten seconds.
  for _ in $(seq 100); do
    got=0; LD_LIBRARY_PATH="$libraries" "$helper" --probe || got=$?
    [[ $got = "$want" ]] && { echo "probe: $label -> $got"; return; }
    sleep 0.1
  done
  echo "probe: $label -> $got, want $want" >&2
  exit 1
}
stop_owner() { kill "$owner"; wait "$owner" 2>/dev/null || true; owner=; }

expect 10 'no compositor'
xcompmgr & owner=$!
expect 0 'ordinary compositor'
stop_owner
expect 10 'compositor gone'
check_name() {
  local status=$1 name=$2
  shift 2
  "$scratch/owner" "$name" "$@" >"$scratch/ready" & owner=$!
  for _ in $(seq 100); do
    [[ -s "$scratch/ready" ]] && break
    sleep 0.1
  done
  [[ -s "$scratch/ready" ]] || { echo "compositor owner did not start: $name" >&2; exit 1; }
  expect "$status" "$name ${1:-string}"
  stop_owner
  expect 10 'compositor gone'
}
check_name 0 some-other-compositor
check_name 0 'Hyprlandish :D' utf8
check_name 0 'xwayland-satellite extra'
check_name 12 xwayland-satellite
check_name 12 xwayland-satellite utf8
check_name 12 'Hyprland :D' utf8
check_name 12 'Hyprland nightly'
