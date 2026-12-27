'use strict';

const NO_TRACK = '/org/mpris/MediaPlayer2/TrackList/NoTrack';
const TRACK_PATH = '/org/mpris/MediaPlayer2/track/';
const MAX_SECONDS = Number.MAX_SAFE_INTEGER / 1e6;
const seconds = value => Number.isFinite(value) && Math.abs(value) <= MAX_SECONDS;
const micros = value => BigInt(Math.round(value * 1e6));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function readState(value) {
  if (!value || !Number.isSafeInteger(value.id) || value.id <= 0 ||
      typeof value.title !== 'string' || !['playing', 'paused', 'stopped'].includes(value.status)) return null;
  // Wire metadata is an allowlist. Track IDs are generated below, and artwork is a main-owned file.
  const text = value => typeof value === 'string' ? value.replaceAll('\0', '').slice(0, 4096) : '';
  const duration = !value.live && seconds(value.duration) && value.duration > 0 ? value.duration : null;
  const range = value.seek;
  const seek = seconds(range?.start) && seconds(range?.end) && range.start >= 0 && range.end > range.start
    ? { start: range.start, end: Math.min(range.end, duration ?? MAX_SECONDS) } : null;
  return {
    id: value.id, title: text(value.title), artist: text(value.artist), album: text(value.album),
    status: value.status, duration, seek: seek && seek.end > seek.start ? seek : null,
    position: seconds(value.position) ? clamp(value.position, 0, duration ?? MAX_SECONDS) : 0,
    rate: Number.isFinite(value.rate) && value.rate > 0 && value.rate <= 16 ? value.rate : 1,
    moving: value.moving === true && value.status === 'playing',
    volume: Number.isFinite(value.volume) ? clamp(value.volume, 0, 1) : 1,
    next: value.next === true, previous: value.previous === true,
    seekSerial: Number.isSafeInteger(value.seekSerial) ? value.seekSerial : null,
  };
}

function createMediaState(now = () => performance.now()) {
  const sources = { audio: null, video: null };
  let track = 0;
  let active = null;
  const position = () => active
    ? clamp(active.position + (active.moving ? (now() - active.sampleAt) / 1000 * active.rate : 0),
      0, active.duration ?? MAX_SECONDS)
    : 0;

  function update(kind, next) {
    const before = position();
    const current = sources[kind];
    const sameSource = next && current?.id === next.id;
    const sameSample = sameSource && next.position === current.position && next.moving === current.moving &&
      next.rate === current.rate && next.seekSerial === current.seekSerial;
    sources[kind] = next ? {
      ...next, kind, sampleAt: sameSample ? current.sampleAt : now(), artUrl: sameSource ? current.artUrl : undefined,
    } : null;
    const selected = sources.video ?? sources.audio;
    if (active === selected) return false;
    const sameTrack = selected && selected.id === active?.id && selected.kind === active?.kind;
    const seeked = !!sameTrack && (selected.seekSerial !== null
      ? selected.seekSerial !== active.seekSerial
      : Math.abs(selected.position - before) > 2);
    if (!sameTrack) track += 1;
    active = selected;
    return seeked;
  }

  const trackPath = () => active ? TRACK_PATH + track : NO_TRACK;
  function properties() {
    const metadata = { 'mpris:trackid': ['o', trackPath()] };
    if (active) {
      metadata['xesam:title'] = ['s', active.title];
      if (active.artist) metadata['xesam:artist'] = ['as', [active.artist]];
      if (active.album) metadata['xesam:album'] = ['s', active.album];
      if (active.duration !== null) metadata['mpris:length'] = ['x', micros(active.duration)];
      if (active.artUrl) metadata['mpris:artUrl'] = ['s', active.artUrl];
    }
    return {
      PlaybackStatus: { playing: 'Playing', paused: 'Paused' }[active?.status] ?? 'Stopped',
      Metadata: metadata,
      Rate: active?.rate ?? 1, Volume: active?.volume ?? 1,
      MinimumRate: Math.min(active?.rate ?? 1, 1), MaximumRate: Math.max(active?.rate ?? 1, 1),
      CanControl: true, CanPlay: !!active, CanPause: !!active && active.status !== 'stopped',
      CanGoNext: !!active?.next, CanGoPrevious: !!active?.previous, CanSeek: !!active?.seek,
    };
  }

  function command(method, argument, offset) {
    if (!active) return null;
    const send = (action, value) => ({ kind: active.kind, id: active.id, action, value });
    switch (method) {
      case 'Play': return active.status !== 'playing' ? send('play') : null;
      case 'Pause': return active.status === 'playing' ? send('pause') : null;
      case 'PlayPause': return send(active.status === 'playing' ? 'pause' : 'play');
      case 'Stop': return send('stop');
      case 'Next': return active.next ? send('next') : null;
      case 'Previous': return active.previous ? send('previous') : null;
      case 'Volume': return Number.isFinite(argument) ? send('volume', clamp(argument, 0, 1)) : null;
      case 'Seek':
      case 'SetPosition': {
        if (!active.seek) return null;
        const relative = method === 'Seek';
        if (!relative && argument !== trackPath()) return null;
        const value = relative ? argument : offset;
        if (typeof value !== 'bigint' && !Number.isSafeInteger(value)) return null;
        const target = Number(value) / 1e6 + (relative ? position() : 0);
        const { start, end } = active.seek;
        if (relative && active.duration !== null && target > active.duration) return active.next ? send('next') : null;
        if (!relative && (target < 0 || (active.duration !== null && target > active.duration))) return null;
        return send('seek', clamp(target, start, end));
      }
      default: return null;
    }
  }

  return {
    update, properties, command,
    position: () => micros(position()),
    source: kind => sources[kind],
  };
}

module.exports = { readState, createMediaState };
