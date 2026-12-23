// The Sendlands' map baker, off the page's thread (map-bake.js starts it as a module worker). Messages in:
//   { id, kind: "land", size }                       the whole land, `size` pixels a side (kept in the browser's cache
//                                                    under the layout's fingerprint: the next visit reads it back)
//   { id, kind: "view", x0, z0, span, size }         a window of it, finer (a zoomed-in map; not kept)
// and out: { id, ok, bmp (an ImageBitmap, transferred) or rgba (its pixels, transferred) and w, h, key, from, ms }.
import { bakeJob, mapKey, LAND_SIZE } from "./map-bake.js";

const CACHE = "sendlands-map", AREA = "/__map/sendlands";
const run = (job) => { let r = job.next(); while (!r.done) r = job.next(); return r.value; };

async function fromCache(key) {
  try {
    if (typeof caches === "undefined") return null;
    const c = await caches.open(CACHE), meta = await c.match(`${AREA}/meta`);
    if (!meta || (await meta.json()).key !== key) return null;
    const r = await c.match(`${AREA}/land`);
    return r ? await createImageBitmap(await r.blob()) : null;
  } catch {
    return null;
  }
}
async function toCache(key, rgba, w, h) {
  try {
    if (typeof caches === "undefined" || typeof OffscreenCanvas === "undefined") return;
    const oc = new OffscreenCanvas(w, h);
    oc.getContext("2d").putImageData(new ImageData(rgba, w, h), 0, 0);
    const blob = await oc.convertToBlob({ type: "image/webp", quality: 0.92 }); // (near-lossless, and quick to encode)
    const c = await caches.open(CACHE);
    await c.put(`${AREA}/land`, new Response(blob));
    await c.put(`${AREA}/meta`, new Response(JSON.stringify({ key, w, h })));
  } catch {}
}
/** Posts the picture: as an ImageBitmap (its pixels stay here: true), else the pixels themselves (gone: false). */
async function send(id, out, extra) {
  let bmp = null;
  try { bmp = await createImageBitmap(new ImageData(out.rgba, out.w, out.h)); } catch {}
  if (bmp) return self.postMessage({ id, ok: true, bmp, w: out.w, h: out.h, ...extra }, [bmp]), true;
  self.postMessage({ id, ok: true, rgba: out.rgba, w: out.w, h: out.h, ...extra }, [out.rgba.buffer]);
  return false;
}

self.onmessage = async ({ data: m }) => {
  const t0 = performance.now();
  try {
    if (m.kind === "land") {
      const key = mapKey(m.size);
      const hit = await fromCache(key);
      if (hit) return void self.postMessage({ id: m.id, ok: true, bmp: hit, w: hit.width, h: hit.height, key, from: "cache", ms: Math.round(performance.now() - t0) }, [hit]);
      const out = run(bakeJob(0, 0, LAND_SIZE[0], LAND_SIZE[1], m.size, m.size));
      if (await send(m.id, out, { key, from: "bake", ms: Math.round(performance.now() - t0) })) await toCache(key, out.rgba, out.w, out.h);
    } else if (m.kind === "view") {
      const out = run(bakeJob(m.x0, m.z0, m.span, m.span, m.size, m.size));
      await send(m.id, out, { from: "view", ms: Math.round(performance.now() - t0) });
    } else self.postMessage({ id: m.id, ok: false, error: `no such bake: ${m.kind}` });
  } catch (e) {
    self.postMessage({ id: m.id, ok: false, error: String(e?.message ?? e) });
  }
};
