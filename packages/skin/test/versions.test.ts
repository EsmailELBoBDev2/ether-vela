import { expect, test } from 'bun:test';
import type { VersionItem } from '@vela/core';
import { convertedFrom, playingElsewhere, preparingRetry, selectedVersion, titleVersionArg, versionAvailability, versionBadge, versionChoiceId, versionChips, versionControlLayout, versionIsUnavailable, versionLabel, versionMenuChips, versionMenuGroups, versionRowStatus, versionSheetEntry, versionSheetFacts, versionStereoLabel, versionSummary, versionReplaced, versionRetryNotice, versionSwitchRequestBudget, VERSION_SWITCH_LIMIT_MS, versionSheetSections, automaticPick, tierAbove, versionRowTitle, versionRowFacts, versionBitrate, versionTier } from '../src/widgets/versions';

test('a tall version card keeps its content clear of the rounded focus stroke', () => {
  const square = versionControlLayout(4);
  expect(square).toMatchObject({ borderRadius: 4, paddingHorizontal: 12, paddingVertical: 7 });

  const { borderRadius, borderWidth, paddingHorizontal, paddingVertical } = versionControlLayout(999);
  expect(borderRadius).toBe(22);
  const innerRadius = borderRadius - borderWidth;
  const dx = Math.max(0, innerRadius - paddingHorizontal);
  const dy = Math.max(0, innerRadius - paddingVertical);
  expect(Math.hypot(dx, dy)).toBeLessThan(innerRadius);
});

const version: VersionItem = {
  id: 'v1', label: '4K Dolby Vision Remux', recommended: true, remembered: true, pinned: true,
  resolution: '4K', dynamicRange: 'dv', videoCodec: 'hevc',
  audio: { codec: 'truehd', channels: '7.1', atmos: true }, source: 'Remux', edition: 'Director’s Cut',
  languages: ['English'], sizeBytes: 67_800_000_000, availability: 'fetch',
};

test('version presentation applies badge priority and tidy, de-duplicated chips', () => {
  expect(versionBadge(version)).toBe('Remembered');
  expect(versionBadge({ ...version, remembered: undefined })).toBe('Pinned by owner');
  expect(versionBadge({ ...version, remembered: undefined, pinned: undefined })).toBe('Recommended');
  expect(versionChips(version)).toEqual(['4K', 'Dolby Vision', 'HEVC', 'Dolby Atmos', 'TrueHD', '7.1', 'Remux', 'Director’s Cut', 'English', '63.1 GB']);
  expect(versionMenuChips(version)).toEqual(['Remembered', '4K', 'Dolby Vision', 'Dolby Atmos', '63.1 GB']);
  expect(versionAvailability(version)).toBe('May take a moment to prepare');
});

test('stereo rows replace the leading 3D prefix with a chip and spell out the layout', () => {
  const label = '3D · Half Top/Bottom · 4K · Extended · 123 GB';
  const legacy = { ...version, label, releaseName: label, sizeBytes: undefined };
  const stereo: VersionItem = { ...legacy, stereo3d: { layout: 'top-bottom', packing: 'half' } };
  expect(versionLabel(legacy)).toBe(label);
  expect(versionMenuChips(legacy)).not.toContain('3D');
  expect(versionStereoLabel(legacy)).toBe('');
  expect(versionLabel(stereo)).toBe('Half Top/Bottom · 4K · Extended · 123 GB');
  expect(versionSheetFacts(stereo)).toMatchObject({ name: versionLabel(stereo), release: '' });
  expect(versionMenuChips(stereo)).toEqual(['3D', ...versionMenuChips(legacy)]);
  expect(versionStereoLabel(stereo)).toBe('3D, half top and bottom');
  expect(versionLabel({ ...stereo, label: 'Extended Cut' })).toBe('Extended Cut');
  expect(versionStereoLabel({ ...stereo, stereo3d: { layout: 'side-by-side', packing: 'full' } })).toBe('3D, full side by side');
  expect(versionStereoLabel({ ...stereo, stereo3d: { layout: 'multiview' } })).toBe('3D, multiview');
  expect(versionStereoLabel({ ...stereo, stereo3d: { layout: 'other' } })).toBe('3D, other');
  expect(versionStereoLabel({ ...stereo, stereo3d: { layout: 'future-layout' } })).toBe('3D, future layout');
});

