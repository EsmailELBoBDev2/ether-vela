import { expect, test } from 'bun:test';
import type { Card, DetailModel } from '@vela/core';
import { captionInsets } from '../src/widgets/player/caption-area';
import { pausedCastBounds, pausedCastSource } from '../src/widgets/player/paused-cast-model';

const defaults = { hideEpisodeStills: false, hideEpisodeSummaries: false, hideEpisodeNames: false };
const credit = { name: 'Nora Pike', portrait: '', role: 'Visitor' };

function detail(kind: Card['kind'], castPeople: DetailModel['castPeople'], progressSeconds = 0, played = false): DetailModel {
  return { title: [{ kind, progressSeconds, played } as Card], castPeople } as DetailModel;
}

test('episode credits take precedence over the show unless they are missing or would spoil an unwatched episode', () => {
  expect(pausedCastSource(detail('episode', [credit]), defaults)).toBe('title');
  expect(pausedCastSource(detail('episode', []), defaults)).toBe('show');
  for (const key of Object.keys(defaults)) {
    const spoilers = { ...defaults, [key]: true };
    expect(pausedCastSource(detail('episode', [credit]), spoilers)).toBe('show');
    expect(pausedCastSource(detail('episode', [credit], 10), spoilers)).toBe('title');
    expect(pausedCastSource(detail('episode', [credit], 0, true), spoilers)).toBe('title');
    expect(pausedCastSource(detail('movie', [credit]), spoilers)).toBe('title');
  }
});

test('the strip sits above transport and skip, and keeps the caption band clear', () => {
  const cast = pausedCastBounds(230, 12, 54, 44, 8, 54);
  expect(cast).toEqual({ top: 124, bottom: 168 });
  const picture = { left: 0, top: 0, right: 640, bottom: 360 };
  const inset = captionInsets(picture, picture, cast!.top);
  expect(picture.bottom - inset.bottom).toBe(114);
  expect(pausedCastBounds(Infinity, 0, 54, 44, 8, 0)).toBeUndefined();
  expect(pausedCastBounds(140, 12, 54, 44, 8, 54)).toBeUndefined();
});

test('cast on the lower tabletop pane leaves captions in the upper picture', () => {
  const cast = pausedCastBounds(395, 250, 54, 44, 8, 0);
  expect(cast).toEqual({ top: 343, bottom: 387 });
  const picture = { left: 0, top: 0, right: 640, bottom: 240 };
  expect(captionInsets(picture, picture, cast!.top)).toEqual({ left: 0, top: 0, right: 0, bottom: 0 });
});
