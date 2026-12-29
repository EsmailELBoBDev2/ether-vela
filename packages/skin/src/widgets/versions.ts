import { msg, versionUnavailableReason, type VersionItem } from '@vela/core';

/** Keep rounded choice cards clear of their outline even when extra lines make them taller. */
export function versionControlLayout(radius: number) {
  const minHeight = 44;
  const borderWidth = 3;
  // Use the corner of a single-line control, even when a skin supplies a pill radius.
  const borderRadius = Math.min(radius, minHeight / 2);
  // Inside the stroke, the 45-degree point of the corner bounds a safe content rectangle.
  const innerRadius = Math.max(0, borderRadius - borderWidth);
  const inset = Math.ceil(innerRadius * (1 - Math.SQRT1_2)) + 4;
  return { minHeight, borderWidth, borderRadius, paddingHorizontal: Math.max(12, inset), paddingVertical: Math.max(7, inset) };
}

export function versionBadge(version: VersionItem, surface: 'detail' | 'quality' = 'quality'): string {
  if (version.remembered) return 'Remembered';
  if (version.pinned) return surface === 'detail' ? 'Pinned' : 'Pinned by owner';
  return surface === 'quality' && version.recommended ? 'Recommended' : '';
}

const ranges: Record<string, string> = { sdr: 'SDR', hdr10: 'HDR10', 'hdr10+': 'HDR10+', hlg: 'HLG', dv: 'Dolby Vision' };
const codecs: Record<string, string> = { h264: 'H.264', hevc: 'HEVC', av1: 'AV1', aac: 'AAC', ac3: 'Dolby Digital', eac3: 'Dolby Digital+', truehd: 'TrueHD', dts: 'DTS' };

const versionSize = /^(\d+(?:[.,]\d+)?)\s*(bytes?|[kmgt]i?b)$/i;
const stereoPrefix = /^3D\s*·\s*/i;

function stereoLayoutLabel(layout: string): string {
  switch (layout) {
    case 'side-by-side': return msg('player.version.stereo.layout.sideBySide');
    case 'top-bottom': return msg('player.version.stereo.layout.topBottom');
    case 'multiview': return msg('player.version.stereo.layout.multiview');
    case 'other': return msg('player.version.stereo.layout.other');
    default: return layout.replaceAll('-', ' ');
  }
}

export function versionStereoLabel(version: VersionItem): string {
  const stereo = version.stereo3d;
  if (!stereo) return '';
  const label = msg('player.version.stereo.label');
  if (!stereo.layout) return label;
  const layout = stereoLayoutLabel(stereo.layout);
  const packing = stereo.packing === 'half' ? msg('player.version.stereo.packing.half')
    : stereo.packing === 'full' ? msg('player.version.stereo.packing.full') : '';
  return msg('player.version.stereo.withLayout', {
    label, layout: packing ? msg('player.version.stereo.withPacking', { packing, layout }) : layout,
  });
}

const audioNames: Record<string, string> = {
  aac: 'AAC', ac3: 'DD', eac3: 'DD+', truehd: 'TrueHD', dts: 'DTS', dtshd: 'DTS-HD',
  flac: 'FLAC', opus: 'Opus', mp3: 'MP3', pcm: 'PCM', alac: 'ALAC', vorbis: 'Vorbis', mp2: 'MP2', ac4: 'AC-4',
};
const labelledAudio = /^(?:AAC|DD\+?|Dolby Digital\+?|TrueHD|DTS(?:-HD(?: MA)?|:X)?|FLAC|Opus|MP3|PCM|ALAC|Vorbis|MP2|AC-4)(?: Atmos)?(?: \d\.\d)?$/i;

function sourceAudio(version: VersionItem): string {
  const audio = version.audio;
  if (!audio) return '';
  const name = audioNames[audio.codec.toLowerCase().replace(/[^a-z0-9]/g, '')] ?? codec(audio.codec);
  return [name, audio.atmos ? 'Atmos' : '', audio.channels].filter(Boolean).join(' ');
}

export function versionLabel(version: VersionItem): string {
  if (isAutomaticVersion(version)) return msg('player.auto');
  return sourceVersionLabel(version);
}

