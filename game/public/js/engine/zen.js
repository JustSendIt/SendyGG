// The zen garden score, played (audio/zen-score.js composes it). Web Audio only, no samples and no recordings:
// the koto, the shamisen, the low koto and the harp are Karplus–Strong strings rendered once into short buffers and
// replayed at pitch, the celesta a few sine partials rendered the same way; the shakuhachi is one breathing voice
// per phrase (an oscillator, its breath noise, a vibrato that comes in late); the shime, the temple bell, the rin,
// the wood block, the bamboo knocker and water drops are a few oscillators each. The world around the music goes out
// with the game's sounds (heard with the music off, silent with the sounds off): a brook and the wind (two looping
// noise beds) and two birds by day, an owl by night, as the mood's place has them. The orchestra is a set of standing voices built once while the score plays, so its notes make
// nothing: four bowed strings in one section (their chords glide from one to the next, the section swells and
// settles), the strings' ground (the binaural pair), two horns, a woodwind, the sub, one drum (the soft kick, or the
// taiko) and the brushes (a noise stroke). A 100 ms timer books everything 0.5 s ahead of the audio clock, a voice cap
// drops the least needed notes, and it all ends in sfx.js's music bus (the Music slider, the Sound switch, the
// limiter). Silent before the first press, in hidden tabs, with the 🔊's music switch off or mute all, and under the
// motion pause.
//
// Calm by design (owner, 2026-11-30: "more peaceful and down tempo … not so much high pitch"): slow tempos, long
// silences, darker strings, every voice rising from silence over 8 ms or more, at most a few notes starting together,
// and the whole score through a gentle compressor and a low-pass at 3.2 kHz (a high-pass at 45 Hz spares small
// speakers). Under it runs the chakra journey: the score's key moves through the seven traditional chakra notes, C for
// the root up to B for the crown, a few minutes each. Since 2026-12-06 ("more symphonic … a low tempo downbeat … more
// quiet and subtle … the binaural beats seamlessly into the music") the strings and a slow downbeat play under the
// garden, everything a little quieter, and the binaural beat is the strings' own ground: the tonic an octave down,
// swelling with them, a few hertz apart in each ear (4 to 7.8 Hz; best with headphones); off, both ears hear the same
// note and nothing else changes. Calming, meditative music only.
//
//   Zen.play(name, { intensity, place, fadeMs })   a mood: any old theme, Universe region, realm area or Sendlands region
//   Zen.setIntensity(0..2)                         calm … combat (hits raise it themselves, and it settles back)
//   Zen.sound(name)                                every game sound name: a gesture in key, or combat heat
//   Zen.gesture(kind) · Zen.sting(name)            touch, open, close, gather, build, triumph, quest, chapter, victory …
//   Zen.setDaylight(0..1)                          the world's sun (else this device's clock)
//   Zen.setBinaural(on) · Zen.binaural             the binaural beat on the strings' ground (kept on this device)
//   Zen.duck(on, { depth, ms }) · Zen.stop() · Zen.info()
import { ZenComposer, moodFor, kindOf, STING_KIND, GESTURE_GAP, MOODS, chakraAt, binaural } from "./audio/zen-score.js";
import { hallIR } from "./audio/drums.js";
import { audioCore, whenUnlocked, onGate, musicOn, sfxOn, onSound } from "../sfx.js";
import { hzOf as hz } from "../helpers.js";

const PHONE = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
const LOOK = 0.5; // seconds booked ahead of the clock (a busy frame on a phone can hold the timer that long)
const TICK = 100; // ms between bookings
const TRIM = 1.2; // the score sits well under the effects; its peaks stay under the first score's (−19 dBFS at full sliders)
// Each voice's level (the orchestra's are its standing voices' peaks; the garden sits a little lower than it did, under
// the strings, so the whole is quieter than the calm pass: zen-render-steps.js measures it)
const LEVEL = { koto: 0.2, shamisen: 0.14, bass: 0.22, flute: 0.12, taiko: 0.28, shime: 0.06, bell: 0.1, rin: 0.04, wood: 0.07, tok: 0.08, drip: 0.025, harp: 0.13, celesta: 0.05, pad: 0.07, horn: 0.05, reed: 0.036, sub: 0.025, kick: 0.12, brush: 0.036 };
const PRIO = { bell: 3, flute: 3, taiko: 3, bass: 2, rin: 2, wood: 2, tok: 2, koto: 1, shamisen: 1, shime: 1, harp: 1, celesta: 1, drip: 0 };
const BED = { water: 0.04, wind: 0.05, bird: 0.006, owl: 0.012 }; // the world around the music (the game sounds' bus)
const BIN = 0.018; // each ear's share of the strings' ground at its swell (it skips the trim, the reverb and the compressor)
const ATTACK = 0.012; // no voice starts faster than this: a pluck's edge without the click
const BUNCH = 3; // notes allowed to start within 50 ms of each other; more are eased apart

const PANS = [-0.6, -0.3, 0, 0.3, 0.6];
// Strings: ring time at D4 (t60, seconds), how bright the pluck, where it is plucked, the loop's smoothing, sawari buzz.
const STR = {
  koto: { t60: 3.4, bright: 0.34, pick: 0.2, s: 0.5, buzz: 0 },
  shamisen: { t60: 1.4, bright: 0.55, pick: 0.12, s: 0.47, buzz: 0.2 },
  bass: { t60: 4.5, bright: 0.25, pick: 0.22, s: 0.5, buzz: 0 },
  harp: { t60: 4.2, bright: 0.2, pick: 0.28, s: 0.5, buzz: 0 },
};
// The celesta's partials: [ratio, level, t60 s].
const CHIME = [[1, 1, 1.8], [2, 0.06, 0.7], [3, 0.035, 0.35], [4.07, 0.07, 0.25]];
const byAt = (a, b) => a.at - b.at;

/** A wave from harmonic levels [h1, h2, …] (the standing voices' timbres). */
const wave = (ctx, h) => ctx.createPeriodicWave(new Float32Array(h.length + 1), new Float32Array([0, ...h]));

/**
 * A Karplus–Strong string at about `midi`, rendered once: { buf, f } (f = the exact pitch it sounds). At 24 kHz:
 * half the work and memory of 48 kHz, and still bright to 12 kHz.
 */
