#!/bin/sh
# Backport the MetalFX availability fix without changing the AetherEngine package pin.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
derived=${1:?pass the Xcode DerivedData directory first}
shift

xcodebuild -resolvePackageDependencies -workspace Vela.xcworkspace -scheme Vela \
  -derivedDataPath "$derived" -skipPackageUpdates

checkout="$derived/SourcePackages/checkouts/AetherEngine"
pinned=be269bb8ce92bd983bb9210636accbbc88060b70
patch="$root/modules/vela-player/ios/aetherengine-tvos-metalfx.patch"
if [ "$(git -C "$checkout" rev-parse HEAD)" = "$pinned" ]; then
  if ! git -C "$checkout" apply --reverse --check "$patch" 2>/dev/null; then
    git -C "$checkout" apply "$patch"
  fi
fi

exec xcodebuild -disableAutomaticPackageResolution -skipPackageUpdates "$@"
