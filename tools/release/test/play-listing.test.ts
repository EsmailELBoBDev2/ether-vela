import { expect, test } from 'bun:test';
import { listingCopy } from '../play-listing';

test('the localized listing uses the app name and the two Markdown sections', () => {
  expect(listingCopy('# Listing\n\n## Short description\n\nShort\n\n## Full description\n\nFull\n\n## Images\n\nAssets')).toEqual({
    language: 'en-US',
    title: 'Vela',
    shortDescription: 'Short',
    fullDescription: 'Full',
  });
  expect(() => listingCopy('# Missing descriptions')).toThrow('Short description');
  expect(() => listingCopy(`# Listing\n\n## Short description\n\n${'a'.repeat(81)}\n`)).toThrow('80');
});
