// Send Skiing's sounds: the start's beeps, a gate made or missed, the finish (Chip.define, meta/sounds.js), and the
// run's own voice made live on sfx.js's mixer (its sliders, the sound switch and the limiter apply): the wind rising
// with your speed and the hiss of your edges in a carve or a snowplough; and the helicopter that drops the racers at
// the start (its blades' beat and its turbine, nearer and louder as it comes in). Silent until the first press, in
// hidden tabs and under the motion pause, as all sounds.
//
//   const snd = createSkiSound();  snd.ride({ speed, edge, brake, air });  snd.heli(metres | null);  snd.stop()
import { Chip } from "../meta/sounds.js";
import { SFX, audioCore } from "../sfx.js";
import { hzOf as N } from "../helpers.js";
import { SEE } from "../vr/see.js";

const { voice, noise } = Chip;
Chip.define("skrBeep", (c, o) => voice(c, o, { f0: N(72), d: 0.16, g: 0.05 }));
Chip.define("skrGo", (c, o) => {
  voice(c, o, { f0: N(84), d: 0.45, g: 0.055 });
  voice(c, o, { type: "triangle", f0: N(96), at: 0.02, d: 0.4, g: 0.035 });
});
// a gate pole on the forearm: a hollow plastic clack
Chip.define("skrClack", (c, o) => {
  voice(c, o, { type: "square", f0: 310, f1: 150, d: 0.045, g: 0.04 });
  noise(c, o, { d: 0.05, g: 0.05, hp: 1700 });
});
// shoulder to shoulder: jackets and skis
Chip.define("skrShove", (c, o) => {
  voice(c, o, { type: "triangle", f0: 130, f1: 70, d: 0.12, g: 0.07 });
  noise(c, o, { d: 0.12, g: 0.035, hp: 1400 });
});
Chip.define("skrGate", (c, o) => voice(c, o, { type: "triangle", f0: N(88), d: 0.08, g: 0.04 }));
// (a biathlon's shot: a dry crack; a hit, the target's ring after it)
Chip.define("skrShot", (c, o) => voice(c, o, { type: "square", f0: N(38), f1: N(26), d: 0.07, g: 0.05 }));
Chip.define("skrHit", (c, o) => (voice(c, o, { type: "square", f0: N(38), f1: N(26), d: 0.07, g: 0.05 }), voice(c, o, { type: "triangle", f0: N(96), at: 0.07, d: 0.2, g: 0.045 })));
Chip.define("skrMiss", (c, o) => [50, 45].forEach((n, i) => voice(c, o, { type: "sawtooth", f0: N(n), at: i * 0.07, d: 0.16, g: 0.04 })));
Chip.define("skrHome", (c, o) => [76, 79, 84, 88, 91].forEach((n, i) => voice(c, o, { f0: N(n), at: i * 0.07, d: 0.15, g: 0.045 })));
// a trick landed, and a big one
Chip.define("skrTrick", (c, o) => [84, 91].forEach((n, i) => voice(c, o, { type: "triangle", f0: N(n), at: i * 0.06, d: 0.12, g: 0.045 })));
Chip.define("skrBig", (c, o) => [79, 84, 88, 91, 96].forEach((n, i) => voice(c, o, { f0: N(n), at: i * 0.05, d: 0.16, g: 0.05 })));
Chip.define("skrCrash", (c, o) => {
  voice(c, o, { type: "triangle", f0: 150, f1: 60, d: 0.22, g: 0.09 });
  noise(c, o, { d: 0.3, g: 0.05, hp: 900 });
});

