import { expect, test } from 'bun:test';
import { EventEmitter } from 'node:events';
const { appDocument, attachNavigation, developmentEnv } = require('../security');

test('only bundled app documents can replace the main document or a frame', () => {
  const openExternal = (url: string) => external.push(url);
  const external: string[] = [];
  let popup!: (options: { url: string }) => { action: string };
  const contents = Object.assign(new EventEmitter(), { setWindowOpenHandler: (handler: typeof popup) => { popup = handler; } });
  attachNavigation(contents, openExternal);
  for (const name of ['will-navigate', 'will-frame-navigate', 'will-redirect']) {
    for (const url of ['https://library.test/vela/', 'vela-app://app.evil/vela/', 'vela-app://app/vela-downloads/a', 'data:text/html,test']) {
      let stopped = false;
      contents.emit(name, { url, preventDefault: () => { stopped = true; } });
      expect(stopped).toBe(true);
    }
    contents.emit(name, { url: 'vela-app://app/vela/library', preventDefault: () => { throw new Error('blocked app route'); } });
  }
  expect(appDocument('vela-app://attacker@app/vela/')).toBe(false);
  expect(popup({ url: 'https://app.plex.tv/auth/' }).action).toBe('deny');
  expect(external).toEqual(['https://app.plex.tv/auth/']);
});

test('release hosts ignore development override variables', () => {
  const env = Object.fromEntries(['VELA_UI', 'VELA_NATIVE_MAC_DIR', 'VELA_LINUX_NATIVE_DIR', 'VELA_DEBUG_PORT', 'VELA_DEVTOOLS']
    .map(key => [key, 'override']));
  expect(developmentEnv({ isPackaged: true }, env)).toEqual({});
  expect(developmentEnv({ isPackaged: false }, env)).toEqual(env);
});
