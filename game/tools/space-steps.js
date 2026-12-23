// playtest.mjs steps for 3D sound (js/engine/audio/space.js, owner 2026-12-01: "noises sound like they come from where
// you are physically in the game"), as a guest. One real press (the first press lets audio start), then, from the
// world's own camera: the ears ride it (pulled to within 3 m of your head); noise rendered offline through the game's
// pool from a point left of the camera comes out of the left channel (HRTF and equal power), from the right out of
// the right, and from ahead brighter than from behind (front and back), both centred; live, on the game's context and
// its own pool (heard off the SFX bus, the listener the frame loop sets), the same left, right, ahead and behind; with
// 3D sound off a world sound takes no voice.
//   node game/tools/playtest.mjs --url http://127.0.0.1:4871/ --script game/tools/space-steps.js
const guest = await until(() => [...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent)), 30000);
if (guest) await press(guest);
else await press("body");
await sleep(3000);
if (location.pathname !== "/world") (await import("/js/nav.js")).go("world");
await until(() => window.meta && window.meta.player, 120000);
await sleep(2500);
const sfx = await import("/js/sfx.js");
const { createSpace, bearing } = await import("/js/engine/audio/space.js");
const { Chip } = await import("/js/meta/sounds.js");
const { Space } = sfx;
sfx.setVolume({ music: 0 }); // (the score off: only the sound under test on the bus)
const cam = meta.camera, head = () => ({ x: meta.player.pos.x, y: meta.player.pos.y + 1.4, z: meta.player.pos.z });
// a point `d` m to the camera's left (side −1) or right (+1), at the ears' height
const beside = (side, d = 6) => {
  cam.updateMatrixWorld();
  const e = cam.matrixWorld.elements, P = Space.pose();
  const fx = -e[8], fz = -e[10], l = Math.hypot(fx, fz) || 1; // forward, flat
  const rx = -fz / l, rz = fx / l; // right = forward × up
  return { x: P.x + rx * side * d, y: P.y, z: P.z + rz * side * d };
};
// a point `d` m ahead of the camera (+1) or behind it (−1), at the ears' height
const around = (dir, d = 6) => {
  cam.updateMatrixWorld();
  const e = cam.matrixWorld.elements, P = Space.pose();
  const fx = -e[8], fz = -e[10], l = Math.hypot(fx, fz) || 1;
  return { x: P.x + (fx / l) * dir * d, y: P.y, z: P.z + (fz / l) * dir * d };
};
// brightness: the share of a signal's energy in its changes (the first difference: the top end), for front and back
const bright = (chs) => {
  let a = 0, b = 0;
  for (const d of chs) for (let i = 1; i < d.length; i++) (a += (d[i] - d[i - 1]) ** 2), (b += d[i] * d[i]);
  return b ? a / b : 0;
};
const out = { view: meta.cam?.view ?? null, stats0: Space.stats() };
out.pose = Space.pose();
out.poseFromHead = Math.hypot(out.pose.x - head().x, out.pose.y - head().y, out.pose.z - head().z);

