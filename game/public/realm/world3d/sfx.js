/* ============================================================================
   Combat sounds, synthesised with Web Audio (no files): swings, hits, crits,
   hurts, dodges, the ground-pound, nitro, a parry's ring and a lock-on blip.

   They play in the game's one sound mixer (/js/sfx.js, its game-sounds bus), so the 🔊 controls on every page reach
   them: the game sounds' switch and volume, and mute all. The context starts on the first key, click or touch
   (browsers keep audio off until then); before that every call is silent. One compressor at the end keeps a flurry
   of hits from clipping. sfx(name, power 0..1).
   ============================================================================ */
import { audioCore, sfxOn } from '/js/sfx.js';

let ctx = null, out = null, noiseBuf = null;

function start() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
  const core = audioCore(); // (null before the player's first press)
  if (!core) return;
  ctx = core.ctx;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18; comp.ratio.value = 6;
  out = ctx.createGain();
  out.gain.value = 0.5;
  out.connect(comp).connect(core.sfx);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
for (const ev of ['keydown', 'pointerdown', 'touchstart']) addEventListener(ev, start, { passive: true });

/** A musical gesture with no sound of its own: 'triumph', 'quest', 'open', 'close', 'gather' … (zen-score.js). */
export const zen = (kind) => { if (Zen) try { Zen.gesture(kind); } catch (e) {} };

// a short envelope on a gain node
function env(t, peak, attack, decay) {
  const g = ctx.createGain();
  const a = Math.max(0.006, attack); // a linear rise of 6 ms or more, then exactly 0: no clicks
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + decay);
  g.gain.linearRampToValueAtTime(0, t + a + decay + 0.005);
  g.connect(out);
  return g;
}
function tone(type, f0, f1, t, dur, peak) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  o.connect(env(t, peak, 0.005, dur));
  o.start(t); o.stop(t + dur + 0.05);
}
function noise(t, dur, peak, type, f0, f1, q = 1) {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  s.connect(f).connect(env(t, peak, 0.008, dur));
  s.start(t, Math.random() * Math.max(0, 0.42 - dur)); s.stop(t + dur + 0.05); // (never runs off the buffer's end mid-sound)
}

const SOUNDS = {
  swing: (t, p) => noise(t, 0.12 + p * 0.06, 0.18 + p * 0.12, 'bandpass', 900 + p * 900, 2600, 1.2),
  hit: (t, p) => { tone('sine', 140 + p * 60, 50, t, 0.12, 0.5 + p * 0.3); noise(t, 0.06, 0.25, 'lowpass', 2400, 600); },
  crit: (t) => { tone('sine', 160, 45, t, 0.16, 0.8); tone('triangle', 1200, 1800, t, 0.12, 0.18); noise(t, 0.08, 0.3, 'highpass', 3000, 6000); },
  heavy: (t) => { tone('sine', 120, 38, t, 0.22, 0.9); noise(t, 0.14, 0.35, 'lowpass', 1600, 300); },
  hurt: (t, p) => { tone('square', 220, 110, t, 0.18, 0.12 + p * 0.1); noise(t, 0.1, 0.2, 'lowpass', 1200, 400); },
  dodge: (t) => noise(t, 0.22, 0.22, 'bandpass', 500, 1800, 0.8),
  pound: (t, p) => { tone('sine', 90, 30, t, 0.35, 0.9 + p * 0.1); noise(t, 0.3, 0.45, 'lowpass', 900, 120); },
  nitro: (t) => { tone('sawtooth', 160, 640, t, 0.35, 0.08); noise(t, 0.35, 0.15, 'bandpass', 600, 3000, 0.7); },
  dash: (t) => { tone('sine', 200, 60, t, 0.14, 0.6); noise(t, 0.1, 0.3, 'bandpass', 1200, 400); },
  parry: (t) => { tone('triangle', 1800, 1600, t, 0.35, 0.22); tone('sine', 2700, 2500, t, 0.25, 0.1); },
  block: (t) => { tone('square', 300, 180, t, 0.08, 0.12); noise(t, 0.06, 0.2, 'bandpass', 2000, 900); },
  lock: (t) => tone('sine', 880, 1320, t, 0.08, 0.12),
  unlock: (t) => tone('sine', 1320, 660, t, 0.08, 0.1),
  jump: (t) => tone('sine', 300, 600, t, 0.1, 0.08),
  fly: (t) => { tone('sawtooth', 120, 360, t, 0.4, 0.06); noise(t, 0.4, 0.12, 'bandpass', 400, 1400, 0.6); },
  slam: (t) => { tone('sine', 70, 28, t, 0.5, 1); noise(t, 0.45, 0.5, 'lowpass', 700, 90); },
  tell: (t) => tone('triangle', 420, 380, t, 0.16, 0.12),
  ko: (t) => { tone('sine', 520, 140, t, 0.3, 0.3); },
};

/* The zen garden score (/js/engine/zen.js) plays on every realm page too: this area's mood from the first press
   (the Sendlands' regions set their own, citadel/ambience.js), and every sound here reaches it by name — a hit
   raises the combat heat; a level-up, a pickup, a menu gets its gesture in key (names with no sound of their
   own here, like 'levelup', 'coin', 'open', play only that). The 🔊's music switch and mute all gate the score. */
let Zen = null;
import('/js/engine/zen.js').then((m) => {
  Zen = m.Zen;
  if (!Zen.mood) Zen.play(globalThis.REALM?.here?.area || 'fields', { intensity: 0.15 });
}).catch(() => {});

export function sfx(name, power = 0.5) {
  if (Zen) try { Zen.sound(name); } catch (e) {}
  if (!sfxOn() || !ctx || ctx.state !== 'running' || !SOUNDS[name]) return;
  try { SOUNDS[name](ctx.currentTime + 0.005, Math.max(0, Math.min(1, power))); } catch (e) { /* never let a sound stop the game */ }
}
