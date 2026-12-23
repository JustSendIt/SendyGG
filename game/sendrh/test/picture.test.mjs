/**
 * Pictures (picture.mjs): the strict PNG reader (every colour type, depth, filter and Adam7; the caps before
 * anything is inflated; refusals), the new files written from pixels only (no chunk, EXIF, GPS or text of
 * the upload survives), the JPEG read back by an independent decoder, resizing, the profile crop, and the
 * worker thread.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { HUFF, MAX_RAW_BYTES, PictureError, dHash, decodePng, encodeJpeg, encodePng, hammingHex, processPicture, resize } from "../picture.mjs";
import { processInWorker } from "../media.mjs";
import { buildPng, decodeJpeg, distinctImage, jpegMarkers, pngChunk, pngChunks, psnr, rgbaPng, testImage } from "./picture-kit.mjs";

const refused = (fn, status, re) =>
  assert.throws(fn, (e) => {
    assert.ok(e instanceof PictureError, `a PictureError, not ${e?.constructor?.name}: ${e?.message}`);
    if (status) assert.equal(e.status, status, e.message);
    if (re) assert.match(e.message, re);
    return true;
  });

test("picture: every PNG colour type, bit depth, row filter and Adam7 decodes to the right RGBA", () => {
  const W = 13;
  const H = 9; // odd sizes: Adam7's short passes, partial bytes at low depths
  const palette = Buffer.from(Array.from({ length: 16 * 3 }, (_, i) => (i * 37) & 0xff));
  const cases = [];
  for (const d of [1, 2, 4, 8, 16]) cases.push({ ct: 0, d });
  for (const d of [8, 16]) cases.push({ ct: 2, d }, { ct: 4, d }, { ct: 6, d });
  for (const d of [1, 2, 4, 8]) cases.push({ ct: 3, d });
  for (const { ct, d } of cases)
    for (const interlace of [0, 1]) {
      const max = (1 << d) - 1;
      const nPal = Math.min(16, max + 1);
      const sample = (x, y) => {
        const v = (x * 7 + y * 13) % (max + 1);
        if (ct === 0) return [v];
        if (ct === 3) return [(x + y) % nPal];
        if (ct === 2) return [v, (v * 3) % (max + 1), max - v];
        if (ct === 4) return [v, (x * 11) % (max + 1)];
        return [v, (v * 5) % (max + 1), max - v, (y * 17 + x) % (max + 1)];
      };
      const alphas = [0, 128, 255].slice(0, nPal); // tRNS may be shorter than the palette, never longer
      const before = ct === 3 ? [pngChunk("PLTE", palette.subarray(0, nPal * 3)), pngChunk("tRNS", Buffer.from(alphas))] : [];
      const png = buildPng({ width: W, height: H, colorType: ct, bitDepth: d, interlace, sample, before });
      const img = decodePng(png);
      const to8 = (v) => (d === 16 ? v >> 8 : d === 8 ? v : Math.round((v * 255) / max));
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const s = sample(x, y);
          let want;
          if (ct === 0) want = [to8(s[0]), to8(s[0]), to8(s[0]), 255];
          else if (ct === 3) want = [palette[s[0] * 3], palette[s[0] * 3 + 1], palette[s[0] * 3 + 2], alphas[s[0]] ?? 255];
          else if (ct === 2) want = [to8(s[0]), to8(s[1]), to8(s[2]), 255];
          else if (ct === 4) want = [to8(s[0]), to8(s[0]), to8(s[0]), to8(s[1])];
          else want = s.map(to8);
          const o = (y * W + x) * 4;
          assert.deepEqual([...img.rgba.subarray(o, o + 4)], want, `type ${ct}, depth ${d}, interlace ${interlace}, pixel ${x},${y}`);
        }
    }
});

test("picture: a transparent colour key (tRNS) on grey and RGB pictures", () => {
  const grey = buildPng({ width: 4, height: 1, colorType: 0, bitDepth: 8, sample: (x) => [x * 10], before: [pngChunk("tRNS", Buffer.from([0, 20]))] });
  assert.deepEqual([...decodePng(grey).rgba].filter((_, i) => i % 4 === 3), [255, 255, 0, 255]);
  const rgb = buildPng({ width: 3, height: 1, colorType: 2, bitDepth: 16, sample: (x) => [x * 1000, 7, 9], before: [pngChunk("tRNS", Buffer.from([0x03, 0xe8, 0, 7, 0, 9]))] });
  assert.deepEqual([...decodePng(rgb).rgba].filter((_, i) => i % 4 === 3), [255, 0, 255], "a 16-bit key compares all 16 bits");
});

test("picture: what the upload carried besides pixels never reaches the new file (EXIF, GPS, text, ICC, after IEND)", () => {
  const img = testImage(64, 48, { noise: 40 });
  const secrets = ["GPSLatitude 51.5007", "Exif", "Canon EOS secret serial 0042", "Comment: my home address", "iCCP profile name", "PRIVATE"];
  const before = [
    pngChunk("tEXt", Buffer.from("Comment\0Comment: my home address")),
    pngChunk("iTXt", Buffer.from("XML:com.adobe.xmp\0\0\0\0\0GPSLatitude 51.5007")),
    pngChunk("zTXt", Buffer.concat([Buffer.from("Author\0\0"), deflateSync("Canon EOS secret serial 0042")])),
    pngChunk("eXIf", Buffer.from("Exif\0\0MM\0*GPSLatitude 51.5007")),
    pngChunk("iCCP", Buffer.concat([Buffer.from("iCCP profile name\0\0"), deflateSync("profile")])),
    pngChunk("tIME", Buffer.from([7, 234, 11, 3, 12, 0, 0])),
    pngChunk("prVt", Buffer.from("PRIVATE data in an unknown ancillary chunk")),
  ];
  const png = rgbaPng(img, { before, after: [pngChunk("tEXt", Buffer.from("Late\0PRIVATE after the data"))], tail: Buffer.from("PRIVATE bytes after IEND <script>alert(1)</script>") });
  for (const s of secrets.filter((x) => !x.startsWith("Canon"))) assert.ok(png.includes(Buffer.from(s)), `the upload holds "${s}" (the test sees it)`); // the zTXt one is compressed
  const photo = processPicture(png, { use: "post" });
  assert.equal(photo.type, "image/jpeg", "an opaque photo-like picture becomes a JPEG");
  assert.deepEqual(jpegMarkers(photo.bytes), ["SOI", "e0", "db", "c0", "c4", "da", "EOI"], "JFIF, tables, frame, Huffman tables, scan: nothing else");
  const flat = processPicture(rgbaPng(testImage(64, 48, { alphaAt: (x) => x < 8 }), { before }), { use: "post" });
  assert.equal(flat.type, "image/png", "a picture with transparency stays a PNG");
  assert.deepEqual(pngChunks(flat.bytes), ["IHDR", "IDAT", "IEND"]);
  for (const out of [photo.bytes, flat.bytes]) for (const s of [...secrets, "<script>", "after IEND"]) assert.ok(!out.includes(Buffer.from(s)), `"${s}" is not in the new file`);
  // and the pixels are the upload's
  assert.ok(psnr(decodeJpeg(photo.bytes).rgba, img.rgba) > 24, "the JPEG reads back close to the (noisy) upload");
  const back = decodePng(flat.bytes);
  assert.equal(back.rgba[3], 0, "transparency kept");
  assert.equal(back.rgba[(10 * 64 + 20) * 4 + 3], 255);
});

test("picture: refusals: not a PNG, damaged, cut short, unknown critical chunks, broken palettes", () => {
  refused(() => decodePng(Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(40).fill(0)])), 415, /not a PNG/);
  refused(() => decodePng(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')), 415);
  refused(() => decodePng(Buffer.from("GIF89a" + "x".repeat(40))), 415);
  refused(() => decodePng(Buffer.from("<!doctype html><html><body>hi</body></html>")), 415);
  const good = rgbaPng(testImage(8, 8));
  const crc = Buffer.from(good);
  crc[good.length - 20] ^= 0xff; // inside IDAT
  refused(() => decodePng(crc), 400, /checksum|damaged/);
  refused(() => decodePng(good.subarray(0, good.length - 16)), 400);
  const noEnd = good.subarray(0, good.length - 12);
  refused(() => decodePng(noEnd), 400, /no end/);
  refused(() => decodePng(buildPng({ width: 4, height: 4, colorType: 6, bitDepth: 8, sample: () => [1, 2, 3, 4], before: [pngChunk("ABCD", Buffer.from("x"))] })), 400, /does not read/);
  refused(() => decodePng(buildPng({ width: 4, height: 4, colorType: 3, bitDepth: 8, sample: () => [3], before: [pngChunk("PLTE", Buffer.alloc(6))] })), 400, /outside its palette/);
  refused(() => decodePng(buildPng({ width: 4, height: 4, colorType: 3, bitDepth: 8, sample: () => [0] })), 400, /palette/);
  refused(() => decodePng(buildPng({ width: 4, height: 4, colorType: 2, bitDepth: 4, sample: () => [1, 1, 1] })), 400, /don't go together/);
  // the image data split around another chunk
  const split = buildPng({ width: 4, height: 4, colorType: 6, bitDepth: 8, sample: () => [1, 2, 3, 4], after: [pngChunk("tEXt", Buffer.from("a\0b")), pngChunk("IDAT", Buffer.alloc(0))] });
  refused(() => decodePng(split), 400, /split/);
});

test("picture: the caps are checked on the header, before anything is inflated; a bomb stops at its declared size", () => {
  const ihdr = (w, h) => {
    const b = Buffer.alloc(13);
    b.writeUInt32BE(w, 0);
    b.writeUInt32BE(h, 4);
    b[8] = 8;
    b[9] = 6;
    return b;
  };
  // 50,000 × 50,000 claimed: refused at once, without touching the (tiny) data
  const huge = buildPng({ width: 1, height: 1, colorType: 6, bitDepth: 8, sample: () => [0, 0, 0, 0], ihdr: ihdr(50_000, 50_000) });
  const t0 = performance.now();
  refused(() => decodePng(huge), 413, /at most 8192/);
  refused(() => decodePng(buildPng({ width: 1, height: 1, colorType: 6, bitDepth: 8, sample: () => [0, 0, 0, 0], ihdr: ihdr(4000, 4000) }), { maxPixels: 12_000_000 }), 413, /12,000,000/);
  assert.ok(performance.now() - t0 < 200, "refused before any work");
  // a bomb: the header says 64 × 64, the data inflates to 50 MB of zeros
  const bomb = Buffer.concat([buildPng({ width: 1, height: 1, colorType: 6, bitDepth: 8, sample: () => [0, 0, 0, 0] }).subarray(0, 8), pngChunk("IHDR", ihdr(64, 64)), pngChunk("IDAT", deflateSync(Buffer.alloc(50_000_000))), pngChunk("IEND")]);
  assert.ok(bomb.length < 100_000, "a small file");
  refused(() => decodePng(bomb), 400, /larger than its header/);
  // and data shorter than the header says
  const short = Buffer.concat([bomb.subarray(0, 8), pngChunk("IHDR", ihdr(64, 64)), pngChunk("IDAT", deflateSync(Buffer.alloc(100))), pngChunk("IEND")]);
  refused(() => decodePng(short), 400, /shorter/);
});

test("picture: sizes: a post's picture fits inside the edge, a profile picture is the centre square, nothing is enlarged", () => {
  const wide = testImage(900, 450);
  const p = processPicture(rgbaPng(wide), { use: "post", edge: 640 });
  assert.deepEqual([p.width, p.height], [640, 320]);
  const small = processPicture(rgbaPng(testImage(300, 200)), { use: "post", edge: 640 });
  assert.deepEqual([small.width, small.height], [300, 200], "a small picture keeps its size");
  // left third red, middle green, right third blue: the profile picture is the green middle
  const W = 300;
  const H = 100;
  const rgba = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) rgba.set(x < 100 ? [255, 0, 0, 255] : x < 200 ? [0, 255, 0, 255] : [0, 0, 255, 255], (y * W + x) * 4);
  const av = processPicture(rgbaPng({ width: W, height: H, rgba }), { use: "avatar", avatarEdge: 64 });
  assert.deepEqual([av.width, av.height], [64, 64]);
  assert.equal(av.type, "image/png", "a flat picture: the PNG is smaller, and kept");
  const back = decodePng(av.bytes);
  for (const [x, y] of [[0, 0], [63, 63], [32, 32]]) assert.deepEqual([...back.rgba.subarray((y * 64 + x) * 4, (y * 64 + x) * 4 + 4)], [0, 255, 0, 255]);
  // area averaging: a 2×1 black and white pair becomes one mid grey
  const bw = resize({ width: 2, height: 1, rgba: Uint8Array.from([0, 0, 0, 255, 255, 255, 255, 255]) }, 1, 1);
  assert.deepEqual([...bw.rgba], [128, 128, 128, 255]);
  // premultiplied: a transparent pixel's colour never bleeds in
  const edge = resize({ width: 2, height: 1, rgba: Uint8Array.from([255, 0, 0, 0, 0, 0, 255, 255]) }, 1, 1);
  assert.deepEqual([...edge.rgba], [0, 0, 255, 128]);
  // the same picture uploaded twice has the same digest; a different one doesn't
  assert.equal(processPicture(rgbaPng(wide), { use: "post", edge: 640 }).digest, p.digest);
  assert.notEqual(processPicture(rgbaPng(testImage(900, 449)), { use: "post", edge: 640 }).digest, p.digest);
});

test("picture: the JPEG writer: the standard tables are complete, odd sizes and qualities read back", () => {
  for (const [name, [counts, syms]] of Object.entries(HUFF)) {
    assert.equal(counts.reduce((a, b) => a + b, 0), syms.length, name);
    assert.equal(new Set(syms).size, syms.length, `${name}: no symbol twice`);
    if (name.startsWith("ac")) {
      const want = new Set([0x00, 0xf0]);
      for (let r = 0; r < 16; r++) for (let s = 1; s <= 10; s++) want.add((r << 4) | s);
      assert.deepEqual(new Set(syms), want, `${name}: every run/size a baseline scan can need`);
    }
  }
  for (const [w, h, qual, floor] of [[1, 1, 85, 20], [17, 9, 85, 25], [33, 31, 50, 22], [64, 48, 95, 30]]) {
    const img = testImage(w, h);
    const jpg = encodeJpeg(img, qual);
    const back = decodeJpeg(jpg);
    assert.deepEqual([back.width, back.height], [w, h]);
    assert.ok(psnr(back.rgba, img.rgba) > floor, `${w}×${h} at ${qual}: ${psnr(back.rgba, img.rgba).toFixed(1)} dB`);
  }
  // grey (no colour to subsample): the brightness reads back almost exactly (measured against Apple's decoder too: 61 dB apart)
  const G = { width: 96, height: 64, rgba: new Uint8Array(96 * 64 * 4) };
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 96; x++) {
      const v = Math.round(128 + 100 * Math.sin(x / 7) * Math.cos(y / 5));
      G.rgba.set([v, v, v, 255], (y * 96 + x) * 4);
    }
  assert.ok(psnr(decodeJpeg(encodeJpeg(G, 85)).rgba, G.rgba) > 45);
  // a flat colour reads back exactly enough to be that colour
  const flat = { width: 16, height: 16, rgba: new Uint8Array(16 * 16 * 4).fill(255).map((v, i) => (i % 4 === 0 ? 30 : i % 4 === 1 ? 160 : i % 4 === 2 ? 90 : 255)) };
  const fb = decodeJpeg(encodeJpeg(flat, 85));
  assert.ok(Math.abs(fb.rgba[0] - 30) <= 3 && Math.abs(fb.rgba[1] - 160) <= 3 && Math.abs(fb.rgba[2] - 90) <= 3, [...fb.rgba.subarray(0, 3)].join(","));
  // and the PNG writer round-trips exactly
  const img = testImage(37, 23, { alphaAt: (x, y) => (x + y) % 7 === 0 });
  assert.deepEqual([...decodePng(encodePng(img)).rgba], [...img.rgba]);
});

test("picture: the worker thread does the same work, and a broken picture comes back as a refusal", async () => {
  const png = rgbaPng(testImage(200, 100));
  const r = await processInWorker(png, { use: "post", edge: 1280 });
  assert.equal(r.type, "image/jpeg");
  assert.deepEqual([r.width, r.height], [200, 100]);
  assert.ok(Buffer.isBuffer(r.bytes) && r.bytes.length > 100);
  assert.equal(r.digest, processPicture(png, { use: "post" }).digest);
  await assert.rejects(processInWorker(Buffer.from("not a picture at all, just words"), { use: "post" }), (e) => e.status === 415);
  await assert.rejects(processInWorker(png.subarray(0, 60), { use: "post" }), (e) => e.status === 400);
});


// --- the security review's findings, as regressions (#8, #10, #6) -------------------------------------------------

test("picture (#8): a deep picture is capped on its inflated size before anything is inflated (99 KB on the wire can't take half a gigabyte)", () => {
  const ihdr = (w, h, depth, type) => {
    const b = Buffer.alloc(13);
    b.writeUInt32BE(w, 0);
    b.writeUInt32BE(h, 4);
    b[8] = depth;
    b[9] = type;
    return b;
  };
  const head = buildPng({ width: 1, height: 1, colorType: 6, bitDepth: 8, sample: () => [0, 0, 0, 0] }).subarray(0, 8);
  // the review's proof: 3464 × 3464 16-bit RGBA (96 MB inflated) in a tiny file
  const deep = Buffer.concat([head, pngChunk("IHDR", ihdr(3464, 3464, 16, 6)), pngChunk("IDAT", deflateSync(Buffer.alloc(1000))), pngChunk("IEND")]);
  const t0 = performance.now();
  refused(() => decodePng(deep, { maxPixels: 16_777_216 }), 413, /8-bit/);
  assert.ok(performance.now() - t0 < 100, "refused on the header");
  assert.ok(3464 * 3464 * 8 > MAX_RAW_BYTES && 3464 * 3464 * 4 < MAX_RAW_BYTES, "the same size at 8 bits is within the cap");
  // the pixel cap can't be raised past the hard one
  refused(() => processPicture(Buffer.concat([head, pngChunk("IHDR", ihdr(5000, 5000, 8, 6)), pngChunk("IDAT", deflateSync(Buffer.alloc(10))), pngChunk("IEND")]), { maxPixels: 40_000_000 }), 413);
});

test("picture (#10): no colour hides under a fully transparent pixel", () => {
  // the review's proof: a 64×16 picture whose alpha-0 pixels carry a message in their RGB
  const secret = Buffer.from("lat 51.5007 lon -0.1246");
  const W = 64;
  const H = 16;
  const rgba = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const visible = i % 7 === 0;
    rgba.set(visible ? [200, 80, 40, 255] : [secret[(i * 3) % secret.length], secret[(i * 3 + 1) % secret.length], secret[(i * 3 + 2) % secret.length], 0], i * 4);
  }
  const out = processPicture(rgbaPng({ width: W, height: H, rgba }), { use: "post" });
  assert.equal(out.type, "image/png");
  const back = decodePng(out.bytes);
  for (let i = 0; i < W * H; i++) if (back.rgba[i * 4 + 3] === 0) assert.deepEqual([...back.rgba.subarray(i * 4, i * 4 + 3)], [0, 0, 0], `pixel ${i}`);
  assert.ok(!out.bytes.includes(Buffer.from("51.5")));
});

test("picture (#6): the perceptual hash: a nudged or brightened copy is a few bits away, another picture far, a plain one has none", () => {
  const img = distinctImage(160, 120, 11);
  const h0 = dHash(img);
  assert.match(h0, /^[0-9a-f]{16}$/);
  const nudged = { ...img, rgba: Uint8Array.from(img.rgba) };
  nudged.rgba[0] ^= 1;
  assert.ok(hammingHex(h0, dHash(nudged)) <= 2);
  const brighter = { ...img, rgba: img.rgba.map((v, i) => (i % 4 === 3 ? v : Math.min(255, v + 12))) };
  assert.ok(hammingHex(h0, dHash(brighter)) <= 6);
  assert.equal(hammingHex(h0, dHash(decodePng(encodePng(img)))), 0, "the same pixels, written again");
  assert.ok(hammingHex(h0, dHash(decodeJpeg(encodeJpeg(img, 70)))) <= 6, "through a lossy JPEG");
  assert.ok(hammingHex(h0, dHash(distinctImage(160, 120, 12))) > 12, "another picture");
  const flat = { width: 40, height: 40, rgba: new Uint8Array(40 * 40 * 4).fill(128) };
  assert.equal(dHash(flat), null, "a plain picture would match every other plain one");
});