test('an unavailable source or an ineligible delivery prevents a working version choice', () => {
  const unhealthy = { ...version, availability: 'instant', sourceAvailability: 'unavailable', deliveryEligibility: 'eligible' } as const;
  expect(versionIsUnavailable(unhealthy)).toBe(true);
  expect(versionAvailability(unhealthy)).toBe('Unavailable');
  expect(versionIsUnavailable({ ...version, deliveryEligibility: 'ineligible' })).toBe(true);
  expect(versionIsUnavailable({ ...version, sourceAvailability: 'fetch', deliveryEligibility: 'unknown' })).toBe(false);
});

test('quality menu groups originals before converted options', () => {
  const groups = versionMenuGroups([version], [{ id: '720p' }, { id: '480p' }]);
  expect(groups.versions.map(item => item.id)).toEqual(['v1']);
  expect(groups.converted.map(item => item.id)).toEqual(['720p', '480p']);
});

test('version preparation honours the server attempt limit inside the total time budget', () => {
  expect(preparingRetry('version_preparing', { afterSeconds: 2, maxAttempts: 3 }, 1, 5_000)).toBe(2);
  expect(preparingRetry('version_preparing', { afterSeconds: 2, maxAttempts: 3 }, 2, 5_000)).toBe(2);
  expect(preparingRetry('version_preparing', { afterSeconds: 2, maxAttempts: 3 }, 3, 5_000)).toBeNull();
  expect(preparingRetry('version_preparing', { afterSeconds: 2 }, 1, 2_000)).toBeNull();
  expect(preparingRetry('version_preparing', { allowed: false }, 1, 8_000)).toBeNull();
  expect(preparingRetry('version_unavailable', { afterSeconds: 2 }, 1, 8_000)).toBeNull();
});

test('a capacity refusal retries only with permission and time for another attempt', () => {
  const retry = { allowed: true, afterSeconds: 5 };
  expect(preparingRetry('playback_capacity', retry, 1, 8_000)).toBe(5);
  expect(preparingRetry('playback_capacity', { afterSeconds: 5 }, 1, 8_000)).toBeNull();
  expect(preparingRetry('playback_capacity', { ...retry, allowed: false }, 1, 8_000)).toBeNull();
  expect(preparingRetry('playback_capacity', retry, 3, 8_000)).toBe(5);
  expect(preparingRetry('playback_capacity', { ...retry, maxAttempts: 1 }, 1, 8_000)).toBeNull();
  expect(preparingRetry('playback_capacity', retry, 1, 5_000)).toBeNull();
});

test('a version switch waiting on the server preparing says Preparing, any other allowed retry says Retrying', () => {
  for (const code of ['version_preparing', 'preparing', 'preparation_pending']) expect(versionRetryNotice(code)).toBe('Preparing…');
  for (const code of ['playback_capacity', 'capacity_exhausted', 'network', undefined]) expect(versionRetryNotice(code)).toBe('Retrying…');
});

test('a version request gets at most twelve seconds within the twenty-second switch', () => {
  expect(VERSION_SWITCH_LIMIT_MS).toBe(20_000);
  expect(versionSwitchRequestBudget(VERSION_SWITCH_LIMIT_MS)).toBe(12_000);
  expect(versionSwitchRequestBudget(12_000)).toBe(12_000);
  expect(versionSwitchRequestBudget(0)).toBe(0);
  expect(versionSwitchRequestBudget(-1)).toBe(0);
});

test('a version retry spends the original deadline on both backoff and the next request', () => {
  const remainingMs = VERSION_SWITCH_LIMIT_MS - 8_625;
  const wait = preparingRetry('playback_capacity', { allowed: true, afterSeconds: 5 }, 1, remainingMs);
  expect(wait).toBe(5);
  expect(versionSwitchRequestBudget(remainingMs - wait! * 1_000)).toBe(6_375);
  expect(preparingRetry('version_preparing', { afterSeconds: 5 }, 1, 5_001)).toBe(5);
});

test('encoder retirement can retry past two attempts until the elapsed time or server cap runs out', () => {
  const pending = { allowed: true, afterSeconds: 1, maxAttempts: 40 };
  expect(preparingRetry('encoder_pending', pending, 2, 18_000)).toBe(1);
  expect(preparingRetry('encoder_pending', pending, 10, 9_000)).toBe(1);
  expect(preparingRetry('encoder_pending', pending, 12, 1_000)).toBeNull();
  expect(preparingRetry('encoder_pending', pending, 40, 5_000)).toBeNull();
});

const auto: VersionItem = { id: 'auto-id', label: 'Auto', recommended: true, availability: 'instant' };
const top: VersionItem = { ...version, id: 'v4k', label: '4K Dolby Vision Remux · TrueHD Atmos 7.1', availability: 'instant' };
const web: VersionItem = { id: 'v1080', label: '1080p WEB-DL · DD+ 5.1', recommended: false, availability: 'cached' };

