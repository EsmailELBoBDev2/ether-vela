import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('../', import.meta.url));

// Execute the channel's BrightScript directly. The interpreter is a test tool only.
function evaluate(expression: string) {
  const directory = mkdtempSync(join(tmpdir(), 'vela-roku-test-'));
  try {
    const program = join(directory, 'test.brs');
    writeFileSync(program, `sub Main()\n${expression}\nend sub\n`);
    const result = Bun.spawnSync(['brs', '--root', directory, join(app, 'source/wire.brs'), join(app, 'source/captions.brs'), join(app, 'components/Player.brs'), join(app, 'components/Browse.brs'), program]);
    expect(result.stderr.toString()).toBe('');
    expect(result.exitCode).toBe(0);
    return result.stdout.toString().trim();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('rejects grants outside the signed-in origin', () => {
  expect(evaluate(`
    origin = "https://ether.example"
    print resourceUrl(origin, "/vela/v0/media/signed")
    print resourceUrl(origin, "https://ether.example/vela/v0/media/signed")
    print resourceUrl(origin, "//other.example/stream") = ""
    print resourceUrl(origin, "https://ether.example.invalid/stream") = ""
  `)).toBe('https://ether.example/vela/v0/media/signed\nhttps://ether.example/vela/v0/media/signed\ntrue\ntrue');
});

test('resumes unwatched titles at their server position', () => {
  expect(evaluate(`
    print resumePosition({ watch: { played: false, positionSeconds: 425 } }) = 425
    print resumePosition({ watch: { played: true, positionSeconds: 425 } }) = 0
    print resumePosition({}) = 0
  `)).toBe('true\ntrue\ntrue');
});

test('uses only the selected playable HLS plan', () => {
  expect(evaluate(`
    paths = [{id:"file", transport:"file", url:"/file"}, {id:"hls", transport:"hls", url:"/hls"}]
    selected = selectedHls({ selectedPathId:"hls", paths: paths })
    print selected.url
    print selectedHls({ selectedPathId:"file", paths: paths }) = invalid
    print selectedHls({ selectedPathId:"hls", paths:[{id:"hls", transport:"hls", readiness:"unavailable"}] }) = invalid
  `)).toBe('/hls\ntrue\ntrue');
});

test('skip markers activate at their start and clear at their end', () => {
  expect(evaluate(`
    markers = [{kind:"intro", startSeconds:10, endSeconds:25}, {kind:"credits", startSeconds:40, endSeconds:60}]
    print markerAt(markers, 9) = invalid
    intro = markerAt(markers, 10)
    print intro.kind
    print intro.endSeconds = 25
    print markerAt(markers, 25) = invalid
    credits = markerAt(markers, 41)
    print credits.kind
  `)).toBe('true\nintro\ntrue\ntrue\ncredits');
});

test('renders WebVTT against title time and refreshes signed windows', () => {
  expect(evaluate(`
    nl = Chr(10)
    vtt = "WEBVTT" + nl + nl + "cue-1" + nl + "01:05.250 --> 01:07.500 line:80%" + nl + "<i>Hello</i> &amp; goodbye" + nl + "Second line"
    cues = readCues(vtt)
    print cueText(cues, 65) = ""
    print cueText(cues, 65.25)
    print cueText(cues, 67.5) = ""
    print cueWindow("/captions.vtt?sig=abc&from_ms=0", 65.25)
  `)).toBe('true\nHello & goodbye\nSecond line\ntrue\n/captions.vtt?sig=abc&from_ms=65250');
});

test('only flagged credits with a next episode end playback', () => {
  expect(evaluate(`
    m.video = { state: "playing" }
    marker = { kind: "credits", startSeconds: 40, endSeconds: 60 }
    m.playing = { completed: false, failed: false, menu: "", position: 45, plan: { markers: [marker] }, nextTitle: { id: "next" } }
    entries = playerActions()
    print entries[0].kind
    print entries[0].data = 60
    marker.final = false
    entries = playerActions()
    print entries[0].kind
    marker.final = true
    entries = playerActions()
    print entries[0].kind
    m.playing.nextTitle = invalid
    entries = playerActions()
    print entries[0].kind
  `)).toBe('seek\ntrue\nseek\nfinish-next\nseek');
});
