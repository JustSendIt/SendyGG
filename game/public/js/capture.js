// Screenshots and short clips from wherever the player is (owner, 2026-11-25: "Allow users to take a short video or
// screenshot from where ever they are on the map and post it to a users SendRH.com Connected profile or download it to
// post elsewhere"), as files the networks take (owner, 2026-12-04: "make sure video clips are converted to mp4 files that
// are easily to upload on social media, have a button to post your picture or video clip to X, Facebook, Instagram,
// TikTok, and YouTube that takes them to their profile on that social media to post the content").
//
// The 3D world records its own canvas (captureStream): nothing to allow, phones too, and only the world, never the HUD.
// The 2D map is HTML and SVG rather than one canvas, so it uses the browser's own tab capture (getDisplayMedia): the
// browser asks which tab first, and phones don't offer it, so there the player is pointed at their device's own
// screenshot. A browser that can't record a canvas still takes pictures.
//
// Clips are MP4, made here on the device: WebCodecs encodes H.264 (4:2:0, 30 fps, cropped to 16:9 or 9:16 as taken) and
// the vendored mp4-muxer (/vendor/mp4-muxer) writes the file with its index at the front ("faststart"), the shape X,
// Facebook, Instagram, TikTok and YouTube all take. A browser without an H.264 encoder falls back to its own recorder:
// MP4 where it can, WebM otherwise (and the sheet says which networks take that). Pictures stay PNG (a JPEG copy when a
// network's limit needs one).
//
// Then a preview: Save; Post to X, Facebook, Instagram, TikTok or YouTube (a phone's own share menu with the file, the one
// way a page can hand a clip to those apps; on a computer the file is saved and that network's own post or upload page
// opens in a new tab, so the player posts it from their own account: no sign-in to any of them here, nothing sent to them
// from here); or Post to my SendRH.com profile (gate/sendrh-connect.mjs POST /api/sendrh/post → sendrh.com POST
// /oauth/wall), for a player whose Send ID is connected there and who ticked "Post pictures and clips you choose to your
// Send Wall". The sheet says exactly what goes where before anything does.
import { NET } from "./net.js";
import { btn, h, modal, setDisabled, toast } from "./ui.js";
import { SENDRH, isGuest, loadSendrhMe, signUp } from "./engine/guest.js";
import { here } from "./nav.js";
import { did } from "./engine/did.js";
import { sleep as later } from "./helpers.js";

/** The longest clip, in seconds (it stops itself there): inside every network's limit (X's is 2:20). */
export const CLIP_MAX_S = 30;
/** What sendrh.com takes (lib/oidc.js WALL_MEDIA; gate/sendrh-connect.mjs POST_MEDIA). */
export const POST_MAX = { image: 8 * 1048576, video: 16 * 1048576 };
export const CAPTION_MAX = 280;
/** The biggest picture every network takes as it is (X's 5 MB); a bigger PNG goes to them as a JPEG. */
export const SOCIAL_IMAGE_MAX = 5 * 1048576;
/** Instagram and TikTok take clips of 3 seconds or more. */
export const MIN_SOCIAL_S = 3;
/** Where a post's link points. */
const SITE = "https://sendy.gg";

