#!/usr/bin/env bash
# Runs `vela-mpv --probe` against real X servers: no compositor (10), an ordinary
# compositor (0), and a compositor owner named as xwayland-satellite names itself (12).
# Needs Xvfb, xcompmgr, cc and libx11-dev. Usage: probe.sh <path to vela-mpv>
set -euo pipefail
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

cat > "$scratch/owner.c" <<'C'
#include <X11/Xatom.h>
#include <X11/Xlib.h>
#include <string.h>
#include <unistd.h>
int main(int argc, char **argv) {
    Display *d=XOpenDisplay(NULL); if (!d || argc!=2) return 1;
    Window w=XCreateSimpleWindow(d,DefaultRootWindow(d),0,0,1,1,0,0,0);
    XChangeProperty(d,w,XInternAtom(d,"_NET_WM_NAME",False),XA_STRING,8,PropModeReplace,(unsigned char *)argv[1],strlen(argv[1]));
    XSetSelectionOwner(d,XInternAtom(d,"_NET_WM_CM_S0",False),w,CurrentTime);
    XSync(d,False);
    for (;;) pause();
}
C
cc -o "$scratch/owner" "$scratch/owner.c" -lX11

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
"$scratch/owner" some-other-compositor & owner=$!
expect 0 'named compositor'
stop_owner
"$scratch/owner" xwayland-satellite & owner=$!
expect 12 'xwayland-satellite'
