import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';

const switchBudgetMs = 1000;
type Page = ReturnType<typeof runningBrowserPage>;

async function measureHomeSwitch(page: Page) {
  const home = page.getByRole('link', { name: 'Home', exact: true });
  const calendar = page.getByRole('link', { name: 'Calendar', exact: true });
  expect(await calendar.getAttribute('aria-current')).toBe('page');
  await calendar.focus();
  const homeFocused = () => home.evaluate(node => node === document.activeElement);
  for (let tab = 0; tab < 20 && !await homeFocused(); tab++) {
    await page.keyboard.press('Shift+Tab');
  }
  expect(await homeFocused()).toBe(true);

  // Start at the input event and sample rendered frames. Retained content can
  // still exist in the DOM when the scene is hidden.
  const measurement = await page.evaluateHandle(() => ({
    result: new Promise<{
      underline?: number; firstContent?: number; settled?: number; blankHomeFrame?: number;
    }>(resolve => {
      const visible = (element: Element | undefined | null) => {
        if (!element?.getBoundingClientRect().width) return false;
        for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
          const style = getComputedStyle(ancestor);
          if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) return false;
        }
        return true;
      };
      window.addEventListener('keydown', event => {
        const start = event.timeStamp;
        const timings: {
          underline?: number; firstContent?: number; settled?: number; blankHomeFrame?: number;
        } = {};
        function sample() {
          const elapsed = performance.now() - start;
          const scene = document.querySelector('[data-testid="section-home:home"]');
          const headings = [...(scene?.querySelectorAll('[role="heading"], h1, h2') ?? [])];
          const hero = visible(headings.find(node => node.textContent === 'The Last Observatory'));
          const shelf = visible(headings.find(node => node.textContent === 'Continue Watching'));
          const skeleton = visible(scene?.querySelector('[data-testid="section-skeleton"]'));
          const calendarVisible = visible(document.querySelector('[data-testid="calendar-week"]'));
          const homeSelected = document.querySelector('[aria-current="page"][aria-label="Home"]');
          if (homeSelected) {
            timings.underline ??= elapsed;
            if (!hero && !shelf && !skeleton && !calendarVisible) timings.blankHomeFrame ??= elapsed;
          }
          if (hero || shelf) timings.firstContent ??= elapsed;
          if (hero && shelf && !calendarVisible) timings.settled ??= elapsed;
          if ((timings.underline !== undefined && timings.settled !== undefined) || elapsed > 5000) resolve(timings);
          else requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
      }, { capture: true, once: true });
    }),
  }));
  try {
    await page.keyboard.press('Enter');
    const timings = await measurement.evaluate(handle => handle.result);
    console.log('Calendar to Home frame timings (ms)', timings);
    expect(await home.getAttribute('aria-current')).toBe('page');
    expect(await calendar.getAttribute('aria-current')).toBeNull();
    expect(timings.underline ?? Infinity).toBeLessThan(switchBudgetMs);
    expect(timings.firstContent ?? Infinity).toBeLessThan(switchBudgetMs);
    expect(timings.blankHomeFrame).toBeUndefined();
    return timings;
  } finally {
    await measurement.dispose();
  }
}

test('Calendar Week returns to cached Home while bootstrap revalidates', async ({ app, browser, screen }) => {
  await browser.setViewport({ width: 1920, height: 1080 });
  await signInMockViewer(app, screen);
  const origin = await browser.evaluate(() => location.origin);
  const page = runningBrowserPage(origin);
  const setDelay = (bootstrapDelayMs: number) =>
    page.request.post(new URL('/__admin/faults', origin).href, { data: { bootstrapDelayMs } });
  try {
    await expect(screen.getByRole('heading', 'Continue Watching')).toBeVisible();
    await page.getByRole('link', { name: 'Calendar', exact: true }).press('Enter');
    await expect(screen.getByTestId('calendar-week')).toBeVisible();
    // Age Home past the ambient refresh spacing without leaving the browser idle.
    await page.clock.setFixedTime(new Date(Date.now() + 61_000));
    expect((await setDelay(2500)).status()).toBe(200);
    const bootstrap = page.waitForResponse(response => new URL(response.url()).pathname === '/vela/v0/bootstrap',
      { timeout: 5000 });
    const [timings, response] = await Promise.all([measureHomeSwitch(page), bootstrap]);
    expect(response.status()).toBe(200);
    expect(timings.settled ?? Infinity).toBeLessThan(switchBudgetMs);
  } finally {
    await setDelay(0);
    await app.clearState();
  }
});

test('opening Home for the first time from Calendar Week keeps the section visible', async ({ app, browser, screen }) => {
  await browser.setViewport({ width: 1920, height: 1080 });
  await signInMockViewer(app, screen);
  try {
    await app.open('/vela/calendar');
    await expect(screen.getByTestId('calendar-week')).toBeVisible();
    const page = runningBrowserPage(await browser.evaluate(() => location.origin));
    expect(await page.getByTestId('section-home:home').count()).toBe(0);
    await measureHomeSwitch(page);
  } finally {
    await app.clearState();
  }
});
