# Android TV navigation benchmark

Use the published TV APK as the baseline. Record its version, SHA-256, app settings, video mode, device temperature, and test content. Use the same display mode, device, dataset, starting focus, warm-up, and cadence for each comparison. Claim the device with the lab MCP and keep it claimed for setup and capture. Pause all playback and mute the media stream before opening the playback case. Restore the media volume after playback has stopped.

Navigate to the starting focus with the lab remote. Use a fresh output directory for every run.

```sh
export PATH="$HOME/.scratch/tmp/vela/bun-1.4.2/bun-darwin-aarch64:$PATH"
LAB_OWNER="your lab claim owner"
scratch="$HOME/.scratch/tmp/your-thread-id"
mkdir -p "$scratch"
bun apps/vela/scripts/navigation-bench/collect.mjs \
  --device tx1-box --owner "$LAB_OWNER" --app app.ether.vela \
  --screen home-rail --key right --out "$scratch/tx1-vela-home-right-01"
```

The default run requests 20 key-downs 150 ms apart, with each key held for 30 ms. Use `--repeat 1` on transitions and for isolated presses, and `--repeat 1 --hold 3000 --interval 3500` for continuous holds. Check the starting screenshot and the endpoint focus against the expected destination. Annotate no-move events, endpoints, overshoot, and changes that settle after the last press. Choose a grid or row with enough destinations for the train, or declare the boundary before running. Repeat single-press cases from the same starting position to get a distribution.

| Screen | Starting focus and run |
| --- | --- |
| Home rail | First card of a populated rail, Right. Repeat with Down across populated rails. |
| Hero to first rail | Hero action, individual Down presses through the visible focus stops into the first card. Record each stop. |
| Movies | First column of a long library grid below the filters, Down. Repeat Right on a row. |
| Title actions | First title action, Right. |
| Cast | First member of a populated cast row, Right. |
| Search results | First result with a populated grid and keyboard closed, Right and Down. |
| Live TV | First program cell in a populated guide, Right and Down. |
| Player | First actionable item in the visible controls of the same muted HEVC fixture, Right. Record the selected control as well as continued video playback. |

Run equivalent routes with Plex (`com.plexapp.android`), Jellyfin (`org.jellyfin.androidtv`) or Moonfin, and YouTube (`com.google.android.youtube.tv`). Record app and content versions and mark unavailable surfaces explicitly. Leave Kodi alone on the TX1.

The collector saves starting and ending focus, raw device key-downs, HDMI recording paths and contact frames, and before/after Android graphics stats. Fetch the lab video and its frame CSV from the returned paths. Verify the video spans the whole train. Tune `--lead-ms` and `--seconds` if needed. The script requires a device-clock injection method. The Java `input keyevent` fallback queues shell commands and only reports command completion on the device. Those observations cannot be scored as paced app input.

The HDMI CSV from the current lab server contains encoded, relative video PTS. Absolute press-to-visible latency needs a calibrated zero point for that recording on the device's monotonic clock. Obtain a capture-frame clock anchor and a device-to-capture clock offset with a measured uncertainty. Record both anchors and their error bounds with the run. An MCP request start, recording filename, and host receipt of a key report do not establish the required common timeline. Without calibration, report HDMI cadence and key cadence independently. HDMI drops are capture timestamp gaps. App jank needs Android graphics data within the press window or a separate system trace, and duplicate HDMI frames alone also occur on static content.

To score a calibrated run, annotate the first video PTS where each expected focus change is visible. Enter `null` for a press with no identifiable transition. Supply `deviceMsAtVideoZero`, `visiblePtsSeconds`, and a `calibration` description in JSON.

```sh
bun apps/vela/scripts/navigation-bench/summarize.mjs "$scratch/tx1-vela-home-right-01" annotations.json
```

For app attribution, capture a separate Perfetto pass on the same route with scheduling, graphics, view, and input categories supported by the device. Use `bun apps/vela/scripts/navigation-bench/graphics.mjs <run-directory>` to report observed HWUI frames over budget during the train. A framestats ring buffer can overwrite old entries, so treat the frame count as observed evidence. Use the key-down windows to measure CPU running time on the JS thread and app main thread and inspect Fabric commit/mount slices where present. Keep Hermes and instrumented Fabric passes separate from the stock visual timings. A release APK without profiler support needs a profile build before these costs can be attributed to JS functions. Record Home-ready time separately from navigation using a cold launch and the first frame where the initial focus can move.

