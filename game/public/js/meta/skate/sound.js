// Sendy Skate's sounds (Chip.define, meta/sounds.js, on sfx.js's mixer: its sliders, the sound switch and the limiter
// apply): the tail's pop of an ollie, the clack of a landing (a heavy one when it's sketchy), the scrape of a grind
// starting, a trick and a big line banked, a bail; and the ride's own voice made live: the wheels' roll on the
// concrete rising with your speed (rougher on the stairs' risers), and the metal's long scrape while you grind.
// Silent until the first press, in hidden tabs and under the motion pause, as all sounds.
//
//   const snd = createSkateSound();  snd.ride({ speed, grind, air, rough });  snd.stop()
import { Chip } from "../sounds.js";
import { SFX, audioCore } from "../../sfx.js";
import { hzOf as N } from "../../helpers.js";
import { SEE } from "../../vr/see.js";

const { voice, noise } = Chip;
Chip.define("skPop", (c, o) => {
  voice(c, o, { type: "square", f0: 900, f1: 240, d: 0.05, g: 0.05 });
  noise(c, o, { d: 0.04, g: 0.04, hp: 2200 });
});
Chip.define("skLand", (c, o) => {
  voice(c, o, { type: "triangle", f0: 180, f1: 70, d: 0.12, g: 0.08 });
  noise(c, o, { d: 0.07, g: 0.035, hp: 1500 });
});
Chip.define("skSketch", (c, o) => {
  voice(c, o, { type: "triangle", f0: 150, f1: 55, d: 0.18, g: 0.09 });
  noise(c, o, { d: 0.12, g: 0.045, hp: 900 });
});
Chip.define("skGrind", (c, o) => noise(c, o, { d: 0.12, g: 0.05, hp: 3200 }));
Chip.define("skTrick", (c, o) => [81, 88].forEach((n, i) => voice(c, o, { type: "triangle", f0: N(n), at: i * 0.05, d: 0.1, g: 0.04 })));
Chip.define("skBig", (c, o) => [76, 81, 84, 88, 93].forEach((n, i) => voice(c, o, { f0: N(n), at: i * 0.05, d: 0.15, g: 0.048 })));
// a kick-push: the shoe's scuff on the concrete, a soft thump as the foot comes back up onto the deck
Chip.define("skKick", (c, o) => {
  noise(c, o, { d: 0.16, g: 0.045, hp: 600 });
  voice(c, o, { type: "triangle", at: 0.2, f0: 120, f1: 80, d: 0.06, g: 0.035 });
});
// a line banked big (SEND IT!): a rising run, then a held chord
Chip.define("skSend", (c, o) => {
  [72, 76, 79, 84].forEach((n, i) => voice(c, o, { f0: N(n), at: i * 0.06, d: 0.12, g: 0.05 }));
  [84, 88, 91].forEach((n) => voice(c, o, { type: "triangle", f0: N(n), at: 0.26, d: 0.45, g: 0.035 }));
});
Chip.define("skBail", (c, o) => {
  voice(c, o, { type: "triangle", f0: 140, f1: 50, d: 0.25, g: 0.1 });
  noise(c, o, { d: 0.35, g: 0.05, hp: 700 });
  noise(c, o, { at: 0.18, d: 0.2, g: 0.03, hp: 2400 }); // (the board clattering off on its own)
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

export function createSkateSound() {
  let v = null;
  function make(cr) {
    const c = cr.ctx, src = c.createBufferSource(), roll = c.createBiquadFilter(), rollG = c.createGain(), metal = c.createBiquadFilter(), metalG = c.createGain();
    src.buffer = noiseBuf(c);
    src.loop = true;
    roll.type = "lowpass";
    roll.frequency.value = 300;
    roll.Q.value = 0.7;
    metal.type = "bandpass";
    metal.frequency.value = 3400;
    metal.Q.value = 3;
    rollG.gain.value = metalG.gain.value = 0;
    src.connect(roll).connect(rollG).connect(cr.sfx);
    src.connect(metal).connect(metalG).connect(cr.sfx);
    src.start();
    return { c, src, roll, rollG, metalG };
  }
  return {
    /** Your ride this frame: m/s, grinding or sliding, in the air, on a rough surface (stairs, bricks). */
    ride({ speed = 0, grind = false, air = false, rough = false } = {}) {
      if (!air) SEE.hum?.(grind ? "rail" : "wheels", grind ? 0.5 + speed / 24 : (speed / 14) * (rough ? 1.8 : 1));
      const cr = live() ? audioCore() : null;
      if (!cr) return this.stop();
      v ??= make(cr);
      const t = v.c.currentTime, k = Math.min(1, speed / 20);
      v.rollG.gain.setTargetAtTime(air || grind ? 0 : (0.01 + 0.06 * k) * (rough ? 1.6 : 1), t, 0.05);
      v.roll.frequency.setTargetAtTime(180 + 520 * k + (rough ? 300 : 0), t, 0.1);
      v.metalG.gain.setTargetAtTime(grind ? 0.03 + 0.04 * k : 0, t, 0.04);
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
