# Amazon Appstore & Vega OS Certification Checklist

Target device: **Fire TV Stick 4K Select** (`armv7`, Vega OS 2.1 / OE 4.0.0, React Native for Vega 0.83)
Package ID: `org.vela.vega`

## Follow-up QA on Fire TV Stick 4K Select

- The lightweight box renderer now calls the same background painter as the full renderer. The Vega host uses its native Expo linear gradient for the header. HDMI captures of the same Cinematic Dune: Part Two hero show readable navigation labels, metadata and synopsis after the fix. The published Google TV build supplied a visual reference with a different hero.
- Pressing Down from Calendar used to abort Vega with a JavaScript exception in the system implementation of `setNativeProps`. Vega now declares that it cannot use imperative view updates. The shared Calendar control paints the same focus outline through React on that host. Hardware Down reached the Month control and left the week grid usable.
- The Calendar toolbar now clears the shell underline in Week and Month on Vega and Google TV. The Month overflow control lives alongside the date, leaving every available event row for a card. On the Vega lab stick, December 6, 13, 20 and January 3 each showed one event card and `+1`. The 1920×1080 Chromium test verifies both toolbar clearance and the one-slot overflow rule. The Google TV viewer returned an empty month.
- The hardware startup probe measured 1.58 s from the return of the launch command to JavaScript entry. Relative to entry, storage settled at 0.20 s, the navigator was ready at 1.04 s, session refresh began at 1.05 s and Home bootstrap began at 2.66 s. Bootstrap headers arrived at 3.46 s and the Home state committed at 4.07 s. Two cold launches with session and Home preloading still missed three seconds. One showed the hero and its focused action about eight seconds after the command returned. The other still showed loading at the end of its eight-second sampling window.
- With the TV opener focus retries, Back from Family Guy Season 2 returned to the series with the Season 2 poster focused on `firetv-vega`.

## Original integrated release candidate

The production VPKG built from main's Vega integration plus the audio and removal-guard fixes passed third-party and ABI validation with Vega SDK 2.0.15159. It is 8,607,777 bytes and has SHA-256 `82c5df76050c7ca32a2785e907f4cc2b86f03ec4238b61d23e819e237d818cea`. The lab ran the same code with a separate package ID so the existing install could stay in place.

| Flow | Result on `firetv-vega` |
| --- | --- |
| Account and navigation | Ether Quick Connect, signed-in relaunch, Home, title, guide and CHROMA 80 tuning worked. Pressing Home during live playback and relaunching reached signed-in Home. Foreground playback resumption and decoder release still need a lifecycle test with media-session telemetry. |
| Audio | Fullscreen output was enabled. An eight-second HDMI capture peaked at −12.7 dBFS during Shrek 2 playback. The lab sink was capture-only and audio was analyzed without monitoring or speaker output. |
| Blu-ray menus and chapters | Shrek 2 displayed its animated top menu. D-pad and Select opened Scenes and started a chapter. Back from chapter playback reached the title with Disc menu focused after the removal-guard fix. Return to the interactive menu failed. Test a known BD-J fixture end to end, including the popup and return from feature playback. |
| Season poster focus | TV Shows → JoJo’s Bizarre Adventure → Stardust Crusaders opened Season 2. Hardware Back returned to the Fire TV launcher. Season poster focus restoration fails on this path. |
| Card trailers | Turned Trailer previews on and held focus on The Fast and the Furious card. The poster stayed visible. The 975 MiB host profile selects the shared lite tier, which disables card previews. Treat card trailers as unavailable on this target until the preview source and concurrent decoder behavior are verified. |
| DVR | CHROMA 80 tuned and paused and resumed. Rewind while playing or paused did not establish a measurable behind-live state or expose Go Live in this run. Recheck on a channel with a confirmed timeshift window and verify the position before seeking, after seeking and after Go Live. |
| Source loss and remux | Source-loss recovery requires an isolated fault-injection source reachable from the device. The stick could not connect to the synthetic fixture endpoint from the lab Wi-Fi. Verify session replacement during playback and verify an Ether HLS plan explicitly marked remux on hardware. |
| HDR and passthrough | The lab's stereo capture path could verify PCM audio. Verify HDR output on an HDR display with signal diagnostics and bitstream passthrough on a compatible receiver. Continue advertising the current H.264/AAC SDR playback profile. |

Before submission, resolve season Back and disc-menu return, and verify the support intended for the first store version. Rerun caption selection, accessibility and remote navigation, background and foreground media ownership, and audio routing for HDMI and Bluetooth on the candidate. Prepare rights-cleared listing screenshots and assets, the privacy disclosure, and the content rating. Submit only after review of the final signed package and store materials. [Amazon pre-submission testing](https://developer.amazon.com/docs/vega/2.0/test-before-submission) · [Media player requirements](https://developer.amazon.com/docs/vega/2.0/media-player-requirements)

## Pre-integration evidence

The checklist below records the earlier device and package results unless a line identifies the integrated candidate.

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
- [x] Integrated candidate enables fullscreen audio and applies user mute and volume commands in `modules/vela-player/src/vega/view.tsx`. HDMI capture verified real audio output.
- [ ] Verify the integrated candidate's mute and volume controls, HDMI and Bluetooth output changes, and media release on backgrounding on supported hardware.