/** Structured source facts take precedence over matching segments in a legacy display label. */
export function sourceVersionLabel(version: VersionItem): string {
  const alternative = /^Same-quality version (\d+)$/i.exec(version.label);
  if (alternative) {
    const picture = [version.resolution, ranges[version.dynamicRange ?? ''], version.source].filter(Boolean).join(' ');
    const audio = sourceAudio(version);
    const facts = [picture || codec(version.videoCodec), audio].filter(Boolean).join(' · ');
    return facts && (version.source || audio || version.dynamicRange)
      ? facts : msg('player.version.alternative', { facts: facts ? `${facts} · ` : '', number: alternative[1]! });
  }
  const sizes = new Set<string>();
  const label = version.stereo3d ? version.label.replace(stereoPrefix, '') : version.label;
  const canonicalSize = sizeChip(version.sizeBytes);
  const canonicalAudio = sourceAudio(version);
  return label.split(' · ').flatMap(fact => {
    const size = fact.match(versionSize);
    if (!size) return [canonicalAudio && labelledAudio.test(fact) ? canonicalAudio : fact];
    if (canonicalSize) {
      if (sizes.size) return [];
      sizes.add(canonicalSize);
      return [canonicalSize];
    }
    const key = `${Number(size[1]!.replace(',', '.'))} ${size[2]!.toLowerCase()}`;
    if (sizes.has(key)) return [];
    sizes.add(key);
    return [fact];
  }).join(' · ');
}

/** A short version label for the title's action row. */
export function versionSummary(version: VersionItem): string {
  if (isAutomaticVersion(version)) return versionLabel(version);
  const range = version.dynamicRange === 'dv' ? 'DV' : ranges[version.dynamicRange ?? ''];
  const quality = [version.resolution, range].filter(Boolean).join(' ');
  return quality || version.label.split(' · ')[0]!.trim();
}

function codec(value: string | undefined): string {
  if (!value) return '';
  const key = value.toLowerCase().replace(/[^a-z0-9]/g, '');
  return codecs[key] ?? value.toUpperCase();
}

// Sizes count in 1024³ bytes with one decimal, as the server's own version labels do ("1080p Remux ·
// DD 5.1 · 7.3 GB"), so a version's chip never contradicts its title.
export function sizeChip(bytes: number | undefined): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes.toFixed(0)} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  const gb = bytes / 1024 ** 3;
  return `${gb.toFixed(gb >= 100 ? 0 : 1)} GB`;
}

export function versionChips(version: VersionItem): string[] {
  const audio = version.audio;
  return [
    version.resolution ?? '', ranges[version.dynamicRange ?? ''] ?? '', codec(version.videoCodec),
    audio?.atmos ? 'Dolby Atmos' : '', codec(audio?.codec), audio?.channels ?? '',
    version.source ?? '', version.edition ?? '', ...(version.languages ?? []), sizeChip(version.sizeBytes),
  ].filter((value, index, all): value is string => !!value && all.indexOf(value) === index);
}

/** Details absent from the server label, plus the source's full release name when available. */
export function versionSheetFacts(version: VersionItem): { name: string; facts: string; release: string } {
  const name = versionLabel(version);
  if (isAutomaticVersion(version)) return { name, facts: '', release: '' };
  const words = new Set(name.toLowerCase().split(/[^a-z0-9-]+/));
  const source = version.disc?.format === 'dvd' ? 'DVD' : version.disc?.format === 'bluray' ? 'Blu-ray' : version.source;
  const size = name.split(' · ').some(part => versionSize.test(part)) ? '' : sizeChip(version.sizeBytes);
  const facts = [source, version.resolution].filter(value => value && !words.has(value.toLowerCase()));
  const release = version.releaseName?.trim() ?? '';
  const comparableRelease = version.stereo3d ? release.replace(stereoPrefix, '') : release;
  return {
    name,
    facts: [...facts, size].filter(Boolean).join(' · '),
    release: comparableRelease && release !== version.label && !name.toLowerCase().includes(comparableRelease.toLowerCase()) ? release : '',
  };
}

/** Apply the title sheet's choice to this title's actions without changing explicit source requests. */
export function titleVersionArg(titleId: string, version: VersionItem | undefined, action: string, arg: string): string {
  if (!version) return arg;
  const [id, source, audio, start, explicit] = arg.split('|');
  if (id !== titleId || source) return arg;
  if (action === 'openDiscMenu') return version.disc && version.disc.menus !== 'none' ? `${id}|${version.id}` : arg;
  if (action !== 'play' || explicit) return arg;
  // An explicit Auto choice must override a remembered release for this play.
  return `${id}||${audio ?? ''}|${start ?? ''}|${version.id}`;
}

/** The smaller fact set that stays legible inside the player's compact quality menu. */
export function versionMenuChips(version: VersionItem): string[] {
  if (isAutomaticVersion(version)) return [versionBadge(version)].filter(Boolean);
  const range = ranges[version.dynamicRange ?? ''] ?? '';
  const size = versionLabel(version).split(' · ').some(part => versionSize.test(part)) ? '' : sizeChip(version.sizeBytes);
  return [
    version.stereo3d ? '3D' : '',
    versionBadge(version),
    version.resolution ?? '',
    range,
    version.audio?.atmos ? 'Dolby Atmos' : '',
    size,
  ].filter((value, index, values): value is string => !!value && values.indexOf(value) === index);
}

