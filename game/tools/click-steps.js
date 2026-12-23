// playtest.mjs steps: is there a click anywhere in the game's sound? (owner, 2026-12-01: "make sure there is no
// clicking in the audio … when users are moving around"). Renders offline, so it hears every sample:
//   - every sfx.js sound (and its palette), every Chip sound (meta/sounds.js and the fun and quirk sets), every zen
//     score gesture and a minute of its phrases (engine/zen.js);
//   - a moving player through the 3D sound pool (engine/audio/space.js): the camera turning 360° a second and
//     walking, an engine (a steady tone) crossing in and out of its hearing range, a one-shot every 120 ms stealing
//     panners while the last ones still ring, the graphics quality dropping and coming back.
// A click is a jump from near silence to loud within half a millisecond (a hard start or a hard stop), or, in the
// pool's pure tones, a break in the waveform (its second difference past what a smooth tone can make). A moving
// Chrome HRTF panner measures dirty (breaks up to 10 % of the peak whenever a direction changes, however it is
// ramped), a still one clean: so space.js keeps its HRTF speakers still and moves the sounds by their gains.
//   node game/tools/playtest.mjs --url http://127.0.0.1:PORT/ --title --script game/tools/click-steps.js
// Optional: window.CLICK_SPACE = "/js/engine/audio/space-old.js" (set with --init) measures another pool for comparison.
const SR = 48000;
const out = { sfx: {}, chip: {}, zen: {}, space: null };

// A click is a hard edge: a sound that starts already loud or stops while still loud. Each sound here starts from
// silence and ends in it, so its first and last half millisecond say it: from the first sample over a 10⁻⁴ of its peak,
// the next 0.5 ms must stay under 12 % of the peak (a 6 ms rise reaches about 8 %), and so must the 0.5 ms before its
// last such sample. (Every voice in the game is built from a few envelope shapes; a sound's own notes share them.)
function edges(ch) {
  let peak = 0;
  for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  if (peak < 1e-6) return null;
  const floor = peak * 1e-4, W = 24;
  let a = 0, b = ch.length - 1;
  while (a < ch.length && Math.abs(ch[a]) < floor) a++;
  while (b > a && Math.abs(ch[b]) < floor) b--;
  let head = 0, tail = 0;
  for (let i = a; i < Math.min(ch.length, a + W); i++) head = Math.max(head, Math.abs(ch[i]));
  for (let i = Math.max(a, b - W); i <= b; i++) tail = Math.max(tail, Math.abs(ch[i]));
  const r = (x) => +(x / peak).toFixed(3);
  return head > 0.12 * peak || tail > 0.12 * peak ? { start: r(head), end: r(tail), at: +(a / SR).toFixed(3) } : null;
}
const clicksOf = (buf) => {
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const e = edges(buf.getChannelData(c));
    if (e) return e;
  }
  return null;
};

// the detector itself: a tone that starts and stops hard must be caught, the same tone with 6 ms ramps must not
{
  const tone = async (ramp) => {
    const o = new OfflineAudioContext(1, SR, SR), s = o.createOscillator(), g = o.createGain();
    s.frequency.value = 440;
    if (ramp) g.gain.setValueAtTime(0, 0.1), g.gain.linearRampToValueAtTime(0.3, 0.106), g.gain.setValueAtTime(0.3, 0.494), g.gain.linearRampToValueAtTime(0, 0.5);
    else g.gain.value = 0.3;
    s.connect(g);
    g.connect(o.destination);
    s.start(0.1);
    s.stop(0.5 + (ramp ? 0.01 : 0));
    return clicksOf(await o.startRendering());
  };
  out.selfTest = { hardCaught: !!(await tone(false)), softPassed: !(await tone(true)) };
}
if (window.CLICK_ONLY_SPACE) {
  out.space = await scene(false);
  return out;
}
// --- every effect sound -----------------------------------------------------------------------------------------------
const sfx = await import("/js/sfx.js");
for (const name of sfx.SFX_NAMES) {
  const o = new OfflineAudioContext(2, SR * 3, SR);
  try {
    sfx.renderSfx(o, name, name === "type" ? { voice: 2 } : name === "coins" ? { count: 4 } : undefined, { raw: true });
    const c = clicksOf(await o.startRendering());
    if (c) out.sfx[name] = c;
  } catch (e) {
    out.sfx[name] = { error: String(e.message || e).slice(0, 80) };
  }
}
const { Chip } = await import("/js/meta/sounds.js");
for (const m of ["/js/meta/fun/sounds.js", "/js/meta/fun/quirk-sounds.js", "/js/meta/sports/sound.js"]) await import(m).catch(() => {});
for (const name of Chip.names) {
  const o = new OfflineAudioContext(2, SR * 3, SR);
  try {
    Chip.render(o, o.destination, name);
    const c = clicksOf(await o.startRendering());
    if (c) out.chip[name] = c;
  } catch (e) {
    out.chip[name] = { error: String(e.message || e).slice(0, 80) };
  }
}
out.counted = { sfx: sfx.SFX_NAMES.length, chip: Chip.names.length };

