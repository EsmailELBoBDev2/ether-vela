import { decodingInfo, MediaSource, type MediaDecodingConfiguration } from '@amazon-devices/react-native-w3cmedia';

type ProbeConfiguration = Partial<Pick<MediaDecodingConfiguration, 'video' | 'audio'>>;

export async function reportMediaProbe() {
  const main = 'video/mp4; codecs="hvc1.1.6.L120.B0"';
  const main10 = 'video/mp4; codecs="hvc1.2.4.L150.B0"';
  const sd = { width: 1920, height: 1080, bitrate: 6_000_000, framerate: 30, hasAlphaChannel: false };
  const uhd = { ...sd, width: 3840, height: 2160, bitrate: 15_000_000 };
  const hdr10 = { ...uhd, contentType: main10, hdrMetadataType: 'smpteSt2086' as const,
    transferFunction: 'pq' as const, colorGamut: 'rec2020' as const };
  const configurations: [string, ProbeConfiguration][] = [
    ['HEVC Main 1080p30', { video: { ...sd, contentType: main } }],
    ['HEVC Main10 2160p30', { video: { ...uhd, contentType: main10 } }],
    ['HEVC Main10 HDR10 2160p30', { video: hdr10 }],
    ...['mp4a.40.2', 'ac-3', 'ec-3', 'dtsc', 'dtsh'].map((codec): [string, ProbeConfiguration] => [
      codec, { audio: { contentType: `audio/mp4; codecs="${codec}"`, channels: codec === 'mp4a.40.2' ? '2' : '6',
        bitrate: codec === 'mp4a.40.2' ? 128_000 : 448_000, samplerate: 48_000, spatialRendering: false } },
    ]),
  ];
  for (const [name, config] of configurations) {
    for (const type of ['file', 'media-source'] as const) {
      try {
        // W3C permits audio-only and video-only queries. SDK 2.3.5's declaration
        // requires both properties even though its validator accepts either.
        const result = await decodingInfo({ ...config, type } as MediaDecodingConfiguration);
        console.info('Vela Vega decoding query', JSON.stringify({
          name, type, supported: result.supported, smooth: result.smooth, powerEfficient: result.powerEfficient,
          ...(type === 'media-source' && { mime: MediaSource.isTypeSupported((config.video ?? config.audio)!.contentType) }),
        }));
      } catch {
        console.info('Vela Vega decoding query unavailable', name, type);
      }
    }
  }
}