function ksBuffer(ctx, kind, midi) {
  const p = STR[kind];
  const sr = 24000;
  const N = Math.max(4, Math.round(sr / hz(midi) + p.s));
  const f = sr / (N - p.s);
  const t60 = p.t60 * Math.pow(294 / f, 0.35);
  const len = Math.floor(sr * Math.min(4.5, t60 * 1.05));
  const loss = Math.pow(10, -3 / (f * t60));
  const line = new Float32Array(N);
  let lp = 0;
  let mean = 0;
  for (let i = 0; i < N; i++) {
    lp += p.bright * (Math.random() * 2 - 1 - lp);
    line[i] = lp;
    mean += lp / N;
  }
  const P = Math.max(1, Math.round(N * p.pick));
  const raw = line.map((x) => x - mean);
  let peak = 1e-6;
  for (let i = 0; i < N; i++) {
    line[i] = raw[i] - 0.8 * raw[(i - P + N) % N]; // the pluck position
    peak = Math.max(peak, Math.abs(line[i]));
  }
  for (let i = 0; i < N; i++) line[i] *= 0.9 / peak;
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  const fade = Math.floor(sr * 0.03);
  for (let i = 0, k = 0; i < len; i++) {
    const k1 = k + 1 === N ? 0 : k + 1;
    const a = line[k];
    let y = loss * ((1 - p.s) * a + p.s * line[k1]);
    if (p.buzz && y > 0.3) y = 0.3 + (y - 0.3) * (1 - p.buzz); // sawari: the string buzzes against the nut
    d[i] = i > len - fade ? a * ((len - i) / fade) : a;
    line[k] = y;
    k = k1;
  }
  return { buf, f };
}

/** The celesta at about `midi`, rendered once like a string: { buf, f }. */
function chimeBuffer(ctx, midi) {
  const sr = 24000;
  const f = hz(midi);
  const len = Math.floor(sr * 2.6);
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  const fade = Math.floor(sr * 0.03);
  for (const [r, a, t60] of CHIME) {
    if (f * r > sr / 2.2) continue;
    const w = (2 * Math.PI * f * r) / sr;
    const k = Math.pow(10, -3 / (t60 * sr));
    for (let i = 0, g = a; i < len; i++, g *= k) d[i] += g * Math.sin(w * i);
  }
  for (let i = len - fade; i < len; i++) d[i] *= (len - i) / fade;
  return { buf, f };
}

export class ZenPlayer {
  /** opts.phone: the phone tier (fewer voices, a darker top, a smaller hall, centred strings); by default this device's. */
  constructor(ctx, dest, opts = {}) {
    this.ctx = ctx;
    this.phone = opts.phone ?? PHONE;
    this.cap = this.phone ? 16 : 26; // voices at once (the orchestra's standing voices aren't counted: they never multiply)
    this.mute = null; // a Set of instruments to leave out (offline checks: game/tools/zen-render-steps.js)
    this.comp = new ZenComposer({ seed: (Math.random() * 2 ** 31) >>> 0 });
    this.strings = new Map();
    this.chimes = new Map();
    this.queue = [];
    this.live = [];
    this.nextAt = 0;
    this.base = 0; // intensity the game asked for
    this.heat = 0; // combat heat from hits, settling back
    this.gated = false;
    this.timer = null;
    this.lastGesture = {};
    this.stats = { phrases: 0, events: 0, gestures: 0, dropped: 0, late: 0, last: null };
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(dest);
    // the world around the music (water, wind, birds) goes out with the game's sounds: heard with the music off too,
    // and silent with the game sounds off (opts.ambience: sfx.js's game-sounds bus)
    this.nature = ctx.createGain();
    this.nature.gain.value = 0;
    this.nature.connect(opts.ambience ?? dest);
    this.natOpen = false;
    this.duckG = ctx.createGain();
    this.duckG.connect(this.out);
    const trim = ctx.createGain();
    trim.gain.value = TRIM;
    // a gentle compressor (gentler since 2026-12-06: less of the automatic make-up gain, so quieter, and less
    // squeezed), then nothing under 45 Hz (small speakers rattle) and nothing shrill over 3.2 kHz
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 14;
    comp.ratio.value = 2;
    comp.attack.value = 0.012;
    comp.release.value = 0.35;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 45;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = this.phone ? 2800 : 3200;
    lp.Q.value = 0.5;
    trim.connect(comp);
    comp.connect(hp);
    hp.connect(lp);
    lp.connect(this.duckG);
    const rev = ctx.createConvolver();
    rev.buffer = hallIR(ctx, this.phone ? 1.5 : 2.8, 0x2e7);
    const revOut = ctx.createGain();
    revOut.gain.value = 0.7;
    rev.connect(revOut);
    revOut.connect(trim);
    const drySend = ctx.createGain();
    drySend.gain.value = 0.18;
    drySend.connect(rev);
    const wetSend = ctx.createGain();
    wetSend.gain.value = 0.6;
    wetSend.connect(rev);
    this.pans = PANS.map((x) => {
      const mk = (send) => {
        const p = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
        if (p.pan) p.pan.value = x;
        p.connect(trim);
        p.connect(send);
        return p;
      };
      return { dry: mk(drySend), wet: mk(wetSend) };
    });
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.noise = nb;
    const im = new Float32Array([0, 1, 0.24, 0.16, 0.05, 0.035, 0.012]);
    this.fluteWave = ctx.createPeriodicWave(new Float32Array(im.length), im);
    // the standing voices' timbres: a bowed string (a soft saw), a horn (strong low partials), a clarinet's low register
    // (odd partials), and the sub (a sine with a touch of its twelfth, so small speakers hint at it)
    this.waves = {
      bow: wave(ctx, Array.from({ length: 18 }, (_, i) => Math.pow(i + 1, -1.15) * (i % 2 ? 0.85 : 1))),
      horn: wave(ctx, [1, 0.65, 0.45, 0.3, 0.18, 0.1, 0.06, 0.03]),
      reed: wave(ctx, [1, 0.06, 0.45, 0.04, 0.22, 0.02, 0.1, 0.01, 0.04]),
      sub: wave(ctx, [1, 0, 0.12]),
    };
    this.beds = null;
    this.orch = null;
    this.j = null; // where the chakra journey is
    this.onsets = [];
    this.binaural = store("zen.binaural") !== "off";
    this.depthMin = Number(store("zen.minutes")) || 0;
    this.playedMs = 0;
    this.warm();
  }

  get intensity() {
    return Math.min(2, Math.max(this.base, this.heat));
  }

  bus(pan = 0, wet = false) {
    const i = Math.max(0, Math.min(4, Math.round((pan + 0.6) / 0.3)));
    return wet ? this.pans[i].wet : this.pans[i].dry;
  }

  /** Eases a note's start apart from others starting with it (at most BUNCH in any 50 ms): its new start time. */
  space(t) {
    const o = this.onsets;
    let n = 0;
    for (let i = 0; i < o.length; i++) if (o[i] > t - 1) o[n++] = o[i];
    o.length = n;
    let at = t;
    for (let near = BUNCH; near >= BUNCH; at += 0.06) {
      near = 0;
      for (let i = 0; i < n; i++) if (Math.abs(o[i] - at) < 0.05) near++;
      if (near < BUNCH) break;
    }
    o.push(at);
    return at;
  }

