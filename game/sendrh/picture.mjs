/**
 * SendRH server: pictures, decoded and drawn again so nothing but pixels survives (game/sendrh/media.mjs
 * uses this through picture-worker.mjs, off the main thread). No dependency: node:zlib only.
 *
 * In: a PNG. The page decodes what a player picks (PNG, JPEG, WebP or a GIF's first frame, sniffed by
 * their first bytes, never SVG) in the browser and sends it as a PNG, so the server parses one format,
 * strictly: the signature, every chunk's CRC, IHDR first and checked against the pixel caps BEFORE
 * anything is inflated, PLTE and tRNS before the image data, IDAT in one run, IEND last, an unknown
 * critical chunk refused. Ancillary chunks (tEXt, zTXt, iTXt, eXIf, iCCP, tIME, an APNG's frames…)
 * are skipped unread, and nothing after IEND is looked at. The image data inflates to exactly the size
 * IHDR implies, or the picture is refused (a decompression bomb stops at that size). Every colour type,
 * bit depth 1 to 16 and Adam7 interlacing decode to 8-bit RGBA.
 *
 * Out: new bytes from those pixels only, resized (an area average, alpha premultiplied) to the use's
 * size: a JPEG (baseline, 4:2:0, the standard tables, a JFIF header and nothing else) for an opaque
 * picture, unless a PNG of the same pixels is smaller (flat graphics); a PNG (IHDR, IDAT, IEND, no
 * other chunk) when it has transparency. No EXIF, GPS, ICC profile, comment or text chunk can come
 * through: they are never copied, because nothing is copied.
 */
import { createHash } from "node:crypto";
import { deflateSync, inflateSync } from "node:zlib";

export class PictureError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const bad = (m, status) => {
  throw new PictureError(m, status);
};

// --- CRC-32 (PNG chunks) ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(buf, start = 0, end = buf.length) {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// --- PNG in ----------------------------------------------------------------------------------------
export const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
]; // [x0, y0, dx, dy]
const MAX_CHUNKS = 4096;
/** The most a picture's image data may inflate to (64 MB): 16 MP of 8-bit RGBA, half that at 16 bits. */
export const MAX_RAW_BYTES = 64 * 1024 * 1024;
/** The most pixels any setting may allow (SEND_RH_MEDIA_MAX_PIXELS is capped here): every buffer of a decode scales with it. */
export const MAX_PIXELS_HARD = 16_777_216;

/** The passes a PNG's data holds: [{ x0, y0, dx, dy, w, h }] (one for a plain image, up to seven for Adam7). */
function passesOf(width, height, interlace) {
  if (!interlace) return [{ x0: 0, y0: 0, dx: 1, dy: 1, w: width, h: height }];
  return ADAM7.map(([x0, y0, dx, dy]) => ({ x0, y0, dx, dy, w: width > x0 ? Math.ceil((width - x0) / dx) : 0, h: height > y0 ? Math.ceil((height - y0) / dy) : 0 })).filter((p) => p.w && p.h);
}

/** Undoes one row's filter (PNG §9): `raw[at..at+rb)` into `cur`, against the row above (`prev`). */
function unfilter(ft, raw, at, cur, prev, rb, bpp) {
  switch (ft) {
    case 0:
      for (let i = 0; i < rb; i++) cur[i] = raw[at + i];
      return;
    case 1:
      for (let i = 0; i < rb; i++) cur[i] = (raw[at + i] + (i >= bpp ? cur[i - bpp] : 0)) & 0xff;
      return;
    case 2:
      for (let i = 0; i < rb; i++) cur[i] = (raw[at + i] + prev[i]) & 0xff;
      return;
    case 3:
      for (let i = 0; i < rb; i++) cur[i] = (raw[at + i] + (((i >= bpp ? cur[i - bpp] : 0) + prev[i]) >> 1)) & 0xff;
      return;
    case 4:
      for (let i = 0; i < rb; i++) {
        const a = i >= bpp ? cur[i - bpp] : 0;
        const b = prev[i];
        const c = i >= bpp ? prev[i - bpp] : 0;
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        cur[i] = (raw[at + i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xff;
      }
      return;
    default:
      bad("the PNG has an unknown row filter");
  }
}

/** A PNG's header only (no inflating): { width, height, bitDepth, colorType, interlace }. */
export function pngHeader(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) bad("that is not a PNG picture", 415);
  if (buf.readUInt32BE(8) !== 13 || buf.toString("latin1", 12, 16) !== "IHDR") bad("a PNG starts with its IHDR header");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bitDepth: buf[24], colorType: buf[25], compression: buf[26], filter: buf[27], interlace: buf[28] };
}

