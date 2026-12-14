import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { signInMockViewer } from './sign-in';

const viewports = [
  { name: 'phone portrait', width: 390, height: 844 },
  { name: 'phone landscape', width: 844, height: 390 },
  { name: 'tablet portrait', width: 820, height: 1180 },
  { name: 'tablet landscape', width: 1180, height: 820 },
  { name: 'TV', width: 1920, height: 1080 },
];

for (const { name, width, height } of viewports) {
  test(`Home artwork covers the full viewport width at ${name}`, async ({ app, browser, screen }) => {
    await browser.setViewport({ width: 1280, height: 800 });
    await app.open('/vela/');
    await signInMockViewer(app, screen);
    await browser.setViewport({ width, height });
    // Find the decoded decorative image itself. A full-size wrapper can still
    // contain an inset or letterboxed image.
    const art = () => browser.evaluate(() => {
      const image = document.querySelector<HTMLImageElement>('[data-testid="hero-artwork"] img[src*="kind=backdrop"]');
      const bounds = image?.getBoundingClientRect();
      const frame = image?.parentElement?.parentElement?.getBoundingClientRect();
      if (!image || !image.complete || !image.naturalWidth || !bounds?.width || !frame) return null;
      return {
        left: Math.abs(bounds.left) <= 1,
        right: Math.abs(bounds.right - window.innerWidth) <= 1,
        top: Math.abs(bounds.top) <= 1,
        fillsHeight: Math.abs(bounds.height - frame.height) <= 1,
        fit: getComputedStyle(image).objectFit,
      };
    });
    await expect.poll(art).toEqual({ left: true, right: true, top: true, fillsHeight: true, fit: 'cover' });
    await app.screenshot(`home-hero-${width}x${height}`);
  });
}
