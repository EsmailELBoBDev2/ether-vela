import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';

// The music search's Top result for an artist: its Play plays the artist's popular tracks, as the
// artist page's own Play does. An artist's children are albums, which are not audio themselves, so
// the card used to queue nothing and the button did nothing.
// Vela Test Signals: its popular tracks are gapless-sweep parts, the music CI generates (make-gapless-media).
describe('Music search artist release gate', { session: 'mock-music', serial: true }, () => {
  test("an artist's Top result Play starts its popular tracks", async ({ app, screen }) => {
    await app.open('/vela/library/music?m=search');
    // The wide shell keeps the page underneath while search draws over it; type in the focused field.
    await screen.getByTestId('music-search-input').last().fill('Vela Test Signals');
    await expect(screen.getByTestId('music-search-top-artist-vela-test-signals').last()).toBeVisible({ timeout: 30_000 });
    // A pointer raises the card's Play on hover, as a person's mouse does before clicking it.
    await screen.getByTestId('music-search-top-artist-vela-test-signals').last().hover();
    await screen.getByTestId('music-search-top-play').last().tap();
    await expect(screen.getByTestId('now-playing-bar')).toBeVisible({ timeout: 30_000 });
    await expect(screen.getByTestId('bar-toggle')).toHaveAttribute('aria-label', 'Pause', { timeout: 30_000 });
    await screen.getByTestId('bar-toggle').tap();
    await expect(screen.getByTestId('bar-toggle')).toHaveAttribute('aria-label', 'Play');
  });
});
