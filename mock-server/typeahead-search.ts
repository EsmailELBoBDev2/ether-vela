import type * as V from '../packages/protocol/types';

export const typeAheadFeature = { available: true, version: 1, maxCards: 12 } satisfies V.TypeAheadSearchFeature;
export const typeAheadQuery = 'vela typeahead fixture';
export const typeAheadIds = ['title-1-1', 'title-1-2', 'title-1-3'];

export function leanCard(title: V.Title): V.TypeAheadCard {
  const { id, kind, name, year, airDate, dateDisplay, durationSeconds, showId, showName, seasonId,
    seasonNumber, episodeNumber, rating, ratingCountry, watch, media } = title;
  const art = title.artwork.find(art => art.kind === 'poster') ?? title.artwork[0];
  const best = art?.sizes.find(size => size.width >= 300) ?? art?.sizes.at(-1);
  return {
    id, kind, name, year, airDate, dateDisplay, durationSeconds, showId, showName, seasonId,
    seasonNumber, episodeNumber, rating, ratingCountry, watch,
    artwork: art && best ? [{ ...art, sizes: [best] }] : [],
    media: media && { class: media.class, role: media.role, parents: media.parents },
  };
}

const sources = [
  { id: 'lead', kind: 'description', label: 'Description matches', placement: 'lead' },
  { id: 'after', kind: 'plugin', label: 'More matches', placement: 'after' },
] satisfies V.TypeAheadSource[];

const updates = new Map<string, {
  generation: number; owner: string; expires: number; readyAt: number; batches: V.TypeAheadSourceBatch[];
}>();
const updatesByQuery = new Map<string, string>();

export function beginTypeAheadUpdates(owner: string, request: V.TypeAheadSearchRequest, local: V.Title[], delayMs: number): NonNullable<V.TypeAheadSearchResponse['updates']> {
  const identity = JSON.stringify([owner, request.generation, request.query, request.library, request.kind, request.sort, request.direction]);
  const existing = updatesByQuery.get(identity);
  if (existing && updates.has(existing)) return { handle: existing, sources };
  if (updates.size >= 128) {
    updates.delete(updates.keys().next().value!);
    updatesByQuery.delete(updatesByQuery.keys().next().value!);
  }
  const handle = crypto.randomUUID();
  const batches: V.TypeAheadSourceBatch[] = sources.map((source, index) => ({
    sourceId: source.id, deliveryId: `${handle}-${index}`, state: 'complete',
    // Both deliveries deliberately repeat the local card to exercise deduplication.
    items: [local[0], local[index + 1]].filter((title): title is V.Title => !!title).map(leanCard),
  }));
  updates.set(handle, { owner, generation: request.generation, expires: Date.now() + 60_000, readyAt: Date.now() + delayMs, batches });
  updatesByQuery.set(identity, handle);
  return { handle, sources };
}

export async function getTypeAheadUpdates(owner: string, handle: string, after: string | null, signal: AbortSignal): Promise<404 | 410 | V.TypeAheadUpdatesResponse> {
  const job = updates.get(handle);
  if (!job || job.owner !== owner) return 404;
  if (job.expires <= Date.now()) return 410;
  const wait = Math.min(15_000, job.readyAt - Date.now());
  if (wait > 0 && !signal.aborted) await new Promise<void>(resolve => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, wait);
    signal.addEventListener('abort', done, { once: true });
  });
  if (signal.aborted) return 410;
  if (job.readyAt > Date.now()) return { generation: job.generation, terminal: false, batches: [] };
  const cursor = after === null ? 0 : Number(after);
  const batch = job.batches[cursor];
  return { generation: job.generation, batches: batch ? [batch] : [], after: String(cursor + 1), terminal: cursor + 1 >= job.batches.length };
}
