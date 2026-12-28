// Pictures and clips from anywhere (public/js/capture.js; owner, 2026-11-25): the page's pieces agree with the server's
// limits (gate/sendrh-connect.mjs POST_MEDIA, CAPTION_MAX) and are reachable from the 3D world (P, R, the photo bar, the
// Menu) and the 2D map (its 📸 button), and the styles keep the house rules (the text floor, reduced motion). Clips are
// MP4 the networks take, and every capture offers Post to X, Facebook, Instagram, TikTok and YouTube (owner, 2026-12-04).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CAPTION_MAX, POST_MEDIA } from "../../gate/sendrh-connect.mjs";

const read = (p) => readFileSync(new URL(`../../public/${p}`, import.meta.url), "utf8");
const CAP = read("js/capture.js");
const CSS = read("css/capture.css");

test("capture: the page's limits are the server's (picture 8 MB, clip 16 MB, caption 280) and a clip stops at 30 s", () => {
  const max = (k) => Number(new Function(`return ${CAP.match(new RegExp(`${k}: ([0-9 *]+)`))[1]}`)());
  assert.equal(max("image"), POST_MEDIA["image/png"].max);
  assert.equal(max("video"), POST_MEDIA["video/webm"].max);
  assert.equal(Number(CAP.match(/export const CAPTION_MAX = (\d+)/)[1]), CAPTION_MAX);
  assert.equal(Number(CAP.match(/export const CLIP_MAX_S = (\d+)/)[1]), 30);
  // 30 s at the browser recorder's bitrate fits sendrh.com's clip ceiling with room to spare
  assert.ok((Number(CAP.match(/const CLIP_BPS = ([\d_]+)/)[1].replace(/_/g, "")) * 30) / 8 < 0.75 * POST_MEDIA["video/webm"].max);
  for (const t of ["video/webm", "video/mp4"]) assert.ok(CAP.includes(`"${t}"`), t);
  // an MP4 over that ceiling goes to SendRH.com as a smaller copy made to fit it
  assert.match(CAP, /remake\(v, \{ maxBytes: POST_MAX\.video \}\)/);
  assert.match(CAP, /s\.bps = Math\.min\(s\.bps, Math\.floor\(\(maxBytes \* 8 \* 0\.85\) \/ Math\.max\(1, clip\.seconds\)\)\)/);
});

test("capture: clips are MP4 the networks take: H.264 at 30 fps, 16:9 or 9:16 at 720p or 1080p, the index at the front", () => {
  assert.equal(Number(CAP.match(/export const FPS = (\d+)/)[1]), 30);
  const sizes = CAP.match(/export const SIZES = \{ hd: \[(\d+), (\d+)\], sd: \[(\d+), (\d+)\] \}/).slice(1).map(Number);
  assert.deepEqual(sizes, [1920, 1080, 1280, 720]);
  for (const n of sizes) assert.equal(n % 2, 0, "4:2:0 needs even sides");
  // H.264 level 4.0 (…28) holds 8192 macroblocks a frame: 1080p either way up is 8160
  assert.ok((Math.ceil(1920 / 16) * Math.ceil(1080 / 16)) <= 8192);
  const avc = JSON.parse(CAP.match(/export const AVC = (\[[^\]]+\])/)[1]);
  assert.deepEqual(avc.map((c) => c.slice(0, 7)), ["avc1.64", "avc1.4d", "avc1.42"]); // High, Main, Constrained Baseline
  for (const c of avc) assert.ok(c.endsWith("28"), `${c}: level 4.0`);
  const bps = CAP.match(/export const BPS = \{ hd: ([\d_]+), sd: ([\d_]+) \}/).slice(1).map((n) => Number(n.replace(/_/g, "")));
  assert.ok(bps[0] >= 8e6 && bps[0] <= 15e6 && bps[1] >= 4e6, String(bps));
  assert.match(CAP, /avc: \{ format: "avc" \}/); // length-prefixed frames plus avcC: what MP4 holds
  assert.match(CAP, /fastStart: "in-memory"/); // moov before mdat ("faststart")
  assert.match(CAP, /import\("\/vendor\/mp4-muxer\/mp4-muxer\.mjs"\)/);
  const V = new URL("../../public/vendor/mp4-muxer/", import.meta.url);
  assert.match(readFileSync(new URL("VERSION", V), "utf8"), /^mp4-muxer 5\.2\.1 /);
  assert.match(readFileSync(new URL("LICENSE", V), "utf8"), /MIT License/);
  assert.match(readFileSync(new URL("mp4-muxer.mjs", V), "utf8"), /export \{\s*ArrayBufferTarget,[^}]*Muxer,/);
  // the browser's own recorder (no H.264 in WebCodecs) asks for MP4 before WebM
  const rt = JSON.parse(CAP.match(/const RECORDER_TYPES = (\[[^\]]+\])/)[1]);
  assert.ok(rt.findIndex((t) => t.startsWith("video/mp4")) < rt.findIndex((t) => t.startsWith("video/webm")));
  assert.match(CAP, /export const CLIP_MAX_S = 30;/); // under X's 2:20
});

