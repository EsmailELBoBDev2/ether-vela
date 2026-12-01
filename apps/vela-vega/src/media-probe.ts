import { decodingInfo, MediaSource } from '@amazon-devices/react-native-w3cmedia';

export async function reportMediaProbe() {
  const hevc = 'video/mp4; codecs="hvc1.2.4.L150.B0"';
  const video = {
    contentType: hevc, width: 3840, height: 2160, bitrate: 15_000_000, framerate: 30, hasAlphaChannel: false,
  };
  const audio = {
    contentType: 'audio/mp4; codecs="ec-3"', channels: '6', bitrate: 448_000, samplerate: 48_000, spatialRendering: false,
  };
  console.info('Vela Vega probe', JSON.stringify({
    hevcMain10Mse: MediaSource.isTypeSupported(hevc),
    eac3Mse: MediaSource.isTypeSupported(audio.contentType),
  }));
  try {
    const hdr = await decodingInfo({
      type: 'media-source',
      video: { ...video, hdrMetadataType: 'smpteSt2086', transferFunction: 'pq', colorGamut: 'rec2020' },
    });
    console.info('Vela Vega HDR10 decoding probe', JSON.stringify({ supported: hdr.supported, smooth: hdr.smooth }));
  } catch {
    console.info('Vela Vega HDR10 decoding probe unavailable');
  }
}
