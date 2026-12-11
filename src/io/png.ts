/**
 * PNG chunks: the drawing data (.csz JSON) travels inside an exported PNG as an iTXt chunk, so
 * the picture opens again in CSZ for editing; a pHYs chunk records the resolution, so Word and
 * other programs place the picture at its real size.
 */

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
export const PNG_KEYWORD = 'csz';

let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function isPng(png: Uint8Array): boolean {
  return png.length > 8 && SIGNATURE.every((b, i) => png[i] === b);
}

/** Chunks of a PNG: type, data offset and length. */
function chunks(png: Uint8Array): { type: string; start: number; len: number; end: number }[] {
  const out = [];
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  for (let i = 8; i + 12 <= png.length; ) {
    const len = dv.getUint32(i);
    const type = String.fromCharCode(...png.subarray(i + 4, i + 8));
    out.push({ type, start: i + 8, len, end: i + 12 + len });
    i += 12 + len;
  }
  return out;
}

/** The PNG with the resolution (dots per inch) and the drawing data added before the image data. */
export function addPngData(png: Uint8Array, text: string, dpi?: number): Uint8Array {
  if (!isPng(png)) throw new Error('Not a PNG image');
  const enc = new TextEncoder();
  const extra: Uint8Array[] = [];
  if (dpi) {
    const ppm = Math.round(dpi / 0.0254);
    const d = new Uint8Array(9);
    const dv = new DataView(d.buffer);
    dv.setUint32(0, ppm);
    dv.setUint32(4, ppm);
    d[8] = 1; // unit: metre
    extra.push(chunk('pHYs', d));
  }
  // iTXt: keyword, 0, compression flag 0, method 0, language "", 0, translated keyword "", 0, UTF-8 text.
  const kw = enc.encode(PNG_KEYWORD);
  const body = enc.encode(text);
  const d = new Uint8Array(kw.length + 5 + body.length);
  d.set(kw, 0);
  d.set(body, kw.length + 5);
  extra.push(chunk('iTXt', d));
  const list = chunks(png);
  const idat = list.find((c) => c.type === 'IDAT');
  if (!idat) throw new Error('PNG without image data');
  // An existing pHYs is dropped (ours replaces it).
  const keep = list.filter((c) => !(dpi && c.type === 'pHYs'));
  const before = keep.filter((c) => c.start < idat.start);
  const after = keep.filter((c) => c.start >= idat.start);
  const parts: Uint8Array[] = [Uint8Array.from(SIGNATURE), ...before.map((c) => png.subarray(c.start - 8, c.end)), ...extra, ...after.map((c) => png.subarray(c.start - 8, c.end))];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The drawing data embedded by CSZ, or null. */
export function readPngData(png: Uint8Array): string | null {
  if (!isPng(png)) return null;
  const dec = new TextDecoder();
  for (const c of chunks(png)) {
    if (c.type !== 'iTXt' && c.type !== 'tEXt') continue;
    const d = png.subarray(c.start, c.start + c.len);
    const z = d.indexOf(0);
    if (z < 0 || dec.decode(d.subarray(0, z)) !== PNG_KEYWORD) continue;
    if (c.type === 'tEXt') return dec.decode(d.subarray(z + 1));
    if (d[z + 1] !== 0) return null; // compressed: not written by CSZ
    // Skip compression method, language tag and translated keyword.
    let i = z + 3;
    i = d.indexOf(0, i) + 1;
    i = d.indexOf(0, i) + 1;
    return dec.decode(d.subarray(i));
  }
  return null;
}

/** Resolution of a PNG in dots per inch, if it says. */
export function pngDpi(png: Uint8Array): number | null {
  const c = chunks(png).find((x) => x.type === 'pHYs');
  if (!c) return null;
  const dv = new DataView(png.buffer, png.byteOffset + c.start, 9);
  return dv.getUint8(8) === 1 ? Math.round(dv.getUint32(0) * 0.0254) : null;
}
