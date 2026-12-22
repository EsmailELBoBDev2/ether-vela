export interface ArtworkFailures {
  request: object | undefined;
  urls: readonly string[];
}

export function resetArtworkFailures(previous: ArtworkFailures, request: object | undefined): ArtworkFailures {
  return previous.request === request ? previous : { request, urls: [] };
}

export function recordArtworkFailure(previous: ArtworkFailures, request: object | undefined, url: string): ArtworkFailures {
  if (previous.request !== request || !url || previous.urls.includes(url)) return previous;
  return { request, urls: [...previous.urls, url] };
}

export interface ArtworkAvailability {
  owns(binding: string): boolean;
  missing(binding: string, url: string): boolean;
  fail(binding: string, url: string): void;
}
