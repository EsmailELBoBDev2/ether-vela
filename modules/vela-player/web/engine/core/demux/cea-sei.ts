export interface CaptionNalFormat {
  codec: 'avc' | 'hevc';
  lengthBytes: number;
}

export interface CaptionPair {
  type: number;
  first: number;
  second: number;
}

/** ISO BMFF stores NAL units with a length prefix sized by avcC or hvcC. */
export function captionNalFormat(codec: string, description?: AllowSharedBufferSource): CaptionNalFormat | null {
  const avc = /^(avc1|avc3)(\.|$)/i.test(codec);
  const hevc = /^(hvc1|hev1|dvh1|dvhe)(\.|$)/i.test(codec);
  if ((!avc && !hevc) || !description) return null;
  const bytes = ArrayBuffer.isView(description)
    ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
    : new Uint8Array(description);
  const offset = avc ? 4 : 21;
  return bytes[0] === 1 && bytes.length > offset
    ? { codec: avc ? 'avc' : 'hevc', lengthBytes: (bytes[offset] & 3) + 1 }
    : null;
}

function appendUserData(bytes: Uint8Array, output: CaptionPair[]) {
  // ATSC A/53: US country code, ATSC provider, GA94 identifier, cc_data type.
  if (bytes.length < 10 || bytes[0] !== 0xb5 || bytes[1] !== 0 || bytes[2] !== 0x31 ||
      bytes[3] !== 0x47 || bytes[4] !== 0x41 || bytes[5] !== 0x39 || bytes[6] !== 0x34 ||
      bytes[7] !== 3 || !(bytes[8] & 0x40)) return;
  const end = 10 + (bytes[8] & 31) * 3;
  if (end >= bytes.length || bytes[end] !== 0xff) return;
  for (let offset = 10; offset < end; offset += 3) {
    const header = bytes[offset];
    if ((header & 0xfc) === 0xfc)
      output.push({ type: header & 3, first: bytes[offset + 1], second: bytes[offset + 2] });
  }
}

function appendSei(escaped: Uint8Array, output: CaptionPair[]) {
  const bytes = new Uint8Array(escaped.length);
  let length = 0;
  let zeros = 0;
  for (let index = 0; index < escaped.length; index++) {
    const byte = escaped[index];
    if (zeros === 2 && byte === 3 && escaped[index + 1] <= 3) {
      zeros = 0;
      continue;
    }
    bytes[length++] = byte;
    zeros = byte === 0 ? Math.min(2, zeros + 1) : 0;
  }
  let offset = 0;
  const readExtended = () => {
    let value = 0;
    while (offset < length) {
      const byte = bytes[offset++];
      value += byte;
      if (byte !== 0xff) return value;
    }
    return null;
  };
  while (offset < length && !(bytes[offset] === 0x80 && offset === length - 1)) {
    const type = readExtended();
    const size = readExtended();
    if (type === null || size === null || size > length - offset) break;
    if (type === 4) appendUserData(bytes.subarray(offset, offset + size), output);
    offset += size;
  }
}

/** Read caption byte pairs from the AVC/HEVC SEI of one length-prefixed sample. */
export function captionPairs(sample: Uint8Array, { codec, lengthBytes }: CaptionNalFormat): CaptionPair[] {
  const pairs: CaptionPair[] = [];
  if (!Number.isInteger(lengthBytes) || lengthBytes < 1 || lengthBytes > 4) return pairs;
  const header = codec === 'avc' ? 1 : 2;
  let offset = 0;
  while (offset + lengthBytes <= sample.length) {
    let size = 0;
    for (let i = 0; i < lengthBytes; i++) size = size * 256 + sample[offset++];
    if (size < header || size > sample.length - offset) break;
    const type = codec === 'avc' ? sample[offset] & 31 : (sample[offset] >> 1) & 63;
    if (codec === 'avc' ? type === 6 : type === 39 || type === 40)
      appendSei(sample.subarray(offset + header, offset + size), pairs);
    offset += size;
  }
  return pairs;
}
