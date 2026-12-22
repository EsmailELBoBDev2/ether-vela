import { expect, test } from 'bun:test';
import { applyLegacySubtitle } from '../web/engine/host/subtitles';
import type { HostContext } from '../web/engine/host/state';

test('a native fallback sidecar keeps title-time cues aligned when a rebased item seeks in either direction', () => {
  const cues = [
    { startTime: 54, endTime: 59, text: 'Before this item' },
    { startTime: 58, endTime: 63, text: 'Opening' },
    { startTime: 89, endTime: 94, text: 'Earlier' },
    { startTime: 194, endTime: 198, text: 'Later' },
  ];
  const element = Object.assign(new EventTarget(), {
    track: {
      cues, mode: '', removeCue: (cue: (typeof cues)[number]) => cues.splice(cues.indexOf(cue), 1),
    },
  });
  const dom = globalThis as unknown as { document?: Document };
  const previous = dom.document;
  dom.document = { createElement: () => element } as unknown as Document;
  try {
    const video = { currentTime: 31, append: () => {} };
    const host = {
      lifecycle: {}, tracks: { subtitle: 'downloaded' }, media: { nativeOrigin: 60 },
      session: {
        current: { id: 'session', subtitleTracks: [{ id: 'downloaded', url: '/subtitle.vtt' }] },
      },
      surface: { video },
    } as unknown as HostContext;
    const visible = () => cues.find(cue => cue.startTime <= video.currentTime && video.currentTime < cue.endTime)?.text;
    applyLegacySubtitle(host);
    expect(element.track.mode).toBe('hidden');
    element.dispatchEvent(new Event('load'));
    expect(element.track.mode).toBe('showing');
    expect(cues[0]).toEqual({ startTime: 0, endTime: 3, text: 'Opening' });
    expect(visible()).toBe('Earlier');
    video.currentTime = 136;
    expect(visible()).toBe('Later');
    video.currentTime = 31;
    expect(visible()).toBe('Earlier');
  } finally {
    if (previous === undefined) delete dom.document;
    else dom.document = previous;
  }
});
