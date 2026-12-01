# Vela for Vega OS

The spike runs the shared Vela store, skin renderer and screen components in the Vega RN 0.83 runtime. The host uses React Navigation 7 with native React Native views for route presentation. Metro selects Vega adapters for storage, image rendering, blur, SVG assets, animation and playback. It reuses the repository's shared screens and leaves the Expo host and skins untouched.

## Build the lab package

From this directory on homeserver with Vega SDK 2.0.15159 on PATH:

```sh
npm ci
flock "$VELA_NATIVE_LOCK" npm run build:app
sha256sum build/armv7-release/vela-vega_armv7.vpkg
```

The output targets the 32-bit Fire TV Stick 4K Select. Use the lab's claim, install, launch, press and screenshot commands against `firetv-vega`. The development build pins the lab Ether address. Use the lab viewer's Quick Connect flow so viewer credentials stay outside the package. The runtime keeps session secrets in memory and stores ordinary preferences with AsyncStorage.

The player is deliberately muted. URL mode accepts a scoped file URL. The HLS prototype uses the shared fMP4 playlist parser and appends one muxed rendition through Vega W3C Media Source Extensions. The player declares H.264/AAC, 1080p and SDR for the spike. Its path authorization rejects URLs outside the selected server's media scope.

## Parity work

Estimates are engineer-days for implementation and on-device verification. Store review and any upstream SDK work are additional.

| Area | Remaining work | Estimate |
| --- | --- | --- |
| VOD and remux | Run the H.264/AAC fixture matrix across progressive and remux routes. Finish timescale mapping, initial resume, seeks outside buffer, split A/V, alternate tracks, subtitles, ABR, lease renewal, and recovery. Evaluate an Amazon-supported MSE player for adaptive and variable-format workloads. | 7–12 |
| HEVC, HDR and audio | Probe W3C `decodingInfo` for HEVC Main/Main10 and HDR metadata on the device, then verify decoded output and HDMI negotiation with HDR10, HDR10+, HLG and Dolby Vision assets. Probe codec acceptance separately from receiver passthrough. Confirm bitstream output on a compatible receiver before declaring it to Ether. | 4–7 |
| Live TV | Port guide focus, channel tuning, live playlist refresh, DVR/timeshift and programme seeks. Validate preview and multiview decoder capacity separately. | 5–9 |
| Downloads | Keep the offline capability disabled. Investigate durable storage, quotas, background transfers and range/resume if offline playback is required. | 1–2 feasibility, 5–8 if supported |
| Focus and input | Restore initial and return focus between auth, shelves and title overlays. Exercise TV keyboard, Back and held keys. Track shared focus capability gaps and handle them in the host primitive. | 4–7 |
| Performance and presentation | Measure cold and warm Home, D-pad scroll frame times and peak memory on the 4K Select. Verify poster cache, native typography and SVG fidelity. Replace static fallbacks as the Vega runtime supports them. | 3–5 |
| Accounts and release | Add production server configuration and device-backed secret storage. Audit the manifest and media lifecycle, add store assets, reproduce signed release VPKGs in CI, and run Amazon certification flows. | 4–7 plus review |

Amazon documents progressive URL mode and MSE for HLS, including device-dependent media support. Those documented limits require device verification before Vela advertises them. [Media compatibility](https://developer.amazon.com/docs/vega/2.0/media-player) · [W3C capability API](https://developer.amazon.com/docs/vega/2.0/media-capabilities) · [Media certification requirements](https://developer.amazon.com/docs/vega/2.0/media-player-requirements)
