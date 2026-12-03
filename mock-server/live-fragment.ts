// Rebase CMAF decode times when the synthetic ladder loops. This preserves a
// continuous timeline without discontinuities or resetting the media sequence.
function boxes(bytes: Uint8Array, begin: number, end: number, visit: (type: string, start: number, end: number) => void) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = begin; at + 8 <= end;) {
    const size = view.getUint32(at), type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (size < 8 || at + size > end) break;
    visit(type, at + 8, at + size); at += size;
  }
}
export async function rebaseFragment(initPath: string, segmentPath: string, offsetSeconds: number): Promise<ArrayBuffer> {
  const init = new Uint8Array(await Bun.file(initPath).arrayBuffer());
  const scales = new Map<number, number>();
  const iv = new DataView(init.buffer);
  boxes(init, 0, init.length, (type, a, b) => {
    if (type !== 'moov') return;
    boxes(init, a, b, (type, a, b) => {
      if (type !== 'trak') return;
      let id = 0, scale = 0;
      boxes(init, a, b, (type, a, b) => {
        if (type === 'tkhd') id = iv.getUint32(a + (init[a] === 1 ? 20 : 12));
        if (type === 'mdia') boxes(init, a, b, (type, a) => { if (type === 'mdhd') scale = iv.getUint32(a + (init[a] === 1 ? 20 : 12)); });
      });
      if (id && scale) scales.set(id, scale);
    });
  });
  const bytes = new Uint8Array(await Bun.file(segmentPath).arrayBuffer());
  const view = new DataView(bytes.buffer);
  boxes(bytes, 0, bytes.length, (type, a, b) => {
    if (type !== 'moof') return;
    boxes(bytes, a, b, (type, a, b) => {
      if (type !== 'traf') return;
      let track = 0;
      boxes(bytes, a, b, (type, a) => { if (type === 'tfhd') track = view.getUint32(a + 4); });
      boxes(bytes, a, b, (type, a) => {
        if (type !== 'tfdt') return;
        const scale = scales.get(track);
        if (!scale) throw new Error('Missing live track timescale');
        const delta = BigInt(Math.round(offsetSeconds * scale));
        // An archive starts at zero, and the fixture's audio begins a little before each 4 s mark:
        // its first decode time is held at zero rather than wrapping negative (Media3 refuses it).
        const at = (value: bigint) => (value + delta < 0n ? 0n : value + delta);
        if (bytes[a] === 1) view.setBigUint64(a + 4, at(view.getBigUint64(a + 4)));
        else view.setUint32(a + 4, Number(at(BigInt(view.getUint32(a + 4)))));
      });
    });
  });
  return bytes.buffer;
}