/**
 * Decodes a PNG to 8-bit RGBA: { width, height, rgba }. `maxPixels` and `maxEdge` are checked on the
 * header, before the data is inflated.
 */
export function decodePng(buf, { maxPixels = 12_000_000, maxEdge = 8192, maxRawBytes = MAX_RAW_BYTES } = {}) {
  const hd = pngHeader(buf);
  const { width, height, bitDepth, colorType, interlace } = hd;
  if (!width || !height) bad("the picture has no pixels");
  if (width > maxEdge || height > maxEdge) bad(`the picture is ${width}×${height}: at most ${maxEdge} pixels a side`, 413);
  if (width * height > maxPixels) bad(`the picture is ${width}×${height}: at most ${maxPixels.toLocaleString("en-US")} pixels`, 413);
  if (!(colorType in CHANNELS) || !DEPTHS[colorType].includes(bitDepth)) bad("that PNG's color type and bit depth don't go together");
  if (hd.compression !== 0 || hd.filter !== 0 || (interlace !== 0 && interlace !== 1)) bad("that PNG uses an unknown method");
  // the inflated data's size, from the header alone: a deep (16-bit) picture holds up to 8 bytes a pixel, so it is
  // capped on that size too, before anything is inflated (the buffers live outside a worker's heap limit)
  const channels = CHANNELS[colorType];
  const bitsPP = channels * bitDepth;
  const bpp = Math.max(1, bitsPP >> 3);
  const passes = passesOf(width, height, interlace);
  const rowBytes = (w) => Math.ceil((w * bitsPP) / 8);
  const expected = passes.reduce((n, p) => n + p.h * (1 + rowBytes(p.w)), 0);
  if (expected > maxRawBytes) bad(`the picture is ${width}×${height} at ${bitDepth} bits a channel: save it as an 8-bit picture, or smaller`, 413);

  let off = 8;
  let chunks = 0;
  let palette = null;
  let trns = null;
  const idat = [];
  let idatState = 0; // 0 before, 1 in, 2 after the image data
  let ended = false;
  while (off < buf.length) {
    if (off + 12 > buf.length) bad("the PNG is cut short");
    if (++chunks > MAX_CHUNKS) bad("the PNG has too many chunks");
    const len = buf.readUInt32BE(off);
    if (len > 0x7fffffff || off + 12 + len > buf.length) bad("the PNG is cut short");
    const type = buf.toString("latin1", off + 4, off + 8);
    if (!/^[A-Za-z]{4}$/.test(type)) bad("the PNG has a broken chunk");
    if (crc32(buf, off + 4, off + 8 + len) !== buf.readUInt32BE(off + 8 + len)) bad("the PNG is damaged (a chunk's checksum is wrong)");
    const data = buf.subarray(off + 8, off + 8 + len);
    off += 12 + len;
    if (chunks === 1 && type !== "IHDR") bad("a PNG starts with its IHDR header");
    if (idatState === 1 && type !== "IDAT") idatState = 2;
    if (type === "IHDR") {
      if (chunks !== 1) bad("the PNG has two headers");
    } else if (type === "PLTE") {
      if (idatState || palette) bad("the PNG's palette is out of place");
      if (len % 3 || len < 3 || len > 768) bad("the PNG's palette is broken");
      if (colorType === 0 || colorType === 4) bad("a gray PNG cannot have a palette");
      palette = data;
    } else if (type === "tRNS") {
      if (idatState || trns) bad("the PNG's transparency is out of place");
      if (colorType === 4 || colorType === 6) bad("that PNG already has an alpha channel");
      if (colorType === 3 && (!palette || len > palette.length / 3)) bad("the PNG's transparency is broken");
      if (colorType === 0 && len !== 2) bad("the PNG's transparency is broken");
      if (colorType === 2 && len !== 6) bad("the PNG's transparency is broken");
      trns = data;
    } else if (type === "IDAT") {
      if (idatState === 2) bad("the PNG's image data is split");
      if (colorType === 3 && !palette) bad("a palette PNG needs its palette first");
      idatState = 1;
      idat.push(data);
    } else if (type === "IEND") {
      ended = true;
      break; // nothing after the end is read
    } else if (type.charCodeAt(0) < 97) bad(`the PNG has a chunk this server does not read (${type})`); // an unknown critical chunk
    // anything else is ancillary (text, EXIF, ICC, time, animation frames...): skipped, never kept
  }
  if (!ended) bad("the PNG has no end");
  if (!idat.length) bad("the PNG has no image data");

  let raw;
  try {
    raw = inflateSync(Buffer.concat(idat), { maxOutputLength: expected + 1 });
  } catch {
    bad("the PNG's image data is broken, or larger than its header says");
  }
  if (raw.length < expected) bad("the PNG's image data is shorter than its header says");

  const rgba = new Uint8Array(width * height * 4);
  const maxV = (1 << bitDepth) - 1;
  const gray = (v) => (bitDepth === 16 ? v >> 8 : bitDepth === 8 ? v : Math.round((v * 255) / maxV));
  const key0 = colorType === 0 && trns ? trns.readUInt16BE(0) : -1;
  const key2 = colorType === 2 && trns ? [trns.readUInt16BE(0), trns.readUInt16BE(2), trns.readUInt16BE(4)] : null;
  const nPal = palette ? palette.length / 3 : 0;
  let pos = 0;
  for (const p of passes) {
    const rb = rowBytes(p.w);
    let prev = new Uint8Array(rb);
    let cur = new Uint8Array(rb);
    for (let y = 0; y < p.h; y++) {
      unfilter(raw[pos++], raw, pos, cur, prev, rb, bpp);
      pos += rb;
      const Y0 = p.y0 + y * p.dy;
      // the common case (a browser's canvas): 8-bit RGBA or RGB, not interlaced, straight across
      if (!interlace && bitDepth === 8 && colorType === 6) {
        rgba.set(cur, Y0 * width * 4);
        [prev, cur] = [cur, prev];
        continue;
      }
      if (!interlace && bitDepth === 8 && colorType === 2 && !key2) {
        for (let x = 0, o = Y0 * width * 4; x < width; x++, o += 4) {
          rgba[o] = cur[x * 3];
          rgba[o + 1] = cur[x * 3 + 1];
          rgba[o + 2] = cur[x * 3 + 2];
          rgba[o + 3] = 255;
        }
        [prev, cur] = [cur, prev];
        continue;
      }
      const Y = p.y0 + y * p.dy;
      for (let x = 0; x < p.w; x++) {
        const o = (Y * width + p.x0 + x * p.dx) * 4;
        let r, g, bl, al;
        if (bitDepth < 8) {
          const bit = x * bitDepth;
          const s = (cur[bit >> 3] >> (8 - bitDepth - (bit & 7))) & maxV;
          if (colorType === 3) {
            if (s >= nPal) bad("the PNG points outside its palette");
            r = palette[s * 3];
            g = palette[s * 3 + 1];
            bl = palette[s * 3 + 2];
            al = trns && s < trns.length ? trns[s] : 255;
          } else {
            r = g = bl = gray(s);
            al = s === key0 ? 0 : 255;
          }
        } else {
          const at = (k) => (bitDepth === 16 ? (cur[(x * channels + k) * 2] << 8) | cur[(x * channels + k) * 2 + 1] : cur[x * channels + k]);
          const to8 = (v) => (bitDepth === 16 ? v >> 8 : v);
          if (colorType === 0) {
            const s = at(0);
            r = g = bl = to8(s);
            al = s === key0 ? 0 : 255;
          } else if (colorType === 2) {
            const R = at(0);
            const G = at(1);
            const B = at(2);
            r = to8(R);
            g = to8(G);
            bl = to8(B);
            al = key2 && R === key2[0] && G === key2[1] && B === key2[2] ? 0 : 255;
          } else if (colorType === 3) {
            const s = cur[x];
            if (s >= nPal) bad("the PNG points outside its palette");
            r = palette[s * 3];
            g = palette[s * 3 + 1];
            bl = palette[s * 3 + 2];
            al = trns && s < trns.length ? trns[s] : 255;
          } else if (colorType === 4) {
            r = g = bl = to8(at(0));
            al = to8(at(1));
          } else {
            r = to8(at(0));
            g = to8(at(1));
            bl = to8(at(2));
            al = to8(at(3));
          }
        }
        rgba[o] = r;
        rgba[o + 1] = g;
        rgba[o + 2] = bl;
        rgba[o + 3] = al;
      }
      [prev, cur] = [cur, prev];
    }
  }
  return { width, height, rgba };
}

