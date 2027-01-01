// The New Year fireworks heard: every shell's whistle and boom from where it is (3D sound, the further the later: sound
// needs a second for 343 m), crackle, the waterfall's hiss, ten ticks to midnight, and the show's own music in place of
// the world's (engine/music.js's band, which plays the themes of engine/audio/themes.js; Auld Lang Syne among them).
// Every sound is made here, none is a recording.
//
//   const H = createShowSound({ meta });   H.shell(e, where, S); H.act(t); H.stop()
import { MusicEngine, Music } from "../../engine/music.js";
import { Space, audioCore } from "../../sfx.js";
import { Chip } from "../sounds.js";
import { SEE } from "../../vr/see.js";
import { DOES, KIND, actAt, chance } from "./show.js";

const AIR = 343; // m/s
const MOST = 15; // (voices at once: the world's own sounds keep the rest of the 3D ring)

/** One made sound: f(data, rate, chance) fills it. */
function make(ctx, secs, f, seed) {
  const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * secs), ctx.sampleRate), d = b.getChannelData(0);
  f(d, ctx.sampleRate, chance(seed));
  let top = 1e-6;
  for (let i = 0; i < d.length; i++) top = Math.max(top, Math.abs(d[i]));
  const end = Math.min(d.length, Math.ceil(ctx.sampleRate * 0.05));
  for (let i = 0; i < d.length; i++) d[i] = (d[i] / top) * Math.min(1, (d.length - 1 - i) / end); // (to nothing at its end: no click)
  return b;
}
/** A shell's boom: the crack, the thump under it, its rumble, and the mountains giving it back twice. */
function boom(d, rate, R) {
  let low = 0, lower = 0, ph = 0;
  const dry = new Float32Array(d.length);
  for (let i = 0; i < d.length; i++) {
    const t = i / rate, x = R() * 2 - 1, a = 0.02 + 0.5 * Math.exp(-t * 26);
    low += a * (x - low);
    lower += 0.012 * (x - lower);
    ph += (2 * Math.PI * (31 + 62 * Math.exp(-t * 11))) / rate;
    dry[i] = Math.tanh(1.5 * (low * 2.2 * Math.exp(-t * 5) + Math.sin(ph) * 1.1 * Math.exp(-t * 4.2) + lower * 5 * Math.exp(-t * 1.5)) * Math.min(1, t * 700));
  }
  let soft = 0;
  for (let i = 0; i < d.length; i++) {
    const a = dry[i - Math.round(rate * 0.34)] ?? 0, b = dry[i - Math.round(rate * 0.79)] ?? 0;
    soft += 0.09 * (a * 0.34 + b * 0.22 - soft);
    d[i] = dry[i] + soft;
  }
}
/** Hundreds of small snaps, thick at first and thinning out. */
function crackle(d, rate, R) {
  const secs = d.length / rate;
  for (let t = 0.02; t < secs - 0.1; t += 0.002 + 0.02 * R() * (0.35 + (t / secs) * 1.6)) {
    const at = Math.floor(t * rate), long = Math.floor(rate * (0.002 + 0.006 * R())), g = (0.25 + 0.75 * R() ** 2) * (1 - (t / secs) * 0.6);
    for (let i = 0; i < long && at + i < d.length; i++) d[at + i] += (R() * 2 - 1) * g * (1 - i / long) ** 2;
  }
}
/** The way up: a dull thump from the ground and a whistle with its hiss. */
function lift(d, rate, R) {
  let ph = 0, hp = 0, last = 0;
  const secs = d.length / rate;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate, x = R() * 2 - 1;
    hp = 0.72 * (hp + x - last);
    last = x;
    ph += (2 * Math.PI * (720 + 1250 * (t / secs) ** 0.7 + 26 * Math.sin(t * 62))) / rate;
    const up = Math.min(1, t * 6) * Math.min(1, (secs - t) * 3);
    d[i] = Math.sin(2 * Math.PI * (70 - 30 * t) * t) * Math.exp(-t * 17) * 1.1 + hp * 0.13 * up + Math.sin(ph) * 0.085 * up * up;
  }
}
/** Falling sparks. */
function hiss(d, rate, R) {
  let hp = 0, last = 0;
  const secs = d.length / rate;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate, x = R() * 2 - 1;
    hp = 0.6 * (hp + x - last);
    last = x;
    d[i] = hp * (0.35 + 0.15 * Math.sin(t * 9) + (R() > 0.9992 ? 2.2 : 0)) * Math.min(1, t * 1.4) * Math.min(1, (secs - t) * 1.4);
  }
}

Chip.define("fwTick", (c, o, { n = 5 } = {}) => {
  Chip.voice(c, o, { type: "triangle", f0: n ? 523 + (10 - n) * 42 : 1318, d: n ? 0.16 : 0.7, g: 0.11 });
  Chip.voice(c, o, { f0: n ? 1046 + (10 - n) * 84 : 2637, d: n ? 0.07 : 0.5, g: 0.03 });
});

