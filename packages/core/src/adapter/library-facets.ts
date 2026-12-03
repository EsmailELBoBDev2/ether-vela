import type { FacetValue, LibraryFacet, Page } from '../wire';

export const yearRangeFacet: LibraryFacet = { id: 'yearRange', label: 'Year range', type: 'yearRange', multi: false };

export function yearRange(values: string[] | undefined): [number, number] | undefined {
  const match = /^(\d{4}):(\d{4})$/.exec(values?.[0] ?? '');
  if (!match) return;
  const from = Number(match[1]);
  const to = Number(match[2]);
  if (from > 0 && from <= to) return [from, to];
}

export function decadeValues(years: FacetValue[]): FacetValue[] {
  const decades = new Set(years.map(year => Math.floor(Number(year.id) / 10) * 10).filter(year => year > 0));
  return [...decades].sort((a, b) => b - a).map(year => ({ id: String(year), label: `${year}s` }));
}

export function facetPage(values: FacetValue[], search: string, cursor?: string): Page<FacetValue> {
  const term = search.trim().toLowerCase();
  const items = term ? values.filter(value => value.label.toLowerCase().includes(term)) : values;
  const start = cursor && /^\d+$/.test(cursor) ? Number(cursor) : 0;
  const end = start + 50;
  return { items: items.slice(start, end), ...(end < items.length ? { nextCursor: String(end), continuation: 'more' } : { continuation: 'exhausted' }) };
}

export function facetValue(id: string | number, label = String(id)): FacetValue {
  return { id: String(id), label };
}

export function selectedYears(years: string[] | undefined, decades: string[] | undefined, range: [number, number] | undefined): string[] | undefined {
  let selected = years?.length ? years.map(Number) : undefined;
  if (decades?.length) {
    const starts = decades.filter(value => /^\d{3,4}$/.test(value)).map(Number);
    const inDecade = starts.flatMap(start => Array.from({ length: 10 }, (_, n) => start + n));
    selected = selected ? selected.filter(year => inDecade.includes(year)) : inDecade;
  }
  if (range) {
    const [from, to] = range;
    selected = selected ? selected.filter(year => from <= year && year <= to)
      : Array.from({ length: to - from + 1 }, (_, n) => from + n);
  }
  return selected?.map(String);
}

/** Adapters with only year sorting can offer the years between the two bounds. */
export function yearValues(first: number | undefined, last: number | undefined): FacetValue[] {
  if (!first || !last || !Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last > 9999 || last < first) return [];
  return Array.from({ length: last - first + 1 }, (_, n) => facetValue(last - n));
}
