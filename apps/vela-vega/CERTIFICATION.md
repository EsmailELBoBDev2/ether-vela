# Amazon Appstore & Vega OS Certification Checklist

Target device: **Fire TV Stick 4K Select** (`armv7`, Vega OS 2.x, React Native for Vega 0.83 / OE 4.0.0)
Package ID: `org.vela.vega`

## 1. Package Manifest & Compatibility Contract

- [x] `manifest.toml` declares `schema-version = 1`, `[os.version] min = "2.0" / target = "2.0"`, and `[[needs.module]] id = "/com.amazon.vega.os@IVega_1_2"`.
- [x] Launcher icon declared (`icon = "@image/vela_icon_512.png"`) and bundled inside the VPKG (`assets/image/vela_icon_512.png`, 512×512 PNG).
- [x] Media playback services declared under `[wants]` and `[offers]`:
  - `com.amazon.gipc.uuid.*` (both `[wants.service]` and `[offers.service]`)
  - `com.amazon.media.server`, `com.amazon.mediabuffer.service`, `com.amazon.mediatransform.service`, `com.amazon.media.playersession.service`, `com.amazon.mediametrics.service`
  - `com.amazon.audio.stream`, `com.amazon.audio.control`, `com.amazon.audio.system`
  - `[[wants.privilege]] id = "com.amazon.devconf.privilege.accessibility"`
  - `[[wants.module]] id = "/com.amazon.kepler.net.net_manager@INetManager"`
  - `[[wants.module]] id = "/com.amazon.kepler.security@IKeplerSecurityModule"`
- [x] Interactive component `org.vela.vega.main` declares `launch-type = "singleton"` and `categories = ["com.amazon.category.main", "com.amazon.category.kepler.media"]`.
- [ ] `vega exec vpt validate --validate-third-party build/armv7-release/vela-vega_armv7.vpkg` passes with 0 errors (verified during release build).
- [ ] `vega exec vpt verify build/armv7-release/vela-vega_armv7.vpkg` passes with valid signature.
- [ ] `vega exec vpt stability-report build/armv7-release/vela-vega_armv7.vpkg` archived with build artifacts.

## 2. Production Server Configuration & Credentials

- [x] `lab-build.json` is empty (`{}`) in source control; `scripts/build-release.sh` and `.github/workflows/vega-release.yml` refuse release builds if `server`, `returnTo`, `startRoutes`, or `probeMedia` are set.
- [x] First-run production build launches into standalone Connect flow (viewer enters Ether, Jellyfin, Emby, or Plex server via Vela's TV keyboard or Quick Connect).
- [x] Session tokens and saved server credentials are encrypted with a non-exportable AES-256-GCM key in the app's private Vega Keystore (`native/vela-keystore` -> `VelaKeystore` TurboModule) with per-key AAD binding (`v1:<iv>:<ciphertext+tag>`).
- [x] Fail-closed guarantee: if the native keystore is unavailable or sealing fails, secrets remain strictly in memory and are never written in plaintext to `AsyncStorage`.
- [ ] Cold kill + relaunch on `firetv-vega` restores the signed-in session automatically from encrypted storage without re-entering credentials.

## 3. Remote Control, Focus & Back Navigation

- [x] Vega `HWEvent` media and channel keys normalized (`playpause` -> `playPause`, `skip_forward` -> `fastForward`, `skip_backward` -> `rewind`, `channel_up/down` -> `channelUp/Down`).
- [x] Held D-pad keys (`longUp/Down/Left/Right`) and held `rewind`/`fastForward` scrub events synthesized cleanly with release tracking.
- [x] Initial focus lands deterministically on Connect, Quick Connect / Sign-in, Home shelves, Live TV guide, Search TV keyboard, and Title overlays.
- [x] Return focus restores to the exact invoking shelf card after dismissing `/title/[id]` (underlay stays mounted beneath transparent overlay routes).
- [x] Hardware Back pops detail/overlay routes, returns non-Home sections to Home, and at the root shows `"Press Back again to exit"` (2.5 s confirmation window) before exiting via `BackHandler.exitApp()`.

## 4. Media Lifecycle & Live TV

- [x] `AppState` transition out of `'active'` (Home button / screen saver / sleep) pauses playback, destroys the Shaka adaptive player, and calls `VideoPlayer.deinitialize()` immediately to release hardware media decoders and audio focus.
- [x] Returning to `'active'` re-initializes the player and resumes VOD at the held position (or Live TV at the live edge).
- [x] Live TV guide navigation, channel tuning, Shaka live-edge join (`startTime = null`), sliding-window `Snapshot['live']` (`windowStartSeconds`, `liveEdgeSeconds`, `driftSeconds`, `isLive`), DVR/timeshift seek clamping with out-of-window server seek delegation, and Go Live (`catchUp`) implemented and unit-tested.
- [x] Captions rendered via scoped WebVTT sidecars (`VegaCaptions`) with burn-in fallback for image subtitles.
- [ ] On-device verification on `firetv-vega` covering Connect, Sign-in, Focus/Back/Exit confirm, Live TV guide + channel playback + seek/Go Live, and Home background/foreground media lifecycle.

## 5. Store Assets & Submission

- [x] `assets/image/vela_icon_512.png` (512×512 PNG)
- [x] `assets/store/app-icon-512.png` (512×512 PNG)
- [x] `assets/store/app-icon-114.png` (114×114 PNG)
- [x] `assets/store/tv-banner-1280x720.png` (1280×720 PNG)
- [x] `assets/store/tv-background-1920x1080.png` (1920×1080 PNG)
- [ ] Amazon Developer Console: create app listing, attach screenshots (1920×1080 HDMI captures), upload signed `vela-vega_armv7.vpkg`, complete content rating & privacy questionnaire, and submit for Appstore review.
- [ ] Note before public store submission: enable user-controlled audio output in `modules/vela-player/src/vega/view.tsx` (currently muted for lab testing) once unmuted HDMI audio verification is signed off on dedicated hardware.
