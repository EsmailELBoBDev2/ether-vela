import { expect, test } from 'bun:test';
import { LiveController } from '../src/widgets/guide/controller';
import type { Channel } from '../../core/src/wire';
import type { PlaybackPlan } from '../../protocol/types';

const channel = (id: string): Channel => ({ id, name: id, number: id, kind: 'channel', favorite: false, artwork: [] } as Channel);

function fixture(remembered: string | null) {
  const opened: { id: string; replace: boolean }[] = [];
  const tuned: string[] = [];
  const memory = new Map<string, string>();
  if (remembered) memory.set('remembered', remembered);
  const controller = new LiveController({
    scope: `live-entry-${remembered ?? 'none'}-${Math.random()}`,
    memory: { get: () => remembered, set: (key, value) => { memory.set(key, value); } },
    openWatch: (id, replace) => { opened.push({ id, replace }); },
    source: {
      channels: async () => ({ items: [channel('first'), channel('second')], continuation: 'exhausted' as const }),
      guide: async q => ({ from: q.from, until: q.until, items: [], continuation: 'exhausted' as const }),
      tune: async id => { tuned.push(id); return { sessionId: `session-${id}`, channelId: id } as PlaybackPlan; },
      stop: async () => {},
    },
  });
  return { controller, opened, tuned };
}

test('the controller resolves the entry choice against the remembered channel in the lineup', async () => {
  const { controller } = fixture('second');
  try {
    expect(await controller.liveTvDestination('guide')).toEqual({ kind: 'guide' });
    expect(await controller.liveTvDestination('last-channel')).toEqual({ kind: 'channel', id: 'second' });
  } finally { controller.dispose(); }
  const gone = fixture('removed');
  try {
    expect(await gone.controller.liveTvDestination('last-channel')).toEqual({ kind: 'guide' });
  } finally { gone.controller.dispose(); }
});

test('watching the entry channel hands the preview session over without tuning twice', async () => {
  const { controller, opened, tuned } = fixture('second');
  try {
    controller.setCanPreview(true);
    controller.watch('second');
    await Bun.sleep(10);
    expect(opened).toEqual([{ id: 'second', replace: false }]);
    expect(tuned).toEqual(['second']);
    expect(controller.view().tile.fullscreen).toBe(true);
    // The watch route entering the same channel (enterWatch) reuses the held session.
    controller.enterWatch('second');
    await Bun.sleep(10);
    expect(tuned).toEqual(['second']);
  } finally { controller.dispose(); }
});
