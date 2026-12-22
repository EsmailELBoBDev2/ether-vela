import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { waitForLaunchDismissal } from './launch-controls';
import { signInMockViewer } from './sign-in';

test('a Movies poster 404 tries the backdrop before showing the named placeholder', async ({ app, browser, screen }) => {
  await browser.setViewport({ width: 1440, height: 900 });
  await app.open('/vela/');
  const origin = await browser.evaluate(() => location.origin);
  const setFaults = (fixturePoster404: boolean, fixtureBackdrop404: boolean) => runningBrowserPage(origin).evaluate(async (body) => {
    const response = await fetch('/__admin/faults', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return response.status;
  }, { fixturePoster404, fixtureBackdrop404 });
  try {
    expect(await setFaults(true, true)).toBe(200);
    await signInMockViewer(app, screen);
    await app.open('/vela/library/movies?view=library&sort=title&dir=asc');
    await waitForLaunchDismissal(screen);
    const page = runningBrowserPage(origin);
    // The hit target is an overlay beside the artwork and metadata.
    const card = page.getByTestId('title-title-1-7').locator('..');
    const backdrop = card.locator('img[src*="kind=backdrop"]');
    const placeholderName = () => card.evaluateAll(cards => cards.some(element => {
      const cardBounds = element.getBoundingClientRect();
      const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = text.nextNode(); node; node = text.nextNode()) {
        if (node.textContent?.trim() !== 'After the Comet') continue;
        const range = document.createRange();
        range.selectNode(node);
        const bounds = range.getBoundingClientRect();
        // The portrait is 2:3. Ignore the normal title below it and hidden text measurements.
        if (bounds.width > 0 && bounds.height > 0 && bounds.top >= cardBounds.top
          && bounds.bottom <= cardBounds.top + cardBounds.width * 1.5) return true;
      }
      return false;
    }));
    await expect.poll(placeholderName).toBe(true);
    expect(await backdrop.count()).toBe(0);

    expect(await setFaults(true, false)).toBe(200);
    await page.reload();
    await expect.poll(() => backdrop.evaluateAll(images => images.some(image =>
      image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0))).toBe(true);
    expect(await placeholderName()).toBe(false);
  } finally {
    expect(await setFaults(false, false)).toBe(200);
  }
});
