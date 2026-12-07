# Vela for Roku

Vela for Roku is a BrightScript and SceneGraph channel for Developer Mode
sideloading. It connects to Ether's Vela v0 API and plays video through Roku's
Video node using Ether's HLS output.

## Build and sideload

From the repository root, with `zip` and `unzip` installed:

```sh
apps/vela-roku/package.sh /tmp/vela-roku.zip
```

1. On the Roku remote, press **Home** three times, **Up** twice, then **Right,
   Left, Right, Left, Right**.
2. Note the address shown by the Developer Settings screen. Enable the
   Development Application Installer, accept the license, and set the installer
   password. The device restarts.
3. On a computer that can reach that address, open it in a browser. Sign in as
   `rokudev` with the installer password.
4. Upload `vela-roku.zip` and select **Install**. Roku starts the channel and
   adds it to its home screen. The device has one sideload slot, so installing
   a different development channel replaces the current one.

[Roku's Developer Mode and installer instructions](https://developer.roku.com/dev/docs/developer-setup)

## Connect and use the remote

- Enter Ether's server origin, for example `https://ether.example.net:32450`.
  Use HTTPS for remote servers. HTTP is available for a trusted local Ether
  installation.
- Select **Pair with a code**. Open the displayed Ether viewer portal on
  a phone or computer, sign in there, and enter the code. If the server
  does not offer device pairing, choose **Sign in with password** on Roku.
- Use the directional pad and **OK** to open the Home shelves, library grids,
  title pages, or Search. **Back** returns to your previous selection.
- **Play/Pause**, **Rewind** (10 seconds), and **Fast Forward** (30 seconds)
  work during playback. **Down** hides the controls and **Up** shows them.
  The controls also offer audio, subtitles, and Up Next where available.
  Skip buttons appear while playback is inside a marker supplied by Ether.
- **Settings** can mute playback on this Roku or sign out of Ether.

The client advertises H.264/AAC HLS up to 1080p. Ether needs a compatible remux
or transcode path for the title. This build covers Ether's film and episode
catalogue. Features such as Live TV, music, and plugin screen rendering are
outside its scope.

## Development checks

Run from this directory. The linter and interpreter are development tools. The
ZIP contains the channel source and Vela's existing display font.

```sh
npm exec --yes --package=brighterscript@0.73.8 -- bsc --project bsconfig.json
npm exec --yes --package=brs@0.45.0 -- bun test ./test
./package.sh /tmp/vela-roku.zip
```