export function createShowSound({ meta }) {
  const kit = new Map(), busy = [];
  let band = null, act = null, tick = null, held = 0, gone = false;
  const LIST = [["boom0", 2.6, boom, 11], ["boom1", 2.9, boom, 23], ["boom2", 3.2, boom, 47], ["crackle", 1.7, crackle, 5], ["lift", 1.7, lift, 7], ["hiss", 4.4, hiss, 9]];
  /** One of them, made the first time it's wanted (a few ms each: index.js has them made ahead, one a frame). */
  function sound(ctx, name) {
    let b = kit.get(name);
    if (!b) {
      const [, secs, f, seed] = LIST.find((l) => l[0] === name);
      kit.set(name, (b = make(ctx, secs, f, seed)));
    }
    return b;
  }
  const head = { x: 0, y: 0, z: 0 };
  const away = (p) => {
    const e = meta.camera.matrixWorld.elements;
    (head.x = e[12]), (head.y = e[13]), (head.z = e[14]);
    return Math.hypot(p.x - head.x, p.y - head.y, p.z - head.z);
  };
  /** Plays `name` from `p` after `wait` s; false when too much is sounding already. */
  function from(name, p, { wait = 0, gain = 1, pitch = 1, ref = 120 }) {
    const c = audioCore();
    if (!c || c.ctx.state !== "running") return false;
    const t = c.ctx.currentTime;
    while (busy.length && busy[0] < t) busy.shift();
    if (busy.length >= MOST) return false;
    const b = sound(c.ctx, name), secs = b.duration / pitch + wait + 0.1, to = Space.out(p, { ref, range: 3000, rolloff: 0.9, secs });
    if (!to) return false;
    const s = c.ctx.createBufferSource(), g = c.ctx.createGain();
    s.buffer = b;
    s.playbackRate.value = pitch;
    g.gain.value = gain;
    s.connect(g);
    g.connect(to);
    s.start(t + 0.01 + wait);
    s.onended = () => g.disconnect();
    busy.push(t + secs);
    busy.sort((a, z) => a - z);
    return true;
  }
  let lastBoom = -1, together = 0, thump = 0;
  return {
    /** Makes the next sound that isn't made yet; true while there is one (index.js: one a frame). */
    ready() {
      const c = audioCore(), n = c && LIST.find((l) => !kit.has(l[0]));
      if (n) sound(c.ctx, n[0]);
      return Boolean(n);
    },
    /** A shell is lit (sky.js): its way up now, its burst when it gets there. */
    shell(e, p, S) {
      if (gone) return;
      if (S.kind === KIND.fall || S.kind === KIND.fountain) return void (S.kind === KIND.fall && from("hiss", p, { gain: 0.16, ref: 60 }));
      const d = away(p), late = d / AIR, near = d < 420;
      if (S.kind === KIND.flyer) return void from("lift", p, { gain: 0.3, pitch: 0.6, wait: late });
      if (near && e.rise > 0.9 && e.seed < 0.62) from("lift", { x: e.from[0], y: p.y * 0.4, z: e.from[2] }, { gain: 0.2 + 0.12 * e.seed, pitch: 1.7 / e.rise / (0.9 + e.seed * 0.4) });
      // (many at once sound as one, a little louder: three at most in a tenth of a second)
      const at = e.at + late;
      if (at - lastBoom < 0.1) {
        if (++together > 2) return;
      } else (together = 0), (lastBoom = at);
      from(`boom${Math.floor(e.seed * 3)}`, p, { wait: e.rise + late, gain: (0.35 + 0.5 * S.loud) * Math.min(1.25, 0.6 + e.size / 110), pitch: Math.max(0.6, 1.24 - e.size / 190) });
      // (in a headset a big one is felt too, softly, as it's heard: one a second at most)
      if (SEE.feel && e.pri === 0 && at + e.rise - thump > 1) {
        thump = at + e.rise;
        setTimeout(() => !gone && SEE.feel?.("firework", { k: Math.min(1, 1.1 - d / 900) }), (e.rise + late) * 1000);
      }
      if (S.does & DOES.crackle) from("crackle", p, { wait: e.rise + late + S.life * 0.4, gain: 0.42, ref: 90 });
    },
    /** Each frame, with the show's second: the music of its part, the ticks to midnight, the world's own music kept down. */
    act(t) {
      const c = audioCore();
      if (gone || !c) return;
      if (t - held > 2 || t < held) (held = t), Music.duck(true, { depth: 0, ms: 900 }); // (a story's talk may have let it up again)
      const n = t >= 50 && t < 61 ? 60 - Math.floor(t) : null;
      if (n !== tick) (tick = n), n !== null && n <= 10 && n >= 0 && Chip.play("fwTick", { n });
      const a = actAt(t);
      if (a === act) return;
      act = a;
      if (!band) band = new MusicEngine(c.ctx, c.music, { seed: 2027, cap: 48 });
      if (a.music) band.play(a.music[0], { intensity: a.music[1], fadeMs: a.id === "midnight" ? 120 : 900 });
      else band.stop({ fadeMs: 9000 });
    },
    /** A hidden tab is silent. */
    gate(open) {
      band?.setGate(open);
    },
    stop() {
      if (gone) return;
      gone = true;
      band?.stop({ fadeMs: 1200 });
      Music.duck(false, { ms: 2500 });
    },
  };
}
