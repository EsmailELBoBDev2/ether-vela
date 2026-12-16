import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { reachHomeCollection } from './home-pagination';
import { signInMockViewer } from './sign-in';

const harbor = '0000000000000001' + (6_850_000_000_000_000).toString(16).padStart(16, '0');
const summit = '0000000000000001' + (6_850_000_000_000_001).toString(16).padStart(16, '0');
const daybreak = '0000000000000001' + (6_850_000_000_000_002).toString(16).padStart(16, '0');
const longNetwork = '0000000000000001' + (6_850_000_000_000_003).toString(16).padStart(16, '0');

for (const skin of ['Default', 'Late Night', 'Starlit'] as const) {
  test(`${skin} Home opens a Networks tile with the server's ranked collection`, async ({ app, browser, screen }) => {
    await signInMockViewer(app, screen);
    await browser.setViewport({ width: 1920, height: 1080 });
    try {
      const lateNight = skin === 'Late Night';
      const starlit = skin === 'Starlit';
      if (skin !== 'Default') {
        await screen.getByTestId('profile-menu').press('Enter');
        await screen.getByTestId('skin-picker').press('Enter');
        await screen.getByRole('button', skin).press('Enter');
      }
      const heading = screen.getByRole('heading', lateNight ? 'Best 10 Networks' : 'Networks', { exact: true });
      const first = screen.getByTestId(`title-${harbor}`);
      const second = screen.getByTestId(`title-${summit}`);
      const art = screen.getByTestId(`network-art-${harbor}`);
      await reachHomeCollection(browser, first);
      if (starlit) await first.scrollIntoView();
      else await heading.scrollIntoView();
      await expect(first).toHaveAttribute('href', `/vela/collection/${harbor}?row=home-networks`);
      await expect.poll(() => browser.evaluate(({ id, starlit }) => {
        const frame = document.querySelector(`[data-testid="network-art-${id}"]`);
        const logo = frame?.querySelector('img');
        const rect = frame?.getBoundingClientRect();
        return !!logo?.complete && logo.naturalWidth > logo.naturalHeight
          && logo.currentSrc.includes('/artwork/network-harbor?') && new URL(logo.currentSrc).searchParams.get('width') === '640'
          && !!rect && rect.width > rect.height && frame?.parentElement?.textContent === '';
      }, { id: harbor, starlit })).toBe(true);

      await expect.poll(() => browser.evaluate(({ summit, daybreak }) => {
        const iconFrame = document.querySelector(`[data-testid="network-art-${summit}"]`);
        const icon = iconFrame?.querySelector('img');
        const fallback = document.querySelector(`[data-testid="network-art-${daybreak}"]`);
        const name = fallback?.querySelector(`[data-testid="network-name-${daybreak}"]`);
        return {
          square: !!icon?.naturalWidth && icon.naturalWidth === icon.naturalHeight,
          squareCaption: iconFrame?.parentElement?.textContent ?? null,
          background: fallback ? getComputedStyle(fallback).backgroundColor : null,
          ink: name ? getComputedStyle(name).color : null,
          label: name?.textContent ?? null,
        };
      }, { summit, daybreak })).toEqual({
        square: true, squareCaption: 'Summit Channel', background: 'rgb(255, 198, 92)', ink: 'rgb(0, 0, 0)', label: 'Daybreak',
      });

      await first.press('ArrowRight');
      await expect(second).toBeFocused();
      await second.press('ArrowLeft');
      await expect(first).toBeFocused();
      // The gate requests reduced motion. Starlit keeps a static outline without the glow.
      await expect.poll(() => browser.evaluate(({ id, starlit }) => {
        const frame = document.querySelector(`[data-testid="network-art-${id}"]`);
        if (!frame) return '';
        const style = getComputedStyle(frame);
        return starlit ? style.outlineWidth : style.boxShadow;
      }, { id: harbor, starlit })).toContain('3px');
      await expect(art).toBeVisible();
      await app.screenshot(skin.toLowerCase().replace(' ', '') + '-network-row-1920');

      await first.press('Enter');
      const shelves = screen.getByTestId('collection-shelves');
      await expect(shelves.getByRole('heading', 'Trending on Harbor TV', { exact: true })).toBeVisible();
      await expect.poll(() => browser.evaluate(() => [...document.querySelectorAll('[data-testid="collection-shelves"] a[data-testid^="title-"]')]
        .map(link => link.getAttribute('data-testid')).slice(0, 3))).toEqual(['title-title-2-2', 'title-title-2-3', 'title-title-2-4']);
      await expect(shelves.getByText('1', { exact: true })).toBeVisible();
      if (lateNight) {
        await expect(shelves.getByRole('button', 'CH 4 / BEST 10 NETWORKS')).toBeVisible();
        await expect(shelves.getByRole('heading', 'The Midnight Tram', { exact: true })).toBeVisible();
      }
      await app.screenshot(skin.toLowerCase().replace(' ', '') + '-network-page-1920');
      if (lateNight) {
        await browser.setViewport({ width: 390, height: 844 });
        await expect(shelves.getByRole('button', 'CH 4 / BEST 10 NETWORKS')).toBeVisible();
        await app.screenshot('latenight-network-page-390');
        await shelves.getByRole('button', 'CH 4 / BEST 10 NETWORKS').tap();
        await reachHomeCollection(browser, first);
        await heading.scrollIntoView();
        await expect(first).toBeVisible();
        await app.open('/vela/');
        await reachHomeCollection(browser, first);
        await first.scrollIntoView();
        await expect.poll(() => browser.evaluate(id => {
          const rect = document.querySelector(`[data-testid="title-${id}"]`)?.getBoundingClientRect();
          return !!rect && rect.top >= 0 && rect.bottom <= window.innerHeight;
        }, harbor)).toBe(true);
        await app.screenshot('latenight-network-row-390');
        const longName = screen.getByTestId(`network-name-${longNetwork}`);
        await longName.scrollIntoView();
        await expect.poll(() => browser.evaluate(id => {
          const label = document.querySelector<HTMLElement>(`[data-testid="network-name-${id}"]`);
          return label ? {
            truncatedOnOneLine: /^Astro\w*…$/.test(label.textContent ?? ''),
            fits: label.scrollWidth <= label.clientWidth + 1,
          } : null;
        }, longNetwork)).toEqual({ truncatedOnOneLine: true, fits: true });
        await app.screenshot('latenight-network-long-name-390');
      }
    } catch (error) {
      await app.screenshot('network-flow-failure');
      throw error;
    } finally {
      await app.clearState();
    }
  });
}