At the end, go to the launcher Home with playback stopped, verify the published APK digest after any build swaps, restore lab settings, and release the claim.

## Absolute timing with on-device video

Add `--source device-monotonic` to take a separate video pass through the lab. It uses Android's `screenrecord --show-frame-time --monotonic-time` and pulls the video to the lab artifact directory. The text at the top left is the Android monotonic timestamp in nanoseconds for the frame itself, on the same clock as the lab key-down timestamps. This path requires a device that supports those screenrecord flags. Keep a separate HDMI pass for capture cadence and a separate system trace for thread attribution, since the on-device encoder can affect workload and frame delivery.

Step through the recording in decoded-frame order. For each press, select the first frame where the destination's focus outline is visible. An initial frame in which the old outline disappears is still a gap. Use the timestamp printed on the selected frame and a `null` entry for a missing transition. Keep the recording and annotated frame numbers with each run.

```json
{ "visibleMonotonicNs": [123447000000, 123631000000, null] }
```

Use the same `summarize.mjs` command with this annotation file. The result measures key-down to visible focus in an Android-composited frame. It excludes external display scanout latency. Start with isolated moves well inside loaded rows, then match the paced and held runs to the expected visual focus sequence. For a held key the one key-down corresponds to its first visible transition. Check every subsequent transition and the final landing against the recording separately.

## Recorder-off HDMI timing on the lab host

The lab CLI's default recording still uses the capture stick. For the timing run, put an FFmpeg wrapper first on the lab CLI's PATH that retains `-debug_ts` output for V4L2 recording. The wrapper should otherwise forward the lab CLI's arguments unchanged. Keep the recording and trace together. The trace's video offset maps the normalized video PTS back to the homeserver's monotonic clock. Use this with a V4L2 input that reports monotonic timestamps. Audio packets can use a different clock.

Bracket an Android `CLOCK_MONOTONIC` sample with homeserver `time.monotonic_ns()` immediately before and after the guarded lab shell call. Take several samples before and after recording. For each sample store `offsetLowNs = hostBeforeNs - deviceNs` and `offsetHighNs = hostAfterNs - deviceNs` in a JSON array. Intersect the brackets to retain the clock uncertainty. The device-side recorder stays off throughout.

Place the FFmpeg trace and both clock sample files with the run's `presses.json`. Mark the first HDMI frame that shows each destination's outline and pass these annotations to `summarize.mjs`.

```json
{
  "visiblePtsSeconds": [0.883333, 1.35, null],
  "hdmiClock": {"trace": "ffmpeg.txt", "before": "clock-before.json", "after": "clock-after.json"}
}
```

The scorer reports p50 and p95 bounds. These bounds account for the clock brackets. Capture buffering and frame sampling also affect the observed latency. Compare runs using the same capture input and video mode.

For a held key or paced train, add `settledPtsSeconds` to the recorder-off HDMI annotation.
Use the first frame where the expected final focus is fully painted and the
grid has stopped moving, followed by at least 250 ms without visible motion
in that region. Keep trailing video to verify the quiet window. The scorer
subtracts the final actual key-up time. Per-press annotations can be omitted for a settle-only run. The interval can cross zero if the last
movement settled near release. Record the starting and final titles and any
observed repeat count alongside the annotation.

For isolated presses, leave at least 500 ms between 30 ms taps. The graphics
summary lists each press window's largest observed HWUI frame and count over
budget. It also reports process-counter deltas through input and through the
end of capture, including missed vsync and missed deadlines when Android
publishes them. The counter snapshots include their surrounding idle time.
HDMI capture gaps are still reported separately from Android graphics data.

For Android repeat accounting, prebuild with `VELA_PERF_NAVIGATION=1`. This optional build writes
`VelaNavigation` log entries after a one-second input quiet period. Include those entries in a
`native-keys.txt` file beside the run and set `"nativeKeys": "native-keys.txt"` in its annotations.
The scorer reports the number of Android key-downs and repeats associated with the lab input, and
checks for the corresponding key-ups. Compare the expected destination from those counts with the
final HDMI focus. For an accuracy check, start far enough from the end to have one row per key-down.
