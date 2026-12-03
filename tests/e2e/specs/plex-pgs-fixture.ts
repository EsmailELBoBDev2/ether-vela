type PlexStream = {
  id?: string | number;
  streamType?: number | string;
  codec?: string;
  languageCode?: string;
  language?: string;
  selected?: boolean | number | string;
};

type PlexTitle = {
  ratingKey: string;
  title: string;
  type: string;
  duration?: number;
  Media?: { id?: string | number; duration?: number; Part?: { id: string | number; Stream?: PlexStream[] }[] }[];
};

export type PlexContainer = {
  Directory?: { key: string; type: string }[];
  Metadata?: PlexTitle[];
  totalSize?: number;
};

export type PlexRequest = (path: string, method?: 'GET' | 'PUT') => Promise<PlexContainer>;

const pageSize = 100;
const detailBatchSize = 40;

function isSelected(stream: PlexStream) {
  return stream.selected === true || stream.selected === 1 || stream.selected === '1';
}

function isEnglishPgs(stream: PlexStream) {
  return Number(stream.streamType) === 3 && stream.id != null &&
    /^(pgs|sup|hdmv_pgs_subtitle|application\/pgs)$/i.test(stream.codec ?? '') &&
    /^(en|eng|english)(?:[-_].+)?$/i.test(stream.languageCode || stream.language || '');
}

export async function findPlexPgsFixture(request: PlexRequest, minDurationMs: number) {
  const { Directory = [] } = await request('/library/sections');
  // Prefer films, then episodes. Preserve the server's requested title order within each section.
  for (const type of ['movie', 'show']) {
    const sections = Directory.filter(section => section.type === type).sort((a, b) => String(a.key).localeCompare(String(b.key), 'en', { numeric: true }));
    for (const section of sections) {
      let offset = 0;
      while (true) {
        const query = new URLSearchParams({
          type: type === 'movie' ? '1' : '4',
          sort: 'titleSort:asc',
          'X-Plex-Container-Start': String(offset),
          'X-Plex-Container-Size': String(pageSize),
        });
        const page = await request(`/library/sections/${encodeURIComponent(section.key)}/all?${query}`);
        const items = page.Metadata ?? [];
        const ids = items.filter(item => item.duration == null || item.duration > minDurationMs)
          .map(item => String(item.ratingKey));
        for (let start = 0; start < ids.length; start += detailBatchSize) {
          const batch = ids.slice(start, start + detailBatchSize);
          const { Metadata = [] } = await request(`/library/metadata/${batch.map(encodeURIComponent).join(',')}?includeStreams=1`);
          const byId = new Map(Metadata.map(item => [String(item.ratingKey), item]));
          for (const id of batch) {
            const item = byId.get(id);
            if (!item) continue;
            for (const [index, media] of (item.Media ?? []).entries()) {
              if (!(Number(media.duration ?? item.duration) > minDurationMs) || media.Part?.length !== 1) continue;
              const part = media.Part[0]!;
              const tracks = (part.Stream ?? []).filter(stream => Number(stream.streamType) === 3 && stream.id != null);
              const previous = tracks.find(isSelected);
              const pgs = previous && isEnglishPgs(previous) ? previous : tracks.find(isEnglishPgs);
              if (!pgs) continue;
              return {
                title: item.title,
                titleId: id,
                versionId: String(media.id ?? index),
                partId: String(part.id),
                subtitleId: String(pgs.id),
                previousSubtitleId: previous ? String(previous.id) : undefined,
              };
            }
          }
        }
        if (items.length === 0) break;
        offset += items.length;
        if (page.totalSize != null ? offset >= Number(page.totalSize) : items.length < pageSize) break;
      }
    }
  }
  throw new Error('no PGS fixture on the lab: no playable film or episode long enough for the seek has an English PGS track');
}