// --- MP4 -------------------------------------------------------------------------------------------------
export const FPS = 30;
/** Clip sizes: 1080p from a big enough picture, else 720p (the networks treat anything smaller as low quality). */
export const SIZES = { hd: [1920, 1080], sd: [1280, 720] };
/** About 8 Mbps at 1080p and 5 at 720p: 30 s is about 30 MB or 19 MB. */
export const BPS = { hd: 8_000_000, sd: 5_000_000 };
/** A key frame every 2 seconds. */
const KEY_EVERY = 2 * FPS;
/** H.264 at level 4.0 (enough for 1080p30), best profile first: High, Main, Constrained Baseline. */
export const AVC = ["avc1.640028", "avc1.4d0028", "avc1.42e028"];
/** The browser's own recorder, when it has no H.264 encoder for WebCodecs: MP4 first. */
const RECORDER_TYPES = ["video/mp4;codecs=avc1.42E01E", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
/** The recorder's bitrate: 30 s stays near 9 MB, under sendrh.com's 16 MB for a clip. */
const CLIP_BPS = 2_500_000;

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** The first type this browser's own recorder makes, or null. */
export function clipType() {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return null;
  return RECORDER_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? null;
}
/** Can WebCodecs encode here (the MP4 path; whether it has H.264 is asked when a clip starts)? */
const hasCodecs = () => typeof VideoEncoder === "function" && typeof VideoFrame === "function";
/** Can a canvas be recorded here (the 3D world's clips)? */
export const canRecordCanvas = () => typeof HTMLCanvasElement !== "undefined" && typeof HTMLCanvasElement.prototype.captureStream === "function" && (hasCodecs() || Boolean(clipType()));
/** Can the page capture its own tab (the 2D map)? Desktop browsers; not phones. */
export const canCaptureTab = () => Boolean(navigator.mediaDevices?.getDisplayMedia);

const stamp = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
const extOf = (type) => (type.startsWith("video/mp4") ? "mp4" : type.startsWith("video/") ? "webm" : type === "image/jpeg" ? "jpg" : "png");
const mb = (n) => `${(n / 1048576).toFixed(n < 10 * 1048576 ? 1 : 0)} MB`;
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const blobOf = (canvas, type, q) => new Promise((ok) => canvas.toBlob((b) => ok(b), type, q));

/** The middle of a sw×sh picture at 9:16 (`tall`) or 16:9: [x, y, w, h]. */
export function cropOf(sw, sh, tall) {
  const ar = tall ? 9 / 16 : 16 / 9;
  const w = Math.min(sw, sh * ar);
  const hh = w / ar;
  return [(sw - w) / 2, (sh - hh) / 2, w, hh];
}
/** A clip's size and bitrate from a sw×sh source: tall if it is (or `shape` says so), 1080p if the crop is big enough. */
export function shapeFor(sw, sh, shape, tier) {
  const tall = shape ? shape === "tall" : sh > sw;
  const [, , w, hh] = cropOf(sw, sh, tall);
  tier ??= Math.max(w, hh) >= 1440 ? "hd" : "sd";
  const [a, b] = SIZES[tier];
  return { tall, width: tall ? b : a, height: tall ? a : b, bps: BPS[tier] };
}

/** The first H.264 set-up this browser's WebCodecs encodes at width×height, or null. */
async function avcConfig(width, height, bitrate) {
  if (!hasCodecs()) return null;
  for (const codec of AVC) {
    const config = { codec, width, height, bitrate, framerate: FPS, avc: { format: "avc" } };
    try {
      if ((await VideoEncoder.isConfigSupported(config)).supported) return config;
    } catch {
      /* the next profile */
    }
  }
  return null;
}
let muxerLib = null;
const loadMuxer = () => (muxerLib ??= import("/vendor/mp4-muxer/mp4-muxer.mjs"));

/**
 * An MP4 being written: pictures in (any canvas, video or VideoFrame, cropped from its middle and scaled to the clip's
 * size), one frame per 1/30 s at most, then one file. It keeps the encoded frames too, so other copies (the tall one,
 * the smaller one for SendRH.com) are made from them without recording again. Null when there's no H.264 encoder.
 */
async function mp4Writer({ width, height, bps, tall }) {
  const config = await avcConfig(width, height, bps);
  if (!config) return null;
  const { Muxer, ArrayBufferTarget } = await loadMuxer();
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: "avc", width, height, frameRate: FPS }, fastStart: "in-memory", firstTimestampBehavior: "offset" });
  const chunks = [];
  let decoderConfig = null;
  let failed = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig) decoderConfig ??= meta.decoderConfig;
      muxer.addVideoChunk(chunk, meta);
      chunks.push(chunk);
    },
    error: (e) => (failed = e),
  });
  encoder.configure(config);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d", { alpha: false });
  let n = 0;
  let first = -1; // the muxer starts the file at the first frame (firstTimestampBehavior "offset")
  let last = -1;
  return {
    /** Too many frames waiting for the encoder (a recording skips this one; a copy waits): room for its first ⅓ s, while it starts up. */
    busy: () => encoder.encodeQueueSize > 10,
    /** Adds `src` (sw×sh) at `t` seconds into the clip; one in the same 1/30 s as the last is skipped. */
    add(src, sw, sh, t) {
      const slot = Math.round(t * FPS);
      if (failed || encoder.state !== "configured" || slot <= last || !sw || !sh) return;
      const [x, y, w, hh] = cropOf(sw, sh, tall);
      g.drawImage(src, x, y, w, hh, 0, 0, width, height);
      const f = new VideoFrame(canvas, { timestamp: Math.round((slot * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      encoder.encode(f, { keyFrame: n % KEY_EVERY === 0 });
      f.close();
      if (first < 0) first = slot;
      n++;
      last = slot;
    },
    async finish() {
      if (!failed && encoder.state === "configured") await encoder.flush().catch((e) => (failed = e));
      if (encoder.state !== "closed") encoder.close();
      if (failed || !n) throw failed ?? new Error("no frames");
      muxer.finalize();
      const blob = new Blob([muxer.target.buffer], { type: "video/mp4" });
      return { kind: "clip", mp4: true, blob, chunks, decoderConfig, width, height, tall, seconds: Math.min(CLIP_MAX_S, (last - first + 1) / FPS) };
    },
    abort() {
      if (encoder.state !== "closed") encoder.close();
    },
  };
}

/**
 * Another copy of an MP4 clip, made from its own frames (decoded here, not recorded again): `shape` "tall" crops 9:16 from
 * the middle; `maxBytes` makes a 720p copy at a bitrate that fits. Null where the browser can't.
 */
async function remake(clip, { shape, maxBytes } = {}) {
  if (!clip.chunks?.length || !clip.decoderConfig || typeof VideoDecoder !== "function") return null;
  const s = shapeFor(clip.width, clip.height, shape ?? (clip.tall ? "tall" : "wide"), maxBytes ? "sd" : undefined);
  if (maxBytes) s.bps = Math.min(s.bps, Math.floor((maxBytes * 8 * 0.85) / Math.max(1, clip.seconds)));
  const w = await mp4Writer(s);
  if (!w) return null;
  let failed = null;
  const decoder = new VideoDecoder({
    output: (f) => {
      try {
        w.add(f, f.displayWidth, f.displayHeight, f.timestamp / 1e6);
      } finally {
        f.close();
      }
    },
    error: (e) => (failed = e),
  });
  try {
    decoder.configure(clip.decoderConfig);
    for (const c of clip.chunks) {
      if (failed) break;
      decoder.decode(c);
      while (!failed && (decoder.decodeQueueSize > 4 || w.busy())) await later(4);
    }
    if (!failed) await decoder.flush();
  } catch (e) {
    failed = e;
  }
  if (decoder.state !== "closed") decoder.close();
  if (failed) {
    w.abort();
    return null;
  }
  return w.finish();
}

/** Calls `each(src, w, h)` for each frame of `stream` until the returned stop(): the frames themselves where the browser hands them over, else through a playing <video>. */
function eachFrame(stream, each) {
  const track = stream.getVideoTracks()[0];
  let on = true;
  if (typeof MediaStreamTrackProcessor === "function") {
    const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
    (async () => {
      while (on) {
        const { value: f, done } = await reader.read().catch(() => ({ done: true }));
        if (done) break;
        try {
          each(f, f.displayWidth, f.displayHeight);
        } finally {
          f.close();
        }
      }
    })();
    return () => ((on = false), reader.cancel().catch(() => {}));
  }
  const v = h("video", { muted: true, playsInline: true });
  v.srcObject = stream;
  v.play().catch(() => {});
  const next = (fn) => (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(fn) : requestAnimationFrame(fn));
  const tick = () => {
    if (!on) return;
    if (v.videoWidth) each(v, v.videoWidth, v.videoHeight);
    next(tick);
  };
  next(tick);
  return () => ((on = false), (v.srcObject = null));
}

// --- pictures --------------------------------------------------------------------------------------------
/** `png` as a JPEG when it's over `max` bytes (else itself). */
async function jpegOver(png, max, bmp) {
  if (png.size <= max) return png;
  const c = document.createElement("canvas");
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext("2d").drawImage(bmp, 0, 0);
  return (await blobOf(c, "image/jpeg", 0.9)) ?? png;
}
/** A picture as the sheet holds it: the PNG to save, and copies that fit SendRH.com (`post`) and the networks (`social`). */
async function pictureOf(png, tall = false) {
  const bmp = await createImageBitmap(png);
  const pic = { kind: "photo", blob: png, width: bmp.width, height: bmp.height, tall, post: await jpegOver(png, POST_MAX.image, bmp) };
  pic.social = await jpegOver(png, SOCIAL_IMAGE_MAX, bmp);
  bmp.close?.();
  return pic;
}
/** The middle 9:16 of a picture, for Instagram and TikTok. */
async function tallPicture(pic) {
  const bmp = await createImageBitmap(pic.blob);
  const [x, y, w, hh] = cropOf(bmp.width, bmp.height, true);
  const c = document.createElement("canvas");
  c.width = Math.round(w);
  c.height = Math.round(hh);
  c.getContext("2d").drawImage(bmp, x, y, w, hh, 0, 0, c.width, c.height);
  bmp.close?.();
  const png = await blobOf(c, "image/png");
  return png ? pictureOf(png, true) : null;
}

/**
 * A picture of `canvas` (the 3D world's, drawn by `render` first: its drawing buffer is not kept between frames, so the
 * copy has to be taken right after a frame).
 */
export async function photoOf(canvas, render) {
  render?.();
  const png = await blobOf(canvas, "image/png");
  if (!png) return toast("That picture couldn't be taken: try again.", { kind: "bad" });
  flash();
  did("photo");
  preview(await pictureOf(png));
}
function flash() {
  if (reduced()) return;
  const f = h("div.cap-flash", { "aria-hidden": "true" });
  document.body.append(f);
  setTimeout(() => f.remove(), 400);
}

// --- clips -----------------------------------------------------------------------------------------------
let rec = null; // the clip being recorded: { stop(), from }
/** Is a clip recording now? */
export const recording = () => Boolean(rec);

/** Records `stream` (sw×sh) until Stop, CLIP_MAX_S, or the stream ending (the browser's own Stop sharing); then the preview. */
async function recordStream(stream, from, sw, sh) {
  const endTracks = () => stream.getTracks().forEach((t) => t.stop());
  rec = { from, stop() {} }; // taken while the encoder starts, so a second R doesn't start another
  const fail = (msg = "Recording couldn't start: take a picture instead.") => {
    rec = null;
    endTracks();
    toast(msg, { kind: "bad" });
  };
  const writer = await mp4Writer(shapeFor(sw, sh)).catch(() => null);
  const t0 = performance.now();
  let end; // stops the recording; resolves to the clip, or null
  if (writer) {
    const stopFrames = eachFrame(stream, (src, w, hh) => writer.busy() || writer.add(src, w, hh, (performance.now() - t0) / 1000));
    end = async () => {
      stopFrames();
      endTracks();
      return writer.finish().catch(() => null);
    };
  } else {
    const type = clipType();
    if (!type) return fail("This browser can't record clips: take a picture instead.");
    let recorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: CLIP_BPS });
    } catch {
      return fail();
    }
    const chunks = [];
    recorder.ondataavailable = (e) => e.data?.size && chunks.push(e.data);
    const stopped = new Promise((ok) => (recorder.onstop = ok));
    try {
      recorder.start(1000);
    } catch {
      return fail();
    }
    end = async () => {
      if (recorder.state !== "inactive") recorder.stop();
      await stopped;
      endTracks();
      const blob = new Blob(chunks, { type: type.split(";")[0] });
      return blob.size ? { kind: "clip", mp4: blob.type === "video/mp4", blob, width: sw, height: sh, tall: sh > sw, seconds: Math.min(CLIP_MAX_S, (performance.now() - t0) / 1000) } : null;
    };
  }
  const time = h("span.cap-rec-time", "0:00");
  const pill = h(
    "div.cap-rec",
    { role: "status", "aria-live": "off" },
    h("span.cap-rec-dot", { "aria-hidden": "true" }),
    h("span.cap-rec-label", "Recording"),
    time,
    h("span.cap-rec-max", ` / ${clock(CLIP_MAX_S)}`),
    btn("⏹ Stop", "Stops recording and shows the clip, to save or post (or press R)", () => stopRecording(), { kind: "danger" }),
  );
  document.body.append(pill);
  let ended = false;
  const tick = setInterval(() => {
    const s = (performance.now() - t0) / 1000;
    time.textContent = clock(s);
    if (s >= CLIP_MAX_S) stopRecording();
  }, 250);
  rec = {
    from,
    async stop() {
      if (ended) return;
      ended = true;
      clearInterval(tick);
      pill.remove();
      const clip = await end();
      rec = null;
      if (!clip) return toast("Nothing was recorded: try again.", { kind: "bad" });
      preview(clip);
    },
  };
  for (const t of stream.getVideoTracks()) t.addEventListener("ended", () => stopRecording());
  toast(`🎥 Recording: up to ${CLIP_MAX_S} seconds. Press Stop${from === "world" ? " (or R)" : ""} when you're done.`);
}
/** Stops the clip being recorded (its preview follows). */
export function stopRecording() {
  rec?.stop();
}
/** The 3D world's clip: its canvas, recorded as it draws. A second call stops it. */
export function recordCanvas(canvas) {
  if (rec) return stopRecording();
  if (!canRecordCanvas()) return toast("This browser can't record clips of the world: take a picture instead (📸, or P then Take picture).", { kind: "bad" });
  let stream;
  try {
    stream = canvas.captureStream(FPS);
  } catch {
    return toast("Recording couldn't start: take a picture instead.", { kind: "bad" });
  }
  recordStream(stream, "world", canvas.width, canvas.height);
}

