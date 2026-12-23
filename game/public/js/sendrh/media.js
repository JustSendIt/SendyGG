// Pictures in Send Town (G1) and "tell me when this person posts" (G2): the page's half.
//
// Pictures: the player picks a PNG, JPEG, WebP or GIF (sniffed by its first bytes, never by its name;
// SVG and everything else is refused here and on the server). The browser decodes it (a GIF's first
// frame, a phone photo turned upright), crops a profile picture to its centre square, scales it down,
// and sends it as a PNG: the game server reads PNG only, draws it again from the pixels (no EXIF, GPS or
// anything else survives), keeps it encrypted, and shows it to nobody but the player until the owner
// approves it (game/sendrh/media.mjs). The upload's hash is what goes on-chain: a post's `media`, the
// profile's `avatarImg`.
//
// Alerts: a switch on each follow, kept by the game server (private, off-chain), ringing the bell when
// that person posts (game/sendrh/alerts.mjs).
import { NET } from "../net.js";
import { RH, rhApi, rhSignedIn } from "./rh.js";

export const PICTURE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";
const MAX_FILE = 25 * 1024 * 1024; // what the page opens at all (the server's cap is on the PNG it gets)
const SEND_EDGE = { post: 1600, avatar: 800 }; // the server keeps at most 1280 and 400 (it scales the rest)
const ZERO32 = "0x" + "0".repeat(64);
const userError = (m) => Object.assign(new Error(m), { userFacing: true });
const withNet = (p) => p + (NET.testnet ? (p.includes("?") ? "&" : "?") + "net=testnet" : "");

/** What a file's first bytes say it is: "png" | "jpeg" | "gif" | "webp", or null (SVG, HEIC, anything else). */
export async function sniffPicture(file) {
  const b = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const at = (i, ...xs) => xs.every((x, k) => b[i + k] === x);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (at(0, 0xff, 0xd8, 0xff)) return "jpeg";
  if (at(0, 0x47, 0x49, 0x46, 0x38) && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return "gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "webp";
  return null;
}

/**
 * A picked file, decoded here and drawn as the PNG the server takes: { blob, width, height, url, kind }.
 * `url` is a local preview (a blob: address; revoke it with dropPrepared). A profile picture is its
 * centre square.
 */
export async function preparePicture(file, use = "post") {
  if (!file) throw userError("Pick a picture first.");
  if (file.size > MAX_FILE) throw userError("That file is over 25 MB: pick a smaller picture.");
  const kind = await sniffPicture(file);
  if (!kind) throw userError("Pictures only: a PNG, JPEG, WebP or GIF (a GIF shows its first frame).");
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw userError("That picture couldn't be opened: it may be damaged. Try another one.");
  }
  try {
    const { width: w0, height: h0 } = bmp;
    let [sx, sy, sw, sh] = [0, 0, w0, h0];
    let dw;
    let dh;
    if (use === "avatar") {
      const s = Math.min(w0, h0);
      [sx, sy, sw, sh] = [Math.floor((w0 - s) / 2), Math.floor((h0 - s) / 2), s, s];
      dw = dh = Math.min(s, SEND_EDGE.avatar);
    } else {
      const k = Math.min(1, SEND_EDGE.post / Math.max(w0, h0));
      dw = Math.max(1, Math.round(w0 * k));
      dh = Math.max(1, Math.round(h0 * k));
    }
    const canvas = document.createElement("canvas");
    canvas.width = dw;
    canvas.height = dh;
    const g = canvas.getContext("2d");
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    g.drawImage(bmp, sx, sy, sw, sh, 0, 0, dw, dh);
    const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
    if (!blob) throw userError("Your browser couldn't redraw that picture: try another one.");
    return { blob, width: dw, height: dh, url: URL.createObjectURL(blob), kind, use };
  } finally {
    bmp.close?.();
  }
}
export const dropPrepared = (p) => p?.url && URL.revokeObjectURL(p.url);