// --- the zen score: every gesture, then a minute of phrases ------------------------------------------------------------
{
  const { ZenPlayer } = await import("/js/engine/zen.js");
  const kinds = ["touch", "open", "close", "gather", "build", "triumph", "quest", "chapter", "victory", "defeat", "rush", "doubt", "alarm", "water", "region"];
  for (const kind of kinds) {
    const o = new OfflineAudioContext(2, SR * 10, SR);
    const z = new ZenPlayer(o, o.destination);
    z.setGate(true, 0.01);
    for (const e of z.comp.gesture(kind)) z.voice(0.1 + e.t, e);
    const c = clicksOf(await o.startRendering());
    if (c) out.zen[kind] = c;
  }
  // and every instrument alone, one note each (the phrases are made of these)
  for (const inst of ["koto", "shamisen", "bass", "flute", "bell", "rin", "taiko", "shime", "wood", "tok", "drip", "harp", "celesta"]) {
    const o = new OfflineAudioContext(2, SR * 12, SR);
    const z = new ZenPlayer(o, o.destination);
    z.setGate(true, 0.01);
    const midi = inst === "bell" ? 50 : inst === "bass" ? 50 : 62;
    z.voice(0.1, inst === "flute" ? { inst, midi, vel: 0.7, dur: 2, pan: 0, notes: [{ t: 0, midi, dur: 1, vel: 0.7 }, { t: 1, midi: 69, dur: 1, vel: 0.6 }] } : { inst, midi, vel: 0.7, dur: 1, pan: 0 });
    const c = clicksOf(await o.startRendering());
    if (c) out.zen[inst] = c;
  }
  // the orchestra's standing voices (2026-12-06): each moved once, then all of them quieted, as Zen.stop() does
  for (const e of [
    { inst: "pad", midi: 57, chord: [57, 62, 66, 69], vel: 0.7, dur: 5, pan: 0, ground: 50, beat: 6, swell: 0.6 },
    { inst: "horn", midi: 57, chord: [57, 62], vel: 0.7, dur: 4, pan: 0 },
    { inst: "reed", midi: 62, vel: 0.6, dur: 3, pan: 0.2, notes: [{ t: 0, midi: 62, dur: 1.5, vel: 0.6 }, { t: 1.5, midi: 64, dur: 1.5, vel: 0.6 }] },
    { inst: "sub", midi: 38, vel: 0.7, dur: 3, pan: 0 },
    { inst: "kick", midi: 0, vel: 0.7, dur: 0.8, pan: 0 },
    { inst: "brush", midi: 0, vel: 0.6, dur: 0.4, pan: 0.1, accent: 1 },
    { inst: "brush", midi: 0, vel: 0.3, dur: 0.2, pan: 0, accent: 0 },
  ]) {
    const o = new OfflineAudioContext(2, SR * 12, SR);
    const z = new ZenPlayer(o, o.destination);
    z.setGate(true, 0.01);
    z.voice(0.1, e);
    o.suspend(7).then(() => {
      z.orchestraQuiet(0.3);
      o.resume();
    });
    const c = clicksOf(await o.startRendering());
    if (c) out.zen[e.accent === 0 ? "brush (ghost)" : e.inst] = c;
  }
}

