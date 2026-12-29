// Send Surfing's sounds: the moves, the horn, the count (Chip.define, meta/sounds.js), and the water made live on sfx.js's
// mixer (its sliders, the sound switch and the limiter apply): the sea's slow breath, the wave's roar as it comes up behind
// you, the board's rush over the water with your speed, the hiss of the rail in a turn, and the hollow of the tube.
// Silent until the first press, in hidden tabs and under the motion pause, as all sounds.
//
//   const snd = createSurfSound();  snd.ride({ speed, rail, roar, tube, air });  snd.stop()
import { Chip } from "../meta/sounds.js";
import { SFX, audioCore } from "../sfx.js";
import { hzOf as N, pin as clamp } from "../helpers.js";
import { SEE } from "../vr/see.js";

const { voice, noise } = Chip;
Chip.define("srfBeep", (c, o) => voice(c, o, { f0: N(72), d: 0.16, g: 0.05 }));
Chip.define("srfGo", (c, o) => {
  voice(c, o, { f0: N(84), d: 0.45, g: 0.055 });
  voice(c, o, { type: "triangle", f0: N(96), at: 0.02, d: 0.4, g: 0.035 });
});
// (the horn that ends a heat: two low reeds)
Chip.define("srfHorn", (c, o) => [43, 50].forEach((n) => voice(c, o, { type: "sawtooth", f0: N(n), d: 1.1, g: 0.035 })));
Chip.define("srfPop", (c, o) => (noise(c, o, { d: 0.12, g: 0.04, hp: 500 }), voice(c, o, { type: "triangle", f0: N(67), f1: N(79), d: 0.12, g: 0.045 })));
Chip.define("srfMove", (c, o) => [84, 91].forEach((n, i) => voice(c, o, { type: "triangle", f0: N(n), at: i * 0.05, d: 0.11, g: 0.04 })));
Chip.define("srfBig", (c, o) => [79, 84, 88, 91, 96].forEach((n, i) => voice(c, o, { f0: N(n), at: i * 0.05, d: 0.16, g: 0.045 })));
Chip.define("srfSmack", (c, o) => (noise(c, o, { d: 0.35, g: 0.07, hp: 700 }), voice(c, o, { type: "triangle", f0: 170, f1: 70, d: 0.16, g: 0.07 })));
Chip.define("srfSplash", (c, o) => (noise(c, o, { d: 0.9, g: 0.09, hp: 260 }), voice(c, o, { type: "triangle", f0: 120, f1: 45, d: 0.35, g: 0.09 })));
Chip.define("srfSpit", (c, o) => noise(c, o, { d: 0.7, g: 0.08, hp: 1500 }));
Chip.define("srfBank", (c, o) => [76, 83, 88].forEach((n, i) => voice(c, o, { f0: N(n), at: i * 0.07, d: 0.18, g: 0.04 })));

const live = () => SFX.on && typeof document !== "undefined" && !document.hidden && !document.documentElement.classList.contains("motion-off");
let NOISE = null;
function noiseBuf(c) {
  if (NOISE) return NOISE;
  NOISE = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = NOISE.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return NOISE;
}
export function createSurfSound() {
  let v = null;
  function make(cr) {
    const c = cr.ctx, src = c.createBufferSource(), out = c.createGain();
    src.buffer = noiseBuf(c);
    src.loop = true;
    const band = (type, f, Q = 0.6) => {
      const b = c.createBiquadFilter(), g = c.createGain();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = Q;
      g.gain.value = 0;
      src.connect(b).connect(g).connect(out);
      return { b, g: g.gain };
    };
    const V = { c, src, sea: band("lowpass", 480), roar: band("lowpass", 240, 0.9), rush: band("bandpass", 1100), rail: band("highpass", 2600), hollow: band("bandpass", 330, 2.4) };
    out.connect(cr.sfx);
    src.start();
    return V;
  }
  return {
    /** This frame: your speed (m/s), the rail (0…1), how near the breaking wave is (0…1), in the tube, in the air. */
    ride({ speed = 0, rail = 0, roar = 0, tube = false, air = false } = {}) {
      if (!air) SEE.hum?.(tube ? "tube" : "water", Math.min(1, speed / 12) * (tube ? 1 : 0.35 + 0.65 * Math.min(1, rail)));
      const cr = live() ? audioCore() : null;
      if (!cr) return this.stop();
      v ??= make(cr);
      const t = v.c.currentTime, k = clamp(speed / 16, 0, 1.2), set = (p, x, s = 0.12) => p.setTargetAtTime(x, t, s);
      set(v.sea.g, 0.03 + 0.016 * Math.sin(t * 0.55) * Math.sin(t * 0.23), 0.4);
      set(v.roar.g, 0.17 * roar * roar, 0.2);
      set(v.roar.b.frequency, 170 + 260 * roar, 0.3);
      set(v.rush.g, air ? 0.004 : 0.03 * k, 0.08);
      set(v.rush.b.frequency, 700 + 1200 * k, 0.15);
      set(v.rail.g, air ? 0 : Math.min(0.06, 0.055 * rail * k), 0.05);
      set(v.hollow.g, tube ? 0.17 : 0, 0.15);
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