// --- the 2D map: the browser's own tab capture -------------------------------------------------------------
/** A picture or a clip of this tab (the 2D map): the browser asks which tab to share first. */
export async function captureTab(kind) {
  if (rec) return stopRecording();
  if (!canCaptureTab()) return toast("This browser can't capture the map itself: use your device's own screenshot or screen recording. The 3D world can take its own pictures and clips.", { kind: "bad", ms: 7000 });
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: "browser", frameRate: FPS }, audio: false, preferCurrentTab: true, selfBrowserSurface: "include", surfaceSwitching: "exclude" });
  } catch {
    return toast("Nothing was captured: sharing was canceled.");
  }
  const set = stream.getVideoTracks()[0]?.getSettings?.() ?? {};
  if (kind === "clip") return recordStream(stream, "map", set.width || innerWidth * devicePixelRatio, set.height || innerHeight * devicePixelRatio);
  const video = h("video", { muted: true, playsInline: true });
  video.srcObject = stream;
  try {
    await video.play();
    await later(450); // the browser's share prompt has gone from the page by now
    const c = document.createElement("canvas");
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    c.getContext("2d").drawImage(video, 0, 0);
    stream.getTracks().forEach((t) => t.stop());
    await photoOf(c);
  } catch {
    stream.getTracks().forEach((t) => t.stop());
    toast("That picture couldn't be taken: try again.", { kind: "bad" });
  }
}
/** The map's 📸 button: picture or clip, and what the browser is about to ask. */
export function mapCaptureChooser() {
  if (rec) return stopRecording();
  if (!canCaptureTab()) return captureTab("photo");
  const canClip = hasCodecs() || Boolean(clipType());
  const m = modal(
    "📸 Capture the map",
    h(
      "div.cap-body",
      h("p.cap-note", "Your browser will ask what to share: pick this tab. Nothing is shared with anyone until you choose Save or Post on the next screen."),
      canClip ? null : h("p.cap-note", "This browser can't record clips, so a picture is all it can take."),
    ),
    {
      actions: [
        btn("📸 Picture", "Takes one picture of this tab", () => (m.close(), captureTab("photo")), { kind: "primary" }),
        canClip ? btn(`🎥 Clip (up to ${CLIP_MAX_S} s)`, "Records this tab until you press Stop", () => (m.close(), captureTab("clip"))) : null,
      ].filter(Boolean),
    },
  );
}

