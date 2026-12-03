# Amazon Appstore & Vega OS Certification Checklist

Target device: **Fire TV Stick 4K Select** (`armv7`, Vega OS 2.1 / OE 4.0.0, React Native for Vega 0.83)
Package ID: `org.vela.vega`

The device and package results below describe the pre-integration Vega build.

## 1. Package Manifest & Compatibility Contract

- [x] `manifest.toml` declares `schema-version = 1`, `[os.version] min = "2.0" / target = "2.0"`, and `[[needs.module]] id = "/com.amazon.vega.os@IVega_1_2"`.
- [x] Launcher icon declared (`icon = "@image/vela_icon_512.png"`) and bundled inside the VPKG (`assets/image/vela_icon_512.png`, 512×512 PNG).
- [x] Media playback and security modules/services declared under `[wants]` and `[offers]` (3P-only; zero 1P privileges):
  - `com.amazon.gipc.uuid.*` (both `[wants.service]` and `[offers.service]`)
  - `com.amazon.media.server`, `com.amazon.mediabuffer.service`, `com.amazon.mediatransform.service`, `com.amazon.media.playersession.service`, `com.amazon.mediametrics.service`
  - `com.amazon.audio.stream`, `com.amazon.audio.control`, `com.amazon.audio.system`
  - `[[wants.privilege]] id = "com.amazon.devconf.privilege.accessibility"`
  - `[[wants.module]] id = "/com.amazon.kepler.net.net_manager@INetManager"`
  - `[[wants.module]] id = "/com.amazon.kepler.security@IKeplerSecurityModule"`
  - `[[wants.module]] id = "/com.amazon.kepler.keystore@IKeystoreModule"`
  - `[[wants.module]] id = "/com.amazon.kepler.crypto@ICrypto"`
- [x] Interactive component `org.vela.vega.main` declares `launch-type = "singleton"` and `categories = ["com.amazon.category.main", "com.amazon.category.kepler.media"]`.
- [x] `vega exec vpt validate --validate-third-party build/armv7-release/vela-vega_armv7.vpkg` passed with 0 errors and `ABI validation passed!` (8,353,443 bytes; SHA-256 `88b114d1171d72f7349da95d9c63f0fa604d20e2b327461b2366a10bdd722f11`).
- [x] `vega exec vpt show-contents` verified embedded `libVelaKeystore.so`, `vela_icon_512.png`, and `meta-info/signature/digest.sig`; `vpt info` metadata archived alongside build artifacts (`build/armv7-release/vpkg-info.json`).

## 2. Production Server Configuration & Credentials