// --- PNG out ---------------------------------------------------------------------------------------
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out, 4, 8 + data.length), 8 + data.length);
  return out;
}

/** A PNG of RGBA pixels: 8-bit RGBA (or RGB when `alpha` is false), each row's filter the smallest of the five. */
export function encodePng({ width, height, rgba }, { alpha = true } = {}) {
  const ch = alpha ? 4 : 3;
  const rb = width * ch;
  const out = Buffer.alloc(height * (1 + rb));
  let prev = new Uint8Array(rb);
  let cur = new Uint8Array(rb);
  const trial = new Uint8Array(rb);
  const best = new Uint8Array(rb);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) for (let k = 0; k < ch; k++) cur[x * ch + k] = rgba[(y * width + x) * 4 + k];
    let bestSum = Infinity;
    let bestType = 0;
    for (let ft = 0; ft < 5; ft++) {
      let sum = 0;
      for (let i = 0; i < rb; i++) {
        const a = i >= ch ? cur[i - ch] : 0;
        const b = prev[i];
        const c = i >= ch ? prev[i - ch] : 0;
        let pred = 0;
        if (ft === 1) pred = a;
        else if (ft === 2) pred = b;
        else if (ft === 3) pred = (a + b) >> 1;
        else if (ft === 4) {
          const pa = Math.abs(b - c);
          const pb = Math.abs(a - c);
          const pc = Math.abs(a + b - 2 * c);
          pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        const v = (cur[i] - pred) & 0xff;
        trial[i] = v;
        sum += v < 128 ? v : 256 - v;
        if (sum >= bestSum) break;
      }
      if (sum < bestSum) {
        bestSum = sum;
        bestType = ft;
        best.set(trial);
      }
    }
    out[y * (1 + rb)] = bestType;
    out.set(best, y * (1 + rb) + 1);
    [prev, cur] = [cur, prev];
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = alpha ? 6 : 2;
  return Buffer.concat([PNG_SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(out, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

// --- JPEG out (baseline, Huffman, 4:2:0) -----------------------------------------------------------
export const ZIGZAG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const Q_LUMA = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const Q_CHROMA = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99, ...Array(32).fill(99)];
// ITU T.81 Annex K.3: the typical Huffman tables ([counts of codes of length 1..16], symbols)
export const HUFF = {
  dcL: [[0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]],
  dcC: [[0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]],
  acL: [
    [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d],
    [
      0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
      0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
      0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
      0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
      0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
      0xf9, 0xfa,
    ],
  ],
  acC: [
    [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77],
    [
      0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71, 0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0,
      0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
      0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
      0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
      0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
      0xf9, 0xfa,
    ],
  ],
};
/** Canonical codes of a table: symbol -> [code, length]. */
function codesOf([counts, symbols]) {
  const out = new Map();
  let code = 0;
  let k = 0;
  for (let len = 1; len <= 16; len++) {
    for (let i = 0; i < counts[len - 1]; i++) out.set(symbols[k++], [code++, len]);
    code <<= 1;
  }
  return out;
}
const CODES = Object.fromEntries(Object.entries(HUFF).map(([k, t]) => [k, codesOf(t)]));
const qualityTable = (base, q) => {
  q = Math.min(100, Math.max(1, Math.round(q)));
  const scale = q < 50 ? 5000 / q : 200 - 2 * q;
  return base.map((v) => Math.min(255, Math.max(1, Math.floor((v * scale + 50) / 100))));
};
// the 8-point DCT's cosines: COS[x * 8 + u] = C(u) cos((2x + 1) u π / 16) / 2
const COS = (() => {
  const t = new Float64Array(64);
  for (let x = 0; x < 8; x++) for (let u = 0; u < 8; u++) t[x * 8 + u] = ((u === 0 ? Math.SQRT1_2 : 1) * Math.cos(((2 * x + 1) * u * Math.PI) / 16)) / 2;
  return t;
})();

class BitWriter {
  constructor(size) {
    this.buf = Buffer.alloc(Math.max(1024, size));
    this.n = 0;
    this.acc = 0;
    this.bits = 0;
  }
  byte(b) {
    if (this.n + 2 > this.buf.length) {
      const next = Buffer.alloc(this.buf.length * 2);
      this.buf.copy(next, 0, 0, this.n);
      this.buf = next;
    }
    this.buf[this.n++] = b;
    if (b === 0xff) this.buf[this.n++] = 0; // byte stuffing: 0xFF in the entropy data is never a marker
  }
  put(code, len) {
    for (let i = len - 1; i >= 0; i--) {
      this.acc = (this.acc << 1) | ((code >> i) & 1);
      if (++this.bits === 8) {
        this.byte(this.acc);
        this.acc = 0;
        this.bits = 0;
      }
    }
  }
  flush() {
    while (this.bits) this.put(1, 1); // pad with ones
    return this.buf.subarray(0, this.n);
  }
}

/** A JPEG of RGBA pixels (alpha ignored: opaque pictures only). Baseline, 4:2:0, the typical Huffman tables. */
export function encodeJpeg({ width, height, rgba }, quality = 85) {
  if (!width || !height || width > 0xffff || height > 0xffff) bad("the picture is too large to encode");
  const qL = qualityTable(Q_LUMA, quality);
  const qC = qualityTable(Q_CHROMA, quality);
  // planes, full size (chroma averaged 2×2 per MCU below)
  const n = width * height;
  const Yp = new Float32Array(n);
  const Cb = new Float32Array(n);
  const Cr = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    Yp[i] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
    Cb[i] = -0.168736 * r - 0.331264 * g + 0.5 * b;
    Cr[i] = 0.5 * r - 0.418688 * g - 0.081312 * b;
  }
  const w = new BitWriter(Math.ceil(n / 4));
  const block = new Float64Array(64);
  const tmp = new Float64Array(64);
  const quant = new Int32Array(64);
  const pred = [0, 0, 0];
  const at = (plane, x, y) => plane[Math.min(height - 1, y) * width + Math.min(width - 1, x)];

  function codeBlock(table, dc, ac, comp) {
    // forward DCT, rows then columns
    for (let y = 0; y < 8; y++)
      for (let u = 0; u < 8; u++) {
        let s = 0;
        for (let x = 0; x < 8; x++) s += block[y * 8 + x] * COS[x * 8 + u];
        tmp[y * 8 + u] = s;
      }
    for (let u = 0; u < 8; u++)
      for (let v = 0; v < 8; v++) {
        let s = 0;
        for (let y = 0; y < 8; y++) s += tmp[y * 8 + u] * COS[y * 8 + v];
        const zz = v * 8 + u;
        quant[zz] = Math.round(s / table[zz]);
      }
    // DC: the difference from the previous block of this component
    const diff = quant[0] - pred[comp];
    pred[comp] = quant[0];
    const putValue = (v, size) => size && w.put(v < 0 ? v + (1 << size) - 1 : v, size);
    const sizeOf = (v) => (v === 0 ? 0 : 32 - Math.clz32(Math.abs(v)));
    const ds = sizeOf(diff);
    const [dcode, dlen] = dc.get(ds);
    w.put(dcode, dlen);
    putValue(diff, ds);
    // AC: runs of zeros in zigzag order
    let run = 0;
    for (let k = 1; k < 64; k++) {
      const v = quant[ZIGZAG[k]];
      if (v === 0) {
        run++;
        continue;
      }
      while (run > 15) {
        const [c, l] = ac.get(0xf0);
        w.put(c, l);
        run -= 16;
      }
      const s = sizeOf(v);
      if (s > 10) bad("the picture could not be encoded");
      const [c, l] = ac.get((run << 4) | s);
      w.put(c, l);
      putValue(v, s);
      run = 0;
    }
    if (run) {
      const [c, l] = ac.get(0x00);
      w.put(c, l);
    }
  }

  for (let my = 0; my < height; my += 16) {
    for (let mx = 0; mx < width; mx += 16) {
      for (const [bx, by] of [
        [0, 0],
        [8, 0],
        [0, 8],
        [8, 8],
      ]) {
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) block[y * 8 + x] = at(Yp, mx + bx + x, my + by + y);
        codeBlock(qL, CODES.dcL, CODES.acL, 0);
      }
      for (const [plane, comp] of [
        [Cb, 1],
        [Cr, 2],
      ]) {
        for (let y = 0; y < 8; y++)
          for (let x = 0; x < 8; x++) {
            const sx = mx + 2 * x;
            const sy = my + 2 * y;
            block[y * 8 + x] = (at(plane, sx, sy) + at(plane, sx + 1, sy) + at(plane, sx, sy + 1) + at(plane, sx + 1, sy + 1)) / 4;
          }
        codeBlock(qC, CODES.dcC, CODES.acC, comp);
      }
    }
  }
  const scan = w.flush();

  const seg = (marker, body) => {
    const b = Buffer.from(body);
    const h = Buffer.from([0xff, marker, (b.length + 2) >> 8, (b.length + 2) & 0xff]);
    return Buffer.concat([h, b]);
  };
  const dqt = seg(0xdb, [0x00, ...ZIGZAG.map((i) => qL[i]), 0x01, ...ZIGZAG.map((i) => qC[i])]);
  const sof = seg(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  const dht = seg(0xc4, [0x00, ...HUFF.dcL[0], ...HUFF.dcL[1], 0x10, ...HUFF.acL[0], ...HUFF.acL[1], 0x01, ...HUFF.dcC[0], ...HUFF.dcC[1], 0x11, ...HUFF.acC[0], ...HUFF.acC[1]]);
  const sos = seg(0xda, [3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]);
  const jfif = seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0]); // "JFIF\0", 1.01, no units, 1:1, no thumbnail
  return Buffer.concat([Buffer.from([0xff, 0xd8]), jfif, dqt, sof, dht, sos, scan, Buffer.from([0xff, 0xd9])]);
}