// --- the networks ------------------------------------------------------------------------------------------
/**
 * Where Post to … goes. On a phone, its share menu with the file (the player picks the app). On a computer, the file is
 * saved and `web` opens in a new tab: X's compose box (with the caption and the link), the others' own post or upload
 * pages; `there` is what to do on it. `mp4Only`: it takes no WebM. `clipsOnly`: it takes no pictures. `minS`: it refuses
 * shorter clips.
 */
export const NETWORKS = [
  { id: "x", name: "X", web: (text) => `https://x.com/intent/post?text=${encodeURIComponent(text)}`, there: "add the file with the picture button, then Post", mp4Only: true },
  { id: "facebook", name: "Facebook", web: () => "https://www.facebook.com/", there: "choose Photo/video, then pick the file" },
  { id: "instagram", name: "Instagram", web: () => "https://www.instagram.com/", there: "choose ➕ Create, then pick the file", mp4Only: true, minS: MIN_SOCIAL_S },
  { id: "tiktok", name: "TikTok", web: () => "https://www.tiktok.com/upload", there: "pick the file to upload", minS: MIN_SOCIAL_S },
  { id: "youtube", name: "YouTube", web: () => "https://www.youtube.com/upload", there: "pick the file to upload (a tall clip becomes a Short)", clipsOnly: true },
];
/** A phone that can hand this file to its apps (its share menu). A computer's share menu rarely lists these apps, so there it saves and opens the site instead. */
const phoneShare = (file) => matchMedia("(pointer: coarse)").matches && Boolean(navigator.canShare?.({ files: [file] }));
/** Why `net` can't take `v`, or "". */
function refusal(net, v) {
  if (v.kind !== "clip" && net.clipsOnly) return `${net.name} takes videos, not pictures: record a clip (🎥) to post there`;
  if (v.kind === "clip" && net.mp4Only && !v.mp4) return `${net.name} takes MP4 clips, and this browser recorded a WebM: record in Chrome, Edge or Safari for an MP4`;
  if (v.kind === "clip" && net.minS && v.seconds < net.minS) return `${net.name} takes clips of ${net.minS} seconds or more: record a longer one`;
  return "";
}

