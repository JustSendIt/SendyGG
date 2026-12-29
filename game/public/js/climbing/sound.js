// Send Climbing's sounds: the moves, the horn, the bell (Chip.define, meta/sounds.js), and what's round you made live on
// sfx.js's mixer (its sliders, the sound switch and the limiter apply): the wind, more of it the higher you are, and a gust
// as it comes; your breath, quicker as your arms go; the rope's hum as you drop on it; the wall's own voice (the sea, the
// falls, the fire, the cave, the crowd). Silent until the first press, in hidden tabs and under the motion pause.
//
//   const snd = createClimbSound();  snd.air({ up, wind, grip, move, fall, wall });  snd.stop()
import { Chip } from "../meta/sounds.js";
import { SFX, audioCore } from "../sfx.js";
import { hzOf as N, pin } from "../helpers.js";
import { SEE } from "../vr/see.js";

const { voice, noise } = Chip;
Chip.define("clmBeep", (c, o) => voice(c, o, { f0: N(72), d: 0.16, g: 0.05 }));
Chip.define("clmGo", (c, o) => (voice(c, o, { f0: N(84), d: 0.45, g: 0.055 }), voice(c, o, { type: "triangle", f0: N(96), at: 0.02, d: 0.4, g: 0.035 })));
// a hand on stone: a soft slap and its grit; a foot: rubber on it
Chip.define("clmGrab", (c, o) => (noise(c, o, { d: 0.05, g: 0.05, hp: 900 }), noise(c, o, { d: 0.12, at: 0.02, g: 0.018, hp: 3200 }), voice(c, o, { type: "triangle", f0: 190, f1: 110, d: 0.06, g: 0.05 })));
Chip.define("clmFoot", (c, o) => noise(c, o, { d: 0.07, g: 0.022, hp: 1700 }));
Chip.define("clmLeap", (c, o) => (noise(c, o, { d: 0.26, g: 0.05, hp: 700 }), voice(c, o, { type: "triangle", f0: N(55), f1: N(74), d: 0.2, g: 0.045 })));
Chip.define("clmCatch", (c, o) => (noise(c, o, { d: 0.09, g: 0.085, hp: 500 }), voice(c, o, { type: "triangle", f0: 150, f1: 70, d: 0.12, g: 0.09 }), noise(c, o, { d: 0.2, at: 0.03, g: 0.02, hp: 3000 })));
Chip.define("clmPerfect", (c, o) => [84, 91, 96].forEach((n, i) => voice(c, o, { f0: N(n), at: i * 0.045, d: 0.16, g: 0.042 })));
Chip.define("clmChalk", (c, o) => (noise(c, o, { d: 0.14, g: 0.045, hp: 2200 }), noise(c, o, { d: 0.12, at: 0.13, g: 0.04, hp: 2600 }), voice(c, o, { type: "triangle", f0: N(79), f1: N(86), at: 0.05, d: 0.16, g: 0.035 })));
Chip.define("clmTired", (c, o) => [60, 57, 53].forEach((n, i) => voice(c, o, { type: "triangle", f0: N(n), at: i * 0.09, d: 0.14, g: 0.04 })));
Chip.define("clmHit", (c, o) => (noise(c, o, { d: 0.22, g: 0.12, hp: 180 }), voice(c, o, { type: "triangle", f0: 130, f1: 45, d: 0.22, g: 0.12 })));
Chip.define("clmRope", (c, o) => (voice(c, o, { type: "sawtooth", f0: 95, f1: 62, d: 0.32, g: 0.035 }), noise(c, o, { d: 0.16, g: 0.05, hp: 1200 })));
Chip.define("clmWarn", (c, o) => [76, 76].forEach((n, i) => voice(c, o, { type: "triangle", f0: N(n), at: i * 0.12, d: 0.09, g: 0.05 })));
// the bell at the top: a struck bronze, its partials dying one by one
Chip.define("clmBell", (c, o) => { for (const at of [0, 0.42]) for (const [m, g, d] of [[0.5, 0.05, 2.6], [1, 0.07, 2.2], [1.19, 0.04, 1.6], [1.5, 0.035, 1.3], [2, 0.04, 1.2], [2.76, 0.02, 0.6], [4.1, 0.012, 0.35]]) voice(c, o, { f0: 523 * m, at, d: d * (at ? 1 : 0.6), g: g * (at ? 0.8 : 1) }); });