test('Versions opens on the current usable row or falls back to Auto', () => {
  const unavailable = { ...top, availability: 'unavailable' } as const;
  expect(versionSheetEntry([auto, top, web], web.id)).toBe(web.id);
  expect(versionSheetEntry([auto, top], undefined)).toBe(auto.id);
  expect(versionSheetEntry([auto, unavailable], unavailable.id)).toBe(auto.id);
  expect(versionSheetEntry([unavailable], unavailable.id)).toBeUndefined();
});

test('Versions skips rows disabled by source availability or delivery eligibility', () => {
  const missing: VersionItem = { ...top, sourceAvailability: 'unavailable' };
  const ineligible: VersionItem = { ...web, deliveryEligibility: 'ineligible' };
  expect(versionSheetEntry([missing, ineligible, auto], missing.id)).toBe(auto.id);
  expect(versionSheetEntry([missing, ineligible, auto], ineligible.id)).toBe(auto.id);
  expect(versionSheetEntry([missing, ineligible], ineligible.id)).toBeUndefined();
});

test('title action summaries use short quality facts and fall back to the version label', () => {
  expect(versionSummary(top)).toBe('4K DV');
  expect(versionSummary(auto)).toBe('Auto');
  expect(versionSummary({ ...top, resolution: undefined, dynamicRange: undefined })).toBe('4K Dolby Vision Remux');
});

test('a server naming Auto as playing selects the Auto row, and conversions are from the current version', () => {
  const versions = [auto, top, web];
  expect(selectedVersion(versions, 'auto-id')?.label).toBe('Auto');
  expect(convertedFrom(versions, 'auto-id')).toBe('');
  expect(convertedFrom(versions, 'v1080')).toBe('1080p WEB-DL');
  // The top release sent as its own row beside Auto stays a row of its own and can be named.
  expect(versionMenuGroups(versions, []).versions.map(item => item.id)).toEqual(['auto-id', 'v4k', 'v1080']);
  expect(convertedFrom(versions, 'v4k')).toBe('4K Dolby Vision Remux');
  expect(selectedVersion(versions, 'gone')).toBeUndefined();
  expect(convertedFrom(versions, undefined)).toBe('');
});

test('the release playing is marked on its row, also when Auto is the choice', () => {
  expect(versionRowStatus(top, 'v4k')).toBe('Playing now');
  expect(versionRowStatus(auto, 'v4k')).toBe('Source available');
  expect(versionRowStatus(web, undefined)).toBe('Source cached');
  // The picked row can be pressed again while another release plays for it; Auto picks its own.
  expect(versionReplaced(top, 'v1080')).toBe(true);
  expect(versionReplaced(top, 'v4k')).toBe(false);
  expect(versionReplaced(top, undefined)).toBe(false);
  expect(versionReplaced(auto, 'v1080')).toBe(false);
  expect(versionAvailability({ ...top, availability: 'unavailable', note: 'This device cannot play this version.' })).toBe('This device cannot play this version.');
  expect(versionAvailability({ ...web, sourceAvailability: 'cached', availability: 'fetch', deliveryEligibility: 'unknown' }))
    .toBe('Source cached · Playback unverified on this device');
  expect(versionAvailability({ ...top, deliveryEligibility: 'eligible' })).toBe('Ready');
  expect(versionAvailability({ ...top, availability: 'unavailable', deliveryEligibility: 'ineligible', unavailableReason: 'no_compatible_path' }))
    .toBe('This server has no way to play this version on this device.');
});

test('a playing release the menu does not list is named under the rows', () => {
  const versions = [auto, top, web];
  expect(playingElsewhere(versions, 'v4k', top.label)).toBe('');
  expect(playingElsewhere(versions, null, '720p HDTV · AAC 2.0')).toBe('Playing 720p HDTV · AAC 2.0');
  expect(playingElsewhere(versions, 'gone', '720p HDTV')).toBe('Playing 720p HDTV');
  expect(playingElsewhere(versions, undefined, '')).toBe('');
});

test('conversions are named from the release actually playing, Auto\'s pick included', () => {
  expect(convertedFrom([auto, top, web], 'auto-id', '1080p WEB-DL · DD+ 5.1 · 4.2 GB')).toBe('1080p WEB-DL');
  expect(convertedFrom([auto, top, web], 'v4k', '1080p WEB-DL · DD+ 5.1')).toBe('1080p WEB-DL');
  expect(convertedFrom([auto, top, web], 'v4k', '')).toBe('4K Dolby Vision Remux');
});

