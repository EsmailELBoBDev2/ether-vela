import type * as V from '../../wire';
import { detailModel } from '../../discovery/models';
import type { DetailModel } from '../../models';
import type { AuthPhase } from '../auth';
import type { DownloadRecord, VerifiedDownloadCopy } from '../downloads';
import { offlinePlaybackSessionId } from '../playback/offline';

/** The segments of an index path, refusing anything that could leave its title's directory. */
export function downloadPathSegments(relativePath: string): string[] {
  const segments = relativePath.trim().replace(/^\/+/, '').split('/');
  if (!relativePath.trim() || segments.some(segment => !segment || segment === '.' || segment === '..' ||
      segment.includes('\\') || /[\u0000-\u001f\u007f]/.test(segment) || /^[a-z]:$/i.test(segment))) {
    throw new Error('Invalid relative download path');
  }
  return segments;
}

/**
 * Whether `baseDirectoryUrl` is a downloads root the core may resolve against: a native `file:///`
 * directory, or a desktop shell's own download route (`vela-app://app/vela-downloads/`,
 * `http://vela.localhost/vela-downloads/`): no credentials, query, fragment or encoded separators.
 */
export function validDownloadsBase(baseDirectoryUrl: string): boolean {
  // Swift supplies an escaped absolute base URL and raw path components. React Native's URL
  // parser does not implement pathname semantics for file: URLs.
  if (/^file:\/\/\/[^?#]+$/.test(baseDirectoryUrl)) return !/(^|\/)\.\.?(\/|$)/.test(baseDirectoryUrl.slice(7));
  return /^(vela-app:\/\/app|http:\/\/vela\.localhost)\/vela-downloads\/?$/.test(baseDirectoryUrl);
}

/**
 * Resolve a relative path from `index.json` against the current base `vela-downloads/` URL.
 * Storing relative paths keeps files valid when iOS rotates the app container UUID.
 */
export function resolveDownloadFileUrl(baseDirectoryUrl: string, relativePath: string): string {
  const segments = downloadPathSegments(relativePath);
  if (!validDownloadsBase(baseDirectoryUrl)) {
    throw new Error('Downloads base directory must be a file: URL or the app\'s download route');
  }
  const base = baseDirectoryUrl.endsWith('/') ? baseDirectoryUrl : `${baseDirectoryUrl}/`;
  return base + segments.map(encodeURIComponent).join('/');
}

/** Resolves stored relative paths to the URLs players and images use. */
export type DownloadFileResolver = (relativePath: string) => string;

function verifiedCopy(item: DownloadRecord): VerifiedDownloadCopy | DownloadRecord {
  return item.status === 'completed' && item.mediaPath ? item : item.previousCompleted ?? item;
}

/** Every stored file a record's verified copy plays or shows: media, sidecars and poster. */
export function downloadFilePaths(item: DownloadRecord): string[] {
  const verified = verifiedCopy(item);
  return [verified.mediaPath, verified.posterPath ?? item.posterPath, ...Object.values(verified.sidecarPaths ?? {})]
    .filter((path): path is string => typeof path === 'string' && !!path);
}

/** Whether a record has a verified local copy ready for offline playback (including while a replacement downloads). */
export function isPlayableDownload(item: DownloadRecord | undefined): item is DownloadRecord {
  if (!item) return false;
  if (item.status === 'completed' && !!item.mediaPath) return true;
  return !!item.previousCompleted?.mediaPath;
}

/**
 * Build a local `PlaybackPlan` from a downloaded record: one ready `original` path with
 * `transport: 'file'` and a `file://` URL, embedded tracks with their stream indexes, and
 * downloaded external subtitle sidecars rewritten to `file://` URLs.
 */
export function localPlaybackPlan(
  item: DownloadRecord,
  base: string | DownloadFileResolver,
  options?: { positionSeconds?: number; sessionId?: string },
): V.PlaybackPlan {
  const verified = verifiedCopy(item);
  if (!verified.mediaPath) throw new Error('Download has no verified local media file');
  const resolve: DownloadFileResolver = typeof base === 'string' ? path => resolveDownloadFileUrl(base, path) : base;
  const mediaUrl = resolve(verified.mediaPath);
  const sidecarPaths = verified.sidecarPaths ?? {};
  const subtitleTracks: V.Track[] = [];
  for (const track of verified.subtitleTracks) {
    if (track.delivery?.kind === 'external') {
      const rel = sidecarPaths[track.id];
      if (!rel) continue;
      const localUrl = resolve(rel);
      subtitleTracks.push({
        ...track,
        ...(track.url ? { url: localUrl } : {}),
        delivery: { ...track.delivery, url: localUrl },
      });
    } else if (!track.delivery || track.delivery.kind === 'embedded') {
      subtitleTracks.push({ ...track, delivery: { kind: 'embedded' } });
    }
  }
  const selectedSubtitleTrackId =
    verified.selectedSubtitleTrackId && subtitleTracks.some(t => t.id === verified.selectedSubtitleTrackId)
      ? verified.selectedSubtitleTrackId
      : null;
  const selectedAudioTrackId =
    verified.selectedAudioTrackId && verified.audioTracks.some(t => t.id === verified.selectedAudioTrackId)
      ? verified.selectedAudioTrackId
      : verified.audioTracks.find(t => t.default)?.id ?? verified.audioTracks[0]?.id;
  const duration = item.title.durationSeconds ?? 0;
  const rawPosition = options?.positionSeconds ?? item.title.watch?.positionSeconds ?? 0;
  const positionSeconds = duration > 0 ? Math.min(Math.max(0, rawPosition), duration) : Math.max(0, rawPosition);
  return {
    sessionId: options?.sessionId ?? offlinePlaybackSessionId(item.titleId),
    revision: 1,
    sourceGeneration: 0,
    seekGeneration: 0,
    titleId: item.titleId,
    title: item.title.name,
    state: 'ready',
    positionSeconds,
    durationSeconds: duration,
    paths: [
      {
        id: 'original',
        kind: 'direct',
        transport: 'file',
        mimeType: item.mimeType,
        readiness: 'ready',
        url: mediaUrl,
        original: true,
        range: true,
        ...(verified.byteLength ? { byteLength: verified.byteLength } : {}),
        ...(verified.sourceId ? { sourceId: verified.sourceId, timelineId: verified.sourceId, timelineOriginSeconds: 0 } : {}),
        ...(verified.originalVideo ? { originalVideo: verified.originalVideo } : {}),
        qualities: [],
        boundaries: [],
      },
    ],
    selectedPathId: 'original',
    audioTracks: verified.audioTracks,
    subtitleTracks,
    ...(selectedAudioTrackId ? { selectedAudioTrackId } : {}),
    selectedSubtitleTrackId,
    chapters: verified.chapters,
    ...(verified.markers?.length ? { markers: verified.markers } : {}),
    fallback: { state: 'unsupported', reason: 'Playing downloaded original file locally' },
  };
}

/** Build a `DetailModel` from a downloaded record so `/watch/[id]` and title views have metadata offline. */
export function downloadedDetailModel(item: DownloadRecord, base?: string | DownloadFileResolver, artWidth = 2560): DetailModel {
  const model = detailModel({
    title: item.title,
    canPlay: true,
    extras: [],
    chapters: item.chapters,
    cast: [],
    crew: [],
  }, undefined, artWidth);
  const posterPath = (item.status === 'completed' ? item.posterPath : item.previousCompleted?.posterPath) ?? item.posterPath;
  if (posterPath && base && model.title[0]) {
    try {
      const localPoster = typeof base === 'string' ? resolveDownloadFileUrl(base, posterPath) : base(posterPath);
      model.title[0] = { ...model.title[0], poster: localPoster, backdrop: model.title[0].backdrop || localPoster };
    } catch {
      // Keep original artwork reference if local poster path cannot be resolved.
    }
  }
  return model;
}

/**
 * Whether a route is permitted when `auth.phase` is `'signed-out'` or `'offline'`.
 * While `'offline'`, `/downloads` and `/watch/<id>` for a playable downloaded title are allowed through.
 */
export function allowsOfflineRoute(
  phase: AuthPhase,
  pathname: string,
  hasPlayableDownload: (titleId: string) => boolean,
  /** Signed out after the server refused the session, with that viewer's downloads kept. */
  waitingForSignIn = false,
): boolean {
  if (pathname === '/sign-in' || pathname === '/connect') return true;
  if (phase !== 'offline' && !(phase === 'signed-out' && waitingForSignIn)) return false;
  if (pathname === '/downloads') return true;
  const watchMatch = /^\/watch\/([^/?#]+)$/.exec(pathname);
  if (watchMatch) {
    try {
      return hasPlayableDownload(decodeURIComponent(watchMatch[1]!));
    } catch {
      return false;
    }
  }
  return false;
}
