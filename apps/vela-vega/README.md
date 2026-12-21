# Vela for Vega OS

Vela's Amazon Vega OS host runs the shared Vela store, skin renderer, and screen components in the Vega RN 0.83 runtime. The host uses React Navigation 7 with native React Native views for route presentation. Metro selects Vega adapters for storage (`VelaKeystore` + `AsyncStorage`), image rendering, blur, SVG assets, animation, and playback. It defaults to the shared Cinematic skin (`cinematic-doc`), declares host TV capabilities (`tvFocus: 'guided'`, `tvKeyboard: true`) via `@vela/skin/src/tv-focus`, and reuses the repository's shared screens.

## Build the Release VPKG

From this directory on a Vega SDK 2.0.15159 host with Node.js 22 (npm 10) and Java 21 or newer on `PATH`. Install the root workspace with `bun install --frozen-lockfile` before building. The lockfile was resolved with legacy peer dependencies, so always pass `--legacy-peer-deps`; the repository tracks no `.npmrc`, because the web release packager refuses any tracked `.npmrc`:

```sh
npm ci --legacy-peer-deps
bash scripts/build-release.sh
```

`scripts/build-release.sh` audits release preconditions (`lab-build.json` must have no lab overrides, `manifest.toml` must declare required 3P media/security modules and no 1P privileges, and all store PNG assets must exist), prepares the Amazon-patched Shaka runtime (`dist/shaka`), compiles the native `VelaKeystore` TurboModule (`libVelaKeystore.so`), builds and signs the ARMv7 Release VPKG (`build/armv7-release/vela-vega_armv7.vpkg`), validates it with `vpt validate --validate-third-party`, checks embedded artifacts/signatures, writes `vpkg-info.json`, and emits `vela-vega_armv7.vpkg.sha256`.

For lab-pinned development builds against the Ether lab server, use `bash scripts/build-lab.sh` (which temporarily injects lab config without dirtying `lab-build.json`). The output targets the 32-bit Fire TV Stick 4K Select. See `.github/workflows/vega-release.yml` for the automated CI verification and self-hosted release build workflow, and [`CERTIFICATION.md`](./CERTIFICATION.md) for the Amazon Appstore certification checklist.

