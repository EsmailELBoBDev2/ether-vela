import { expect, test } from 'bun:test';
import { withLocale } from '@vela/core';
import type { CollectionModel, LibraryModel } from '@vela/core';
import { LIBRARY_VOCABULARY, type LibraryEnv } from '../src/widgets/library/vocabulary';

const english = { locale: 'en', formatLocale: 'en', resolvedLocale: 'en', timeZone: 'UTC', utcOffset: 0 };

test.each([
  [0, '0 titles'],
  [1, '1 title'],
  [2, '2 titles'],
] as const)('library and collection count labels for %i items', (count, label) => {
  const items = Array.from({ length: count }, (_, index) => ({ id: String(index) }));
  const env: LibraryEnv = {
    library: { model: { items } as LibraryModel, loading: false, moreLoading: false },
    collection: { model: { items } as CollectionModel, moreLoading: false },
    libraries: [],
  };

  withLocale(english, () => {
    expect(LIBRARY_VOCABULARY['library.countLabel']!({ index: 0 }, env)).toBe(label);
    expect(LIBRARY_VOCABULARY['collection.countLabel']!({ index: 0 }, env)).toBe(label);
  });
});