/** What each wall sounds like: { low (its rumble), f, hiss, crackle, crowd }. */
const VOICES = {
  arena: { low: 0.03, f: 520, crowd: 1 }, skyline: { low: 0.045, f: 260 }, canyon: { low: 0.016, f: 380 }, seacliff: { low: 0.07, f: 430, swell: 1 }, temple: { low: 0.02, f: 900 },
  icefall: { low: 0.026, f: 700 }, granite: { low: 0.02, f: 420 }, volcano: { low: 0.075, f: 150, crackle: 1 }, crystal: { low: 0.02, f: 220 }, moon: { low: 0.02, f: 90 },
};
const live = () => SFX.on && typeof document !== "undefined" && !document.hidden && !document.documentElement.classList.contains("motion-off");
let NOISE = null;
function noiseBuf(c) {
  if (NOISE) return NOISE;
  NOISE = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = NOISE.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return NOISE;
}
export function createClimbSound() {
  let v = null;
  function make(cr) {
    const c = cr.ctx, src = c.createBufferSource(), out = c.createGain();
    src.buffer = noiseBuf(c);
    src.loop = true;
    const band = (type, f, Q = 0.6) => {
      const b = c.createBiquadFilter(), g = c.createGain();
      (b.type = type), (b.frequency.value = f), (b.Q.value = Q), (g.gain.value = 0);
      src.connect(b).connect(g).connect(out);
      return { b, g: g.gain };
    };
    const V = { c, src, wind: band("bandpass", 420, 0.8), gust: band("bandpass", 900, 1.4), low: band("lowpass", 420), breath: band("bandpass", 1500, 1.1), rush: band("highpass", 1400), crack: band("highpass", 3800) };
    out.connect(cr.sfx);
    src.start();
    return V;
  }
  return {
    /** This frame: how far up (0…1), the wind on you (−1…1), the arms left (0…1), climbing (0…1), falling (m/s), the wall. */
    air({ up = 0, wind = 0, grip = 1, move = 0, fall = 0, wall = "arena" } = {}) {
      // (a gust, the air as you fall; and arms that give out shake)
      SEE.hum?.("wind", Math.max(Math.abs(wind), pin(fall / 11, 0, 1)));
      if (grip < 0.35) SEE.hum?.("grip", 1 - grip / 0.35);
      const cr = live() ? audioCore() : null;
      if (!cr) return this.stop();
      v ??= make(cr);
      const t = v.c.currentTime, W = VOICES[wall] ?? VOICES.arena, moon = wall === "moon", set = (p, x, s = 0.12) => p.setTargetAtTime(x, t, s);
      const lull = 0.6 + 0.4 * Math.sin(t * 0.7) * Math.sin(t * 0.31 + 1), inside = wall === "arena" || wall === "crystal";
      set(v.wind.g, moon ? 0 : (inside ? 0.004 : 0.012 + 0.05 * up) * lull, 0.4);
      set(v.wind.b.frequency, 320 + 260 * up + 120 * lull, 0.5);
      set(v.gust.g, 0.13 * Math.abs(wind), 0.18);
      set(v.gust.b.frequency, 600 + 700 * Math.abs(wind), 0.2);
      set(v.low.b.frequency, W.f, 0.4);
      set(v.low.g, W.low * (W.swell ? 0.75 + 0.45 * Math.sin(t * 0.62) * Math.sin(t * 0.27) : 1) * (1 - 0.45 * up), 0.4);
      // in through the mouth, out: quicker and louder on tired arms (your own breath in the helmet, on the Moon)
      const need = pin(1 - grip, 0, 1), beat = t * (1.5 + 2.6 * need) * (moon ? 0.8 : 1), b = Math.max(0, Math.sin(beat * Math.PI)) ** 2;
      set(v.breath.g, (moon ? 0.02 : 0.003) * b + (0.026 * need * need + 0.004 * move) * b, 0.06);
      set(v.breath.b.frequency, Math.sin(beat * Math.PI * 0.5) > 0 ? 1650 : 1050, 0.08);
      set(v.rush.g, moon ? 0 : 0.06 * pin(fall / 11, 0, 1), 0.06);
      set(v.crack.g, W.crackle && Math.random() < 0.12 ? 0.03 * Math.random() : 0, 0.012);
    },
    stop() {
      if (!v) return;
      try {
        v.src.stop();
      } catch {}
      v = null;
    },
  };
}