/** Sends a prepared picture; answers { hash, status ("pending" | "approved"), width, height, type }. */
export async function uploadPicture(prepared) {
  const res = await fetch(withNet(`/api/rh/media?use=${prepared.use === "avatar" ? "avatar" : "post"}`), {
    method: "POST",
    headers: { "content-type": "image/png" },
    body: prepared.blob,
    credentials: "same-origin",
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw userError(j.error ?? `The picture couldn't be sent (HTTP ${res.status}).`);
  INFO.set(j.hash, { hash: j.hash, status: j.status, use: j.use, author: RH.account, width: j.width, height: j.height, mine: true, url: withNet(`/api/rh/media/${j.hash}`) });
  return j;
}

// --- what each picture is to this player -------------------------------------------------------------
const INFO = new Map(); // hash -> view | null
/**
 * Map(hash → { status, use, author, width, height, url?, mine?, reason? } | null) for on-chain picture hashes:
 * `url` only when this player may load it (approved, or their own). Asked of the server once per page,
 * unless `fresh`.
 */
export async function pictureInfo(hashes, { fresh = false } = {}) {
  const want = [...new Set(hashes.map((x) => String(x ?? "").toLowerCase()).filter((x) => /^0x[0-9a-f]{64}$/.test(x) && x !== ZERO32))].filter((x) => fresh || !INFO.has(x));
  for (let i = 0; i < want.length; i += 50) {
    const part = want.slice(i, i + 50);
    try {
      const res = await fetch(withNet(`/api/rh/media?hashes=${part.join(",")}`), { credentials: "same-origin" });
      const { items } = res.ok ? await res.json() : { items: {} };
      for (const h of part) INFO.set(h, items?.[h] ?? null);
    } catch {}
  }
  return new Map(hashes.map((x) => [String(x ?? "").toLowerCase(), INFO.get(String(x ?? "").toLowerCase()) ?? null]));
}
export const pictureOf = (hash) => INFO.get(String(hash ?? "").toLowerCase()) ?? null;
export const forgetPicture = (hash) => INFO.delete(String(hash ?? "").toLowerCase());
/** Deletes the player's own picture, or (a moderator, the owner) takes one down. */
export async function deletePicture(hash) {
  const r = await rhApi(`media/${hash}`, undefined, "DELETE");
  forgetPicture(hash);
  return r;
}

// --- the owner's picture desk ------------------------------------------------------------------------
/** { reviewer, items: [{ hash, author, use, width, height, bytes, createdAt, confirmed, ref, url }], waiting, today, limits }. */
export const reviewQueue = () => (rhSignedIn() ? rhApi("media/review") : Promise.resolve({ reviewer: false, items: [] }));
export async function reviewDecide(hash, decision, reason) {
  const r = await rhApi("media/review", { hash, decision, ...(reason ? { reason } : {}) });
  forgetPicture(hash);
  return r;
}

// --- post alerts -------------------------------------------------------------------------------------
let alerts = null; // Set of Send IDs whose posts ring this player's bell
let alertsFor = 0;
/** The Send IDs whose posts ring this player's bell (empty when signed out). */
export async function myAlerts({ fresh = false } = {}) {
  if (!rhSignedIn()) return new Set();
  if (!alerts || fresh || alertsFor !== RH.account) {
    const r = await rhApi("alerts").catch(() => null);
    alerts = new Set((r?.alerts ?? []).map((a) => Number(a.account)));
    alertsFor = RH.account;
  }
  return alerts;
}
/** Turns one person's post alerts on or off; answers whether they are on. */
export async function setAlert(account, on) {
  const r = await rhApi("alerts", { account: Number(account), on: Boolean(on) });
  if (alerts && alertsFor === RH.account) on ? alerts.add(Number(account)) : alerts.delete(Number(account));
  return r.on;
}
/** A follow was undone: its switch goes too (the server drops it when it reads the unfollow). */
export const forgetAlert = (account) => alerts?.delete(Number(account));