export function versionIsUnavailable(version: VersionItem): boolean {
  return version.availability === 'unavailable' || version.sourceAvailability === 'unavailable'
    || version.deliveryEligibility === 'ineligible';
}

export function versionAvailability(version: VersionItem): string {
  if (versionIsUnavailable(version)) {
    return versionUnavailableReason(version.unavailableReason) || version.note || msg('player.version.sourceUnavailable');
  }
  const source = version.sourceAvailability ?? version.availability;
  if (version.deliveryEligibility === 'eligible' && (source === 'cached' || source === 'instant')) return msg('player.version.deliveryReady');
  if (version.deliveryEligibility === 'unknown' && (source === 'cached' || source === 'instant')) {
    return [msg(source === 'cached' ? 'player.version.sourceCached' : 'player.version.sourceAvailable'),
      msg('player.version.deliveryUnverified')].join(' · ');
  }
  if (version.note) return version.note;
  if (version.availability === 'fetch') return msg('player.version.sourcePreparing');
  return msg(version.availability === 'cached' ? 'player.version.sourceCached' : 'player.version.sourceAvailable');
}

export const VERSION_SWITCH_LIMIT_MS = 20_000;
const VERSION_SWITCH_REQUEST_LIMIT_MS = 12_000;

export function versionSwitchRequestBudget(remainingMs: number): number {
  return Math.max(0, Math.min(VERSION_SWITCH_REQUEST_LIMIT_MS, remainingMs));
}

export function preparingRetry(code: string | undefined, retry: { allowed?: boolean; afterSeconds?: number; maxAttempts?: number } | undefined, attempt: number, remainingMs: number): number | null {
  const allowed = retry?.allowed ?? (code === 'version_preparing');
  if (!allowed || (retry?.maxAttempts !== undefined && attempt >= retry.maxAttempts)) return null;
  const seconds = Math.max(1, Math.ceil(retry?.afterSeconds ?? 1));
  return seconds * 1000 < remainingMs ? seconds : null;
}

/**
 * The notice while a refused version switch waits to ask again: the server preparing the release
 * says "Preparing…", any other retry the server allows (no free playback stream) says "Retrying…".
 */
export function versionRetryNotice(code: string | undefined): string {
  const preparing = code === 'version_preparing' || code === 'preparing' || code === 'preparation_pending';
  return msg(preparing ? 'player.version.preparing' : 'player.retrying');
}

export function isAutomaticVersion(version: VersionItem): boolean {
  return version.label === 'Auto' || version.label === 'Auto (best available)' || version.label.startsWith('Auto · ');
}

/** Ether can tag Auto with its active release and then return that release as selectedVersionId. */
export function activeAutomaticVersion(versions: readonly VersionItem[] | undefined): VersionItem | undefined {
  return versions?.find(version => version.label.startsWith('Auto · now '));
}

export function versionChoiceId(versions: readonly VersionItem[] | undefined, selectedId?: string | null,
  playingId?: string | null): string | undefined {
  const auto = !selectedId || selectedId === playingId ? activeAutomaticVersion(versions) : undefined;
  return auto?.id ?? selectedId ?? undefined;
}

export function versionMenuGroups<T>(versions: VersionItem[] | undefined, converted: T[]) {
  return { versions: versions ?? [], converted };
}

/** The listed version the server says is playing (Auto when it names Auto's id), if any. */
export function selectedVersion(versions: VersionItem[] | undefined, selectedVersionId: string | null | undefined): VersionItem | undefined {
  return selectedVersionId ? versions?.find(version => version.id === selectedVersionId) : undefined;
}

/** Prefer the current row, then the first usable choice (Auto heads the list when offered). */
export function versionSheetEntry(versions: VersionItem[], currentId: string | undefined): string | undefined {
  const current = selectedVersion(versions, currentId);
  if (current && !versionIsUnavailable(current)) return current.id;
  return versions.find(version => !versionIsUnavailable(version))?.id;
}

/** The release the player's converted qualities come from, by name: the release the server says
 * is playing where it says (Auto's pick included), else the chosen release; '' for the current
 * version (Auto, which is the first row and picks a release itself, or no named choice). */
export function convertedFrom(versions: VersionItem[] | undefined, selectedVersionId: string | undefined, playingLabel = ''): string {
  if (playingLabel.trim()) return playingLabel.split(' · ')[0]!.trim();
  const selected = selectedVersion(versions, selectedVersionId);
  return selected && selected.id !== versions?.[0]?.id ? selected.label.split(' · ')[0]! : '';
}