// --- pixels ----------------------------------------------------------------------------------------
/** Does any pixel let something show through? */
export function hasAlpha({ rgba }) {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return true;
  return false;
}

/** The centre square of a picture (a profile picture). */
export function cropSquare(img) {
  const s = Math.min(img.width, img.height);
  const x0 = Math.floor((img.width - s) / 2);
  const y0 = Math.floor((img.height - s) / 2);
  if (s === img.width && s === img.height) return img;
  const out = new Uint8Array(s * s * 4);
  for (let y = 0; y < s; y++) out.set(img.rgba.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + s) * 4), y * s * 4);
  return { width: s, height: s, rgba: out };
}

/**
 * Each destination pixel's share of source pixels along one axis, flat: pixel d covers sources
 * idx[first[d]..first[d+1]) with weights w[...] (they sum to 1).
 */
function spans(src, dst) {
  const scale = src / dst;
  const first = new Int32Array(dst + 1);
  const idx = [];
  const w = [];
  for (let d = 0; d < dst; d++) {
    first[d] = idx.length;
    const a = d * scale;
    const b = (d + 1) * scale;
    for (let s = Math.floor(a); s < Math.min(src, Math.ceil(b)); s++) {
      const wgt = Math.min(b, s + 1) - Math.max(a, s);
      if (wgt > 1e-9) idx.push(s), w.push(wgt / scale);
    }
  }
  first[dst] = idx.length;
  return { first, idx: Int32Array.from(idx), w: Float32Array.from(w) };
}

