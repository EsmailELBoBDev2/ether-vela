import { expect, test } from 'bun:test';
import { present } from '../src/widgets/player/present';
import { failedVersionSwitch, versionSwitchOrigin } from '../src/widgets/player/version-switch';

const plan = { sessionId: 'watch', sourceGeneration: 3, seekGeneration: 3, positionSeconds: 240,
  selectedVersionId: 'auto', playingVersionId: '1080p-release' };
const playing = { ...plan, seekTarget: null, waiting: false, position: 242, state: 'playing' } as const;

test('a refused switch restarts the actual release at the last position if playback stalls', () => {
  const origin = versionSwitchOrigin(plan, playing, false);
  expect(failedVersionSwitch(origin, plan, { ...playing, state: 'buffering', waiting: true })).toEqual({
    kind: 'restart', versionId: '1080p-release', position: 242, paused: false,
  });
});

test('an unavailable replacement preserves an unfinished seek and intentional pause', () => {
  const origin = versionSwitchOrigin(plan, { ...playing, seekTarget: 719, state: 'paused' }, true);
  expect(failedVersionSwitch(origin, { ...plan, sourceGeneration: 4, sourceFailure: 'version_unavailable' },
    { ...playing, state: 'buffering', sourceGeneration: 4, position: 0 })).toEqual({
    kind: 'restart', versionId: '1080p-release', position: 719, paused: true,
  });
});

test('a failed reply does not interrupt confirmed playback or overwrite a newer source', () => {
  const origin = versionSwitchOrigin(plan, playing, false);
  expect(failedVersionSwitch(origin, plan, { ...playing, position: 244 }, false, 'feature_unavailable')).toEqual({ kind: 'keep' });
  expect(failedVersionSwitch(origin, plan, { ...playing, position: 244 })).toMatchObject({ kind: 'restart', position: 244 });
  expect(failedVersionSwitch(origin, { ...plan, sourceGeneration: 4, selectedVersionId: '4k' }, playing)).toEqual({ kind: 'superseded' });
  expect(failedVersionSwitch(origin, { ...plan, sessionId: 'another' }, playing)).toEqual({ kind: 'superseded' });
});

test('a strict refusal keeps a release still advancing and restores a stalled one', () => {
  const origin = versionSwitchOrigin(plan, playing, false);
  expect(failedVersionSwitch(origin, plan, { ...playing, position: 244 }, false, 'version_unavailable')).toEqual({ kind: 'keep' });
  expect(failedVersionSwitch(origin, plan, playing, false, 'version_unavailable')).toMatchObject({ kind: 'restart', position: 242 });
});

test('an unknown origin keeps an advancing stream even if the switch times out', () => {
  const auto = { id: 'auto', label: 'Auto · now 1080p', recommended: true, availability: 'instant' } as const;
  const missing = { ...plan, playingVersionId: null, versions: [auto] };
  const origin = versionSwitchOrigin(missing, playing, false);
  expect(origin.versionId).toBeUndefined();
  expect(failedVersionSwitch(origin, missing, { ...playing, position: 244 })).toEqual({ kind: 'keep' });
  expect(versionSwitchOrigin({ ...missing, playingVersionId: auto.id }, playing, false).versionId).toBeUndefined();
});

test('an unknown origin restarts on Auto at the held clock when the outgoing stream stalls', () => {
  const missing = { ...plan, playingVersionId: null };
  const origin = versionSwitchOrigin(missing, playing, false);
  expect(failedVersionSwitch(origin, missing, { ...playing, state: 'buffering', waiting: true, position: 243 }))
    .toEqual({ kind: 'restart', versionId: null, position: 243, paused: false });
});

test('an unknown origin preserves an in-flight seek and pause when the replacement fails at zero', () => {
  const missing = { ...plan, playingVersionId: null };
  const origin = versionSwitchOrigin(missing, { ...playing, seekTarget: 300, state: 'paused' }, true);
  const refused = { ...missing, sourceGeneration: 4, sourceFailure: 'version_unavailable' } as const;
  expect(failedVersionSwitch(origin, refused, { ...playing, sourceGeneration: 4, position: 0, state: 'buffering' }))
    .toEqual({ kind: 'restart', versionId: null, position: 300, paused: true });
});
test('an exact handle needs no picker row, and a legacy explicit row can still be reopened', () => {
  const row = { id: 'explicit', label: 'HDR10 Blu-ray', recommended: false, availability: 'cached' } as const;
  expect(versionSwitchOrigin({ ...plan, versions: [] }, playing, false).versionId).toBe('1080p-release');
  expect(versionSwitchOrigin({ ...plan, selectedVersionId: row.id, playingVersionId: undefined, versions: [row] }, playing, false).versionId)
    .toBe(row.id);
  expect(versionSwitchOrigin({ ...plan, selectedVersionId: row.id, playingVersionId: null, versions: [row] }, playing, false).versionId)
    .toBeUndefined();
});

test('the player clock keeps the rollback cursor before a replacement plan arrives', () => {
  expect(present(null, null, undefined, { position: 242, duration: 960 }))
    .toMatchObject({ position: 242, duration: 960 });
});
