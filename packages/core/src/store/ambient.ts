// Hosts report which surface is focused and when a background refresh is due to be considered
// (the app foregrounded, the window focused, an idle tick); the
// policy (spacing, failure floor, joining a read in flight) is the surface's own store's.
import type * as V from '../wire';
import type { Catalogue } from './catalogue';
import type { Home } from './home';

/** A surface eligible for background refresh. */
export type AmbientSurface = { kind: 'home' } | { kind: 'library'; id: string; library: V.Library['kind']; tab?: string };

export class Ambient {
  private shown: AmbientSurface | undefined;

  constructor(private readonly home: Home, private readonly catalogue: Catalogue) {}

  /** Register the focused surface. Closing a route above it restores focus without a read. */
  show(surface: AmbientSurface): () => void {
    this.shown = surface;
    return () => { if (this.shown === surface) this.shown = undefined; };
  }

  /** The viewer came back: the surface on show, if any, reads if due (Home.refresh,
   * Catalogue.refreshLibraryRecommendations). A failure leaves what it shows. */
  returned(): Promise<void> {
    const surface = this.shown;
    if (surface?.kind === 'home') return this.home.refresh('ambient');
    if (surface) return this.catalogue.refreshLibraryRecommendations(surface.id, surface.library, surface.tab).then(() => {}, () => {});
    return Promise.resolve();
  }
}