/** A smaller picture: the area average of the pixels each new one covers, with alpha premultiplied. */
export function resize(img, width, height) {
  if (width === img.width && height === img.height) return img;
  if (width > img.width || height > img.height) bad("pictures are never enlarged");
  const sx = spans(img.width, width);
  const sy = spans(img.height, height);
  const src = img.rgba;
  const sw = img.width;
  // across first: premultiplied RGB + A, as floats
  const mid = new Float32Array(img.height * width * 4);
  for (let y = 0; y < img.height; y++) {
    const row = y * sw;
    for (let x = 0; x < width; x++) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let k = sx.first[x], end = sx.first[x + 1]; k < end; k++) {
        const o = (row + sx.idx[k]) * 4;
        const al = src[o + 3] * sx.w[k] * (1 / 255);
        r += src[o] * al;
        g += src[o + 1] * al;
        b += src[o + 2] * al;
        a += al;
      }
      const o = (y * width + x) * 4;
      mid[o] = r;
      mid[o + 1] = g;
      mid[o + 2] = b;
      mid[o + 3] = a;
    }
  }
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const k0 = sy.first[y];
    const k1 = sy.first[y + 1];
    for (let x = 0; x < width; x++) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let k = k0; k < k1; k++) {
        const o = (sy.idx[k] * width + x) * 4;
        const wgt = sy.w[k];
        r += mid[o] * wgt;
        g += mid[o + 1] * wgt;
        b += mid[o + 2] * wgt;
        a += mid[o + 3] * wgt;
      }
      const o = (y * width + x) * 4;
      if (a > 1e-6) {
        out[o] = Math.min(255, Math.round(r / a));
        out[o + 1] = Math.min(255, Math.round(g / a));
        out[o + 2] = Math.min(255, Math.round(b / a));
      }
      out[o + 3] = Math.min(255, Math.round(a * 255));
    }
  }
  return { width, height, rgba: out };
}