// --- moving around: the 3D sound pool --------------------------------------------------------------------------------
async function scene(lite) {
  const mod = await import(window.CLICK_SPACE || "/js/engine/audio/space.js");
  const secs = 8, o = new OfflineAudioContext(2, SR * secs, SR);
  const bus = o.createGain();
  bus.connect(o.destination);
  const space = mod.createSpace(() => ({ ctx: o, out: bus }));
  if (lite) space.lite(true);
  // the camera: yaw θ, at (x, 1.6, z), as a three.js matrixWorld (column-major)
  const cam = (yaw, x, z) => [Math.cos(yaw), 0, -Math.sin(yaw), 0, 0, 1, 0, 0, Math.sin(yaw), 0, Math.cos(yaw), 0, x, 1.6, z, 1];
  const turn = ((window.CLICK_ROT ?? 360) * Math.PI) / 180; // the camera's turn, rad/s
  const pose = (t) => ({ yaw: t * turn, x: 0, z: -t * 6 });
  const p0 = pose(0);
  space.listen(cam(p0.yaw, p0.x, p0.z), { x: p0.x, y: 1.4, z: p0.z });
  // an engine: a steady pure tone, its distance swinging 20 → 60 m round a 40 m range every 2 s
  const em = space.emitter({ ref: 4, range: 40 });
  const eng = o.createOscillator();
  eng.frequency.value = 196;
  const eg = o.createGain();
  eg.gain.value = 0.5;
  eng.connect(eg);
  eg.connect(em.input);
  eng.start(0);
  const Q = 128 / SR, times = new Set(), events = [];
  for (let t = 1 / 60; t < secs - 0.2; t += 1 / 60) times.add(Math.round(t / Q) * Q);
  let k = 0;
  for (const t of times)
    o.suspend(t).then(() => {
      const p = pose(t);
      space.listen(cam(p.yaw, p.x, p.z), { x: p.x, y: 1.4, z: p.z });
      const d = 40 + 20 * Math.sin(t * Math.PI);
      const was = em.audible;
      em.move({ x: p.x + d, y: 1, z: p.z });
      if (was !== em.audible) events.push([+t.toFixed(2), em.audible ? "engine in" : "engine out"]);
      if (!lite && t > 3 && t < 3.02) space.lite(true), events.push([3, "lite"]);
      if (!lite && t > 5 && t < 5.02) space.lite(false), events.push([5, "full"]);
      if (k++ % 7 === 0) {
        // a one-shot: a clean 0.8 s tone (10 ms in, 60 ms out) on a panner it holds for only 0.25 s
        const a = (k * 2.4) % (Math.PI * 2), r = 3 + (k % 9) * 3;
        const input = space.out({ x: p.x + Math.cos(a) * r, y: 1, z: p.z + Math.sin(a) * r }, { secs: 0.25 });
        if (input) {
          const s = o.createOscillator(), g = o.createGain();
          s.frequency.value = [262, 330, 392, 523][k % 4];
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.25, t + 0.01);
          g.gain.setValueAtTime(0.25, t + 0.74);
          g.gain.linearRampToValueAtTime(0, t + 0.8);
          s.connect(g);
          g.connect(input);
          s.start(t);
          s.stop(t + 0.82);
        }
      }
      o.resume();
    });
  const buf = await o.startRendering();
  // pure tones are smooth: their second difference stays under A·(2πf/sr)²; a cut or a jump breaks far past it
  let breaks = 0, worst = 0, peak = 0;
  const bins = {};
  for (let c = 0; c < 2; c++) {
    const x = buf.getChannelData(c);
    for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  }
  for (let c = 0; c < 2; c++) {
    const x = buf.getChannelData(c);
    for (let i = 2; i < x.length; i++) {
      const d2 = Math.abs(x[i] - 2 * x[i - 1] + x[i - 2]) / peak;
      worst = Math.max(worst, d2);
      if (d2 > 0.02) {
        breaks++;
        const b = (Math.floor((i / SR) * 10) / 10).toFixed(1);
        bins[b] = (bins[b] ?? 0) + 1;
      }
    }
  }
  const when = Object.entries(bins).sort((a, b) => b[1] - a[1]).slice(0, 8);
  return { module: window.CLICK_SPACE || "space.js", panning: space.panning, peak: +peak.toFixed(3), breaks, worst: +worst.toFixed(4), when, events: events.slice(0, 12) };
}
out.space = await scene(false);
out.clean = out.selfTest.hardCaught && out.selfTest.softPassed && !Object.keys(out.sfx).length && !Object.keys(out.chip).length && !Object.keys(out.zen).length && !out.space.breaks;
return out;