  /** A voice may start unless the cap is reached (the bells, the flute and the drums get a little more room). */
  room(inst, end) {
    const now = this.ctx.currentTime;
    const CAP = this.cap;
    if (this.live.length > CAP / 2) {
      let n = 0;
      for (let i = 0; i < this.live.length; i++) if (this.live[i] > now) this.live[n++] = this.live[i];
      this.live.length = n;
    }
    const pr = PRIO[inst] ?? 1;
    if (this.live.length >= CAP + (pr >= 3 ? 4 : 0) || (pr === 0 && this.live.length >= CAP * 0.7)) {
      this.stats.dropped++;
      return false;
    }
    this.live.push(end);
    return true;
  }

  /** The string buffer nearest `midi` (one every 6 semitones, so no note is replayed more than 3 semitones off). */
  ks(kind, midi) {
    const grid = 38 + 6 * Math.round((midi - 38) / 6);
    const key = `${kind}${grid}`;
    if (!this.strings.has(key)) this.strings.set(key, ksBuffer(this.ctx, kind, grid));
    return this.strings.get(key);
  }

  /** Renders the strings the score plays most while the page is idle, one at a time, so a first note never costs a frame. */
  warm() {
    const todo = [["koto", 62], ["koto", 68], ["koto", 74], ["bass", 50], ["bass", 56], ["harp", 56], ["harp", 62], ["harp", 68], ["koto", 80], ["harp", 74], ["shamisen", 62], ["shamisen", 68], ["koto", 86]];
    const idle = globalThis.requestIdleCallback ?? ((fn) => setTimeout(fn, 200));
    const next = () => {
      const job = todo.shift();
      if (!job) return;
      try {
        this.ks(...job);
      } catch {}
      idle(next);
    };
    idle(next);
  }

  /** The celesta's buffer nearest `midi` (the same grid as the strings). */
  chime(midi) {
    const grid = 38 + 6 * Math.round((midi - 38) / 6);
    if (!this.chimes.has(grid)) this.chimes.set(grid, chimeBuffer(this.ctx, grid));
    return this.chimes.get(grid);
  }

  celesta(t0, e) {
    const ctx = this.ctx;
    const t = this.space(t0);
    const { buf, f } = this.chime(e.midi);
    const rate = hz(e.midi) / f;
    const end = t + Math.min(buf.duration / rate, e.dur);
    if (!this.room("celesta", end)) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime((e.vel ?? 0.4) * LEVEL.celesta, t + ATTACK);
    g.gain.setTargetAtTime(0, Math.max(t + 0.1, end - 0.4), 0.1);
    src.connect(g);
    g.connect(this.bus(e.pan, true));
    src.start(t);
    src.stop(end + 0.4);
  }

  string(kind, t0, e) {
    const ctx = this.ctx;
    const t = this.space(t0);
    const { buf, f } = this.ks(kind, e.midi);
    const rate = hz(e.midi) / f;
    const end = t + Math.min(buf.duration / rate, e.dur + (kind === "shamisen" ? 0.35 : 1.4));
    if (!this.room(kind, end)) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.setValueAtTime(rate, t);
    if (e.bend) {
      const at = t + Math.min(e.dur * 0.4, 0.5);
      src.playbackRate.setValueAtTime(rate, at);
      src.playbackRate.linearRampToValueAtTime(rate * Math.pow(2, e.bend / 12), at + 0.16);
    }
    const g = ctx.createGain();
    const pk = (e.vel ?? 0.5) * LEVEL[kind] * (e.harmonic ? 0.5 : 1);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(pk, t + ATTACK);
    g.gain.setTargetAtTime(0, Math.max(t + 0.1, end - 0.4), 0.12);
    src.connect(g);
    g.connect(this.bus(e.pan, true));
    src.start(t);
    src.stop(end + 0.5);
  }

  click(t, pk, f, tau, pan, type = "highpass") {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const fl = ctx.createBiquadFilter();
    fl.type = type;
    fl.frequency.value = f;
    if (type === "bandpass") fl.Q.value = 3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(pk, t + 0.008);
    g.gain.setTargetAtTime(0, t + 0.009, Math.max(tau, 0.02));
    s.connect(fl);
    fl.connect(g);
    g.connect(this.bus(pan));
    s.start(t, Math.random() * 1.5);
    s.stop(t + Math.max(tau, 0.02) * 9 + 0.03);
  }

