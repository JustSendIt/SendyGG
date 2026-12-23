/**
 * Test kit for pictures, written apart from picture.mjs so the tests don't grade it by its own code:
 * a PNG builder for every colour type, bit depth, filter and Adam7 interlacing (with any extra chunks),
 * and a small baseline JPEG decoder (Huffman, 8-bit tables, any sampling) to read the server's JPEGs back.
 */
import { crc32, deflateSync } from "node:zlib";

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
export function pngChunk(type, data = Buffer.alloc(0)) {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const out = Buffer.alloc(4 + body.length + 4);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body) >>> 0, 8 + data.length);
  return out;
}
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];
const CH = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/**
 * A PNG of `sample(x, y)` -> the pixel's channel values at `bitDepth`. Rows cycle through the five
 * filters. `before` chunks go before the image data (PLTE, tRNS, text...), `after` after it, `tail`
 * bytes after IEND.
 */
export function buildPng({ width, height, colorType, bitDepth, interlace = 0, sample, before = [], after = [], tail = null, ihdr = null }) {
  const ch = CH[colorType];
  const bits = ch * bitDepth;
  const bpp = Math.max(1, bits >> 3);
  const passes = interlace ? ADAM7.map(([x0, y0, dx, dy]) => ({ x0, y0, dx, dy, w: width > x0 ? Math.ceil((width - x0) / dx) : 0, h: height > y0 ? Math.ceil((height - y0) / dy) : 0 })).filter((p) => p.w && p.h) : [{ x0: 0, y0: 0, dx: 1, dy: 1, w: width, h: height }];
  const parts = [];
  let rowNo = 0;
  for (const p of passes) {
    const rb = Math.ceil((p.w * bits) / 8);
    let prev = Buffer.alloc(rb);
    for (let y = 0; y < p.h; y++) {
      const row = Buffer.alloc(rb);
      for (let x = 0; x < p.w; x++) {
        const v = sample(p.x0 + x * p.dx, p.y0 + y * p.dy);
        for (let k = 0; k < ch; k++) {
          const at = (x * ch + k) * bitDepth;
          if (bitDepth === 16) row.writeUInt16BE(v[k], at / 8);
          else if (bitDepth === 8) row[at / 8] = v[k];
          else row[at >> 3] |= v[k] << (8 - bitDepth - (at & 7));
        }
      }
      const ft = rowNo++ % 5;
      const f = Buffer.alloc(rb + 1);
      f[0] = ft;
      for (let i = 0; i < rb; i++) {
        const a = i >= bpp ? row[i - bpp] : 0;
        const b = prev[i];
        const c = i >= bpp ? prev[i - bpp] : 0;
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][ft];
        f[i + 1] = (row[i] - pred) & 0xff;
      }
      parts.push(f);
      prev = row;
    }
  }
  const head = ihdr ?? Buffer.alloc(13);
  if (!ihdr) {
    head.writeUInt32BE(width, 0);
    head.writeUInt32BE(height, 4);
    head[8] = bitDepth;
    head[9] = colorType;
    head[12] = interlace;
  }
  return Buffer.concat([SIG, pngChunk("IHDR", head), ...before, pngChunk("IDAT", deflateSync(Buffer.concat(parts))), ...after, pngChunk("IEND"), ...(tail ? [tail] : [])]);
}

/** The chunk types of a PNG, in order (the server's output must be IHDR, IDAT..., IEND and nothing else). */
export function pngChunks(buf) {
  const out = [];
  for (let off = 8; off + 8 <= buf.length; ) {
    const len = buf.readUInt32BE(off);
    out.push(buf.toString("latin1", off + 4, off + 8));
    off += 12 + len;
  }
  return out;
}

/** The marker segments of a JPEG up to its scan, then the rest's markers (after unstuffing). */
export function jpegMarkers(buf) {
  const out = [];
  let i = 2;
  out.push("SOI");
  while (i < buf.length) {
    if (buf[i] !== 0xff) throw new Error(`no marker at ${i}`);
    const m = buf[i + 1];
    if (m === 0xd9) {
      out.push("EOI");
      break;
    }
    const len = buf.readUInt16BE(i + 2);
    out.push(m.toString(16));
    if (m === 0xda) {
      // entropy data: only stuffed 0xFF00 or the EOI marker may follow
      let j = i + 2 + len;
      while (j < buf.length) {
        if (buf[j] === 0xff && buf[j + 1] !== 0x00) break;
        j++;
      }
      i = j;
      continue;
    }
    i += 2 + len;
  }
  return out;
}

