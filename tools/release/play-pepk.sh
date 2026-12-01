#!/bin/bash
# Run interactively on homeserver. PEPK prompts for the existing signing passwords.
set -euo pipefail
umask 077
: "${VELA_ANDROID_KEYSTORE:?Source the homeserver signing environment}"
workspace="$HOME/.scratch/vela-build/play/signing"
cd "$workspace"
test -f pepk.jar
test -f encryption_public_key.pem
test ! -e vela-app-signing.zip
temp=$(mktemp -d "$workspace/.pepk.XXXXXXXX")
trap 'rm -f "$temp/vela-app-signing.zip"; rmdir "$temp"' EXIT
java -jar pepk.jar \
  --keystore="$VELA_ANDROID_KEYSTORE" \
  --alias="${VELA_ANDROID_KEY_ALIAS:-vela-upload}" \
  --output="$temp/vela-app-signing.zip" \
  --include-cert \
  --rsa-aes-encryption \
  --encryption-key-path="$workspace/encryption_public_key.pem"
unzip -tq "$temp/vela-app-signing.zip" >/dev/null
install -m 600 "$temp/vela-app-signing.zip" "$workspace/vela-app-signing.zip"
printf '%s\n' "$workspace/vela-app-signing.zip"