test('a version size chip counts as the server label does, so it never contradicts the title', () => {
  const base = { id: 'v', label: '', kind: 'original', resolution: '1080p', availability: 'fetch' } as unknown as Parameters<typeof versionChips>[0];
  // Ether's labels read "7.3 GB" and "11.7 GB" for these files.
  expect(versionChips({ ...base, sizeBytes: 7_838_000_000 } as never)).toContain('7.3 GB');
  expect(versionChips({ ...base, sizeBytes: 12_560_000_000 } as never)).toContain('11.7 GB');
  expect(versionChips({ ...base, sizeBytes: 150 * 1024 ** 3 } as never)).toContain('150 GB');
});

test('the Versions sheet preserves the server label with each size fact shown once', () => {
  expect(versionLabel({ ...top, sizeBytes: undefined, label: 'SD · 9.4 GB · AndreMor · 9.4 GB' })).toBe('SD · 9.4 GB · AndreMor');
  expect(versionLabel({ ...top, sizeBytes: undefined, label: '4K · 10 GB · 1080p · 2 GB · 10.0 gb' })).toBe('4K · 10 GB · 1080p · 2 GB');
  expect(versionLabel(top)).toBe(top.label);
});

test('same-quality version slots show published technical facts in both pickers', () => {
  const placeholder = { ...version, label: 'Same-quality version 1' };
  expect(versionLabel(placeholder)).toBe('4K Dolby Vision Remux · TrueHD Atmos 7.1');
  expect(versionSheetFacts(placeholder).name).toBe('4K Dolby Vision Remux · TrueHD Atmos 7.1');
  expect(versionLabel({ ...placeholder, dynamicRange: undefined, audio: undefined, source: undefined }))
    .toBe('4K · Alternative 1');
});

test('title rows keep version labels and fill in missing technical facts and release names', () => {
  const dvd = { ...top, sizeBytes: undefined, label: 'DVD · SD · 9.4 GB · 9.4 GB', resolution: 'SD' as const, source: 'DVD' as const };
  expect(versionSheetFacts({ ...dvd, releaseName: 'Shrek.2.DVD' })).toEqual({
    name: 'DVD · SD · 9.4 GB', facts: '', release: 'Shrek.2.DVD',
  });
  expect(versionSheetFacts({ ...top, label: 'Collector’s Edition' })).toEqual({
    name: 'Collector’s Edition', facts: 'Remux · 4K · 63.1 GB', release: '',
  });
  expect(versionSheetFacts(auto)).toEqual({ name: 'Auto', facts: '', release: '' });
});

test('a title choice is carried into Play, Restart and Disc menu without touching explicit requests', () => {
  expect(titleVersionArg('title-1', top, 'play', 'title-1')).toBe('title-1||||v4k');
  expect(titleVersionArg('title-1', top, 'play', 'title-1||audio|0')).toBe('title-1||audio|0|v4k');
  expect(titleVersionArg('title-1', auto, 'play', 'title-1')).toBe(`title-1||||${auto.id}`);
  expect(titleVersionArg('title-1', undefined, 'play', 'title-1||audio|0')).toBe('title-1||audio|0');
  expect(titleVersionArg('title-1', { ...auto, label: 'Auto · 1080p Blu-ray' }, 'play', 'title-1||audio|0')).toBe(`title-1||audio|0|${auto.id}`);
  expect(titleVersionArg('title-1', { ...top, recommended: true }, 'play', 'title-1')).toBe('title-1||||v4k');
  const disc = { ...top, disc: { format: 'bluray', menus: 'scene' } } as const;
  expect(titleVersionArg('title-1', disc, 'openDiscMenu', 'title-1')).toBe('title-1|v4k');
  expect(titleVersionArg('title-1', auto, 'openDiscMenu', 'title-1')).toBe('title-1');
  expect(titleVersionArg('title-1', { ...disc, disc: { ...disc.disc, menus: 'none' } }, 'openDiscMenu', 'title-1')).toBe('title-1');
  expect(titleVersionArg('title-1', top, 'openDiscMenu', 'title-1|other')).toBe('title-1|other');
  expect(titleVersionArg('title-1', top, 'play', 'title-1||||other')).toBe('title-1||||other');
  expect(titleVersionArg('title-1', top, 'play', 'episode-1')).toBe('episode-1');
  expect(titleVersionArg('title-1', undefined, 'play', 'title-1')).toBe('title-1');
});