test("capture: Post to X, Facebook, Instagram, TikTok and YouTube: the phone's share menu with the file, else save and open the network's own page", () => {
  const nets = [...CAP.matchAll(/\{ id: "(\w+)", name: "([^"]+)", web: \([^)]*\) => `?"?(https:\/\/[^`"?$]+)/g)].map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(nets, [
    ["x", "X", "https://x.com/intent/post"],
    ["facebook", "Facebook", "https://www.facebook.com/"],
    ["instagram", "Instagram", "https://www.instagram.com/"],
    ["tiktok", "TikTok", "https://www.tiktok.com/upload"],
    ["youtube", "YouTube", "https://www.youtube.com/upload"],
  ]);
  assert.match(CAP, /btn\(`Post to \$\{net\.name\}`/);
  assert.match(CAP, /navigator\.share\(\{ files: \[file\]/);
  assert.match(CAP, /navigator\.canShare\?\.\(\{ files: \[file\] \}\)/);
  assert.match(CAP, /window\.open\(net\.web\(text\), "_blank", "noopener,noreferrer"\)/);
  // nothing goes to the networks from here: no request to them, no sign-in, no tokens
  for (const host of ["x.com", "facebook.com", "instagram.com", "tiktok.com", "youtube.com"]) assert.ok(!new RegExp(`fetch\\([^)]*${host.replace(".", "\\.")}`).test(CAP), host);
  assert.ok(!/oauth|access_token|client_id/i.test(CAP.replace(/\/oauth\/wall/g, "")), "no sign-in to the networks");
  assert.match(CAP, /Nothing is sent to them from here/);
  assert.match(CAP, /takes videos, not pictures/); // YouTube, for a picture: a disabled button that says why
  assert.match(CAP, /export const MIN_SOCIAL_S = 3;/);
  assert.match(CAP, /↕ Tall 9:16/); // a tall copy of a wide capture, for Instagram, TikTok and Shorts
  assert.match(CAP, /export const SOCIAL_IMAGE_MAX = 5 \* 1048576;/); // X's picture limit; bigger goes as a JPEG
});

test("capture: the sheet says what a post does before it does it, and a player who can't post still downloads", () => {
  assert.match(CAP, /public for everyone, marked "via Sendy Universe"/);
  assert.match(CAP, /you can delete it there any time/);
  assert.match(CAP, /⬇️ Save \$\{fmt\}/); // "Save MP4"
  assert.match(CAP, /⬇️ Save picture/);
  assert.match(CAP, /Post pictures and clips you choose to your Send Wall/); // the box to tick on sendrh.com, by its own words
  assert.match(CAP, /save this \$\{what\} first/); // connecting leaves the page
  assert.ok(!/metaverse/i.test(CAP), "it's Sendy's Universe");
});

test("capture: reachable from the 3D world (P's bar, R, the Menu) and the 2D map's 📸 button", () => {
  assert.match(read("js/meta/controls.js"), /code === "KeyR" && !e\.repeat\) onAction\("record", e\)/);
  const W = read("js/meta/world.js");
  assert.match(W, /case "record":/);
  assert.match(W, /m\.photoOf\(eng\.canvas, \(\) => eng\.render\(0, true\)\)/, "a photo is drawn on the canvas, in VR too");
  assert.match(read("js/meta/engine.js"), /function render\(dt, flat = false\) \{[\s\S]*?if \(SEE\.on && !flat\) \{/);
  assert.match(W, /m\.recordCanvas\(eng\.canvas\)/);
  assert.match(W, /m\.recording\(\) && m\.stopRecording\(\)/, "a clip of the world ends when the world hides");
  assert.match(read("js/meta/hud3d.js"), /🎥 Record clip \(R\)/);
  assert.match(read("js/meta/menu.js"), /id: "capture", icon: "📸"/);
  assert.match(read("js/engine/world.js"), /map-snap-btn[^\n]*mapCaptureChooser/);
  assert.match(read("index.html"), /<link rel="stylesheet" href="css\/capture\.css">/);
});

test("capture: every font size keeps to the text floor, and reduced motion stops the pulse and the flash", () => {
  const sizes = [...CSS.matchAll(/font-size:\s*([^;}]+)/g)].map((m) => m[1].trim());
  assert.ok(sizes.length > 5);
  for (const s of sizes) assert.match(s, /^max\(var\(--text-floor\), /, s);
  const rm = CSS.slice(CSS.indexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(rm, /\.cap-rec-dot \{ animation: none; \}/);
  assert.match(rm, /\.cap-flash \{ display: none; \}/);
  assert.match(CAP, /const reduced = \(\) => matchMedia\("\(prefers-reduced-motion: reduce\)"\)\.matches/);
});
