# Vela for Vega OS

The spike runs the shared Vela store, skin renderer and screen components in the Vega RN 0.83 runtime. The host uses React Navigation 7 with native React Native views for route presentation. Metro selects Vega adapters for storage, image rendering, blur, SVG assets, animation and playback. It reuses the repository's shared screens and leaves the Expo host and skins untouched.

## Build the lab package

From this directory on homeserver with Vega SDK 2.0.15159 and Java 21 or newer on PATH:

```sh
npm ci
flock "$VELA_NATIVE_LOCK" npm run build:app
sha256sum build/armv7-release/vela-vega_armv7.vpkg
```

The output targets the 32-bit Fire TV Stick 4K Select. Use the lab's claim, install, launch, press and screenshot commands against `firetv-vega`. The development build pins the lab Ether address and defaults to the shared Cinematic skin. `lab-build.json` can opt into a different skin, a return route for isolating a screen, or the W3C capability probe. Use the lab viewer's Quick Connect flow so viewer credentials stay outside the package. The runtime keeps session secrets in memory and stores ordinary preferences with AsyncStorage.

The player stays muted. Progressive files use a scoped HTTPS W3C Media URL. The native backend on the lab stick rejected cleartext HTTP for URL mode. The adapter asks Ether for an HLS path on the same release when the selected file URL uses HTTP. HLS uses Shaka 4.16.13 with Amazon's Vega r1.2 patches and the SDK's Media Source Extensions. The build downloads and verifies the Amazon patch archive, then builds Shaka into the ignored `dist/shaka` directory. Delete that directory to regenerate it. [Amazon's Shaka integration guide](https://developer.amazon.com/docs/vega/2.0/media-player-shaka-player)

The adapter uses title time for observations and translates it to the media clock for resumed HLS and seeks. Shaka handles split fMP4 and switches between the variants in the selected master. The shared player sends path and track changes through Ether's session API. The Vega view renders scoped WebVTT sidecars, including Ether's growing WebVTT windows. For image subtitles it requests Ether's burn-in path.

The negotiation profile retains H.264/AAC, up to 1080p SDR. The development decoding queries distinguish file and MSE, codec support and display output.

## Player fixture results

On Fire TV Stick 4K Select (Vega OS 2.1, OE 4.0.0), a muted 180-second split
fMP4 fixture resumed at 34 seconds and rendered the 720p rung at 36.4 seconds.
The fixture server saw Shaka start at 360p and request 720p segments
automatically. A seek to 111 seconds fetched audio and video segment 27,
outside the buffered window. A manual switch selected 360p at 118.3 seconds.
The alternate-audio run requested Spanish segments and rendered the WebVTT
cue at 33.0 seconds. The ABR capability is enabled for video plans.

The shared watch screen played Ether's 1080p HLS transcode of Big Buck Bunny.
A start at 26 seconds was visible at 30 seconds, and a paused D-pad scrub
moved from 49 seconds to 1:59. The HTTPS progressive trailer fixture resumed
at 6 seconds and continued after a seek to 22 seconds. A fixture that returned
HTTP 401 for the first HLS grant resumed at 34 seconds with the renewed URL.

The stick's W3C decoding query accepted HEVC Main at 1080p30 and Main10 with
HDR10 metadata at 2160p30 for file and MSE, with `smooth=false`. AAC-LC was
accepted in both modes. The tested AC-3 and E-AC-3 5.1 configurations were
refused. The DTS core query was accepted. These results record codec queries.

A muted 1080p30 HEVC Main10 fMP4 fixture tagged Rec.2020/PQ produced
advancing HDMI pictures on the stick. This covered decode through MSE. The
1080p capture path provided no HDR metadata or receiver passthrough evidence,
so the device's Ether profile still offers H.264/AAC and SDR.

## Port spike device results

On the Fire TV Stick 4K Select (Vega OS 2.1, OE 4.0.0) the ARMv7 package installed and launched in Developer Mode. Quick Connect signed in the dedicated Ether lab viewer. Index rendered the catalogue, and D-pad focus opened Big Buck Bunny from Home. The Cinematic Home path stalled the Hermes thread until the OS watchdog exited the app, including in the lightweight render tier.

The isolated Cinematic title route scrolled with D-pad input and opened the shared player. Restart decoded and displayed advancing 1080p H.264/AAC from Ether's fMP4 HLS transcode through W3C Media. HDMI audio was at the capture silence floor. Playback rebuffered during segment delivery. Resume stalled when the engine sought before the requested time was buffered. Remux and progressive file playback still need separate device runs.

On the Index run, the first HDMI capture with the featured title and a populated shelf came 6.8 seconds after the Quick Connect approval request. This includes code polling, sign-in, catalogue load and screenshot sampling. Four D-pad scroll bursts on Home showed roughly 38–45 distinct frames per second of visible motion in a 60 fps HDMI recording. The isolated Cinematic title page showed roughly 51–60 fps across four short scroll bursts. These are capture estimates from frame differences during those bursts.

The W3C API accepted the HEVC Main10 MSE MIME type. Its 4K30 HDR10 decoding query returned supported with smooth=false. The E-AC-3 MSE MIME query returned false. These probes tested the API's declaration for the entered configurations. HDR display output and audio passthrough require hardware verification.

## Parity work

Estimates are engineer-days for implementation and on-device verification. Store review and any upstream SDK work are additional.

| Area | Remaining work | Estimate |
| --- | --- | --- |
| VOD and remux | Run Ether-originated remux, HTTPS file grants, image-subtitle burn-in, and server session replacement on hardware. | 7–12 |
| HEVC, HDR and audio | Probe W3C `decodingInfo` for HEVC Main/Main10 and HDR metadata on the device, then verify decoded output and HDMI negotiation with HDR10, HDR10+, HLG and Dolby Vision assets. Probe codec acceptance separately from receiver passthrough. Confirm bitstream output on a compatible receiver before declaring it to Ether. | 4–7 |
| Live TV | Port guide focus, channel tuning, live playlist refresh, DVR/timeshift and programme seeks. Validate preview and multiview decoder capacity separately. | 5–9 |
| Downloads | Keep the offline capability disabled. Investigate durable storage, quotas, background transfers and range/resume if offline playback is required. | 1–2 feasibility, 5–8 if supported |
| Focus and input | Restore initial and return focus between auth, shelves and title overlays. Exercise TV keyboard, Back and held keys. Track shared focus capability gaps and handle them in the host primitive. | 4–7 |
| Performance and presentation | Measure cold and warm Home, D-pad scroll frame times and peak memory on the 4K Select. Verify poster cache, native typography and SVG fidelity. Replace static fallbacks as the Vega runtime supports them. | 3–5 |
| Accounts and release | Add production server configuration and device-backed secret storage. Audit the manifest and media lifecycle, add store assets, reproduce signed release VPKGs in CI, and run Amazon certification flows. | 4–7 plus review |

Amazon documents progressive URL mode and MSE for HLS, including device-dependent media support. Those documented limits require device verification before Vela advertises them. [Media compatibility](https://developer.amazon.com/docs/vega/2.0/media-player) · [W3C capability API](https://developer.amazon.com/docs/vega/2.0/media-capabilities) · [Media certification requirements](https://developer.amazon.com/docs/vega/2.0/media-player-requirements)