/** A version row's status line: "Playing now" on the release the server says is playing (which
 * under Auto is another row than the one chosen), then the row's availability. */
export function versionRowStatus(version: VersionItem, playingVersionId: string | null | undefined): string {
  const availability = versionAvailability(version);
  return version.id === playingVersionId ? msg('player.version.playing') : availability;
}

/** Whether the server plays another release in place of this chosen one. Auto picks its release itself. */
export function versionReplaced(chosen: VersionItem, playingVersionId: string | null | undefined): boolean {
  return playingVersionId !== undefined && playingVersionId !== chosen.id && !isAutomaticVersion(chosen);
}

/** The release playing when no row of the menu is it (Auto resolving to a release it does not
 * list), for a line under the rows: '' when a row is it or the server does not say. */
export function playingElsewhere(versions: VersionItem[] | undefined, playingVersionId: string | null | undefined, playingLabel: string): string {
  if (!playingLabel || playingVersionId === undefined) return '';
  if (playingVersionId !== null && versions?.some(version => version.id === playingVersionId)) return '';
  return msg('player.version.playingRelease', { release: playingLabel });
}

export type VersionTier = '4K' | '1080p' | '720p' | 'SD' | 'other';
const TIERS: readonly VersionTier[] = ['4K', '1080p', '720p', 'SD', 'other'];
const TIER_HEADINGS: Record<VersionTier, string> = { '4K': '4K · 2160p', '1080p': '1080p', '720p': '720p', SD: 'SD', other: 'Other' };

export function versionTier(version: VersionItem): VersionTier {
  switch (version.resolution) {
    case '4K': case '1080p': case '720p': return version.resolution;
    case '576p': case '480p': case 'SD': return 'SD';
    default: return 'other';
  }
}

export function versionTierHeading(tier: VersionTier): string {
  return TIER_HEADINGS[tier];
}

/** The version sheet: Auto as its own card, then every release grouped by picture tier, best first, in server order. */
export function versionSheetSections(versions: readonly VersionItem[]): {
  auto?: VersionItem; groups: { tier: VersionTier; heading: string; versions: VersionItem[] }[];
} {
  const auto = versions.find(isAutomaticVersion);
  const releases = versions.filter(version => !isAutomaticVersion(version));
  const groups = TIERS.map(tier => ({ tier, heading: versionTierHeading(tier), versions: releases.filter(version => versionTier(version) === tier) }))
    .filter(group => group.versions.length > 0);
  return { auto, groups };
}

/** The release Auto plays, when the list says: the server's recommended release. */
export function automaticPick(versions: readonly VersionItem[]): VersionItem | undefined {
  return versions.find(version => !isAutomaticVersion(version) && version.recommended && !versionIsUnavailable(version));
}

/** A tier above Auto's pick: shown as a higher version than Auto plays. */
export function tierAbove(tier: VersionTier, pick: VersionItem | undefined): boolean {
  if (!pick || tier === 'other') return false;
  const picked = versionTier(pick);
  return picked !== 'other' && TIERS.indexOf(tier) < TIERS.indexOf(picked);
}

/** Average bitrate from the release's size and verified running time ('' when either is unknown). */
export function versionBitrate(version: VersionItem): string {
  const { sizeBytes, durationSeconds } = version;
  if (!sizeBytes || !durationSeconds || !Number.isFinite(sizeBytes) || !Number.isFinite(durationSeconds) || sizeBytes <= 0 || durationSeconds <= 0) return '';
  const mbps = sizeBytes * 8 / durationSeconds / 1_000_000;
  return `${mbps.toFixed(mbps >= 100 ? 0 : 1)} Mbps`;
}

/** A release's name in the sheet: its picture tier, then what tells same-tier releases apart. */
export function versionRowTitle(version: VersionItem): string {
  if (isAutomaticVersion(version) || !version.resolution) return versionLabel(version);
  const picture = version.resolution === '4K' ? '4K Ultra HD' : version.resolution;
  const source = version.disc?.format === 'dvd' ? 'DVD' : version.disc?.format === 'bluray' ? 'Blu-ray' : version.source;
  return [version.stereo3d ? '3D' : '', picture, source, version.edition].filter(Boolean).join(' · ');
}

/** The one-line technical facts under a release: codecs, range, bitrate and size. */
export function versionRowFacts(version: VersionItem): string {
  if (isAutomaticVersion(version)) return '';
  const range = version.dynamicRange && version.dynamicRange !== 'sdr' ? ranges[version.dynamicRange] ?? '' : '';
  return [codec(version.videoCodec), range, sourceAudio(version), versionBitrate(version), sizeChip(version.sizeBytes)]
    .filter((value, index, all): value is string => !!value && all.indexOf(value) === index).join(' · ');
}