  /** One sine (or triangle) that drops in pitch: taiko, shime, wood block, bamboo, drops. */
  thump(t0, f0, f1, drop, pk, tau, pan, type = "sine", wet = false) {
    const ctx = this.ctx;
    const t = this.space(t0);
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + drop);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(pk, t + ATTACK);
    g.gain.setTargetAtTime(0, t + ATTACK + 0.002, tau);
    o.connect(g);
    g.connect(this.bus(pan, wet));
    o.start(t);
    o.stop(t + ATTACK + tau * 9 + 0.03);
  }

  flute(t, e) {
    const ctx = this.ctx;
    const end = t + e.dur;
    if (!this.room("flute", end + 0.8)) return;
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(this.fluteWave);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 4.6 + Math.random() * 1.2;
    const vib = ctx.createGain();
    vib.gain.value = 0;
    lfo.connect(vib);
    vib.connect(osc.frequency);
    const tone = ctx.createGain();
    tone.gain.value = 0;
    osc.connect(tone);
    const air = ctx.createBufferSource();
    air.buffer = this.noise;
    air.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 9;
    const breath = ctx.createGain();
    breath.gain.value = 0;
    air.connect(bp);
    bp.connect(breath);
    const out = this.bus(e.pan, true);
    tone.connect(out);
    breath.connect(out);
    let prev = null;
    for (const n of e.notes) {
      const tn = t + n.t;
      const f = hz(n.midi);
      const pk = LEVEL.flute * (n.vel ?? 0.6);
      // meri-kari: the note bends up into place, or glides on from the last one
      if (prev !== null && Math.random() < 0.35) osc.frequency.setValueAtTime(prev, tn);
      else osc.frequency.setValueAtTime(f * (prev === null ? 0.94 : 0.97), tn);
      osc.frequency.setTargetAtTime(f, tn, prev === null ? 0.07 : 0.04);
      bp.frequency.setValueAtTime(f, tn);
      tone.gain.setTargetAtTime(pk, tn, prev === null ? 0.12 : 0.04);
      tone.gain.setTargetAtTime(pk * 0.72, tn + n.dur * 0.55, n.dur * 0.3);
      if (n.dur > 0.25) tone.gain.setTargetAtTime(pk * 0.42, tn + n.dur - 0.07, 0.025);
      breath.gain.setTargetAtTime(pk * 0.55, tn, 0.04); // the breath's attack, soft
      breath.gain.setTargetAtTime(pk * 0.22, tn + 0.12, 0.1);
      vib.gain.setTargetAtTime(0, tn, 0.02);
      if (n.dur > 0.8) vib.gain.setTargetAtTime(f * 0.011, tn + n.dur * 0.45, n.dur * 0.15);
      prev = f;
    }
    tone.gain.setTargetAtTime(0, end, 0.13);
    breath.gain.setTargetAtTime(0, end, 0.09);
    for (const s of [osc, lfo, air]) {
      s.start(t);
      s.stop(end + 1);
    }
  }

  bell(t, e, small) {
    const ctx = this.ctx;
    const f = hz(e.midi);
    // a temple bell's beating hum and inharmonic partials; the rin is a small singing bowl
    const parts = small
      ? [[1, 1, 4], [1.004, 0.6, 4.2], [2.71, 0.35, 2.2], [5.12, 0.14, 1]]
      : [[1, 1, 9], [1.0035, 0.7, 9], [2, 0.42, 6], [2.76, 0.34, 4.5], [4.07, 0.18, 2.5], [5.4, 0.1, 1.4]];
    const long = parts[0][2] * 1.1;
    if (!this.room(small ? "rin" : "bell", t + long)) return;
    const sum = ctx.createGain();
    sum.gain.value = (e.vel ?? 0.6) * LEVEL[small ? "rin" : "bell"];
    sum.connect(this.bus(e.pan, true));
    for (const [r, a, t60] of PHONE ? parts.slice(0, 4) : parts) {
      const o = ctx.createOscillator();
      o.frequency.value = f * r;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(a, t + 0.02);
      g.gain.setTargetAtTime(0, t + 0.02, t60 / 6.9);
      o.connect(g);
      g.connect(sum);
      o.start(t);
      o.stop(t + t60 * 1.1);
    }
    if (!small) this.click(t, sum.gain.value * 0.5, 300, 0.06, e.pan, "lowpass"); // the wooden beam, felt more than heard
  }

  /** Plays an event at `t`; `once`: a gesture (its drum is a one-shot, so the score's booked downbeat stays as it is). */
  voice(t, e, once = false) {
    if (this.mute?.has(e.inst)) return;
    this.stats.events++;
    try {
      switch (e.inst) {
        case "koto":
        case "shamisen":
        case "bass":
        case "harp":
          return this.string(e.inst, t, e);
        case "celesta":
          return this.celesta(t, e);
        case "pad":
          return this.pad(t, e);
        case "horn":
          return this.horn(t, e);
        case "reed":
          return this.reed(t, e);
        case "sub":
          return this.sub(t, e);
        case "kick":
          return this.drum(t, e, false);
        case "brush":
          return this.brush(t, e);
        case "flute":
          return this.flute(t, e);
        case "bell":
          return this.bell(t, e, false);
        case "rin":
          return this.bell(t, e, true);
        case "taiko":
          if (!once) return this.drum(t, e, true);
          if (!this.room("taiko", t + 0.8)) return;
          return this.thump(t, 104, 50, 0.3, LEVEL.taiko * e.vel, 0.18, 0);
        case "shime":
          if (!this.room("shime", t + 0.2)) return;
          return this.thump(t, 300, 220, 0.08, LEVEL.shime * e.vel, 0.05, e.pan);
        case "wood":
          if (!this.room("wood", t + 0.2)) return;
          return this.thump(t, 430 + Math.random() * 90, 380, 0.05, LEVEL.wood * e.vel, 0.04, e.pan, "sine", true);
        case "tok": // the bamboo knocker tips: water swells, then the knock
          if (!this.room("tok", t + 0.3)) return;
          this.swell(t + 0.1);
          return this.thump(t, 400, 340, 0.06, LEVEL.tok * e.vel, 0.06, e.pan, "sine", true);
        case "drip":
          if (!this.room("drip", t + 0.2)) return;
          return this.thump(t, hz(e.midi), hz(e.midi) * 1.25, 0.08, LEVEL.drip * e.vel, 0.08, e.pan, "sine", true);
      }
    } catch {
      /* never let a note stop the game */
    }
  }

  // --- the orchestra's standing voices ---------------------------------------------------------------------------

  /**
   * Builds the standing voices once (they play silent until a note moves them; bedsOff takes them down): the strings
   * (four bowed voices spread across the stage into one section: its swell and its brightness),
   * the strings' ground (the binaural pair, one ear each, straight out: no pan, reverb or compressor may blend the
   * ears), two horns, the woodwind, the sub, the drum and the brushes.
   */
  orchestra() {
    if (this.orch) return this.orch;
    const ctx = this.ctx;
    const W = this.waves;
    const srcs = [];
    const outs = [];
    const osc = (shape, to) => {
      const o = ctx.createOscillator();
      if (typeof shape === "string") o.type = shape;
      else o.setPeriodicWave(shape);
      o.frequency.value = 110;
      if (to) o.connect(to);
      srcs.push(o);
      return o;
    };
    const gain = (v, to) => {
      const g = ctx.createGain();
      g.gain.value = v;
      if (to) g.connect(to);
      return g;
    };
    const filter = (type, f, q, to) => {
      const b = ctx.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      b.connect(to);
      return b;
    };
    const vib = osc("sine");
    vib.frequency.value = 5.1;
    // the strings, each voice a little apart from the others in tune and across the stage, into one section heard
    // through a dark filter and a bright one: the swell crossfades them (fixed filters cost a third of moving ones)
    const sec = gain(1, this.bus(0, true));
    outs.push(sec);
    const dark = gain(0, sec);
    const bright = gain(0, sec);
    const mix = gain(1);
    mix.connect(filter("lowpass", 650, 0.5, dark));
    mix.connect(filter("lowpass", 1700, 0.5, bright));
    const strings = [[-5, -0.5], [4, 0.45], [-2, -0.2], [6, 0.25]].map(([cents, x]) => {
      // (on a phone, one centred section: mono filters do half the work)
      let to = mix;
      if (!this.phone && ctx.createStereoPanner) {
        to = ctx.createStereoPanner();
        to.pan.value = x;
        to.connect(mix);
      }
      const g = gain(0.25, to);
      const o = osc(W.bow, g);
      o.detune.value = cents;
      return { o, g, m: null };
    });
    // the ground
    const merge = ctx.createChannelMerger(2);
    const groundG = gain(0, this.duckG);
    outs.push(groundG);
    merge.connect(groundG);
    const L = osc("sine");
    L.connect(merge, 0, 0);
    const R = osc("sine");
    R.connect(merge, 0, 1);
    // the horns, soft and round (each its gain first, so the filter rests when they do)
    const hornOut = gain(1, this.bus(-0.15, true));
    outs.push(hornOut);
    const hornLp = filter("lowpass", 620, 0.7, hornOut);
    const horns = [0, 1].map(() => {
      const g = gain(0, hornLp);
      return { o: osc(W.horn, g), g, until: 0 };
    });
    // the woodwind (its vibrato comes in late on long notes)
    const reedOut = gain(1, this.bus(0.3, true));
    outs.push(reedOut);
    const reedG = gain(0, filter("lowpass", 1500, 0.5, reedOut));
    const reedVib = gain(0);
    vib.connect(reedVib);
    const reedO = osc(W.reed, reedG);
    reedVib.connect(reedO.detune);
    // the sub and the drum, dry
    const subG = gain(0, this.bus(0, false));
    const drumG = gain(0, this.bus(0, false));
    outs.push(subG, drumG);
    const subO = osc(W.sub, subG);
    const drumO = osc("sine", drumG);
    // the brushes: noise through a soft band (the stroke's gain first, so the filters rest between strokes)
    const brushOut = gain(1, this.bus(0.15, true));
    outs.push(brushOut);
    const brushBp = filter("bandpass", 1000, 0.8, filter("lowpass", 2400, 0.5, brushOut));
    const brushG = gain(0, brushBp);
    const air = ctx.createBufferSource();
    air.buffer = this.noise;
    air.loop = true;
    srcs.push(air);
    air.connect(brushG);
    const now = ctx.currentTime;
    for (const x of srcs) x.start(now);
    this.orch = {
      srcs,
      outs,
      dark,
      bright,
      strings,
      groundG,
      L,
      R,
      ground: null,
      beat: null,
      horns,
      reed: { o: reedO, g: reedG, vib: reedVib },
      sub: { o: subO, g: subG, until: 0 },
      drum: { o: drumO, g: drumG },
      brush: { bp: brushBp, g: brushG },
    };
    return this.orch;
  }

  orchestraOff() {
    const o = this.orch;
    if (!o) return;
    this.orch = null;
    for (const x of o.srcs) {
      try {
        x.stop();
      } catch {}
    }
    for (const x of o.outs) x.disconnect();
  }

  /** Every standing voice down to silence over about `tau` × 3 seconds. */
  orchestraQuiet(tau) {
    const o = this.orch;
    if (!o) return;
    const now = this.ctx.currentTime;
    for (const g of [o.dark.gain, o.bright.gain, o.groundG.gain, o.horns[0].g.gain, o.horns[1].g.gain, o.reed.g.gain, o.sub.g.gain]) {
      g.cancelScheduledValues(now);
      g.setTargetAtTime(0, now, tau);
    }
  }

  /**
   * The strings move to a chord: each voice glides to its note (the bow lifts a little as it changes), one after
   * another; the section swells to its peak and settles, brighter as it swells (the bright filter's share rises); the
   * ground swells with them. A new
   * ground (the key moved) fades out, retunes and comes back, the binaural pair on it.
   */
  pad(t, e) {
    const o = this.orchestra();
    const v = e.chord;
    for (let i = 0; i < o.strings.length; i++) {
      const s = o.strings[i];
      const m = i < v.length ? v[i] : v[i - v.length] + 12;
      if (m === s.m) continue;
      const at = t + 0.07 * i;
      s.g.gain.cancelScheduledValues(at);
      s.g.gain.setTargetAtTime(0.13, at, 0.03);
      s.g.gain.setTargetAtTime(0.25, at + 0.12, 0.2);
      s.o.frequency.cancelScheduledValues(at);
      s.o.frequency.setTargetAtTime(hz(m), at + 0.04, s.m === null ? 0.002 : 0.07);
      s.m = m;
    }
    const pk = LEVEL.pad * e.vel;
    const sw = e.swell ?? 0.5;
    const d = e.dur;
    const g = o.dark.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(pk * (0.75 - 0.3 * sw), t, 0.8);
    g.setTargetAtTime(pk, t + d * 0.2, d * 0.12);
    g.setTargetAtTime(pk * (0.55 - 0.15 * sw), t + d * 0.6, d * 0.15);
    const b = o.bright.gain;
    b.cancelScheduledValues(t);
    b.setTargetAtTime(pk * 0.2 * e.vel, t, 0.8);
    b.setTargetAtTime(pk * (0.2 + 0.5 * e.vel * sw), t + d * 0.2, d * 0.12);
    b.setTargetAtTime(pk * 0.12, t + d * 0.6, d * 0.15);
    // the ground
    const G = o.groundG.gain;
    const gb = BIN * (0.75 + 0.25 * e.vel);
    G.cancelScheduledValues(t);
    let t1 = t;
    if (e.ground !== o.ground || e.beat !== o.beat) {
      const first = o.ground === null;
      o.ground = e.ground;
      o.beat = e.beat;
      if (!first) {
        G.setTargetAtTime(0, t, 0.45);
        t1 = t + 2.2;
      }
      this.tuneGround(t1 - (first ? 0 : 0.1), 0.02);
      G.setTargetAtTime(gb * 0.85, t1, first ? 2.5 : 1.2);
    } else G.setTargetAtTime(gb * 0.85, t, 0.8);
    G.setTargetAtTime(gb, Math.max(t1 + 0.5, t + d * 0.2), d * 0.12);
    G.setTargetAtTime(gb * 0.8, Math.max(t1 + 1, t + d * 0.6), d * 0.15);
  }

  /** The binaural pair to the ground (or both ears to the ground itself, the beat off) from `t`. */
  tuneGround(t, tau) {
    const o = this.orch;
    if (!o || o.ground === null) return;
    const [l, r] = binaural(o.ground, o.beat, this.binaural);
    for (const [osc, f] of [[o.L, l], [o.R, r]]) {
      osc.frequency.cancelScheduledValues(t);
      osc.frequency.setTargetAtTime(f, t, tau);
    }
  }

  /** The horns swell in on their notes (one or two) and fade before the chord ends. */
  horn(t, e) {
    const o = this.orchestra();
    const pk = LEVEL.horn * e.vel;
    for (let i = 0; i < o.horns.length; i++) {
      const h = o.horns[i];
      const m = e.chord[i];
      h.g.gain.cancelScheduledValues(t);
      if (m === undefined) {
        h.g.gain.setTargetAtTime(0, t, 0.4);
        continue;
      }
      h.o.frequency.cancelScheduledValues(t);
      h.o.frequency.setTargetAtTime(hz(m), t, t < h.until ? 0.08 : 0.002);
      h.g.gain.setTargetAtTime(pk * (i ? 0.7 : 1), t, 0.5 + 0.3 * i);
      h.g.gain.setTargetAtTime(0, t + e.dur * 0.65, e.dur * 0.12);
      h.until = t + e.dur;
    }
  }

  /** A woodwind line, legato: each note glides on from the last, a little lift between, vibrato late on long ones. */
  reed(t, e) {
    const R = this.orchestra().reed;
    const fq = R.o.frequency;
    const g = R.g.gain;
    const vb = R.vib.gain;
    fq.cancelScheduledValues(t);
    g.cancelScheduledValues(t);
    vb.cancelScheduledValues(t);
    let first = true;
    for (const n of e.notes) {
      const tn = t + n.t;
      const pk = LEVEL.reed * (n.vel ?? 0.6);
      fq.setTargetAtTime(hz(n.midi), tn, first ? 0.003 : 0.03);
      g.setTargetAtTime(pk, tn, first ? 0.07 : 0.03);
      g.setTargetAtTime(pk * 0.78, tn + n.dur * 0.5, n.dur * 0.3);
      if (n.dur > 0.4) g.setTargetAtTime(pk * 0.55, tn + n.dur - 0.08, 0.025);
      vb.setTargetAtTime(0, tn, 0.05);
      if (n.dur > 1) vb.setTargetAtTime(9, tn + n.dur * 0.45, n.dur * 0.15);
      first = false;
    }
    g.setTargetAtTime(0, t + e.dur, 0.18);
    vb.setTargetAtTime(0, t + e.dur, 0.2);
  }

  /** The sub: a warm low note that swells in, eases off and fades as the chord ends (a new one glides from it). */
  sub(t, e) {
    const S = this.orchestra().sub;
    S.o.frequency.cancelScheduledValues(t);
    S.o.frequency.setTargetAtTime(hz(e.midi), t, t < S.until ? 0.03 : 0.002);
    const pk = LEVEL.sub * e.vel;
    const g = S.g.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(pk, t, 0.03);
    g.setTargetAtTime(pk * 0.7, t + 0.35, 0.6);
    g.setTargetAtTime(0, t + e.dur, 0.3);
    S.until = t + e.dur;
  }

  /** The drum: a sine that drops in pitch, a soft kick or (in the drum places and fights) the taiko. */
  drum(t, e, taiko) {
    const D = this.orchestra().drum;
    const [f0, f1, drop, tau, lv] = taiko ? [104, 50, 0.3, 0.18, LEVEL.taiko] : [92, 46, 0.12, 0.25, LEVEL.kick];
    const fq = D.o.frequency;
    fq.cancelScheduledValues(t);
    fq.setValueAtTime(f0, t);
    fq.exponentialRampToValueAtTime(f1, t + drop);
    const g = D.g.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(lv * (e.vel ?? 0.5), t, ATTACK / 2);
    g.setTargetAtTime(0, t + ATTACK * 1.5, tau);
  }

  /** A brush stroke: a swish of noise, fuller on the backbeat, lighter and shorter in between. */
  brush(t, e) {
    const B = this.orchestra().brush;
    const a = !!e.accent;
    B.bp.frequency.cancelScheduledValues(t);
    B.bp.frequency.setTargetAtTime(a ? 900 : 1400, t, 0.005);
    const g = B.g.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(LEVEL.brush * (e.vel ?? 0.4), t, a ? 0.01 : 0.018);
    g.setTargetAtTime(0, t + (a ? 0.045 : 0.05), a ? 0.1 : 0.06);
  }

  // --- the beds -------------------------------------------------------------------------------------------------

  /** The music's standing parts: the orchestra, and the chakra journey's key. */
  musicOn() {
    this.orchestra();
    this.journeyAt = 0;
    this.journeyTo(this.journey());
  }

  /**
   * The world around the music, by the mood's place: a brook and the wind (two looping noise beds), and two birds
   * (standing voices: a call is only automation) singing by day, an owl's soft hoot by night where the mood has one.
   */
  bedsOn() {
    if (this.beds) return;
    const ctx = this.ctx;
    const mk = (filters) => {
      const s = ctx.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      let tail = s;
      for (const [type, f, q] of filters) {
        const fl = ctx.createBiquadFilter();
        fl.type = type;
        fl.frequency.value = f;
        fl.Q.value = q;
        tail.connect(fl);
        tail = fl;
      }
      const g = ctx.createGain();
      g.gain.value = 0;
      tail.connect(g);
      g.connect(this.nature);
      s.start();
      return { s, f: tail, g };
    };
    const bird = (x) => {
      const o = ctx.createOscillator();
      o.frequency.value = 2000;
      const g = ctx.createGain();
      g.gain.value = 0;
      o.connect(g);
      if (ctx.createStereoPanner) {
        const p = ctx.createStereoPanner();
        p.pan.value = x;
        g.connect(p);
        p.connect(this.nature);
      } else g.connect(this.nature);
      o.start();
      return { s: o, g, f: o, at: 0 };
    };
    this.beds = { water: mk([["highpass", 260, 0.7], ["lowpass", 1100, 0.9]]), wind: mk([["bandpass", 420, 1.4]]), windAt: 0, birds: [bird(-0.55), bird(0.5)] };
  }

  bedsOff() {
    if (!this.beds) return;
    for (const b of [this.beds.water, this.beds.wind, ...this.beds.birds]) {
      try {
        b.s.stop();
      } catch {}
      b.g.disconnect();
    }
    this.beds = null;
  }

  /** A bird's call at `t` (a few quick rising notes), or by night an owl's two soft hoots; `lv` the mood's share. */
  call(b, t, owl, lv) {
    const f = b.f.frequency;
    const g = b.g.gain;
    f.cancelScheduledValues(t);
    g.cancelScheduledValues(t);
    if (owl) {
      for (let k = 0; k < 2; k++) {
        const s = t + k * 0.55;
        f.setValueAtTime(390, s);
        f.exponentialRampToValueAtTime(335, s + 0.4);
        g.setTargetAtTime(BED.owl * lv, s, 0.04);
        g.setTargetAtTime(0, s + 0.3, 0.06);
      }
      return;
    }
    const n = 2 + Math.floor(Math.random() * 4);
    const base = 1700 + Math.random() * 900; // a blackbird's lower register, never shrill
    const pk = BED.bird * (0.6 + 0.4 * lv);
    for (let k = 0, s = t; k < n; k++, s += 0.11 + Math.random() * 0.06) {
      const f0 = base * (1 + (Math.random() - 0.3) * 0.25);
      f.setValueAtTime(f0, s);
      f.exponentialRampToValueAtTime(f0 * (1.12 + Math.random() * 0.2), s + 0.07);
      g.setTargetAtTime(pk, s, 0.01);
      g.setTargetAtTime(0, s + 0.05, 0.018);
    }
  }

  // --- the chakra journey ---------------------------------------------------------------------------------------

  /** Where the journey is now; it carries on across pages and visits for three hours (kept on this device). */
  journey() {
    const ms = Date.now();
    let start = Number(store("zen.journey")) || 0;
    if (!start || ms - start > 3 * 3600e3 || start > ms) store("zen.journey", String((start = ms)));
    return chakraAt((ms - start) / 1000);
  }

  /**
   * Moves the score to a chakra: its tonic is the chakra's note (the strings' ground an octave under it, the binaural
   * beat the chakra's). After the first, the score moves into the new key after a breath, a temple bell marking it;
   * the strings' next chord carries the ground there.
   */
  journeyTo(j) {
    if (this.j && this.j.i === j.i) return;
    const first = !this.j;
    this.j = j;
    this.comp.tonic = j.tonic;
    this.comp.beat = j.chakra.beat;
    if (first) return;
    this.cut(this.ctx.currentTime + 2);
    this.lastGesture.chapter = 0;
    this.gesture("chapter");
  }

  /** The binaural beat on the strings' ground, on or off: the two ears glide apart, or together onto the one note. */
  setBinaural(on) {
    this.binaural = !!on;
    this.tuneGround(this.ctx.currentTime, 0.8);
  }

  bedLevels() {
    const M = MOODS[this.comp.mood];
    const calm = 1 - 0.5 * Math.min(1, this.intensity / 2);
    return { water: M.water * BED.water * calm, wind: M.wind * BED.wind * calm };
  }

  bedTick(now) {
    if (!this.gated && this.orch && now >= this.journeyAt) {
      // every few seconds: is it time for the next chakra?
      this.journeyAt = now + 6;
      this.journeyTo(this.journey());
    }
    if (!this.beds) return;
    const L = this.bedLevels();
    const M = MOODS[this.comp.mood];
    const day = daylight();
    for (const b of this.beds.birds) {
      if (now < b.at) continue;
      const owl = day < 0.3 && M.owl > 0;
      const lv = owl ? M.owl : day > 0.35 ? M.birds : 0;
      b.at = now + (lv > 0 ? (owl ? 9 : 3) + (Math.random() * (owl ? 18 : 10)) / lv : 5);
      if (lv > 0 && this.intensity < 1) this.call(b, now + 0.05 + Math.random() * 0.3, owl, lv); // (none in a fight)
    }
    const { water, wind } = this.beds;
    // the brook gurgles: its brightness and level wander every tick
    if (Math.random() < 0.5) water.f.frequency.setTargetAtTime(650 + Math.random() * 1300, now, 0.06);
    if (now >= (this.swellUntil ?? 0)) water.g.gain.setTargetAtTime(L.water * (0.65 + 0.35 * Math.random()), now, 0.25);
    if (now >= this.beds.windAt) {
      this.beds.windAt = now + 1.5 + Math.random() * 3;
      wind.f.frequency.setTargetAtTime(260 + Math.random() * 420, now, 1.4);
      wind.g.gain.setTargetAtTime(L.wind * (0.25 + 0.75 * Math.random()), now, 1.8);
    }
  }

  /** The water runs louder until `until` (the bamboo knocker filling). */
  swell(until) {
    if (!this.beds) return;
    this.swellUntil = until;
    this.beds.water.g.gain.setTargetAtTime(BED.water * 1.1, this.ctx.currentTime, 0.12);
  }

  // --- the clock ------------------------------------------------------------------------------------------------

  play(name, { intensity, place = "", fadeMs = 1200 } = {}) {
    if (intensity != null) this.base = clampI(intensity);
    const mood = moodFor(name, place);
    const now = this.ctx.currentTime;
    if (this.started && mood === this.comp.mood && (place || name) === this.comp.place) return true;
    const first = !this.started;
    this.started = true;
    this.comp.setMood(name, place);
    if (!this.gated) this.musicOn();
    if (this.natOpen) this.bedsOn();
    // a new place: what was booked for the old one goes, the notes still ringing ring out, the new one begins after a breath
    this.cut(now + (first ? 0.15 : Math.min(1.2, fadeMs / 1000)));
    if (!first) this.gesture("region");
    this.ensure();
    return true;
  }

  /** Drops what is booked after the lookahead and starts composing again at `at`. */
  cut(at) {
    const keep = this.ctx.currentTime + LOOK;
    this.queue = this.queue.filter((q) => q.at < keep);
    this.nextAt = Math.max(at, keep);
  }

  setIntensity(x) {
    const before = this.intensity;
    this.base = clampI(x);
    this.jump(before);
  }

  // a fight breaking out doesn't wait for a calm phrase to end
  jump(before) {
    if (before < 1 && this.intensity >= 1 && this.nextAt - this.ctx.currentTime > 2) this.cut(this.ctx.currentTime + 0.2);
  }

  strike() {
    const before = this.intensity;
    this.heat = Math.min(2, this.heat + 0.3);
    this.jump(before);
  }

  gesture(kind) {
    if (this.gated || !kind) return false;
    const ms = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (ms - (this.lastGesture[kind] ?? -1e9) < (GESTURE_GAP[kind] ?? 150)) return false;
    this.lastGesture[kind] = ms;
    this.sync();
    const t0 = this.ctx.currentTime + 0.02;
    for (const e of this.comp.gesture(kind)) this.voice(t0 + e.t, e, true);
    this.stats.gestures++;
    return true;
  }

  /** The composer's view of the game right now. */
  sync() {
    if (this.j) {
      this.comp.tonic = this.j.tonic;
      this.comp.beat = this.j.chakra.beat;
    }
    this.comp.intensity = this.intensity;
    this.comp.daylight = daylight();
    this.comp.depth = Math.min(1, this.depthMin / 240);
  }

  tick() {
    const now = this.ctx.currentTime;
    const dt = this.lastTick ? now - this.lastTick : 0;
    this.lastTick = now;
    this.heat *= Math.exp(-dt / 9);
    if (this.heat < 0.02) this.heat = 0;
    this.bedTick(now);
    if (this.gated) return; // (the world around it plays on with the music off)
    if (this.nextAt < now) this.nextAt = now + 0.05;
    while (this.nextAt < now + LOOK + 0.5) {
      this.sync();
      const p = this.comp.phrase();
      this.stats.phrases++;
      this.stats.last = { kind: p.kind, mode: p.mode, motif: p.motif, bpm: Math.round(p.bpm), mood: this.comp.mood, secs: +p.secs.toFixed(1), arc: p.arc, groove: p.groove };
      for (const e of p.events) {
        e.at = this.nextAt + e.t;
        this.queue.push(e);
      }
      this.nextAt += Math.max(1, p.secs);
      this.queue.sort(byAt);
    }
    while (this.queue.length && this.queue[0].at < now + LOOK) {
      const e = this.queue.shift();
      // a note held up by a long frame still plays, a little late (this music breathes); one far behind is dropped
      if (e.at < now - 0.4) this.stats.late++;
      else this.voice(Math.max(e.at, now + 0.01), e);
    }
    // depth: minutes this player has listened, kept on this device
    this.playedMs += dt * 1000;
    if (this.playedMs >= 60000) {
      this.playedMs -= 60000;
      this.depthMin++;
      store("zen.minutes", String(this.depthMin));
    }
  }

  ensure() {
    if (this.timer || !this.started || (this.gated && !this.natOpen)) return;
    const run = () => {
      this.timer = null;
      if (this.gated && !this.natOpen) return;
      this.tick();
      this.timer = setTimeout(run, TICK);
    };
    run();
  }

  setGate(open, secs = 0.4) {
    if (open === !this.gated && this.gatedOnce) return;
    this.gatedOnce = true;
    this.gated = !open;
    const now = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(open ? 1 : 0, now, secs / 3);
    if (open) {
      if (this.started) this.musicOn();
      this.lastTick = 0;
      this.cut(now + 0.4);
      this.ensure();
    } else {
      if (!this.natOpen && this.timer) clearTimeout(this.timer), (this.timer = null);
      this.queue = [];
      setTimeout(() => this.gated && this.orchestraOff(), secs * 1000 + 300);
    }
  }

  /** The world around the music on or off (the game sounds' switch, mute all, a hidden tab). */
  setNature(open, secs = 0.6) {
    if (open === this.natOpen && this.natOnce) return;
    this.natOnce = true;
    this.natOpen = open;
    this.nature.gain.setTargetAtTime(open ? 1 : 0, this.ctx.currentTime, secs / 3);
    if (open) {
      if (this.started) this.bedsOn();
      this.ensure();
    } else {
      if (this.gated && this.timer) clearTimeout(this.timer), (this.timer = null);
      setTimeout(() => !this.natOpen && this.bedsOff(), secs * 1000 + 300);
    }
  }

  duck(on, { depth = 0.35, ms = 250 } = {}) {
    const d = Math.max(0, Math.min(1, Number(depth)));
    this.duckG.gain.setTargetAtTime(on ? d : 1, this.ctx.currentTime, Math.max(0.01, ms / 1000) / 3);
  }

  stop() {
    this.started = false;
    this.queue = [];
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.beds) for (const b of [this.beds.water, this.beds.wind]) b.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.4);
    this.orchestraQuiet(0.5);
    setTimeout(() => !this.started && (this.bedsOff(), this.orchestraOff()), 2500);
  }

  info() {
    const now = this.ctx.currentTime;
    const j = this.j;
    const o = this.orch;
    const ear = o && o.ground !== null ? binaural(o.ground, o.beat, this.binaural).map((f) => +f.toFixed(2)) : null;
    return { mood: this.started ? this.comp.mood : null, place: this.comp.place, chakra: j?.chakra.name ?? null, tonic: this.comp.tonic, binaural: this.binaural, beat: j?.chakra.beat ?? null, ground: o?.ground ?? null, ears: ear, orchestra: !!o, arc: +this.comp.arc.toFixed(2), intensity: +this.intensity.toFixed(2), heat: +this.heat.toFixed(2), daylight: +daylight().toFixed(2), depth: +Math.min(1, this.depthMin / 240).toFixed(3), gated: this.gated, nature: this.natOpen && !!this.beds, state: this.ctx.state, voices: this.live.filter((e) => e > now).length, cap: this.cap, phone: this.phone, queued: this.queue.length, strings: this.strings.size, ...this.stats, last: this.stats.last && { ...this.stats.last } };
  }
}

