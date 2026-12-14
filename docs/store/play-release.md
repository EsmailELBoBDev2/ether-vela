# Vela Google Play test releases

## Build and targeting

On homeserver, use the ordinary Android release toolchain and signing environment from a checkout of this branch. Both AABs use `app.ether.vela`. The phone code is the base Android versionCode from app.json. TV adds 1,000,000. Increase the base on every release, within 1–999,999. The 0.2.87 codes are 2087 and 1002087.

```bash
umask 077
export PATH="$HOME/.bun/bin:$PATH"
export VELA_NATIVE_LOCK="$HOME/.bb/thread-storage/vela-orch/native.lock"
flock "$VELA_NATIVE_LOCK" bash -c '
  set -e
  set -a
  source "$HOME/.scratch/vela-build/signing/vela-upload.env"
  set +a
  out="$HOME/.scratch/vela-build/play/v0.2.87"
  tools/android-release.sh --phone --play "$out"
  tools/android-release.sh --play "$out"
'
```

Use bundletool 1.18.3 under `~/.scratch/vela-build/play/tools/bundletool.jar` to run `validate --bundle=PATH` and `dump manifest --bundle=PATH --module=base` on each bundle. Phone declares optional leanback, requires a touchscreen and has a standard launcher. TV requires leanback, makes touchscreen optional, and has a Leanback launcher and banner. Requiring a touchscreen filters typical TV hardware. Select a **dedicated Android TV** form factor track in Console to keep separate Play audiences, including for any touchscreen-capable TV. Check device eligibility per artifact in the Console after the authorized first upload. [Dedicated form-factor tracks](https://support.google.com/googleplay/android-developer/answer/13295490)

### Verified 0.2.87 artifacts

The files are under `/home/braedon/.scratch/vela-build/play/v0.2.87/` on homeserver, with a `SHA256SUMS` file alongside them.

| File | versionCode | SHA-256 |
| --- | ---: | --- |
| `Vela-0.2.87-android.aab` | 2087 | `6d1d8f049bd187a18045b553ae9626c4e9c2c44b3a2dd5a0854fdea394aa6403` |
| `Vela-0.2.87-androidtv.aab` | 1002087 | `afa7d3cea84410e90633cd85f2b48778b8aee45b9329ed76d650d85f103a5081` |

Bundletool validated both artifacts and confirmed target SDK 36 and the form-factor flags. The native manifests and embedded Expo configs agree on the version codes. Both AAB signatures verified and matched the corresponding GitHub release APK certificates.

TV testers moving from the lower-code GitHub APK gain a higher versionCode on the first Play build. Moving back to the existing lower-code TV APK series then requires an uninstall. For phone users already on 2087, use the first higher phone code to test automatic updates.

## Play App Signing

1. In Console create or open Vela. In **App integrity → App signing**, or while preparing the first release, choose **Change app signing key → Export and upload a key from Java keystore**. Download the PEPK JAR and the Console's encryption public key for this enrollment. [Google's signing instructions](https://developer.android.com/studio/publish/app-signing#enroll)
2. On homeserver, create `~/.scratch/vela-build/play/signing` with mode 700. Put the two Console downloads there as `pepk.jar` and `encryption_public_key.pem`, both mode 600. Keep the keystore, signing environment and resulting ZIP on homeserver. Use the Console's command for the downloaded PEPK version if it differs from the RSA/AES invocation below.
3. Run from the checkout on homeserver, entering the existing store/key passwords only at PEPK's interactive prompts.

   ```bash
   umask 077
   source "$HOME/.scratch/vela-build/signing/vela-upload.env"
   tools/release/play-pepk.sh
   ```

   The helper uses `java -jar pepk.jar --keystore="$VELA_ANDROID_KEYSTORE" --alias="${VELA_ANDROID_KEY_ALIAS:-vela-upload}" --output=PATH --include-cert --rsa-aes-encryption --encryption-key-path=PATH` and installs the ZIP at `~/.scratch/vela-build/play/signing/vela-app-signing.zip` with mode 600. The Console export depends on its encryption public key.
4. When authorized, submit the encrypted ZIP directly to Play Console from homeserver. Verify the Console's **app signing certificate** SHA-256 against the signer SHA-256 of the published GitHub APK (use `apksigner verify --print-certs` locally on homeserver). Ensure Play recognizes the existing AAB signer as the **upload certificate** as well. Compare fingerprints on the host.

## First authorized upload and subsequent releases

Complete package setup in Console. Google documents a Console seed upload before the Edits API can modify a new app. Upload the first phone bundle by hand to Internal testing after selecting the existing key. The script can then reuse the Console-seeded phone bundle if its SHA-256 matches the local file. Use new version codes whenever the bundle bytes change and avoid concurrent Console edits. In **Test and release → Setup → Advanced settings → Form factors**, add Android TV. Upload the TV screenshot and banner in Store listings, then return to **Manage → Releases**, choose **Use a dedicated release track for Android TV**, opt in and save. Configure the testers and opt-in links for both tracks. [Edits API prerequisites](https://developers.google.com/android-publisher/edits) · [Track IDs](https://developers.google.com/android-publisher/tracks)

```bash
VELA_PLAY_SERVICE_ACCOUNT=/path/to/service-account.json \
  bun tools/release/play.ts --dry-run \
  --phone ~/.scratch/vela-build/play/v0.2.87/Vela-0.2.87-android.aab \
  --tv ~/.scratch/vela-build/play/v0.2.87/Vela-0.2.87-androidtv.aab
```

The service account needs app-scoped access to manage testing releases. Run `bun tools/release/play.ts --list-tracks` with the same environment to list the actual track IDs in a temporary edit. The default targets are `internal` and `alpha`. When dedicated Android TV tracks exist, each default-form-factor target is paired with its `tv:` counterpart. Use `--track alpha --tv-track <alias>` when the TV track uses a different alias. Use `--track tv:alpha --tv <path>` to release only the TV bundle. Without dedicated TV tracks, both bundles use the selected shared tracks. The script checks that all target tracks exist before uploading and applies English release notes from the matching GitHub tag, capped at 500 characters. A dry run uploads to a real edit and deletes it after validation. When authorized to publish the test release, omit `--dry-run` to commit.

## Store listing edit

Run `bun tools/release/play-listing.ts --dry-run` with `VELA_PLAY_SERVICE_ACCOUNT` set to the authorized service account JSON path. The service account needs the app-scoped **Manage store presence** permission. The script validates the English (United States) copy and artwork in a temporary edit, then discards it. Omit `--dry-run` to commit the listing and use `--verify` to read back the copy and image digests. The listing command does not change tracks or bundles. Finish and save any open Console edit before running the command. [Play listing API](https://developers.google.com/android-publisher/api-ref/rest/v3/edits.listings) · [Play image API](https://developers.google.com/android-publisher/api-ref/rest/v3/edits.images)
