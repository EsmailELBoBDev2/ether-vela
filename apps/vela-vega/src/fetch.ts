// Vega has no expo/fetch; the shared app only needs a fetch with the same call shape.
export const fetch = (input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init);