const ZZ = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
/** A baseline JPEG to RGBA (the subset the server writes: 8-bit tables, Huffman, interleaved, no restarts). */
export function decodeJpeg(buf) {
  const q = {};
  const huff = {};
  let frame = null;
  let i = 2;
  let scanAt = -1;
  let scanComps = null;
  while (i < buf.length) {
    const m = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    const seg = buf.subarray(i + 4, i + 2 + len);
    if (m === 0xdb) {
      for (let k = 0; k < seg.length; k += 65) {
        const t = new Int32Array(64);
        for (let z = 0; z < 64; z++) t[ZZ[z]] = seg[k + 1 + z];
        q[seg[k] & 15] = t;
      }
    } else if (m === 0xc0) {
      frame = { height: seg.readUInt16BE(1), width: seg.readUInt16BE(3), comps: [] };
      for (let c = 0; c < seg[5]; c++) frame.comps.push({ id: seg[6 + c * 3], h: seg[7 + c * 3] >> 4, v: seg[7 + c * 3] & 15, tq: seg[8 + c * 3] });
    } else if (m === 0xc4) {
      let k = 0;
      while (k < seg.length) {
        const tc = seg[k] >> 4;
        const th = seg[k] & 15;
        const counts = [...seg.subarray(k + 1, k + 17)];
        const n = counts.reduce((a, b) => a + b, 0);
        const syms = [...seg.subarray(k + 17, k + 17 + n)];
        const map = new Map();
        let code = 0;
        let s = 0;
        for (let l = 1; l <= 16; l++) {
          for (let j = 0; j < counts[l - 1]; j++) map.set(`${l}:${code++}`, syms[s++]);
          code <<= 1;
        }
        huff[`${tc}${th}`] = map;
        k += 17 + n;
      }
    } else if (m === 0xda) {
      scanComps = [];
      for (let c = 0; c < seg[0]; c++) scanComps.push({ id: seg[1 + c * 2], td: seg[2 + c * 2] >> 4, ta: seg[2 + c * 2] & 15 });
      scanAt = i + 2 + len;
      break;
    } else if (m !== 0xe0) throw new Error(`unexpected marker ${m.toString(16)}`);
    i += 2 + len;
  }
  // the bit reader over the unstuffed entropy data
  let pos = scanAt;
  let acc = 0;
  let nbits = 0;
  const bit = () => {
    if (!nbits) {
      let b = buf[pos++];
      if (b === 0xff) {
        if (buf[pos] !== 0) throw new Error("a marker inside the scan");
        pos++;
      }
      acc = b;
      nbits = 8;
    }
    nbits--;
    return (acc >> nbits) & 1;
  };
  const decodeSym = (map) => {
    let code = 0;
    for (let l = 1; l <= 16; l++) {
      code = (code << 1) | bit();
      const s = map.get(`${l}:${code}`);
      if (s !== undefined) return s;
    }
    throw new Error("a bad Huffman code");
  };
  const receive = (s) => {
    let v = 0;
    for (let k = 0; k < s; k++) v = (v << 1) | bit();
    return v < 1 << (s - 1) ? v - (1 << s) + 1 : v;
  };
  const hmax = Math.max(...frame.comps.map((c) => c.h));
  const vmax = Math.max(...frame.comps.map((c) => c.v));
  const mcuW = 8 * hmax;
  const mcuH = 8 * vmax;
  const mx = Math.ceil(frame.width / mcuW);
  const my = Math.ceil(frame.height / mcuH);
  const planes = frame.comps.map((c) => ({ ...c, w: mx * c.h * 8, data: new Float64Array(mx * c.h * 8 * my * c.v * 8), pred: 0 }));
  const blk = new Float64Array(64);
  const idct = (coef, out, ow, ox, oy) => {
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        let s = 0;
        for (let v = 0; v < 8; v++)
          for (let u = 0; u < 8; u++) {
            const cu = u ? 1 : Math.SQRT1_2;
            const cv = v ? 1 : Math.SQRT1_2;
            s += cu * cv * coef[v * 8 + u] * Math.cos(((2 * x + 1) * u * Math.PI) / 16) * Math.cos(((2 * y + 1) * v * Math.PI) / 16);
          }
        out[(oy + y) * ow + ox + x] = s / 4 + 128;
      }
  };
  for (let r = 0; r < my; r++)
    for (let c = 0; c < mx; c++)
      for (const sc of scanComps) {
        const p = planes.find((x) => x.id === sc.id);
        for (let by = 0; by < p.v; by++)
          for (let bx = 0; bx < p.h; bx++) {
            blk.fill(0);
            const t = decodeSym(huff[`0${sc.td}`]);
            p.pred += t ? receive(t) : 0;
            blk[0] = p.pred;
            for (let k = 1; k < 64; ) {
              const rs = decodeSym(huff[`1${sc.ta}`]);
              const run = rs >> 4;
              const size = rs & 15;
              if (!size) {
                if (run === 15) {
                  k += 16;
                  continue;
                }
                break;
              }
              k += run;
              blk[ZZ[k]] = receive(size);
              k++;
            }
            const tq = q[p.tq];
            for (let z = 0; z < 64; z++) blk[z] *= tq[z];
            idct(blk, p.data, p.w, (c * p.h + bx) * 8, (r * p.v + by) * 8);
          }
      }
  const { width, height } = frame;
  const rgba = new Uint8Array(width * height * 4);
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const sampleOf = (p, x, y) => p.data[Math.floor((y * p.v) / vmax) * p.w + Math.floor((x * p.h) / hmax)];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const Y = sampleOf(planes[0], x, y);
      const Cb = sampleOf(planes[1], x, y) - 128;
      const Cr = sampleOf(planes[2], x, y) - 128;
      const o = (y * width + x) * 4;
      rgba[o] = clamp(Y + 1.402 * Cr);
      rgba[o + 1] = clamp(Y - 0.344136 * Cb - 0.714136 * Cr);
      rgba[o + 2] = clamp(Y + 1.772 * Cb);
      rgba[o + 3] = 255;
    }
  return { width, height, rgba };
}