const clampI = (x) => {
  const v = Number(x);
  return Number.isFinite(v) ? Math.max(0, Math.min(2, v)) : 0;
};
function store(k, v) {
  try {
    if (v === undefined) return localStorage.getItem(k);
    localStorage.setItem(k, v);
  } catch {}
  return null;
}

// The sun: the world's own when it says (meta/skyworld.js), else this device's clock.
let sun = null;
let sunAt = 0;
function daylight() {
  if (sun !== null && Date.now() - sunAt < 30000) return sun;
  const d = new Date();
  const h = d.getHours() + d.getMinutes() / 60;
  return h < 5 ? 0 : h < 7 ? (h - 5) / 2 : h < 18.5 ? 1 : h < 20.5 ? 1 - (h - 18.5) / 2 : 0;
}

// --- the game's one score ----------------------------------------------------------------------------------------

let eng = null;
let want = null; // { name, opts }
let base = 0;
let ducked = null;
let gateOpen = true;
let natOpen = true;

const shown = () => !document.hidden && !document.documentElement.classList.contains("motion-off");
const openNow = () => musicOn() && shown();
const natNow = () => sfxOn() && shown();

function engine() {
  if (eng) return eng;
  const core = audioCore();
  if (!core) return null;
  eng = new ZenPlayer(core.ctx, core.music, { ambience: core.sfx });
  eng.base = base;
  gateOpen = openNow();
  natOpen = natNow();
  eng.setGate(gateOpen, 0.8);
  eng.setNature(natOpen, 1.2);
  if (ducked) eng.duck(true, ducked);
  return eng;
}

