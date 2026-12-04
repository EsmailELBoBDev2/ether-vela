import { expect, test } from 'bun:test';
import { Playback, initialPlayback } from '../src/store/playback';
import type { VelaState } from '../src/store';
import type { Session } from '../src/store/session';
import { StateBox } from '../src/store/state';

test('subtitle language reads share a session and retry after a failed request', async () => {
  const reads: string[] = [];
  const languages = [{ code: 'en', name: 'English' }];
  const adapter = {
    async subtitleLanguages(id: string) {
      reads.push(id);
      if (reads.length === 1) throw new Error('temporarily unavailable');
      return { languages, preferred: ['fr'] };
    },
    async searchSubtitles(_id: string, language: string) {
      return { language, offers: [], preferred: [] };
    },
    async downloadSubtitle() { throw new Error('unexpected download'); },
  };
  const session = { ready: async () => ({ adapter }), selected: () => ({ adapter }), onReset() {} } as unknown as Session;
  const box = new StateBox({ playback: { ...initialPlayback, sessionId: 'first' } } as VelaState);
  const playback = new Playback(box, session, () => {}, () => {});

  expect(playback.subtitleSearchAvailable).toBe(true);
  await expect(playback.subtitleLanguages()).rejects.toThrow('temporarily unavailable');
  for (const code of ['de', 'nl', 'it', 'es', 'nl', 'ja']) await playback.searchSubtitles(code);
  const [first, second] = await Promise.all([playback.subtitleLanguages(['en']), playback.subtitleLanguages()]);
  expect(first?.languages).toEqual(languages);
  expect(first?.preferred.slice(0, 6)).toEqual(['en', 'fr', 'ja', 'nl', 'es', 'it']);
  expect(second?.preferred.slice(0, 5)).toEqual(['fr', 'ja', 'nl', 'es', 'it']);
  expect(reads).toEqual(['first', 'first']);

  box.update('playback', state => ({ ...state, sessionId: 'second' }));
  await playback.subtitleLanguages();
  expect(reads).toEqual(['first', 'first', 'second']);

  box.update('playback', state => ({ ...state, sessionId: 'local-second' }));
  expect(playback.subtitleSearchAvailable).toBe(false);
});
