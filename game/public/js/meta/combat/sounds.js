// The fight's sounds (the realm's own recipes, realm/world3d/sfx.js), played through the Universe's mixer (sfx.js's
// audioCore: the volume sliders, the Sound switch and the limiter apply) and silent until the first press, in hidden
// tabs and under the motion pause, as every Universe sound is. hit(name, power 0..1).
import { SFX, Space, audioCore } from "../../sfx.js";
import { SEE } from "../../vr/see.js";

let noiseBuf = null;
function env(ctx, out, t, peak, attack, decay) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  g.connect(out);
  return g;
}
function tone(ctx, out, type, f0, f1, t, dur, peak) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  o.connect(env(ctx, out, t, peak, 0.005, dur));
  o.start(t);
  o.stop(t + dur + 0.05);
}
function noise(ctx, out, t, dur, peak, type, f0, f1, q = 1) {
  if (!noiseBuf || noiseBuf.sampleRate !== ctx.sampleRate) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  s.connect(f).connect(env(ctx, out, t, peak, 0.008, dur));
  s.start(t, Math.random() * 0.3);
  s.stop(t + dur + 0.05);
}
const G = 0.35; // under the Universe's own chiptune voices
const SOUNDS = {
  swing: (c, o, t, p) => noise(c, o, t, 0.12 + p * 0.06, G * (0.18 + p * 0.12), "bandpass", 900 + p * 900, 2600, 1.2),
  hit: (c, o, t, p) => (tone(c, o, "sine", 140 + p * 60, 50, t, 0.12, G * (0.5 + p * 0.3)), noise(c, o, t, 0.06, G * 0.25, "lowpass", 2400, 600)),
  crit: (c, o, t) => (tone(c, o, "sine", 160, 45, t, 0.16, G * 0.8), tone(c, o, "triangle", 1200, 1800, t, 0.12, G * 0.18), noise(c, o, t, 0.08, G * 0.3, "highpass", 3000, 6000)),
  heavy: (c, o, t) => (tone(c, o, "sine", 120, 38, t, 0.22, G * 0.9), noise(c, o, t, 0.14, G * 0.35, "lowpass", 1600, 300)),
  hurt: (c, o, t, p) => (tone(c, o, "square", 220, 110, t, 0.18, G * (0.12 + p * 0.1)), noise(c, o, t, 0.1, G * 0.2, "lowpass", 1200, 400)),
  dodge: (c, o, t) => noise(c, o, t, 0.22, G * 0.22, "bandpass", 500, 1800, 0.8),
  dash: (c, o, t) => (tone(c, o, "sine", 200, 60, t, 0.14, G * 0.6), noise(c, o, t, 0.1, G * 0.3, "bandpass", 1200, 400)),
  parry: (c, o, t) => (tone(c, o, "triangle", 1800, 1600, t, 0.35, G * 0.22), tone(c, o, "sine", 2700, 2500, t, 0.25, G * 0.1)),
  block: (c, o, t) => (tone(c, o, "square", 300, 180, t, 0.08, G * 0.12), noise(c, o, t, 0.06, G * 0.2, "bandpass", 2000, 900)),
  lock: (c, o, t) => tone(c, o, "sine", 880, 1320, t, 0.08, G * 0.12),
  unlock: (c, o, t) => tone(c, o, "sine", 1320, 660, t, 0.08, G * 0.1),
  cast: (c, o, t) => (tone(c, o, "triangle", 520, 1040, t, 0.14, G * 0.16), noise(c, o, t, 0.12, G * 0.12, "bandpass", 1800, 4200, 0.8)),
  boom: (c, o, t) => (tone(c, o, "sine", 110, 40, t, 0.28, G * 0.7), noise(c, o, t, 0.22, G * 0.35, "lowpass", 1400, 160)),
  slam: (c, o, t) => (tone(c, o, "sine", 70, 28, t, 0.5, G), noise(c, o, t, 0.45, G * 0.5, "lowpass", 700, 90)),
  tell: (c, o, t) => tone(c, o, "triangle", 420, 380, t, 0.16, G * 0.12),
  ko: (c, o, t) => tone(c, o, "sine", 520, 140, t, 0.3, G * 0.3),
  pound: (c, o, t, p) => (tone(c, o, "sine", 90, 30, t, 0.35, G * (0.9 + p * 0.1)), noise(c, o, t, 0.3, G * 0.45, "lowpass", 900, 120)),
};
SOUNDS.splat = SOUNDS.heavy;
const last = {};

/**
 * Plays one of the fight's sounds (unknown names are silent); `at` ({ x, y, z } or an Object3D) puts it where it
 * happens (a foe's tell, a hit on a monster, another player's swing: 3D sound, sfx.js Space). Yours stay centred.
 * yours: felt in your hands in VR (vr/feel.js), as itself or as the name given here; false: it's somebody else's doing.
 */
export function hit(name, power = 0.5, at = null, yours = true) {
  if (yours) SEE.feel?.(`fight:${yours === true ? name : yours}`, { k: power, at });
  const make = SOUNDS[name];
  if (!make || !SFX.on || document.hidden || document.documentElement.classList.contains("motion-off")) return;
  const now = performance.now();
  const key = at ? `${name}@` : name;
  if (now - (last[key] ?? 0) < 35) return;
  const core = audioCore();
  if (!core || core.ctx.state !== "running") return;
  const out = at ? Space.out(at, { ref: 5, secs: 0.8 }) : core.sfx;
  if (!out) return;
  last[key] = now;
  try {
    make(core.ctx, out, core.ctx.currentTime + 0.005, Math.max(0, Math.min(1, power)));
  } catch {}
}
export const SOUND_NAMES = Object.keys(SOUNDS);