The player stays muted in lab builds. Progressive files use a scoped HTTP or HTTPS W3C Media URL on the configured server. If the native backend cannot open a cleartext file, the player can ask Ether for an HLS path. HLS uses Shaka 4.16.13 with Amazon's Vega r1.2 patches and the SDK's Media Source Extensions. The build downloads and verifies the Amazon patch archive, then builds Shaka into the ignored `dist/shaka` directory. Delete that directory to regenerate it. [Amazon's Shaka integration guide](https://developer.amazon.com/docs/vega/2.0/media-player-shaka-player)

The adapter uses title time for observations and translates it to the media clock for resumed HLS and seeks. Shaka handles split fMP4 and switches between the variants in the selected master. The shared player sends path and track changes through Ether's session API. The Vega view renders scoped WebVTT sidecars, including Ether's growing WebVTT windows. For image subtitles it requests Ether's burn-in path.

The negotiation profile retains H.264/AAC, up to 1080p SDR. The development decoding queries distinguish file and MSE, codec support and display output.

## Pre-integration verification (`firetv-vega`)

Verified on **Fire TV Stick 4K Select** (Vega OS 2.1, OE 4.0.0) using the signed ARMv7 Release VPKG (`8,353,443` bytes, SHA-256 `88b114d1171d72f7349da95d9c63f0fa604d20e2b327461b2366a10bdd722f11`, `vpt validate --validate-third-party`: 0 errors, `ABI validation passed!`):

- **Standalone Connect & TV keyboard**: Clean install launched into `Add a server` with initial focus on `SERVER ADDRESS`. Vela's TV keyboard (`tvKeyboard: true`) typed `10.77.0.1:32550`, connected to `Ether On Air Lab`, opened Quick Connect `Use a code`, and signed into `braedonsaunders`.
- **Encrypted secret storage (`VelaKeystore`) — software-only fallback on Vega OS 2.1**: `libVelaKeystore.so` auto-links at launch and initializes in ~0.5–1.0 ms. It probes Vega OS private/TEE keystores first for forward compatibility, but on Vega OS 2.1 3P private keystores return `NotSupportedError` and `keyvault` is 1P-only. `VelaKeystore` therefore falls back to **software-only** encryption (`icrypto-software-fallback`, `hardwareBacked: false`): Vega OS `ICrypto` AES-256-GCM + CSPRNG with per-key AAD-bound `v1:` envelopes using a random 256-bit key stored on device inside the app's private data directory (`FileSystem.documentDirectory` -> `<appPrivateDataDir>/vela-keystore/<alias>.key`, `0700`/`0600`). **This fallback is software-only (key on device) and is NOT hardware-backed.** Cold force-stop + relaunch unsealed credentials across restart (`cool_app_launch_time: 812 ms`) and landed straight into Cinematic Home. Fail-closed behavior (never writing plaintext to `AsyncStorage` when the data directory is missing or keystore init fails) is verified in unit tests and on device.
- **Focus, input, overlays & Back**: Guided TV focus (`tvFocus: 'guided'`) landed deterministically on Connect (`SERVER ADDRESS`), Cinematic Home (`Resume`), top navigation bar (`up` -> `Home`, horizontal traversal -> `Movies` / `Live TV` / Profile with focus memory), Profile menu (`Switch profile` -> Back restores trigger), shelves (`2 Fast 2 Furious` -> `/title/[id]` with `Play` focused -> Back restores invoking card), and Live TV Guide. Hardware Back dismissed player chrome and popped overlays and sections in the tested build. Current Vega builds use the shared exit-confirmation preference.
- **Live TV & media lifecycle (muted)**: Cinematic Live TV Guide loaded the EPG grid (`1 CHROMA 80`, `2 RIOT 90`, `3 ORBIT 00`, `4 SHIFT 10`, sports channels) with D-pad navigation. Fullscreen tuning on `1 · CHROMA 80` initialized `W3CMedia` MSE and rendered advancing muted 1080p video frames (`• LIVE`, `3 seconds behind live`, `Go live` control), DVR `rewind` timeshift worked within the live buffer, and Back dismissed player chrome and exited cleanly. Foreground/background `AppState` lifecycle tears down decoders cleanly when leaving `'active'` and resumes cleanly on return.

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

| Area | Status / Remaining work | Estimate |
| --- | --- | --- |
| VOD and remux | Run Ether-originated remux, HTTPS file grants, image-subtitle burn-in, and server session replacement on hardware. | 7–12 |
| HEVC, HDR and audio | Probe W3C `decodingInfo` for HEVC Main/Main10 and HDR metadata on the device, then verify decoded output and HDMI negotiation with HDR10, HDR10+, HLG and Dolby Vision assets. Probe codec acceptance separately from receiver passthrough. Confirm bitstream output on a compatible receiver before declaring it to Ether. | 4–7 |
| Live TV | **Implemented & verified on `firetv-vega`** (guide focus, channel tuning, Shaka live playlist refresh, DVR/timeshift seeks, `Go live`, and background/foreground media lifecycle). Separate preview/multiview decoder capacity validation remains. | Done (multiview separate) |
| Downloads | Keep the offline capability disabled. Investigate durable storage, quotas, background transfers and range/resume if offline playback is required. | 1–2 feasibility, 5–8 if supported |
| Focus and input | **Implemented & verified on `firetv-vega`** (host-supplied `tvFocus: 'guided'` / `tvKeyboard: true` facts; initial/return focus across Connect, Cinematic Home, top bar, Profile menu, shelves, title overlays, and Live TV; TV keyboard; normalized media/channel keys; held D-pad/scrub keys; shared exit confirmation wired during integration). | Done |
| Performance and presentation | Measure cold and warm Home, D-pad scroll frame times and peak memory on the 4K Select. Verify poster cache, native typography and SVG fidelity. Replace static fallbacks as the Vega runtime supports them. | 3–5 |
| Accounts and release | **Implemented & verified on `firetv-vega`** (standalone Connect config, `VelaKeystore` AES-256-GCM vault with software-only private-data-dir fallback on Vega OS 2.1, 3P manifest & media lifecycle audit, Appstore PNGs, reproducible signed Release VPKG + CI workflow, `CERTIFICATION.md`). Remaining: Amazon Developer Console submission & unmuted audio sign-off. | Done (store review remains) |

Amazon documents progressive URL mode and MSE for HLS, including device-dependent media support. Those documented limits require device verification before Vela advertises them. [Media compatibility](https://developer.amazon.com/docs/vega/2.0/media-player) · [W3C capability API](https://developer.amazon.com/docs/vega/2.0/media-capabilities) · [Media certification requirements](https://developer.amazon.com/docs/vega/2.0/media-player-requirements)