const live = () => SFX.on && typeof document !== "undefined" && !document.hidden && !document.documentElement.classList.contains("motion-off");
let NOISE = null;
function noiseBuf(c) {
  if (NOISE) return NOISE;
  NOISE = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = NOISE.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return NOISE;
}
export function createSkiSound() {
  let v = null, h = null, e = null;
  /** The helicopter's voice: low noise beaten at the blades' rate, and a thin turbine whine over it. */
  function makeHeli(cr) {
    const c = cr.ctx, src = c.createBufferSource(), low = c.createBiquadFilter(), beat = c.createGain(), lfo = c.createOscillator(), depth = c.createGain(), whine = c.createBiquadFilter(), whineG = c.createGain(), out = c.createGain();
    src.buffer = noiseBuf(c);
    src.loop = true;
    low.type = "lowpass";
    low.frequency.value = 260;
    lfo.type = "sawtooth";
    lfo.frequency.value = 19.5; // (three blades at six and a half turns a second)
    depth.gain.value = 0.5;
    beat.gain.value = 0.5;
    lfo.connect(depth).connect(beat.gain);
    whine.type = "bandpass";
    whine.frequency.value = 2300;
    whine.Q.value = 9;
    whineG.gain.value = 0.1;
    out.gain.value = 0;
    src.connect(low).connect(beat).connect(out);
    src.connect(whine).connect(whineG).connect(out);
    out.connect(cr.sfx);
    src.start();
    lfo.start();
    return { c, src, lfo, out };
  }
  const stopHeli = () => {
    if (!h) return;
    try {
      h.src.stop();
      h.lfo.stop();
    } catch {}
    h = null;
  };
  /**
   * A snow machine's engine: two saws a fifth of a tone apart through a low-pass that opens with the gas (a two-stroke's
   * buzz; a snow bike's four-stroke sits lower and thumps), and the pitch climbs with the revs.
   */
  function makeEngine(cr) {
    const c = cr.ctx, a = c.createOscillator(), b = c.createOscillator(), low = c.createBiquadFilter(), out = c.createGain();
    a.type = b.type = "sawtooth";
    low.type = "lowpass";
    low.frequency.value = 500;
    low.Q.value = 1.2;
    out.gain.value = 0;
    a.connect(low);
    b.connect(low);
    low.connect(out).connect(cr.sfx);
    a.start();
    b.start();
    return { c, a, b, low, out };
  }
  const stopEngine = () => {
    if (!e) return;
    try {
      e.a.stop();
      e.b.stop();
    } catch {}
    e = null;
  };
  function make(cr) {
    const c = cr.ctx, src = c.createBufferSource(), wind = c.createBiquadFilter(), windG = c.createGain(), edge = c.createBiquadFilter(), edgeG = c.createGain();
    src.buffer = noiseBuf(c);
    src.loop = true;
    wind.type = "bandpass";
    wind.frequency.value = 420;
    wind.Q.value = 0.5;
    edge.type = "highpass";
    edge.frequency.value = 2600;
    windG.gain.value = edgeG.gain.value = 0;
    src.connect(wind).connect(windG).connect(cr.sfx);
    src.connect(edge).connect(edgeG).connect(cr.sfx);
    src.start();
    return { c, src, wind, windG, edgeG };
  }
  return {
    /**
     * Your run this frame: m/s, how hard you're on an edge (−1…1), the snowplough (0…1), in the air; on a snow machine
     * its engine too: { thr 0…1, rev 0…1 (of its top speed), bike, on (false: cut, thrown off or before the start) }.
     */
    ride({ speed = 0, edge = 0, brake = 0, air = false, engine = null } = {}) {
      if (engine?.on) SEE.hum?.("engine", 0.25 + 0.5 * engine.thr + 0.25 * engine.rev);
      if (!air) SEE.hum?.("snow", Math.min(1, speed / 12) * (0.12 + 0.88 * Math.max(Math.abs(edge), brake)));
      const cr = live() ? audioCore() : null;
      if (!cr) return this.stop();
      if (engine) {
        e ??= makeEngine(cr);
        // (in the air the track spins free: the revs jump)
        const t = e.c.currentTime, rev = Math.min(1, engine.rev * 0.8 + engine.thr * 0.2 + (air ? 0.18 : 0)), f = (engine.bike ? 46 : 62) * (1 + 2.3 * rev);
        e.a.frequency.setTargetAtTime(f, t, 0.07);
        e.b.frequency.setTargetAtTime(f * (engine.bike ? 1.5 : 2.01), t, 0.07);
        e.low.frequency.setTargetAtTime(260 + 1500 * (0.25 + 0.75 * engine.thr) * (0.4 + 0.6 * rev), t, 0.08);
        e.out.gain.setTargetAtTime(engine.on ? 0.022 + 0.05 * engine.thr + 0.014 * rev : 0.012, t, 0.1);
      } else stopEngine();
      v ??= make(cr);
      const t = v.c.currentTime, k = Math.min(1, speed / 33);
      v.windG.gain.setTargetAtTime(0.012 + 0.075 * k * k, t, 0.12);
      v.wind.frequency.setTargetAtTime(320 + 620 * k, t, 0.2);
      v.edgeG.gain.setTargetAtTime(air ? 0 : Math.min(0.07, (0.008 + 0.05 * Math.abs(edge) + 0.06 * brake) * Math.min(1, speed / 9)), t, 0.06);
    },
    /** The helicopter, `metres` from your ears (null: it's gone). */
    heli(metres) {
      const cr = metres != null && live() ? audioCore() : null;
      if (!cr) return stopHeli();
      h ??= makeHeli(cr);
      const k = Math.max(0, 1 - metres / 420);
      h.out.gain.setTargetAtTime(0.02 + 0.3 * k * k * k, h.c.currentTime, 0.15);
    },
    stop() {
      stopHeli();
      stopEngine();
      if (!v) return;
      try {
        v.src.stop();
      } catch {}
      v = null;
    },
  };
}