function regate() {
  const open = openNow();
  if (open !== gateOpen) {
    gateOpen = open;
    eng?.setGate(open, open ? 0.8 : 0.3);
  }
  const nat = natNow();
  if (nat !== natOpen) {
    natOpen = nat;
    eng?.setNature(nat, nat ? 1.2 : 0.4);
  }
}

function start() {
  const e = engine();
  if (e && want) e.play(want.name, want.opts);
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", regate);
  onGate(regate);
  new MutationObserver(regate).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  // every sound the game makes gets its musical answer (or, a hit, raises the heat)
  onSound((name) => Zen.sound(name));
}

export const Zen = {
  /** Moves the score to a mood (any theme, region, area or place name); before the first press it waits. */
  play(name, { intensity, place = "", fadeMs = 1200 } = {}) {
    if (intensity != null) base = clampI(intensity);
    want = { name: String(name || "garden"), opts: { intensity: base, place, fadeMs } };
    whenUnlocked(start);
    return true;
  },
  setIntensity(x) {
    base = clampI(x);
    if (want) want.opts.intensity = base;
    eng?.setIntensity(base);
  },
  /** A game sound by name (sfx.js, meta/sounds.js and the realm's sfx.js call this). */
  sound(name) {
    const k = kindOf(name);
    if (!k || !eng || !gateOpen || !want) return false;
    if (k === "strike") return eng.strike(), true;
    return eng.gesture(k);
  },
  gesture(kind) {
    if (!gateOpen || !want) return false;
    return (eng ?? engine())?.gesture(kind) ?? false;
  },
  sting(name) {
    return this.gesture(STING_KIND[name] ?? name);
  },
  /** The binaural beat on the strings' ground, on or off (kept on this device; on unless turned off). */
  setBinaural(on) {
    store("zen.binaural", on ? "on" : "off");
    eng?.setBinaural(!!on);
  },
  get binaural() {
    return store("zen.binaural") !== "off";
  },
  setDaylight(x) {
    const v = Number(x);
    if (!Number.isFinite(v)) return;
    sun = Math.max(0, Math.min(1, v));
    sunAt = Date.now();
  },
  duck(on, { depth = 0.35, ms = 250 } = {}) {
    ducked = on ? { depth, ms } : null;
    eng?.duck(!!on, { depth, ms });
  },
  stop() {
    want = null;
    eng?.stop();
  },
  get mood() {
    return want ? moodFor(want.name, want.opts.place) : null;
  },
  get intensity() {
    return eng ? eng.intensity : base;
  },
  info() {
    return eng ? eng.info() : { mood: this.mood, intensity: base, waiting: !!want };
  },
};
