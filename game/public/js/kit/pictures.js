// The editor's pictures (editor.js): the world's uploaded pictures to choose from, a maker's own to upload, and their
// own to delete. An upload is a PNG, JPEG or WebP (never SVG) that this page draws into a canvas of at most 1024 px a
// side (smaller again if it's still too big) and sends as a PNG; the server reads it through and writes it again from
// its pixels alone (meta/kitimages.mjs), so nothing of the file but the picture is kept. Pictures need a Send ID.
//
//   pickPicture({ kit, spec, done })   a sheet: done(id) when one is chosen
import { el } from "./ui.js";
import { imageUrl } from "./format.js";
import { NET } from "../net.js";
import { toast } from "../ui.js";

const q = () => (NET.testnet ? "&net=testnet" : "");
const TYPES = ["image/png", "image/jpeg", "image/webp"];
const SIDES = [1024, 768, 512];
const MAX_KB = 1500; // (as kept: the server's PICS.bytes)

/** A file as a PNG of at most `side` px a side: base64. */
async function asPng(file, side) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
  const cv = document.createElement("canvas");
  cv.width = Math.max(1, Math.round(bmp.width * k));
  cv.height = Math.max(1, Math.round(bmp.height * k));
  cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
  bmp.close?.();
  const blob = await new Promise((r) => cv.toBlob(r, "image/png"));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { b64: btoa(s), kb: bytes.length / 1024 };
}

/** Uploads a file to `slug`: { ok, id?, error? }. */
export async function uploadPicture(slug, file) {
  if (!TYPES.includes(file.type)) return { ok: false, error: "Pictures are PNG, JPEG or WebP (not SVG or anything else)." };
  if (file.size > 20 * 1024 * 1024) return { ok: false, error: "That file is too big: 20 MB at most." };
  let png = null;
  try {
    for (const side of SIDES) {
      png = await asPng(file, side);
      if (png.kb < MAX_KB * 0.9) break; // (PNG's own squeeze is a little better than ours: room to spare)
    }
  } catch {
    return { ok: false, error: "That picture couldn't be read." };
  }
  const r = await fetch(`/api/rh/meta/kit?op=upload${q()}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug, png: png.b64 }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  return r?.ok ? { ok: true, id: j.id } : { ok: false, error: j.error ?? "Couldn't reach the server: try again." };
}

export function pickPicture({ kit, spec, done }) {
  const ui = kit.ui;
  if (spec.sandbox || !spec.slug) {
    return ui.sheet({ kicker: "Pictures", title: "Pictures need a Send ID", text: "Your own pictures and logos are kept on the server with your world, so they need a Send ID (free, one tap at the ID Office). Keep this sandbox as a world of your own first." });
  }
  const s = ui.sheet({ kicker: kit.doc.name, title: "Pictures", text: "Pick one of this world's pictures, or upload your own logo or picture (PNG, JPEG or WebP).", buttons: [{ label: "Close" }] });
  const grid = el("div.kit-ed-pics");
  const note = el("small.kit-pic-note");
  const file = el("input");
  file.type = "file";
  file.accept = TYPES.join(",");
  file.className = "kit-pic-file";
  file.setAttribute("aria-label", "Upload a picture");
  const up = el("button.kit-btn.is-primary", "⬆️ Upload a picture");
  up.type = "button";
  up.onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files?.[0];
    if (!f) return;
    up.disabled = true;
    up.textContent = "Uploading…";
    const r = await uploadPicture(spec.slug, f);
    up.disabled = false;
    up.textContent = "⬆️ Upload a picture";
    if (!r.ok) return void toast(r.error, { kind: "bad", ms: 5000 });
    s.close();
    done(r.id);
  };
  s.body.append(grid, note, up, file);
  (async () => {
    const r = await fetch(`/api/rh/meta/kit?op=images&slug=${encodeURIComponent(spec.slug)}${q()}`, { credentials: "same-origin" }).catch(() => null);
    const j = r?.ok ? await r.json().catch(() => ({})) : {};
    for (const p of j.images ?? []) {
      const img = el("img");
      img.src = imageUrl(p.id);
      img.alt = "";
      img.loading = "lazy";
      const pickB = el("button.kit-pic-pick", null, [img]);
      pickB.type = "button";
      pickB.setAttribute("aria-label", `Use this picture (${p.w} × ${p.h})`);
      pickB.onclick = () => (s.close(), done(p.id));
      const del = el("button.kit-pic-del", "✕");
      del.type = "button";
      del.setAttribute("aria-label", "Delete this picture");
      del.onclick = async () => {
        const x = await fetch(`/api/rh/meta/kit?op=imgdel${q()}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "imgdel", id: p.id }) }).catch(() => null);
        if (x?.ok) wrap.remove();
        else toast("Couldn't delete it: try again.", { kind: "bad", ms: 3000 });
      };
      const wrap = el("div.kit-pic", null, [pickB, del]);
      grid.append(wrap);
    }
    if (!j.images?.length) grid.append(el("p.kit-ed-hint", "No pictures in this world yet."));
    if (j.usage) note.textContent = `${j.usage.n} of ${j.usage.max} pictures used on your Send ID.`;
  })();
  return s;
}