// --- the preview: Save, Post to a network, or Post to my SendRH.com profile -----------------------------------
/** Where a Connect from the sheet comes back to (gate/sendrh-connect.mjs: "world" is the 3D world, else a place id). */
const backHere = () => here()?.match(/^loc\/([a-z][a-zA-Z0-9]{0,23})/)?.[1] ?? "world";
const goConnect = () => location.assign(`/api/sendrh/connect?back=${encodeURIComponent(backHere())}`);

function preview(first) {
  const isClip = first.kind === "clip";
  const what = isClip ? "clip" : "picture";
  const name = `sendy-universe-${stamp()}`;
  const versions = { [first.tall ? "tall" : "wide"]: first };
  const wallCopies = new Map(); // a clip over SendRH.com's limit: its smaller copy, made once
  const saved = new Set();
  let v = first;
  let url = "";
  let file = null; // what goes to the networks

  const frame = h("div.cap-frame");
  const meta = h("p.cap-meta");
  const caption = h("textarea.cap-caption", { rows: 2, maxLength: CAPTION_MAX, placeholder: "Add a caption (optional)", "aria-label": `Caption, up to ${CAPTION_MAX} characters` });
  const count = h("span.cap-count", { "aria-hidden": "true" }, `0/${CAPTION_MAX}`);
  const copy = btn("📋 Copy", "Copies your caption, to paste with your post", () => copyCaption(), { cls: "cap-copy" });
  const syncCaption = () => {
    count.textContent = `${caption.value.length}/${CAPTION_MAX}`;
    copy.hidden = !caption.value.trim() || !navigator.clipboard?.writeText;
  };
  caption.addEventListener("input", syncCaption);
  const words = h("p.cap-note.cap-words");
  const netNote = h("p.cap-note.cap-net-note");
  const status = h("p.cap-status", { role: "status", "aria-live": "polite" });
  const say = (text, kind = "") => {
    status.className = `cap-status${kind ? " " + kind : ""}`;
    status.replaceChildren(...[].concat(text));
  };

  const save = btn("⬇️ Save", "", () => saveFile(v.blob), { kind: "primary" });
  const nets = NETWORKS.map((net) => ({ net, b: btn(`Post to ${net.name}`, "", () => postTo(net), { cls: `cap-net cap-net-${net.id}` }) }));
  const postBtn = btn("📤 Post to my SendRH.com profile", `Posts this ${what} and your caption to your Send Wall on SendRH.com`, () => send(), { cls: "cap-post" });
  const side = h("span.cap-side");
  const discard = btn("Discard", `Closes this without saving or posting the ${what}`, () => m.close());

  // the shape: a wide capture can be cropped to a tall 9:16 copy for Instagram, TikTok and YouTube Shorts
  const canTall = !first.tall && first.width > first.height && (!isClip || (first.chunks?.length > 0 && typeof VideoDecoder === "function"));
  const wide = btn(isClip ? "↔ Wide 16:9" : "↔ Wide", `The ${what} as you took it`, () => pick("wide"), { cls: "cap-shape-btn" });
  const tall = btn("↕ Tall 9:16", "A copy cropped from the middle, the shape Instagram, TikTok and YouTube Shorts show best", () => pick("tall"), { cls: "cap-shape-btn" });
  const shapes = canTall ? h("div.cap-shapes", { role: "group", "aria-label": "Shape" }, wide, tall) : null;
  async function pick(shape) {
    if (versions[shape] === v) return;
    if (!versions[shape]) {
      setDisabled(wide, true);
      setDisabled(tall, true);
      say(`Making the tall copy of your ${what}…`);
      versions[shape] = await (isClip ? remake(first, { shape }) : tallPicture(first)).catch(() => null);
      setDisabled(wide, false);
      setDisabled(tall, false);
      if (!versions[shape]) return say(`The tall copy couldn't be made here: the ${what} as you took it is ready to post.`, "bad");
      say("");
    }
    v = versions[shape];
    show();
  }

  function saveFile(blob) {
    const fname = `${name}${v.tall && !first.tall ? "-tall" : ""}.${extOf(blob.type)}`;
    const a = h("a", { href: URL.createObjectURL(blob), download: fname });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    saved.add(blob);
    return fname;
  }
  async function copyCaption() {
    try {
      await navigator.clipboard.writeText(caption.value.trim());
      say("✓ Caption copied: paste it with your post.", "ok");
    } catch {
      say("The caption couldn't be copied: select it and copy it yourself.", "bad");
    }
  }
  /** Post to X, Facebook, Instagram, TikTok or YouTube: the share menu on a phone; on a computer, save then open the site. */
  function postTo(net) {
    const text = `${caption.value.trim() || "Made in Sendy Universe 🚀"} ${SITE}`;
    if (phoneShare(file)) {
      // straight from the tap: a share that waits for anything first loses the tap, and the phone refuses it
      navigator.share({ files: [file], title: "Sendy Universe" }).then(
        () => say(`✓ Handed to your share menu: finish your post in ${net.name}.`, "ok"),
        (e) => {
          if (e?.name === "AbortError") return;
          say([`Your phone's share menu didn't open. Save the ${what} (⬇️ Save), then post it in the ${net.name} app or on `, h("a", { href: net.web(text), target: "_blank", rel: "noopener noreferrer" }, `${net.name} ↗`), "."], "bad");
        },
      );
      return;
    }
    const fname = saved.has(file) ? file.name : saveFile(file);
    window.open(net.web(text), "_blank", "noopener,noreferrer");
    const paste = caption.value.trim() && net.id !== "x" ? " Paste your caption there too (📋 Copy)." : "";
    say(`✓ Saved ${fname}. On ${net.name} (the new tab), ${net.there}.${paste}`, "ok");
  }

  async function send() {
    setDisabled(postBtn, true);
    let body = v.kind === "clip" ? v.blob : v.post;
    if (v.kind === "clip" && body.size > POST_MAX.video) {
      say(`Making a smaller copy for SendRH.com (it takes clips up to ${mb(POST_MAX.video)})…`);
      if (!wallCopies.has(v)) wallCopies.set(v, await remake(v, { maxBytes: POST_MAX.video }).catch(() => null));
      const small = wallCopies.get(v);
      body = small && small.blob.size <= POST_MAX.video ? small.blob : null;
      if (!body) return say("This clip is too big for SendRH.com, and a smaller copy couldn't be made here: save it, or record a shorter clip.", "bad");
    }
    say(`Posting your ${what}…`);
    let r, j;
    try {
      r = await fetch("/api/sendrh/post", { method: "POST", headers: { "Content-Type": body.type.split(";")[0], "X-Caption": encodeURIComponent(caption.value.trim()) }, body });
      j = await r.json().catch(() => ({}));
    } catch {
      r = null;
      j = {};
    }
    if (r?.ok && j.ok) {
      say([`✓ Posted to your Send Wall. `, h("a", { href: j.url, target: "_blank", rel: "noopener noreferrer", "data-tip": "Opens your Send Wall on SendRH.com in a new tab" }, "View it on SendRH.com ↗")], "ok");
      postBtn.textContent = "✓ Posted";
      caption.disabled = true;
      return;
    }
    say(j.error ?? "The post didn't go through: try again, or save it instead.", "bad");
    if (j.allow || j.connect) return showWay({ allow: j.allow, connect: j.connect });
    if (!j.proof) setDisabled(postBtn, false);
  }

  /** The sheet's SendRH.com line and button for where this player stands. */
  function showWay(force = {}) {
    const me = SENDRH.me;
    side.replaceChildren();
    if (!NET.sendrh) {
      postBtn.hidden = true;
      words.textContent = "";
      return;
    }
    if (isGuest()) {
      postBtn.hidden = true;
      words.textContent = "To post it to SendRH.com from here too, sign up (free) and connect your SendRH.com account; signing up reloads the page, so save this one first.";
      side.append(btn("🆔 Sign up free", "Back to the title's one-screen sign-up (this reloads the page)", signUp));
      return;
    }
    const linked = Boolean(me?.linked) && !force.connect;
    const allowed = linked && Boolean(me?.canPost) && !force.allow;
    if (!allowed) {
      postBtn.hidden = true;
      words.textContent = linked
        ? `To post to SendRH.com too, allow it there: Connect again and tick "Post pictures and clips you choose to your Send Wall". That leaves the game for a moment, so save this ${what} first if you want to keep it.`
        : `Connect your SendRH.com account to post to your Send Wall there too. That leaves the game for a moment, so save this ${what} first if you want to keep it.`;
      side.append(btn(linked ? "🔗 Allow posting on SendRH.com" : "🔗 Connect SendRH.com", "Goes to SendRH.com to allow it, then comes back here", goConnect, { kind: "rh" }));
      return;
    }
    postBtn.hidden = false;
    const size = v.kind === "clip" ? v.blob.size : v.post.size;
    const max = v.kind === "clip" ? POST_MAX.video : POST_MAX.image;
    const shrinks = v.kind === "clip" && v.chunks?.length > 0 && typeof VideoDecoder === "function";
    if (size > max && !shrinks) {
      setDisabled(postBtn, true);
      words.textContent = `This ${what} is ${mb(size)}, over SendRH.com's ${mb(max)} for a ${what}: save it${isClip ? ", or record a shorter clip" : ""}.`;
      return;
    }
    setDisabled(postBtn, false);
    words.replaceChildren(
      `Post to my SendRH.com profile puts this ${what} and your caption on `,
      h("b", `@${me.username || "your account"}`),
      `'s Send Wall on SendRH.com, public for everyone, marked "via Sendy Universe"${size > max ? ` (a smaller copy: SendRH.com takes clips up to ${mb(max)})` : ""}. It earns no Send Power, and you can delete it there any time. SendRH.com's own rules apply (pictures and clips there start once your wallets show $100 of $SEND bought).`,
    );
  }

  /** Shows the version picked (wide or tall): the media, its facts, and the file the buttons hand over. */
  function show() {
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(v.blob);
    frame.replaceChildren(
      isClip
        ? h("video.cap-media", { src: url, controls: true, muted: true, loop: true, playsInline: true, autoplay: !reduced(), "aria-label": `Your clip, ${Math.round(v.seconds ?? 0)} seconds` })
        : h("img.cap-media", { src: url, alt: "Your picture" }),
    );
    const social = isClip ? v.blob : v.social;
    file = new File([social], `${name}${v.tall && !first.tall ? "-tall" : ""}.${extOf(social.type)}`, { type: social.type });
    const fmt = extOf(v.blob.type).toUpperCase();
    meta.textContent = `${isClip ? `🎥 ${clock(v.seconds ?? 0)}` : "📸"} · ${fmt} ${v.width}×${v.height} · ${mb(v.blob.size)}`;
    save.textContent = isClip ? `⬇️ Save ${fmt}` : "⬇️ Save picture";
    save.dataset.tip = `Saves the ${what} (${fmt}) to this device, to post anywhere you like`;
    wide.setAttribute("aria-pressed", String(!v.tall));
    tall.setAttribute("aria-pressed", String(Boolean(v.tall)));
    const phone = phoneShare(file);
    for (const { net, b } of nets) {
      const no = refusal(net, v);
      b.dataset.tip = no || (phone ? `Opens your phone's share menu with this ${what}: pick ${net.name} to post it from your account` : `Saves the ${what}, then opens ${net.name} in a new tab to post it from your account`);
      setDisabled(b, Boolean(no));
    }
    netNote.textContent = phone
      ? `Each Post to button opens your phone's share menu with this ${what}: pick the app there and post it from your own account. If an app isn't listed, save the ${what} and post it from that app.`
      : `Each Post to button saves the ${what}, then opens that site's own post or upload page in a new tab, where you post it from your own account. Nothing is sent to them from here.`;
    if (isClip && !v.mp4) netNote.textContent += " This browser recorded a WebM, which X and Instagram don't take: Chrome, Edge and Safari record MP4.";
    showWay();
  }

  const body = h(
    "div.cap-body",
    frame,
    meta,
    shapes,
    h("label.cap-caption-row", caption, h("span.cap-caption-side", count, copy)),
    h("div.cap-nets", { role: "group", "aria-label": "Post to a social network" }, ...nets.map((n) => n.b)),
    netNote,
    words,
    status,
  );
  const m = modal(isClip ? "🎥 Your clip" : "📸 Your picture", body, { actions: [save, postBtn, side, discard], wide: true, onclose: () => url && URL.revokeObjectURL(url) });
  syncCaption();
  show();
  if (NET.sendrh && !isGuest()) loadSendrhMe().then(() => showWay());
}
