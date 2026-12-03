import { zlibSync } from 'fflate';

const signature = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  return crc;
});

function chunk(name: string, data: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(data.length + 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  for (let index = 0; index < 4; index++) bytes[4 + index] = name.charCodeAt(index);
  bytes.set(data, 8);

  let crc = 0xffffffff;
  for (let index = 4; index < bytes.length - 4; index++) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[index]) & 255];
  }
  view.setUint32(bytes.length - 4, crc ^ 0xffffffff);
  return bytes;
}

/** An eight-bit RGBA texture with unfiltered rows, compressed once per gradient. */
export function gradientPng({ width, height, data }: { width: number; height: number; data: Uint8Array }): Uint8Array {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8;
  header[9] = 6;

  const stride = width * 4;
  const rows = new Uint8Array((stride + 1) * height);
  for (let row = 0; row < height; row++) {
    rows.set(data.subarray(row * stride, (row + 1) * stride), row * (stride + 1) + 1);
  }
  const segments = [signature, chunk('IHDR', header), chunk('IDAT', zlibSync(rows, { level: 1 })), chunk('IEND', new Uint8Array())];
  const encoded = new Uint8Array(segments.reduce((length, bytes) => length + bytes.length, 0));
  let offset = 0;
  for (const segment of segments) {
    encoded.set(segment, offset);
    offset += segment.length;
  }
  return encoded;
}
