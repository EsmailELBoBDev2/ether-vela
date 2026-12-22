#!/usr/bin/env bash
set -euo pipefail

app=$(cd "$(dirname "$0")/.." && pwd)
target="$app/dist/shaka"
# A placeholder runtime.js (typecheck and test runs write one) is not a prepared runtime.
if [[ -s "$target/shaka-player.compiled.js" ]] && grep -q 'shaka-player.compiled' "$target/runtime.js" 2>/dev/null; then exit 0; fi

# The pinned Closure Compiler is Java 21 bytecode. An older Java fails later, with
# "Failed to strip whitespace from wrapper".
java_major=$(java -version 2>&1 | sed -nE 's/.*version "([0-9]+).*/\1/p' | head -n 1)
if [[ ! "$java_major" =~ ^[0-9]+$ || "$java_major" -lt 21 ]]; then
  echo "Building Shaka needs Java 21 or newer on PATH (found ${java_major:-none})" >&2
  exit 1
fi

scratch="${VELA_VEGA_SCRATCH_DIR:-$HOME/.scratch/tmp/${BB_THREAD_ID:-vela-vega}}"
mkdir -p "$scratch"
work=$(mktemp -d "$scratch/shaka.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
cd "$work"

archive=shaka-rel-v4.16.13-r1.2-devices_scope.tar.gz
curl --fail --silent --show-error --location "https://amzndevresources.com/vega/media-player/$archive" -o "$archive"
printf '%s  %s\n' 1c06ca1c8502680f2e41609f7feb7483b5a16a78ec670e71a17eb3813e17d120 "$archive" | shasum -a 256 -c
tar --exclude='._*' -xzf "$archive"
git clone --depth 1 --branch v4.16.13 https://github.com/shaka-project/shaka-player.git
cd shaka-player
if [[ "$(git rev-parse HEAD)" != 969d23b040e5e2e19e06d99d27ff6ad2c24fc45f ]]; then
  echo 'Unexpected Shaka v4.16.13 revision' >&2
  exit 1
fi
git -c user.name='Vela Vega build' -c user.email=build@vela.invalid am -3 ../shaka-rel/shaka-patch/*.patch
python3 build/build.py --mode release --name compiled --skip-ts +@complete -@ui

mkdir -p "$target"
cp dist/shaka-player.compiled.js LICENSE "$target/"
cp ../shaka-rel/src/polyfills/{DocumentPolyfill,ElementPolyfill,TextDecoderPolyfill,W3CMediaPolyfill,MiscPolyfill}.ts "$target/"
# The SDK's 2.3.5 export is capitalized.
python3 - "$target/W3CMediaPolyfill.ts" <<'PYTHON'
import pathlib
import sys

polyfill = pathlib.Path(sys.argv[1])
polyfill.write_text(polyfill.read_text().replace("sourcebufferimpl", "SourceBufferImpl"))
PYTHON
cat > "$target/runtime.js" <<'JS'
import Document from './DocumentPolyfill';
import Element from './ElementPolyfill';
import TextDecoder from './TextDecoderPolyfill';
import W3CMedia from './W3CMediaPolyfill';
import Misc from './MiscPolyfill';

Document.install();
Element.install();
TextDecoder.install();
W3CMedia.install();
Misc.install();

const shaka = require('./shaka-player.compiled');
shaka.polyfill.installAll();
export default shaka;
JS
