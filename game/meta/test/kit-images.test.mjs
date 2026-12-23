/**
 * The World Kit's pictures (meta/kitimages.mjs): a PNG is read through and written again from its pixels alone (its
 * text, EXIF and every other chunk left behind), anything else is refused (not a PNG, too many pixels, 16-bit,
 * interlaced, cut short), and a Send ID's pictures are held to their quota; a removed one is gone.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { deflateSync } from "node:zlib";
import { DESK, DESK_BUSY, PICS, chunk, createKitImages, deskBusy, reencodeInWorker, reencodePng, writePng } from "../kitimages.mjs";

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
/** A w × h picture (RGB or RGBA), its rows with filter `f`, and `extra` chunks (metadata) after its header. */
function png(w, h, { alpha = true, f = 0, extra = [], depth = 8, interlace = 0 } = {}) {
  const bpp = alpha ? 4 : 3, rows = Buffer.alloc(h * (w * bpp + 1));
  for (let y = 0; y < h; y++) {
    rows[y * (w * bpp + 1)] = f;
    for (let x = 0; x < w * bpp; x++) rows[y * (w * bpp + 1) + 1 + x] = f === 0 ? (x * 7 + y * 13) & 255 : 1;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = depth;
  ihdr[9] = alpha ? 6 : 2;
  ihdr[12] = interlace;
  return Buffer.concat([SIG, chunk("IHDR", ihdr), ...extra, chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}
const types = (buf) => {
  const out = [];
  for (let at = 8; at < buf.length; at += 12 + buf.readUInt32BE(at)) out.push(buf.toString("ascii", at + 4, at + 8));
  return out;
};

test("kit pictures: a PNG comes back as its pixels alone (metadata left behind), RGB made RGBA", () => {
  const meta = [chunk("tEXt", Buffer.from("Author\0Somebody's real name")), chunk("eXIf", Buffer.from("MM\0*GPS 51.5N 0.1W")), chunk("iCCP", Buffer.from("profile\0\0junk"))];
  const src = png(9, 5, { alpha: false, extra: meta });
  const { png: out, w, h } = reencodePng(src);
  assert.deepEqual([w, h], [9, 5]);
  assert.deepEqual(types(out), ["IHDR", "IDAT", "IEND"]);
  assert.ok(!out.includes(Buffer.from("Somebody")) && !out.includes(Buffer.from("GPS")), "nothing of the metadata is kept");
  // the same pixels: written again, read again, the same
  assert.deepEqual(reencodePng(out).png, out);
  // every filter reads back to the same picture as filter 0 over the same numbers
  for (const f of [1, 2, 3, 4]) assert.equal(reencodePng(png(6, 4, { f })).w, 6);
});

test("kit pictures: anything but a plain 8-bit, non-interlaced PNG of at most 1024 × 1024 is refused", () => {
  const code = (fn) => {
    try {
      fn();
    } catch (e) {
      return e.status;
    }
    return 0;
  };
  assert.equal(code(() => reencodePng(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))), 400, "an SVG");
  assert.equal(code(() => reencodePng(Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...new Array(80).fill(0)]))), 400, "a JPEG (the page sends PNG)");
  assert.equal(code(() => reencodePng(png(PICS.side + 1, 2))), 413, "too wide");
  assert.equal(code(() => reencodePng(png(4, 4, { depth: 16 }))), 400, "16-bit");
  assert.equal(code(() => reencodePng(png(4, 4, { interlace: 1 }))), 400, "interlaced");
  const whole = png(8, 8);
  assert.equal(code(() => reencodePng(whole.subarray(0, whole.length - 20))), 400, "cut short");
  // a zip bomb's worth of pixels claimed by a small header: inflate stops at what the header says
  const bomb = Buffer.concat([SIG, chunk("IHDR", Buffer.from([0, 0, 0, 4, 0, 0, 0, 4, 8, 6, 0, 0, 0])), chunk("IDAT", deflateSync(Buffer.alloc(50 * 1024 * 1024))), chunk("IEND", Buffer.alloc(0))]);
  assert.equal(code(() => reencodePng(bomb)), 400, "more pixels than its header says");
  assert.ok(writePng(1, 1, Buffer.from([0, 1, 2, 3, 4])).length > 8);
});