/** Few colours (a drawing, a screenshot, a meme's flat panels): a PNG of it may be smaller than a JPEG, and sharper. */
export function looksFlat({ rgba }, max = 4096) {
  const seen = new Set();
  const n = rgba.length / 4;
  const step = Math.max(1, Math.floor(n / 65536));
  for (let i = 0; i < n; i += step) {
    seen.add((rgba[i * 4] << 16) | (rgba[i * 4 + 1] << 8) | rgba[i * 4 + 2]);
    if (seen.size > max) return false;
  }
  return true;
}

/** The size that fits `img` inside `edge` × `edge`, never larger than it is. */
export function fitWithin(w, h, edge) {
  if (w <= edge && h <= edge) return [w, h];
  const s = edge / Math.max(w, h);
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
}

/**
 * One upload, start to end: decode (the caps first), fit to the use (a post's picture inside `edge`, a
 * profile picture the centre square at `avatarEdge`), encode new bytes. Answers
 * { type, bytes, width, height, digest } where `digest` is the SHA-256 of the final pixels (the same
 * picture uploaded again gives the same digest).
 */
export function processPicture(buf, { use = "post", maxPixels, maxEdge, edge = 1280, avatarEdge = 400, quality = 85, maxRawBytes } = {}) {
  let img = decodePng(buf, { maxPixels: Math.min(maxPixels ?? MAX_PIXELS_HARD, MAX_PIXELS_HARD), maxEdge, maxRawBytes });
  if (use === "avatar") {
    img = cropSquare(img);
    const s = Math.min(img.width, avatarEdge);
    img = resize(img, s, s);
  } else {
    const [w, h] = fitWithin(img.width, img.height, edge);
    img = resize(img, w, h);
  }
  clearUnderTransparent(img); // nothing hides in a pixel nobody can see
  const alpha = hasAlpha(img);
  let type = "image/png";
  let bytes;
  if (alpha) bytes = encodePng(img, { alpha: true });
  else {
    const jpg = encodeJpeg(img, quality);
    const png = looksFlat(img) ? encodePng(img, { alpha: false }) : null;
    if (png && png.length <= jpg.length) bytes = png;
    else ((bytes = jpg), (type = "image/jpeg"));
  }
  const digest = createHash("sha256").update(`${img.width}x${img.height}:`).update(img.rgba).digest("hex");
  return { type, bytes, width: img.width, height: img.height, digest, phash: dHash(img) };
}