/** Peak signal-to-noise ratio (dB) of two RGBA images over their colour channels. */
export function psnr(a, b) {
  let se = 0;
  let n = 0;
  for (let i = 0; i < a.length; i++) {
    if (i % 4 === 3) continue;
    se += (a[i] - b[i]) ** 2;
    n++;
  }
  return se ? 10 * Math.log10((255 * 255 * n) / se) : Infinity;
}

/** A picture with something in it: smooth gradients, a pattern and a few hard edges (opaque). */
export function testImage(width, height, { alphaAt = null, noise = 0 } = {}) {
  const rgba = new Uint8Array(width * height * 4);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296 - 0.5) * noise;
  const c8 = (v) => Math.max(0, Math.min(255, Math.round(v)));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      rgba[o] = c8((x * 255) / Math.max(1, width - 1) + rnd());
      rgba[o + 1] = c8((y * 255) / Math.max(1, height - 1) + rnd());
      rgba[o + 2] = c8(((x >> 3) % 2 === (y >> 3) % 2 ? 200 : 40) + rnd());
      rgba[o + 3] = alphaAt && alphaAt(x, y) ? 0 : 255;
    }
  return { width, height, rgba };
}
/** An RGBA picture as a plain 8-bit RGBA PNG (what a browser's canvas sends). */
export const rgbaPng = (img, o = {}) => buildPng({ width: img.width, height: img.height, colorType: 6, bitDepth: 8, sample: (x, y) => [...img.rgba.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)], ...o });

/**
 * A picture unlike any other seed's: a few bright and dark blocks at seeded places on a noisy ground, so pictures
 * made from different seeds differ in shape (their perceptual hashes far apart), not only in colour.
 */
export function distinctImage(width, height, seed) {
  const img = testImage(width, height, { noise: 30 });
  let s = (seed * 2654435761) >>> 0 || 1;
  const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
  for (let k = 0; k < 6; k++) {
    const x0 = Math.floor(rnd() * width * 0.8);
    const y0 = Math.floor(rnd() * height * 0.8);
    const w = Math.max(4, Math.floor(rnd() * width * 0.4));
    const h = Math.max(4, Math.floor(rnd() * height * 0.4));
    const v = rnd() < 0.5 ? 20 : 235;
    for (let y = y0; y < Math.min(height, y0 + h); y++) for (let x = x0; x < Math.min(width, x0 + w); x++) img.rgba.set([v, v, v], (y * width + x) * 4);
  }
  return img;
}
