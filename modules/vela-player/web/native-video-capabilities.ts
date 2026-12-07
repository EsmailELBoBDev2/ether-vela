/** HEVC remains opt-in for a host whose system player can deliver it. The media
 * element must also accept the MP4 codec string before it enters negotiation. */
export function nativeNegotiationVideoCodecs(
  formats: readonly [string, string][],
  supports: (mime: string) => boolean,
  scope: unknown = globalThis,
): string[] {
  const host = (scope as { __VELA_WEB_APP_HOST__?: { nativeVideoCodecs?: readonly string[] } }).__VELA_WEB_APP_HOST__;
  return formats.filter(([name, mime]) =>
    (name === 'h264' || (name === 'hevc' && host?.nativeVideoCodecs?.includes(name))) && supports(mime),
  ).map(([name]) => name);
}
