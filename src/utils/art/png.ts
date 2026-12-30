const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Canvas PNGs carry no print size. Add a pHYs chunk so apps open the file at the right inches. */
export async function withDpi(png: Blob, dpi: number): Promise<Blob> {
  const IHDR_END = 33;
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  const perMetre = Math.round(dpi / 0.0254);
  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  view.setUint32(8, perMetre);
  view.setUint32(12, perMetre);
  chunk[16] = 1;
  view.setUint32(17, crc(chunk.subarray(4, 17)));

  // Drop any pHYs the browser wrote; two would be invalid
  const parts: BlobPart[] = [png.slice(0, IHDR_END), chunk];
  let at = IHDR_END;
  while (at + 12 <= png.size) {
    const head = new DataView(await png.slice(at, at + 8).arrayBuffer());
    const type = head.getUint32(4);
    if (type === 0x49444154) break; // IDAT: pHYs must come before it
    const end = at + 12 + head.getUint32(0);
    if (type !== 0x70485973) parts.push(png.slice(at, end));
    at = end;
  }
  parts.push(png.slice(at));
  return new Blob(parts, { type: 'image/png' });
}
