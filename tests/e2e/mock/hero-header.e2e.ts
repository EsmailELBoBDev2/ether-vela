import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { signInMockViewer } from './sign-in';

test('Home navigation lets hero artwork through and turns solid after the hero scrolls away', async ({ app, browser, screen }) => {
  await browser.setViewport({ width: 1280, height: 800 });
  await app.open('/vela/?skin=cinematic-doc');
  await signInMockViewer(app, screen);
  await expect(screen.getByTestId('hero-more').first()).toBeVisible();

  const paint = () => browser.evaluate(() => {
    const bar = document.querySelector('[role="navigation"]');
    if (!bar) return null;
    const style = getComputedStyle(bar);
    return {
      background: style.backgroundColor,
      scrim: Array.from(bar.children).some(child => {
        const layer = getComputedStyle(child);
        return layer.backgroundImage.startsWith('linear-gradient(') && layer.pointerEvents === 'none';
      }),
      blur: Array.from(bar.children).some(child => getComputedStyle(child).backdropFilter.includes('blur(')),
    };
  });

  await expect.poll(paint).toEqual({ background: 'rgba(0, 0, 0, 0)', scrim: true, blur: false });
  expect(await browser.evaluate(() => {
    const profile = document.querySelector('[data-testid="profile-menu"]');
    const bounds = profile?.getBoundingClientRect();
    return !!bounds && bounds.width >= 44 && bounds.height >= 44;
  })).toBe(true);

  const scrollHome = (toBottom: boolean) => browser.evaluate(bottom => {
    let scroller = document.querySelector('[data-testid="hero-more"]')?.parentElement;
    while (scroller && !['auto', 'scroll'].includes(getComputedStyle(scroller).overflowY)) {
      scroller = scroller.parentElement;
    }
    if (!scroller || scroller.scrollHeight <= scroller.clientHeight) return false;
    scroller.scrollTop = bottom ? scroller.scrollHeight : 0;
    return true;
  }, toBottom);

  expect(await scrollHome(true)).toBe(true);
  await expect.poll(paint).toEqual({ background: 'rgb(9, 11, 14)', scrim: false, blur: false });
  expect(await scrollHome(false)).toBe(true);
  await expect.poll(paint).toEqual({ background: 'rgba(0, 0, 0, 0)', scrim: true, blur: false });
});

test('Index keeps both navigation rows above Home at phone width', async ({ app, browser, screen }) => {
  await app.open('/vela/');
  await signInMockViewer(app, screen);
  await browser.setViewport({ width: 390, height: 844 });
  await screen.getByTestId('profile-menu').tap();
  await screen.getByTestId('skin-picker').tap();
  await screen.getByRole('button', 'Index').tap();
  await expect(screen.getByRole('link', 'Home')).toBeVisible();
  await expect.poll(() => browser.evaluate(() => {
    const navigation = Array.from(document.querySelectorAll('[role="navigation"]'));
    const heading = Array.from(document.querySelectorAll('[role="heading"]'))
      .find(element => element.textContent?.trim().toLowerCase() === 'the viewing index');
    return navigation.length === 2 && !!heading
      && heading.getBoundingClientRect().top >= navigation[1]!.getBoundingClientRect().bottom;
  })).toBe(true);
});