// A) offline: the game's camera and head, the game's pool, a 440 Hz tone at the left and at the right
async function render(side, model, dir = 0) {
  const oc = new OfflineAudioContext(2, 44100 * 0.4, 44100);
  const space = createSpace(() => ({ ctx: oc, out: oc.destination }));
  space.lite(model === "equalpower");
  space.listen(cam, head());
  const at = dir ? around(dir) : beside(side);
  const dest = space.out(at, { secs: 1 });
  noiseInto(oc, dest);
  const buf = await oc.startRendering();
  const rms = (ch) => {
    const d = buf.getChannelData(ch).subarray(2205);
    return Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length);
  };
  const L = rms(0), R = rms(1);
  return { L: +L.toFixed(4), R: +R.toFixed(4), dB: +(20 * Math.log10(L / Math.max(R, 1e-9))).toFixed(1), bright: +bright([buf.getChannelData(0).subarray(2205), buf.getChannelData(1).subarray(2205)]).toFixed(4), right: +bearing(space.pose(), at).right.toFixed(3), model: space.panning };
}
// broadband noise (a tone barely differs between the ears through HRTF; noise carries the head's shadow)
function noiseInto(c, to) {
  const b = c.createBuffer(1, c.sampleRate, c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const n = c.createBufferSource();
  n.buffer = b;
  n.loop = true;
  const g = c.createGain();
  g.gain.value = 0.3;
  n.connect(g).connect(to);
  n.start();
  n.fade = () => (g.gain.setTargetAtTime(0, c.currentTime, 0.01), n.stop(c.currentTime + 0.1)); // (no click of our own)
  return n;
}
const timed = (p, ms, what) => Promise.race([p, sleep(ms).then(() => ({ timeout: what }))]);
out.offline = {};
for (const [k, side, model, dir] of [["leftHRTF", -1, "HRTF"], ["rightHRTF", 1, "HRTF"], ["leftEq", -1, "equalpower"], ["rightEq", 1, "equalpower"], ["aheadHRTF", 0, "HRTF", 1], ["behindHRTF", 0, "HRTF", -1], ["aheadEq", 0, "equalpower", 1], ["behindEq", 0, "equalpower", -1]]) out.offline[k] = await timed(render(side, model, dir), 60000, k);

// B) live: on the game's own context, through its own pool and the listener its frame loop sets from the camera,
// noise left (then right, ahead, behind) of the camera, read off the SFX bus's two channels
async function live(side, dir = 0) {
  const core = sfx.audioCore();
  if (!core) return null;
  const c = core.ctx, at = dir ? around(dir) : beside(side);
  const split = c.createChannelSplitter(2), aL = c.createAnalyser(), aR = c.createAnalyser();
  aL.fftSize = aR.fftSize = 2048;
  core.sfx.connect(split);
  split.connect(aL, 0);
  split.connect(aR, 1);
  const busy0 = Space.stats().busy;
  const dest = Space.out(at, { secs: 3 });
  const took = Space.stats().busy - busy0;
  if (!dest) return { took, none: true };
  const n = noiseInto(c, dest);
  await sleep(300);
  const bL = new Float32Array(2048), bR = new Float32Array(2048);
  let sL = 0, sR = 0, br = 0;
  for (let i = 0; i < 12; i++) {
    aL.getFloatTimeDomainData(bL);
    aR.getFloatTimeDomainData(bR);
    for (let j = 0; j < 2048; j++) (sL += bL[j] * bL[j]), (sR += bR[j] * bR[j]);
    br += bright([bL, bR]) / 12;
    await sleep(50);
  }
  n.fade();
  await sleep(150);
  core.sfx.disconnect(split);
  return { L: +Math.sqrt(sL).toFixed(3), R: +Math.sqrt(sR).toFixed(3), dB: +(10 * Math.log10(sL / Math.max(sR, 1e-12))).toFixed(1), bright: +br.toFixed(4), model: Space.panning, poolTook: took };
}
out.ctx = sfx.audioCore()?.ctx.state ?? null;
out.liveLeft = await timed(live(-1), 20000, "liveLeft");
await sleep(600);
out.liveRight = await timed(live(1), 20000, "liveRight");
await sleep(600);
out.liveAhead = await timed(live(0, 1), 20000, "liveAhead");
await sleep(600);
out.liveBehind = await timed(live(0, -1), 20000, "liveBehind");
out.stats = Space.stats();
// the other camera views (V: Free "third", Third person "shoulder", First "first"): the ears still ride the camera, and left is still left
const { P } = await import("/js/state.js");
const view0 = P.settings.view;
out.views = {};
for (const v of ["shoulder", "first"]) {
  P.settings.view = v;
  await sleep(1200);
  const l = await timed(live(-1), 20000, v);
  out.views[v] = { view: meta.cam?.view, fromHead: +Math.hypot(Space.pose().x - head().x, Space.pose().y - head().y, Space.pose().z - head().z).toFixed(2), dB: l?.dB };
}
P.settings.view = view0;
// 3D sound off: a world sound takes no panner (centred), still quieter with distance
sfx.setSpace(false);
const off0 = Space.stats().busy, offOut = Space.out(beside(-1, 20));
out.offCentred = { tookPanner: Space.stats().busy - off0, gain: offOut?.gain?.value ?? null, panning: Space.panning };
sfx.setSpace(true);
out.pass = {
  offlineLeft: out.offline.leftHRTF.L > out.offline.leftHRTF.R * 1.5 && out.offline.leftEq.L > out.offline.leftEq.R * 1.5,
  offlineRight: out.offline.rightHRTF.R > out.offline.rightHRTF.L * 1.5 && out.offline.rightEq.R > out.offline.rightEq.L * 1.5,
  bearing: out.offline.leftHRTF.right < -0.9 && out.offline.rightHRTF.right > 0.9,
  // front and back: centred both ways, and ahead brighter than behind (HRTF's ears; equal power's behind-muffle)
  offlineFrontBack: ["HRTF", "Eq"].every((m) => Math.abs(out.offline[`ahead${m}`].dB) < 3 && Math.abs(out.offline[`behind${m}`].dB) < 3 && out.offline[`ahead${m}`].bright > out.offline[`behind${m}`].bright * 1.15),
  liveFrontBack: !!out.liveAhead && !!out.liveBehind && Math.abs(out.liveAhead.dB) < 3 && Math.abs(out.liveBehind.dB) < 3 && out.liveAhead.bright > out.liveBehind.bright * 1.15,
  liveLeft: !!out.liveLeft && out.liveLeft.dB > 3 && out.liveLeft.poolTook === 1,
  liveRight: !!out.liveRight && out.liveRight.dB < -3,
  offCentred: out.offCentred.tookPanner === 0 && out.offCentred.gain > 0 && out.offCentred.gain < 0.5,
  earsNearHead: out.poseFromHead <= 3.01,
  views: Object.values(out.views).every((v) => v.dB > 3 && v.fromHead <= 3.01),
};
return out;
