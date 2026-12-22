#!/usr/bin/env bash
# Launches a packaged Vela the way desktops do and checks the window that opens.
# Needs Xvfb, xcompmgr, cc, libx11-dev and Node 22+. Usage: launch-smoke.sh <label> <Vela command> <evidence folder>
set -euo pipefail
here=$(dirname "$(realpath "$0")")
label=$1 app=$(realpath "$2") evidence=$(realpath "$3")
scratch=$(mktemp -d)
server= owner= vela=
stop() { [[ -z $1 ]] || { kill -- "$1" 2>/dev/null || true; wait "${1#-}" 2>/dev/null || true; }; }
cleanup() {
  if [[ -n $vela ]]; then stop_vela; fi
  stop "$owner"; stop "$server"
  rm -rf "${scratch:?}"
}
trap cleanup EXIT
cc -o "$scratch/owner" "$here/compositor-owner.c" -lX11
Xvfb :98 -screen 0 1280x800x24 +extension GLX >/dev/null 2>&1 & server=$!
export DISPLAY=:98
sleep 2

port=9333
# Vela can start itself again under X11 (linux/ozone.js); that copy leaves the process group.
stop_vela() {
  local relaunched
  relaunched=$(ss -Hltnp "sport = :$port" | sed -nE 's/.*pid=([0-9]+).*/\1/p' | head -n 1)
  stop "-$vela"
  if [[ -n $relaunched ]]; then kill "$relaunched" 2>/dev/null || true; fi
  vela=
}

# run <case> <compositor command> <native yes|no> <x11 flag yes|no> [VAR=value ...]
run() {
  local name=$1 compositor=$2 native=$3 flag=$4; shift 4
  local log="$evidence/$label-$name.log"
  port=$((port + 1))
  $compositor & owner=$!
  sleep 1
  setsid env VELA_DEBUG_PORT=$port VELA_DATA_DIR="$scratch/$name" "$@" "$app" >"$log" 2>&1 & vela=$!
  node "$here/launch-page.mjs" $port "$native" "$evidence/$label-$name.png" || { tail -40 "$log"; exit 1; }
  # The browser process is the one without a --type switch.
  local browser found=no
  browser=$(ps -eo args= | grep -E '(^|/)vela( |$)' | grep -v -e '--type=' -e "$scratch" -e launch-smoke | head -n 1)
  if [[ $browser == *--ozone-platform=x11* ]]; then found=yes; fi
  [[ $found = "$flag" ]] || { echo "$label $name: X11 flag $found, want $flag: $browser" >&2; exit 1; }
  if grep -q 'restarting under X11' "$log"; then echo "relaunched itself" >"$evidence/$label-$name.relaunched"; fi
  echo "$label $name: ok (native $native, X11 flag $found)"
  stop_vela
  stop "$owner"; owner=
  sleep 1
}

run x11 xcompmgr yes no
# A Wayland session with XWayland: the window must open under X11 (#222).
run wayland xcompmgr yes yes WAYLAND_DISPLAY=wayland-smoke
# xwayland-satellite would draw the video over the controls, so the browser player is used (#223).
run satellite "$scratch/owner xwayland-satellite" no no
