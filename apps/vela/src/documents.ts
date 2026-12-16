// The built-in skin documents, the app's own faces the
// Vela base names, and where a document's image paths come from: the app's bundled assets, an
// absolute URL, or a path on the selected server.
import { Platform } from 'react-native';
import type { SkinDocument } from '@vela/protocol/skin';
import { cinematicDoc } from '@vela/protocol/fixtures/skins/cinematic';
import broadcast from '@vela/protocol/fixtures/skins/broadcast/document';
import gallery from '@vela/protocol/fixtures/skins/gallery/document';
import index from '@vela/protocol/fixtures/skins/index/document';
import hubline from '@vela/protocol/fixtures/skins/hubline/document';
import jellytwin from '@vela/protocol/fixtures/skins/jellytwin/document';
import kids from '@vela/protocol/fixtures/skins/kids/document';
import latenight from '@vela/protocol/fixtures/skins/latenight/document';
import lounge from '@vela/protocol/fixtures/skins/lounge/document';
import marquee from '@vela/protocol/fixtures/skins/marquee/document';
import mochi from '@vela/protocol/fixtures/skins/mochi/document';
import ribbon from '@vela/protocol/fixtures/skins/ribbon/document';
import prism from '@vela/protocol/fixtures/skins/prism/document';
import starlit from '@vela/protocol/fixtures/skins/starlit/document';
import { resolveAssetSource } from './asset-source';
import { ASSETS } from './assets.generated';
import { config } from './data/config';

/** The built-in documents the appearance picker offers, Cinematic first. Each draws over the
 * Vela base (the resolver inherits it), so none needs to draw every route. */
export const DOCUMENTS: SkinDocument[] = [cinematicDoc, mochi, marquee, jellytwin, index, lounge, latenight, kids, broadcast, ribbon, hubline, gallery, prism, starlit] as SkinDocument[];

/** The app's own faces, which the Vela base's display type names. */
export const APP_FONTS = {
  instrument: {
    family: 'Instrument Serif',
    files: [
      { url: 'assets/fonts/InstrumentSerif-Regular.ttf', weight: 400, style: 'normal' as const },
      { url: 'assets/fonts/InstrumentSerif-Italic.ttf', weight: 400, style: 'italic' as const },
    ],
  },
};

/** The document to start with: `?skin=<id>` on the web, EXPO_PUBLIC_VELA_SKIN in a native build. */
export function initialDocument(): number {
  const web = Platform.OS === 'web' && typeof location !== 'undefined';
  const wanted = web ? new URLSearchParams(location.search).get('skin') : config.skin;
  return Math.max(0, DOCUMENTS.findIndex(doc => doc.id === wanted));
}

/** A document path as an image or font source: a bundled asset, an absolute URL, or the server's path. */
export function assetSource(path: string, serverOrigin: string): string | number | undefined {
  return resolveAssetSource(path, serverOrigin, ASSETS);
}
