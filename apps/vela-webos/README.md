# Vela for LG webOS TV

Vela runs as an installed webOS TV app. The IPK bundles the shared Expo web
app and a small host for the LG remote, Magic Remote pointer, and native
media capabilities.

The initial target is **webOS TV 25 and newer**. The shared bundle uses
modern browser APIs including `AbortSignal.any`. webOS TV 4 through 24
ship Chromium versions older than this build targets. Installation,
remote behavior, and the native media matrix still need validation on an LG
TV. [LG web engine versions](https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine)

## Build

From the repository root with Bun 1.4.2, Node.js, and system `tar` available:

```sh
bun install --frozen-lockfile
bun test ./apps/vela-webos/test
bun apps/vela-webos/package.ts
```

The unsigned IPK appears in `apps/vela-webos/dist/` as
`app.vela.tv_<version>_all.ipk`. Pass a directory to `package.ts` to
change the output location. CI uploads the package as the `vela-webos`
artifact.

## Developer Mode install

1. Install LG's **Developer Mode** app from the LG Content Store and sign in
   with an LG developer account. Turn on **Dev Mode Status**, restart the TV,
   then open Developer Mode and enable **Key Server**.
2. Install LG's [webOS CLI](https://webostv.developer.lge.com/develop/tools/cli-installation)
   on a computer that can reach the TV. Run `ares-setup-device` and add the
   TV as `lg-tv` using its IP address, port `9922`, and user `prisoner`.
   Run `ares-novacom --device lg-tv --getkey` and enter the passphrase on
   the Developer Mode screen.
3. Install and launch the package. Substitute the version printed by the
   packager.

   ```sh
   ares-install --device lg-tv "apps/vela-webos/dist/app.vela.tv_<version>_all.ipk"
   ares-launch --device lg-tv app.vela.tv
   ```

Keep the Developer Mode session active to retain sideloaded apps.
[LG Developer Mode setup](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app)

## Homebrew Channel install

On a TV with Homebrew Channel and access to its install service, host the
IPK at a URL reachable from the TV and compute its SHA-256
(`shasum -a 256 <file>` on macOS or `sha256sum <file>` on Linux). From
the TV shell, pass the package URL and hash to the Homebrew Channel service:

```sh
luna-send -i -f luna://org.webosbrew.hbchannel.service/install \
  '{"ipkUrl":"https://example.org/vela.ipk","ipkHash":"REPLACE_WITH_SHA256"}'
```

Launch Vela from the TV's app list after installation. Homebrew catalog
listing and LG Content Store distribution are future release work.
[Homebrew Channel install command](https://www.webosbrew.org/pages/commands-cheatsheet.html)

## Connect and play

Use **Enter a server address** and sign in using the server's available
methods. The server must be reachable by the TV and allow requests from the
installed web app's origin. Vela supports the Magic Remote pointer, D-pad
and OK. Back closes the current screen or asks webOS to leave Vela at root.

The shared player probes HLS and MP4 support through the media element.
It advertises H.264 or HEVC only when the corresponding codec probe passes.
The server supplies a compatible stream when direct playback is unavailable.
