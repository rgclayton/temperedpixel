// Astro's sharp service, plus rights metadata (copyright + "no AI training") on photos.
// XMP is spliced into the encoded file, so there's no second lossy encode, and
// camera/GPS metadata stays stripped.
import sharpService from 'astro/assets/services/sharp';
import type { LocalImageService } from 'astro';

const XMP = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:dc="http://purl.org/dc/elements/1.1/"
    xmlns:xmpRights="http://ns.adobe.com/xap/1.0/rights/"
    xmlns:plus="http://ns.useplus.org/ldf/xmp/1.0/">
   <dc:creator><rdf:Seq><rdf:li>Ryan Clayton</rdf:li></rdf:Seq></dc:creator>
   <dc:rights><rdf:Alt><rdf:li xml:lang="x-default">© Ryan Clayton. All rights reserved. Not licensed for AI training.</rdf:li></rdf:Alt></dc:rights>
   <xmpRights:Marked>True</xmpRights:Marked>
   <xmpRights:WebStatement>https://temperedpixel.com/</xmpRights:WebStatement>
   <plus:DataMining rdf:resource="http://ns.useplus.org/ldf/vocab/DMI-PROHIBITED-EXCEPTSEARCHENGINEINDEXING"/>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="r"?>`;

const xmp = new TextEncoder().encode(XMP);
const ascii = (s: string) => new TextEncoder().encode(s);

function concat(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

function u32le(n: number) {
  return new Uint8Array([n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]);
}

// JPEG: XMP goes in an APP1 segment right after SOI.
function jpegWithXmp(data: Uint8Array) {
  const body = concat([ascii('http://ns.adobe.com/xap/1.0/\0'), xmp]);
  const len = body.length + 2;
  return concat([data.subarray(0, 2), new Uint8Array([0xff, 0xe1, len >> 8, len & 255]), body, data.subarray(2)]);
}

// WebP: XMP needs the extended (VP8X) container with the XMP flag set.
function webpWithXmp(data: Uint8Array, width: number, height: number) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let chunks = data.subarray(12);
  let vp8x: Uint8Array;
  if (ascii('VP8X').every((c, i) => chunks[i] === c)) {
    vp8x = chunks.slice(0, 18);
    chunks = chunks.subarray(18);
  } else {
    const w = width - 1, h = height - 1;
    vp8x = concat([ascii('VP8X'), u32le(10), new Uint8Array([0, 0, 0, 0, w & 255, (w >> 8) & 255, (w >> 16) & 255, h & 255, (h >> 8) & 255, (h >> 16) & 255])]);
  }
  vp8x[8] |= 0x04;
  const pad = xmp.length % 2 ? new Uint8Array([0]) : new Uint8Array(0);
  const xmpChunk = concat([ascii('XMP '), u32le(xmp.length), xmp, pad]);
  const payload = concat([ascii('WEBP'), vp8x, chunks, xmpChunk]);
  if (view.getUint32(4, true) + 8 !== data.length) return data;
  return concat([ascii('RIFF'), u32le(payload.length), payload]);
}

const service: LocalImageService = {
  ...sharpService,
  async transform(inputBuffer, transform, config, logger) {
    const out = await sharpService.transform(inputBuffer, transform, config, logger);
    // Photos are the only JPEG sources; screenshots are PNG/WebP
    if (!/\.jpe?g(\?|$)/i.test(String(transform.src))) return out;
    if (out.format === 'jpeg' || out.format === 'jpg') return { ...out, data: jpegWithXmp(out.data) };
    if (out.format === 'webp') {
      const sharp = (await import('sharp')).default;
      const { width = 0, height = 0 } = await sharp(out.data).metadata();
      return { ...out, data: webpWithXmp(out.data, width, height) };
    }
    return out;
  },
};

export default service;
