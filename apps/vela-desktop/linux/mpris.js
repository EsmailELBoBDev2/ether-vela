'use strict';
const { mkdtempSync, rmSync, unlinkSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { isDeepStrictEqual } = require('node:util');
const { readState, createMediaState } = require('./mpris-state');

const NAME = 'org.mpris.MediaPlayer2.vela';
const ROOT = 'org.mpris.MediaPlayer2';
const PLAYER = ROOT + '.Player';
const PATH = '/org/mpris/MediaPlayer2';
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const MAX_ART = 512 * 1024;

const playerSignatures = {
  PlaybackStatus: 's', Metadata: 'a{sv}', Rate: 'd', Volume: 'd', Position: 'x',
  MinimumRate: 'd', MaximumRate: 'd', CanControl: 'b', CanPlay: 'b', CanPause: 'b',
  CanGoNext: 'b', CanGoPrevious: 'b', CanSeek: 'b',
};

function exportPlayer(dbus, bus, state, send, raise) {
  const { Interface } = dbus.interface;
  const readonly = signature => ({ signature, access: 'read' });
  const rootValues = {
    Identity: 'Vela', DesktopEntry: 'vela', HasTrackList: false, CanQuit: false,
    CanRaise: true, SupportedUriSchemes: [], SupportedMimeTypes: [],
  };
  class Root extends Interface {
    Raise() { raise(); }
    Quit() {}
  }
  const rootProperties = {};
  for (const [key, value] of Object.entries(rootValues)) {
    Object.defineProperty(Root.prototype, key, { value });
    rootProperties[key] = readonly(Array.isArray(value) ? 'as' : typeof value === 'boolean' ? 'b' : 's');
  }
  Root.configureMembers({ properties: rootProperties, methods: { Raise: {}, Quit: {} } });

  const variants = metadata => Object.fromEntries(Object.entries(metadata).map(([key, [type, value]]) =>
    [key, new dbus.Variant(type, value)]));
  class Player extends Interface {
    get Position() { return state.position(); }
    get Metadata() { return variants(state.properties().Metadata); }
    get Rate() { return state.properties().Rate; }
    set Rate(value) { if (value === 0) dispatch('Pause'); }
    get Volume() { return state.properties().Volume; }
    set Volume(value) { dispatch('Volume', value); }
    OpenUri() { throw new dbus.DBusError('org.mpris.MediaPlayer2.Player.Error.NotSupported', 'Opening URIs is unavailable'); }
    Seeked(position) { return position; }
  }
  function dispatch(method, ...args) {
    const command = state.command(method, ...args);
    if (command) send(command);
  }
  const methods = { OpenUri: { inSignature: 's' } };
  for (const [name, inSignature] of Object.entries({
    Play: '', Pause: '', PlayPause: '', Stop: '', Next: '', Previous: '', Seek: 'x', SetPosition: 'ox',
  })) {
    Player.prototype[name] = (...args) => dispatch(name, ...args);
    methods[name] = { inSignature };
  }
  const properties = {};
  for (const [key, signature] of Object.entries(playerSignatures)) {
    if (!(key in Player.prototype)) Object.defineProperty(Player.prototype, key, { get: () => state.properties()[key] });
    properties[key] = key === 'Volume' || key === 'Rate' ? { signature, access: 'readwrite' } : readonly(signature);
  }
  Player.configureMembers({ properties, methods, signals: { Seeked: { signature: 'x' } } });
  // dbus-next 0.11.4 sets these to undefined on every instance, hiding what configureMembers put on the prototype.
  const create = (Type, name) => {
    const instance = new Type(name);
    for (const members of ['$properties', '$methods', '$signals']) if (instance[members] === undefined) delete instance[members];
    return instance;
  };
  const player = create(Player, PLAYER);
  bus.export(PATH, create(Root, ROOT));
  bus.export(PATH, player);

  return (previous, seeked) => {
    const changed = {};
    for (const [key, value] of Object.entries(state.properties())) {
      if (!isDeepStrictEqual(value, previous[key])) changed[key] = key === 'Metadata' ? variants(value) : value;
    }
    if (Object.keys(changed).length) Interface.emitPropertiesChanged(player, changed);
    if (seeked) player.Seeked(state.position());
  };
}

function startMpris({ log, send, raise, env = process.env, load = () => require('@jellybrick/dbus-next') }) {
  const state = createMediaState();
  let bus, publish, timer, folder;
  let picture = 0;
  let closed = false;
  const files = {};
  function forget(kind) {
    if (files[kind]) {
      try { unlinkSync(files[kind]); } catch {}
      delete files[kind];
    }
  }
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    try { bus?.disconnect(); } catch {}
    if (folder) { try { rmSync(folder, { recursive: true, force: true }); } catch {} }
  }
  function fail(reason) {
    if (closed) return;
    close();
    log('MPRIS unavailable: ' + reason);
  }

  const lost = error => fail('session bus connection failed (' + (error?.message ?? error) + ')');

  async function connect() {
    const address = env.DBUS_SESSION_BUS_ADDRESS ||
      (env.XDG_RUNTIME_DIR && 'unix:path=' + join(env.XDG_RUNTIME_DIR, 'bus'));
    if (!address) { fail('no session bus'); return; }
    try {
      const dbus = load();
      bus = dbus.sessionBus({ busAddress: address });
      bus.on('error', lost);
      timer = setTimeout(() => fail('session bus timed out'), 3000);
      timer.unref();
      // Export first so a desktop reacting to NameOwnerChanged can immediately read the object.
      const emit = exportPlayer(dbus, bus, state, send, raise);
      const reply = await bus.requestName(NAME, dbus.NameFlag.DO_NOT_QUEUE);
      if (reply !== dbus.RequestNameReply.PRIMARY_OWNER) fail('Vela player name is already taken');
      else if (!closed) publish = emit;
      clearTimeout(timer);
    } catch (error) { lost(error); }
  }
  void connect();

  function changed(previous, seeked) {
    try { publish?.(previous, seeked); } catch (error) { lost(error); }
  }

  return {
    receive(kind, data, artwork) {
      if (closed || (kind !== 'audio' && kind !== 'video')) return;
      const current = state.source(kind);
      const previous = state.properties();
      if (artwork !== undefined) {
        if (!current || current.id !== data || !ArrayBuffer.isView(artwork) || artwork.byteLength > MAX_ART) return;
        const bytes = Buffer.from(artwork.buffer, artwork.byteOffset, artwork.byteLength);
        if (bytes.length === 0) {
          forget(kind);
          current.artUrl = undefined;
          changed(previous, false);
          return;
        }
        if (!bytes.subarray(0, PNG.length).equals(PNG)) return;
        try {
          folder ??= mkdtempSync(join(tmpdir(), 'vela-mpris-'));
          const file = join(folder, ++picture + '.png');
          writeFileSync(file, bytes, { mode: 0o600 });
          forget(kind);
          files[kind] = file;
          current.artUrl = pathToFileURL(file).href;
        } catch { return; }
        changed(previous, false);
        return;
      }
      const clearing = data?.clear === true && current && current.id === data.id;
      const next = clearing ? null : readState(data);
      if (!clearing && !next) return;
      if (current && next && next.id < current.id) return;
      const seeked = state.update(kind, next);
      if (current && current.id !== next?.id) forget(kind);
      changed(previous, seeked);
    },
    clear() {
      if (closed) return;
      const previous = state.properties();
      state.update('audio', null);
      state.update('video', null);
      forget('audio');
      forget('video');
      changed(previous, false);
    },
    close,
  };
}

module.exports = { startMpris, exportPlayer };
