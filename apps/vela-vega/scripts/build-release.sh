#!/usr/bin/env bash
set -euo pipefail

# Reproducible signed Release VPKG build for Vela on Amazon Vega OS (ARMv7, Fire TV Stick 4K Select).
#
# Usage:
#   bash scripts/build-release.sh [--profile <name>] [--build-number <int>] [--build-version <semver>] \
#     [--sign-key <privkey.pem> --sign-cert <cert.pem>] [--skip-reset-cache]
#
# Environment:
#   VEGA_PROFILE            Developer signing profile name (overridden by --profile)
#   VEGA_SIGN_KEY           Optional PEM private key for vpt re-signing (CI release key)
#   VEGA_SIGN_CERT          Optional X.509 certificate for vpt re-signing (CI release cert)

APP_DIR=$(cd "$(dirname "$0")/.." && pwd)
PROFILE="${VEGA_PROFILE:-}"
BUILD_NUMBER=""
BUILD_VERSION=$(node -p "require(process.argv[1]).version" "$APP_DIR/../vela/package.json")
SIGN_KEY="${VEGA_SIGN_KEY:-}"
SIGN_CERT="${VEGA_SIGN_CERT:-}"
RESET_CACHE=1

while [[ $# -gt 0 ]]; do
  case "$1" in
    --profile) PROFILE="$2"; shift 2 ;;
    --build-number) BUILD_NUMBER="$2"; shift 2 ;;
    --build-version) BUILD_VERSION="$2"; shift 2 ;;
    --sign-key) SIGN_KEY="$2"; shift 2 ;;
    --sign-cert) SIGN_CERT="$2"; shift 2 ;;
    --skip-reset-cache) RESET_CACHE=0; shift ;;
    -h|--help)
      sed -n '3,14p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
  esac
done

command -v vega >/dev/null 2>&1 || { echo "Error: 'vega' CLI not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "Error: 'node' not found on PATH" >&2; exit 1; }

cd "$APP_DIR"

# The SDK rewrites the source manifest while resolving native module dependencies.
original_manifest=$(mktemp)
cp manifest.toml "$original_manifest"
restore_manifest() {
  cp "$original_manifest" "$APP_DIR/manifest.toml"
  rm -f "$original_manifest"
}
trap restore_manifest EXIT

echo "==> [1/6] Auditing release preconditions"
node -e '
  const fs = require("node:fs");
  const lab = JSON.parse(fs.readFileSync("lab-build.json", "utf8"));
  const forbidden = ["server", "returnTo", "startRoutes", "probeMedia"];
  for (const key of forbidden) {
    if (lab[key]) {
      console.error(`Refusing release build: lab-build.json sets forbidden lab override "${key}"`);
      process.exit(1);
    }
  }
  const manifest = fs.readFileSync("manifest.toml", "utf8");
  for (const required of [
    "icon = \"@image/vela_icon_512.png\"",
    "com.amazon.gipc.uuid.*",
    "com.amazon.media.server",
    "com.amazon.audio.system",
    "com.amazon.devconf.privilege.accessibility",
    "/com.amazon.kepler.security@IKeplerSecurityModule",
    "/com.amazon.kepler.keystore@IKeystoreModule",
    "/com.amazon.kepler.crypto@ICrypto",
  ]) {
    if (!manifest.includes(required)) {
      console.error(`Refusing release build: manifest.toml missing ${required}`);
      process.exit(1);
    }
  }
  for (const disallowed of [
    "com.amazon.keyvault.privilege.access",
    "com.amazon.kepler.keyvault.service.main",
  ]) {
    if (manifest.includes(disallowed)) {
      console.error(`Refusing release build: manifest.toml must not request 1P ${disallowed}`);
      process.exit(1);
    }
  }
  for (const asset of [
    "assets/image/vela_icon_512.png",
    "assets/store/app-icon-512.png",
    "assets/store/app-icon-114.png",
    "assets/store/tv-banner-1280x720.png",
    "assets/store/tv-background-1920x1080.png",
  ]) {
    if (!fs.existsSync(asset)) {
      console.error(`Refusing release build: missing store/package asset ${asset}`);
      process.exit(1);
    }
  }
'

echo "==> [2/6] Preparing pinned Amazon-patched Shaka runtime"
bash scripts/prepare-shaka.sh

echo "==> [3/6] Building native VelaKeystore TurboModule (armv7 Release)"
(
  cd "$APP_DIR/native/vela-keystore"
  vega build -t armv7 -b Release
)
KEYSTORE_SO="$APP_DIR/native/vela-keystore/dist/kepler/armv7-release/lib/libVelaKeystore.so"
if [[ ! -f "$KEYSTORE_SO" ]]; then
  echo "Error: expected native keystore library at $KEYSTORE_SO" >&2
  exit 1
fi

echo "==> [4/6] Building signed Release VPKG (armv7)"
npx react-native build-vega --target armv7 --build-type Release --max-workers 4 --use-system-js-bundles true \
  $([[ "$RESET_CACHE" -eq 1 ]] && echo "--reset-cache") \
  $([[ -n "$PROFILE" ]] && echo "--profile" "$PROFILE") \
  --build-version "$BUILD_VERSION" \
  $([[ -n "$BUILD_NUMBER" ]] && echo "--build-number" "$BUILD_NUMBER")

VPKG="$APP_DIR/build/armv7-release/vela-vega_armv7.vpkg"
if [[ ! -f "$VPKG" ]]; then
  echo "Error: expected VPKG at $VPKG" >&2
  exit 1
fi

if [[ -n "$SIGN_KEY" || -n "$SIGN_CERT" ]]; then
  if [[ -z "$SIGN_KEY" || -z "$SIGN_CERT" ]]; then
    echo "Error: both --sign-key and --sign-cert must be provided together" >&2
    exit 1
  fi
  echo "==> [5/6] Re-signing VPKG with release certificate"
  SIGNED_TMP="${VPKG}.signed"
  vega exec vpt sign -r "$VPKG" "$SIGN_KEY" "$SIGN_CERT" "$SIGNED_TMP"
  mv "$SIGNED_TMP" "$VPKG"
else
  echo "==> [5/6] Using Vega build signing profile (${PROFILE:-default})"
fi

echo "==> [6/6] Validating VPKG (vpt validate, info, signature, sha256)"
vega exec vpt validate --validate-third-party "$VPKG"
vega exec vpt info --json "$VPKG" > "$APP_DIR/build/armv7-release/vpkg-info.json"

# Verify libVelaKeystore.so, app icon, and package signature are embedded in the VPKG.
VPKG_CONTENTS=$(vega exec vpt show-contents "$VPKG")
for expected in "libVelaKeystore.so" "vela_icon_512.png" "meta-info/signature/digest.sig"; do
  echo "$VPKG_CONTENTS" | grep -q "$expected" || {
    echo "Error: $expected missing from VPKG!" >&2
    exit 1
  }
done

# A VPKG is a zstd tar. Without Shaka the app installs and opens but cannot play adaptive video, so look for it in the bundle.
if [[ "$(tar -xOf "$VPKG" bundle/index.bundle | grep -acF UNABLE_TO_GUESS_MANIFEST_TYPE)" -eq 0 ]]; then
  echo "Error: the VPKG does not contain the Shaka player" >&2
  exit 1
fi

(
  cd "$(dirname "$VPKG")"
  sha256sum "$(basename "$VPKG")" | tee "$(basename "$VPKG").sha256"
)
echo "Release VPKG ready: $VPKG ($(wc -c < "$VPKG") bytes)"