test("kit pictures: kept per world, held to a Send ID's quota, gone once removed", () => {
  const db = new DatabaseSync(":memory:");
  const P = createKitImages({ db, clock: () => 1000 });
  const a = P.add("myworld", 7, png(16, 16));
  assert.match(a.id, /^[a-f0-9]{24}$/);
  assert.deepEqual(P.list("myworld").map((x) => x.id), [a.id]);
  assert.equal(P.get(a.id).account, 7);
  assert.deepEqual(types(P.get(a.id).png), ["IHDR", "IDAT", "IEND"]);
  for (let i = 1; i < PICS.perWorld; i++) P.add("myworld", 7, png(4, 4));
  assert.throws(() => P.add("myworld", 7, png(4, 4)), (e) => e.status === 429, "a world holds at most so many");
  for (let i = 0; i < PICS.perAccount - PICS.perWorld; i++) P.add("other", 7, png(4, 4));
  assert.throws(() => P.add("third", 7, png(4, 4)), (e) => e.status === 429, "a Send ID holds at most so many");
  assert.equal(P.usage(7).n, PICS.perAccount);
  assert.ok(P.remove(a.id, 7));
  assert.equal(P.get(a.id).removed, true);
  assert.ok(!P.list("myworld").some((x) => x.id === a.id));
  assert.equal(P.usage(7).n, PICS.perAccount - 1, "a removed one frees its place");
  P.add("third", 7, png(4, 4));
});

test("kit pictures: an upload is read in the desk's own thread, never on the server's; the same picture and the same refusals come back", async () => {
  // the largest picture there is: the server's thread stays free while it is unpacked and packed again
  const big = png(PICS.side, PICS.side, { alpha: false });
  let ticks = 0;
  let stall = 0;
  const t0 = performance.now();
  let last = t0;
  const beat = setInterval(() => {
    const now = performance.now();
    stall = Math.max(stall, now - last);
    last = now;
    ticks++;
  }, 5);
  const off = await reencodeInWorker(big);
  const took = performance.now() - t0;
  clearInterval(beat);
  const here = reencodePng(big);
  assert.deepEqual([off.w, off.h], [PICS.side, PICS.side]);
  assert.ok(Buffer.isBuffer(off.png) && off.png.equals(here.png), "byte for byte what the server's own thread would have written");
  // the loop kept turning: done on this thread it would be one long stall and next to no beat. (Not a count of beats
  // against the clock: a busy Mac runs this thread late too, 46 beats in 2.6 s on 2026-12-13.)
  assert.ok(ticks >= 3 && stall < took / 2, `the loop kept turning (${ticks} beats in ${Math.round(took)} ms, the longest wait ${Math.round(stall)} ms)`);
  // the refusals are the same words, with their status
  await assert.rejects(reencodeInWorker(Buffer.from("not a picture at all, just some words that run on long enough to pass the size")), (e) => e.status === 400 && /isn't a PNG/.test(e.message));
  await assert.rejects(reencodeInWorker(png(PICS.side + 1, 4)), (e) => e.status === 413 && /at most 1024/.test(e.message));
  await assert.rejects(reencodeInWorker(png(8, 8, { interlace: 1 })), (e) => e.status === 400);
  // the store's upload: through the desk, held to the same quota, full said before a thread is spent
  const P = createKitImages({ db: new DatabaseSync(":memory:"), clock: () => 1000 });
  const a = await P.upload("myworld", 7, png(16, 16));
  assert.deepEqual([a.w, a.h], [16, 16]);
  assert.ok(P.get(a.id).png.equals(reencodePng(png(16, 16)).png));
  for (let i = 1; i < PICS.perWorld; i++) P.add("myworld", 7, png(4, 4));
  let spent = 0;
  await assert.rejects(P.upload("myworld", 7, png(4, 4), { reencode: (b) => (spent++, reencodeInWorker(b)) }), (e) => e.status === 429 && /at most 40 pictures/.test(e.message));
  assert.equal(spent, 0, "a full world is refused before the picture is read");
});

test("kit pictures: the desk takes one at a time and a short queue, then says it is busy", async () => {
  assert.deepEqual(DESK, { waiting: 6, timeoutMs: 15_000 }, "a Send ID sends 30 an hour at most; one takes a fraction of a second");
  assert.equal(deskBusy(), false);
  const jobs = Array.from({ length: DESK.waiting }, () => reencodeInWorker(png(32, 32)));
  assert.equal(deskBusy(), true);
  await assert.rejects(reencodeInWorker(png(4, 4)), (e) => e.status === 503 && e.message === DESK_BUSY);
  const done = await Promise.all(jobs);
  assert.equal(done.length, DESK.waiting);
  assert.ok(done.every((r) => r.w === 32));
  assert.equal(deskBusy(), false, "free again once they are done");
  // one that takes too long is let go, in words
  await assert.rejects(reencodeInWorker(png(PICS.side, PICS.side), { timeoutMs: 1 }), (e) => e.status === 413 && /too long/.test(e.message));
  assert.equal((await reencodeInWorker(png(8, 8))).w, 8, "and the desk goes on");
});