- [x] `lab-build.json` is empty (`{}`) in source control; `scripts/build-release.sh` and `.github/workflows/vega-release.yml` refuse release builds if `server`, `returnTo`, `startRoutes`, or `probeMedia` are set or if 1P keyvault entries appear in `manifest.toml`.
- [x] First-run production build launches into standalone Connect flow (verified on `firetv-vega`: viewer enters server via Vela's TV keyboard and signs in via Quick Connect `Use a code`).
- [x] Session tokens and saved server credentials are encrypted with AES-256-GCM + per-key AAD binding (`v1:<iv>:<ciphertext+tag>`) by the native `VelaKeystore` TurboModule (`native/vela-keystore`):
  - Probes Vega OS private/TEE keystores first (`getMostSecurePrivateKeystore`, `getPrivateKeystore(TEE)`, `getFastestPrivateKeystore`) so future 3P TEE support activates automatically.
  - **Software-only fallback on Vega OS 2.1 (NOT hardware-backed):** On Vega OS 2.1, 3P private keystores return `NotSupportedError` and `keyvault` is 1P-only. `VelaKeystore` falls back to software-only OS `ICrypto` (`/com.amazon.kepler.crypto`, AES-256-GCM + CSPRNG) using a random 256-bit key stored on device inside the app's private data directory provided at runtime via `@amazon-devices/expo-file-system` `documentDirectory` (`<appPrivateDataDir>/vela-keystore/<alias>.key`, `0700`/`0600`, `backend: "icrypto-software-fallback"`, `hardwareBacked: false`). This fallback protects credentials at rest with per-key authenticated encryption inside the app sandbox, **not** hardware-backed TEE storage.
- [x] Fail-closed guarantee: verified via unit tests and on device — if the private data directory is unconfigured/invalid or keystore initialization/sealing fails, secrets remain strictly in memory and are never written in plaintext to `AsyncStorage`.
- [x] Cold force-stop + relaunch on `firetv-vega` verified: `VelaKeystore` unseals encrypted credentials from `<appPrivateDataDir>/vela-keystore` (`cool_app_launch_time: 812 ms`) and automatically restores the signed-in Cinematic Home session without re-entering credentials.

## 3. Remote Control, Focus & Back Navigation

- [x] Vega declares host TV capabilities (`tvFocus: 'guided'`, `tvKeyboard: true`) via `@vela/skin/src/tv-focus` (zero platform-name branches in shared skin/app code; guarded by `packages/skin/test/tv-focus.test.ts`).
- [x] Vega `HWEvent` media and channel keys normalized (`playpause` -> `playPause`, `skip_forward` -> `fastForward`, `skip_backward` -> `rewind`, `channel_up/down` -> `channelUp/Down`).
- [x] Held D-pad keys (`longUp/Down/Left/Right`) and held `rewind`/`fastForward` scrub events synthesized cleanly with release tracking.
- [x] Initial and return focus verified on `firetv-vega` with Cinematic (`cinematic-doc`):
  - Connect (`SERVER ADDRESS`) + Vela TV keyboard (`tvKeyboard: true`).
  - Cinematic Home (`Resume`) -> `up` reaches top navigation bar (`Home` -> `Movies` -> `Live TV` -> Profile menu with focus memory).
  - Profile menu opens with `Switch profile` focused; Back closes the menu and restores focus to the profile trigger.
  - Shelf card (`2 Fast 2 Furious`) -> `/title/[id]` opens with `Play` focused; Back dismisses the overlay and restores focus to `2 Fast 2 Furious` while keeping the underlying section mounted.
  - Live TV Guide opens with channel 1 (`CHROMA 80` / `The Love Boat`) focused.
- [x] Hardware Back dismisses player chrome, closes menus/overlays, pops detail/section routes, and at the root delegates cleanly to `BackHandler.exitApp()` (verified on `firetv-vega` before integration). The integrated host uses the shared exit-confirmation preference.

## 4. Media Lifecycle & Live TV

- [x] `AppState` transition out of `'active'` (Home button / screen saver / sleep) pauses playback, destroys the Shaka adaptive player, and calls `VideoPlayer.deinitialize()` immediately to release hardware media decoders and audio focus.
- [x] Returning to `'active'` re-initializes the player and resumes VOD at the held position (or Live TV at the live edge).
- [x] Live TV guide navigation, channel tuning, Shaka live-edge join (`startTime = null`), sliding-window `Snapshot['live']` (`windowStartSeconds`, `liveEdgeSeconds`, `driftSeconds`, `isLive`), DVR/timeshift seek clamping with out-of-window server seek delegation, and Go Live (`catchUp`) implemented and unit-tested.
- [x] Captions rendered via scoped WebVTT sidecars (`VegaCaptions`) with burn-in fallback for image subtitles.
- [x] On-device verification on `firetv-vega` (strictly muted):
  - Cinematic Live TV Guide rendered full EPG grid (`1 CHROMA 80`, `2 RIOT 90`, `3 ORBIT 00`, `4 SHIFT 10`, sports channels) with D-pad navigation.
  - Fullscreen Live TV tuning on `1 · CHROMA 80` initialized `W3CMedia` MSE and rendered advancing muted 1080p video frames with `• LIVE` badge and muted indicator (`3 seconds behind live` + `Go live` control).
  - DVR/timeshift seek (`rewind`) scrubbed smoothly within the live buffer, and Back dismissed player chrome and exited cleanly.
  - Pressing `Home` cleanly released the foreground media session (`display decoded session status: not engaged ? true`) and relaunching resumed cleanly.

## 5. Store Assets & Submission

- [x] `assets/image/vela_icon_512.png` (512×512 PNG)
- [x] `assets/store/app-icon-512.png` (512×512 PNG)
- [x] `assets/store/app-icon-114.png` (114×114 PNG)
- [x] `assets/store/tv-banner-1280x720.png` (1280×720 PNG)
- [x] `assets/store/tv-background-1920x1080.png` (1920×1080 PNG)
- [ ] Amazon Developer Console: create app listing, attach screenshots (1920×1080 HDMI captures), upload signed `vela-vega_armv7.vpkg`, complete content rating & privacy questionnaire, and submit for Appstore review.
- [ ] Note before public store submission: enable user-controlled audio output in `modules/vela-player/src/vega/view.tsx` (currently muted for lab testing) once unmuted HDMI audio verification is signed off on dedicated hardware.