test('Auto stays a choice as the server resolves and changes its release', () => {
  for (const label of ['Auto (best available)', 'Auto · 1080p Remux · DTS-HD 5.1 · 29.0 GB',
    'Auto · now 4K Dolby Vision Blu-ray · TrueHD Atmos 7.1 · 43.2 GB']) {
    const choice = { ...version, label };
    expect(versionSummary(choice)).toBe('Auto');
    expect(versionSheetFacts(choice)).toEqual({ name: 'Auto', facts: '', release: '' });
    expect(versionMenuChips(choice)).toEqual(['Remembered']);
  }
});

test('a row uses the structured source size and audio even when label text disagrees', () => {
  const remux = { ...version, sizeBytes: Math.round(75.9 * 1024 ** 3),
    audio: { codec: 'dts', channels: '5.1' }, label: '4K Dolby Vision Remux · DTS-HD 5.1 · 82.6 GB' };
  expect(versionSheetFacts(remux).name).toBe('4K Dolby Vision Remux · DTS 5.1 · 75.9 GB');
  expect(versionMenuChips(remux)).toEqual(['Remembered', '4K', 'Dolby Vision']);
});

test('the Quality choice stays on Auto when Ether names the resolved release as selected', () => {
  const resolved = { ...version, id: 'active' };
  const activeAuto = { ...auto, label: 'Auto · now 4K Dolby Vision Remux' };
  expect(versionChoiceId([activeAuto, resolved], 'active', 'active')).toBe(auto.id);
  expect(versionChoiceId([auto, resolved], 'active', 'active')).toBe('active');
});

test('a saved release reads as remembered when Auto is the current selection', () => {
  const remembered = { ...version, id: 'remembered' };
  expect(versionChoiceId([auto, remembered], auto.id, remembered.id)).toBe(auto.id);
  expect(versionMenuChips(auto)).toEqual(['Recommended']);
  expect(versionMenuChips(remembered)).toContain('Remembered');
  expect(versionBadge(remembered, 'detail')).toBe('Remembered');
});

const release = (id: string, resolution: VersionItem['resolution'], extra: Partial<VersionItem> = {}): VersionItem =>
  ({ id, label: `${resolution} release`, recommended: false, resolution, availability: 'instant', ...extra });

test('the version sheet puts Auto first and groups releases by picture tier, best first, in server order', () => {
  const auto: VersionItem = { id: 'auto', label: 'Auto', recommended: false, availability: 'instant' };
  const list = [auto, release('a', '720p'), release('b', '4K'), release('c', '1080p'), release('d', '480p'), release('e', '4K'), release('f', undefined)];
  const { auto: head, groups } = versionSheetSections(list);
  expect(head?.id).toBe('auto');
  expect(groups.map(group => [group.heading, group.versions.map(version => version.id)])).toEqual([
    ['4K · 2160p', ['b', 'e']], ['1080p', ['c']], ['720p', ['a']], ['SD', ['d']], ['Other', ['f']],
  ]);
  expect(versionSheetSections([release('x', '1080p')]).auto).toBeUndefined();
});

test('tiers above the release Auto plays are marked higher; unknown tiers never are', () => {
  const pick = automaticPick([release('a', '4K', { recommended: true, availability: 'unavailable' }), release('b', '1080p', { recommended: true })]);
  expect(pick?.id).toBe('b');
  expect(tierAbove('4K', pick)).toBe(true);
  expect(tierAbove('1080p', pick)).toBe(false);
  expect(tierAbove('720p', pick)).toBe(false);
  expect(tierAbove('other', pick)).toBe(false);
  expect(tierAbove('4K', undefined)).toBe(false);
});

test('a release row names its tier and lists codecs, range, bitrate and size on one line', () => {
  const remux = release('r', '4K', { source: 'Remux', videoCodec: 'hevc', dynamicRange: 'hdr10', audio: { codec: 'truehd', channels: '7.1', atmos: true },
    sizeBytes: 2.4 * 1024 ** 3, durationSeconds: 1450 });
  expect(versionRowTitle(remux)).toBe('4K Ultra HD · Remux');
  expect(versionRowFacts(remux)).toBe('HEVC · HDR10 · TrueHD Atmos 7.1 · 14.2 Mbps · 2.4 GB');
  expect(versionBitrate({ ...remux, durationSeconds: undefined })).toBe('');
  const plain = release('p', '1080p', { videoCodec: 'h264', dynamicRange: 'sdr', audio: { codec: 'aac' } });
  expect(versionRowTitle(plain)).toBe('1080p');
  expect(versionRowFacts(plain)).toBe('H.264 · AAC');
  expect(versionRowTitle({ id: 'n', label: 'Some release', recommended: false, availability: 'instant' })).toBe('Some release');
  expect(versionTier(release('s', '576p'))).toBe('SD');
});
