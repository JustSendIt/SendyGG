// playtest.mjs steps for the zen garden score (js/engine/zen.js, owner 2026-11-30), as a guest. One real press (the
// first press lets audio start), then: the score is running in the Universe, sound actually leaves its bus (an
// analyser on the music bus reads a level, its highs and its clicks), interactions get gestures, the orchestra plays
// and the binaural beat rides the strings' ground (the ears split by the beat, together when it's off), hits raise
// the combat heat, a new place
// changes the mood, the Sound switch and Music 0 silence it and it comes back. On a realm page (/citadel, /fields…)
// pass --then with zen-realm-steps.js too.
//   node game/tools/playtest.mjs --url http://127.0.0.1:4871/ --script game/tools/zen-steps.js
const guest = await until(() => [...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent)), 30000);
if (guest) await press(guest);
else await press("body");
await sleep(3000);
if (location.pathname !== "/world") (await import("/js/nav.js")).go("world");
await until(() => window.meta && window.meta.player, 120000);
const { Zen } = await import("/js/engine/zen.js");
const sfx = await import("/js/sfx.js");
// what leaves the music bus over `ms`: peak and RMS (dBFS), the share of energy over 4 kHz (%), and the largest
// sample-to-sample jump relative to the peak (a click shows as a jump near 1)
const level = async (ms = 3000) => {
  const core = sfx.audioCore();
  if (!core) return null;
  const an = core.ctx.createAnalyser();
  an.fftSize = 32768;
  core.music.connect(an);
  const buf = new Float32Array(an.fftSize);
  const spec = new Float32Array(an.frequencyBinCount);
  const bin = core.ctx.sampleRate / an.fftSize;
  let peak = 0, ss = 0, n = 0, jump = 0, hi = 0, all = 0;
  for (const t0 = Date.now(); Date.now() - t0 < ms; ) {
    an.getFloatTimeDomainData(buf);
    for (let i = 0; i < buf.length; i++) {
      const x = buf[i];
      peak = Math.max(peak, Math.abs(x));
      ss += x * x;
      n++;
      if (i) jump = Math.max(jump, Math.abs(x - buf[i - 1]));
    }
    an.getFloatFrequencyData(spec);
    for (let k = 1; k < spec.length; k++) {
      const p = Math.pow(10, spec[k] / 10);
      all += p;
      if (k * bin > 4000) hi += p;
    }
    await sleep(300);
  }
  core.music.disconnect(an);
  const db = (v) => +(20 * Math.log10(Math.max(v, 1e-9))).toFixed(1);
  return { peakDb: db(peak), rmsDb: db(Math.sqrt(ss / Math.max(1, n))), hfPct: +((100 * hi) / Math.max(all, 1e-30)).toFixed(3), jump: +(jump / Math.max(peak, 1e-9)).toFixed(3) };
};
const out = {};
await until(() => Zen.info().phrases > 0, 20000);
await sleep(4000);
out.world = Zen.info();
sfx.setVolume({ music: 1, sfx: 1 });
out.level = await level(30000);
sfx.setVolume({ music: 0.6, sfx: 0.8 });
const ears = (i) => i.ears && { ground: i.ground, ears: i.ears, split: +(i.ears[1] - i.ears[0]).toFixed(2), beat: i.beat };
out.binauralOn = ears(Zen.info());
Zen.setBinaural(false);
await sleep(3000);
const off = Zen.info();
out.binauralOff = off.binaural === false && !!off.ears && off.ears[0] === off.ears[1] && off.orchestra;
Zen.setBinaural(true);
await sleep(500);
out.binauralBack = ears(Zen.info());
out.ctx = sfx.audioCore()?.ctx.state;
const g0 = Zen.info().gestures;
sfx.setVolume({ music: 1, sfx: 0 }); // the gestures alone, on the music bus: clicks and highs measured
const gl = level(4000);
for (const n of ["select", "open", "coin", "levelup", "close", "tap", "tab", "gem"]) {
  sfx.SFX.play(n);
  await sleep(300);
}
out.gestureLevel = await gl;
sfx.setVolume({ music: 0.6, sfx: 0.8 });
out.gestures = Zen.info().gestures - g0;
for (let i = 0; i < 6; i++) {
  sfx.SFX.play("hit");
  await sleep(200);
}
out.fight = Zen.info();
(await import("/js/engine/music.js")).Music.play("night", { intensity: 0.2, place: "moon" });
await sleep(5000);
out.moon = Zen.info();
sfx.SFX.set(false);
await sleep(800);
out.soundOff = { gated: Zen.info().gated, peak: await level(1500) };
sfx.SFX.set(true);
sfx.setVolume({ music: 0 });
await sleep(800);
out.musicZero = Zen.info().gated;
sfx.setVolume({ music: 0.6 });
await sleep(3000);
out.back = { gated: Zen.info().gated, peak: await level(4000) };
return out;