/** Fully transparent pixels carry no colour: RGB set to 0 under alpha 0 (a lossless PNG would otherwise keep it). */
export function clearUnderTransparent({ rgba }) {
  for (let i = 0; i < rgba.length; i += 4) if (rgba[i + 3] === 0) rgba[i] = rgba[i + 1] = rgba[i + 2] = 0;
}

/**
 * A coarse perceptual hash (dHash, 64 bits as 16 hex): the picture shrunk to 9×8 brightness (composited on black),
 * one bit per neighbouring pair, brighter-left. Small edits (a value nudged, a little noise, re-encoding) move few
 * bits, so a turned-down picture is still recognised (hammingHex). Null for a near-uniform picture, whose hash would
 * match every other plain one.
 */
export function dHash(img) {
  const small = resize(img.width >= 9 && img.height >= 8 ? img : grow(img, 9, 8), 9, 8);
  const y = new Float64Array(72);
  let sum = 0;
  for (let i = 0; i < 72; i++) {
    const o = i * 4;
    const a = small.rgba[o + 3] / 255;
    y[i] = (0.299 * small.rgba[o] + 0.587 * small.rgba[o + 1] + 0.114 * small.rgba[o + 2]) * a;
    sum += y[i];
  }
  const mean = sum / 72;
  let varSum = 0;
  for (const v of y) varSum += (v - mean) ** 2;
  if (Math.sqrt(varSum / 72) < 4) return null;
  let bits = 0n;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) bits = (bits << 1n) | (y[r * 9 + c] > y[r * 9 + c + 1] ? 1n : 0n);
  return bits.toString(16).padStart(16, "0");
}
/** Bits that differ between two hex hashes of the same length. */
export function hammingHex(a, b) {
  let x = BigInt("0x" + a) ^ BigInt("0x" + b);
  let n = 0;
  for (; x; x &= x - 1n) n++;
  return n;
}
/** A tiny picture made big enough to shrink (nearest neighbour). */
function grow(img, w, h) {
  const W = Math.max(w, img.width);
  const H = Math.max(h, img.height);
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const sx = Math.min(img.width - 1, Math.floor((x * img.width) / W));
      const sy = Math.min(img.height - 1, Math.floor((y * img.height) / H));
      out.set(img.rgba.subarray((sy * img.width + sx) * 4, (sy * img.width + sx) * 4 + 4), (y * W + x) * 4);
    }
  return { width: W, height: H, rgba: out };
}

/** What a stored picture's first bytes say it is (the server checks its own output before it keeps it). */
export function sniff(bytes) {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}
