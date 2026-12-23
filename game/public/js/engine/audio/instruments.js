// The soundtrack's instruments, built from oscillators, filters and the drum
// buffers: chip pulses and triangles (chiptune), detuned saws, brass swells
// and filtered pads (synthwave), FM bells, glass, e-piano and a music box.
// Every voice rises from 0 and returns to exactly 0 before its sources stop,
// so nothing clicks; a ledger caps how many sources run at once.
import { hz } from "./theory.js";
import { drumKit } from "./drums.js";

const waves = new WeakMap();
/** Band-limited pulse wave (duty 12.5 %, 25 % or 50 %), cached per context. */
export function pulseWave(ctx, duty) {
  let m = waves.get(ctx);
  if (!m) waves.set(ctx, (m = new Map()));
  if (!m.has(duty)) {
    const N = 48;
    const re = new Float32Array(N);
    const im = new Float32Array(N);
    for (let n = 1; n < N; n++) {
      re[n] = Math.sin(2 * Math.PI * n * duty) / (n * Math.PI);
      im[n] = (1 - Math.cos(2 * Math.PI * n * duty)) / (n * Math.PI);
    }
    m.set(duty, ctx.createPeriodicWave(re, im));
  }
  return m.get(duty);
}

/**
 * Attack–decay–sustain–release on a gain param, click-free: starts at 0, every
 * segment is anchored, the release ends at exactly 0. Returns the end time.
 */
export function adsr(p, t, dur, peak, a, d, s, r) {
  peak = Math.max(peak, 1e-5);
  const tRel = t + Math.max(dur, a + 0.004);
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + a);
  let held = peak;
  const dEff = Math.min(d, tRel - (t + a));
  if (s < 1 && dEff > 0.003) {
    held = Math.max(peak * s, 1e-5);
    p.exponentialRampToValueAtTime(held, t + a + dEff);
  }
  p.setValueAtTime(held, tRel);
  p.exponentialRampToValueAtTime(Math.max(held * 0.004, 1e-6), tRel + r);
  p.linearRampToValueAtTime(0, tRel + r + 0.006);
  return tRel + r + 0.006;
}

// Sources, attack and release per instrument, known before any node exists, so
// the ledger can refuse a voice without building it and every source stops only
// after its envelope is back at 0.
const SPEC = {
  pulse: { n: 1, a: 0.004, r: 0.07 },
  saw: { n: 2, a: 0.006, r: 0.1 },
  tri: { n: 1, a: 0.003, r: 0.05 },
  sub: { n: 2, a: 0.012, r: 0.12 },
  funk: { n: 1, a: 0.003, r: 0.05 },
  upright: { n: 2, a: 0.004, r: 0.12 },
  bell: { n: 2, a: 0.002, r: 0.4 },
  glass: { n: 2, a: 0.025, r: 0.35 },
  epiano: { n: 2, a: 0.003, r: 0.3 },
  musicbox: { n: 2, a: 0.002, r: 0.5 },
  pluck: { n: 1, a: 0.002, r: 0.06 },
  brass: { n: 2, a: 0.03, r: 0.18 },
};
/** When the envelope adsr() draws is back at 0 (plus a margin before the sources stop). */
const envEnd = (t, dur, a, r) => t + Math.max(dur, a + 0.004) + r + 0.006 + 0.004;

export class Ledger {
  constructor(cap = 48) {
    this.cap = cap;
    this.list = [];
    this.peak = 0;
    this.dropped = 0;
    this.voices = 0;
    this.sources = 0;
  }
  prune(now) {
    if (this.list.length > 64) this.list = this.list.filter((v) => v[1] > now);
  }
  load(t) {
    let n = 0;
    for (const v of this.list) if (v[0] <= t + 0.02 && v[1] > t) n += v[2];
    return n;
  }
  /** prio: 5 kick/snare/bass, 4 lead, 3 pad, 2 counter/hats, 1 arp, 0 texture. */
  admit(t, end, n, prio) {
    const load = this.load(t);
    if ((load + n > this.cap && prio < 4) || load + n > this.cap + 12) {
      this.dropped++;
      return false;
    }
    this.list.push([t, end, n]);
    this.voices++;
    this.sources += n;
    if (load + n > this.peak) this.peak = load + n;
    return true;
  }
}

export class Synth {
  constructor(ctx, ledger) {
    this.ctx = ctx;
    this.ledger = ledger;
    this.kit = drumKit(ctx);
    this.nodes = 0;
  }
  osc(type, f, t, end) {
    const o = this.ctx.createOscillator();
    if (typeof type === "number") o.setPeriodicWave(pulseWave(this.ctx, type));
    else o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.start(t);
    o.stop(end + 0.01);
    this.nodes++;
    return o;
  }
  gain(v = 0) {
    const g = this.ctx.createGain();
    g.gain.value = v;
    this.nodes++;
    return g;
  }
  filter(type, f, q = 0.707) {
    const b = this.ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    this.nodes++;
    return b;
  }
  pan(dest, p) {
    if (!p || !this.ctx.createStereoPanner) return dest;
    const s = this.ctx.createStereoPanner();
    s.pan.value = Math.max(-1, Math.min(1, p));
    s.connect(dest);
    this.nodes++;
    return s;
  }
  vibrato(o, t, end, cents = 12, rate = 5.6) {
    const l = this.osc("sine", rate, t, end);
    const g = this.gain(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0, t + 0.16);
    g.gain.linearRampToValueAtTime(cents, t + 0.45);
    l.connect(g);
    g.connect(o.detune);
  }

  /** One pitched note. o: { level, pan, width, glideFrom, vib, cutoff, ratio, double }. */
  note(kind, dest, t, dur, m, vel, o = {}, prio = 3) {
    const spec = SPEC[kind];
    if (!spec) return 0;
    const extra = (o.vib && dur > 0.22 ? 1 : 0) + (o.double ? 1 : 0);
    const end = envEnd(t, dur, spec.a, spec.r);
    if (!this.ledger.admit(t, end, spec.n + extra, prio)) return 0;
    const f = hz(m);
    const lvl = (o.level ?? 0.2) * vel;
    const out = this.pan(dest, o.pan);
    const g = this.gain(0);
    g.connect(out);
    const glide = (osc, mult = 1) => {
      if (o.glideFrom && o.glideFrom !== m) {
        osc.frequency.setValueAtTime(hz(o.glideFrom) * mult, t);
        osc.frequency.exponentialRampToValueAtTime(f * mult, t + (o.glide ?? 0.045));
      }
    };
    switch (kind) {
      case "pulse": {
        const lp = this.filter("lowpass", o.cutoff ?? 5200, 0.5);
        lp.connect(g);
        const a = this.osc(o.width ?? 0.25, f, t, end);
        glide(a);
        a.connect(lp);
        if (o.vib && dur > 0.22) this.vibrato(a, t, end, o.vib);
        if (o.double) {
          const b = this.osc(o.width ?? 0.25, f * 2, t, end);
          b.detune.value = 6;
          const bg = this.gain(0.28);
          b.connect(bg);
          bg.connect(lp);
        }
        adsr(g.gain, t, dur, lvl, spec.a, 0.14, 0.62, spec.r);
        break;
      }
      case "saw": {
        const lp = this.filter("lowpass", 1000, 2.2);
        lp.connect(g);
        const c = o.cutoff ?? 3600;
        lp.frequency.setValueAtTime(c * 0.3, t);
        lp.frequency.exponentialRampToValueAtTime(c, t + 0.03);
        lp.frequency.exponentialRampToValueAtTime(c * 0.55, t + 0.35);
        for (const det of [-9, 9]) {
          const s = this.osc("sawtooth", f, t, end);
          s.detune.value = det;
          glide(s);
          s.connect(lp);
          if (o.vib && dur > 0.22 && det > 0) this.vibrato(s, t, end, o.vib);
        }
        adsr(g.gain, t, dur, lvl * 0.7, spec.a, 0.2, 0.7, spec.r);
        break;
      }
      case "tri": {
        const a = this.osc("triangle", f, t, end);
        glide(a);
        a.connect(g);
        if (o.vib && dur > 0.22) this.vibrato(a, t, end, o.vib);
        adsr(g.gain, t, dur, lvl, spec.a, 0.1, 0.85, spec.r);
        break;
      }
      case "sub": {
        const a = this.osc("sine", f, t, end);
        const b = this.osc("triangle", f * 2, t, end);
        const bg = this.gain(0.18);
        a.connect(g);
        b.connect(bg);
        bg.connect(g);
        adsr(g.gain, t, dur, lvl, spec.a, 0.3, 0.8, spec.r);
        break;
      }
      case "funk": {
        const lp = this.filter("lowpass", 400, 5);
        lp.frequency.setValueAtTime(o.cutoff ?? 2600, t);
        lp.frequency.exponentialRampToValueAtTime(380, t + 0.16);
        lp.connect(g);
        const a = this.osc(0.5, f, t, end);
        a.connect(lp);
        adsr(g.gain, t, dur, lvl, spec.a, 0.12, 0.55, spec.r);
        break;
      }
      case "upright": {
        const a = this.osc("sine", f, t, end);
        const b = this.osc("triangle", f * 2, t, end);
        const bg = this.gain(0);
        bg.gain.setValueAtTime(0.4, t);
        bg.gain.exponentialRampToValueAtTime(0.02, t + 0.12);
        a.connect(g);
        b.connect(bg);
        bg.connect(g);
        adsr(g.gain, t, dur, lvl, spec.a, 0.35, 0.35, spec.r);
        break;
      }
      case "bell":
      case "glass":
      case "epiano":
      case "musicbox": {
        const ratio = o.ratio ?? { bell: 3.5, glass: 2, epiano: 1, musicbox: 3 }[kind];
        const car = this.osc(kind === "glass" ? "triangle" : "sine", f, t, end);
        const mod = this.osc("sine", f * ratio, t, end);
        const depth = this.gain(0);
        const idx = { bell: 1.6, glass: 0.6, epiano: 1.3, musicbox: 0.9 }[kind];
        depth.gain.setValueAtTime(f * idx, t);
        depth.gain.exponentialRampToValueAtTime(f * idx * 0.04, t + (kind === "epiano" ? 0.5 : Math.max(0.12, dur * 0.6)));
        mod.connect(depth);
        depth.connect(car.frequency);
        car.connect(g);
        if (o.vib && dur > 0.22) this.vibrato(car, t, end, o.vib);
        if (kind === "glass") adsr(g.gain, t, dur, lvl, spec.a, 0.4, 0.7, spec.r);
        else if (kind === "epiano") adsr(g.gain, t, dur, lvl, spec.a, 1.1, 0.3, spec.r);
        else adsr(g.gain, t, dur, lvl, spec.a, Math.max(0.3, dur * 1.2), 0.05, spec.r);
        break;
      }
      case "pluck": {
        const lp = this.filter("lowpass", 600, 6);
        lp.frequency.setValueAtTime(o.cutoff ?? 3200, t);
        lp.frequency.exponentialRampToValueAtTime(520, t + 0.12);
        lp.connect(g);
        const a = this.osc("sawtooth", f, t, end);
        a.connect(lp);
        adsr(g.gain, t, dur, lvl, spec.a, 0.16, 0.25, spec.r);
        break;
      }
      case "brass": {
        const lp = this.filter("lowpass", 400, 1.4);
        const c = o.cutoff ?? 2600;
        lp.frequency.setValueAtTime(c * 0.18, t);
        lp.frequency.exponentialRampToValueAtTime(c, t + 0.09);
        lp.frequency.exponentialRampToValueAtTime(c * 0.6, t + 0.5);
        lp.connect(g);
        for (const det of [-7, 7]) {
          const s = this.osc("sawtooth", f, t, end);
          s.detune.value = det;
          glide(s);
          s.connect(lp);
        }
        adsr(g.gain, t, dur, lvl * 0.7, spec.a, 0.25, 0.75, spec.r);
        break;
      }
    }
    return spec.n + extra;
  }

  /**
   * A chord on one shared filter and envelope: a sustained pad (soft attack,
   * long release) or a short stab. o: { level, cutoff, attack, release, stab, wave, spread }.
   */
  chord(dest, t, dur, midis, vel, o = {}, prio = 3) {
    const stab = !!o.stab;
    const rel = stab ? 0.08 : o.release ?? 0.7;
    const att = stab ? 0.003 : o.attack ?? 0.25;
    const end = envEnd(t, dur, att, rel);
    if (!this.ledger.admit(t, end, midis.length, prio)) return 0;
    const lp = this.filter("lowpass", o.cutoff ?? 1800, stab ? 2.5 : 0.8);
    const g = this.gain(0);
    lp.connect(g);
    g.connect(dest);
    const wave = o.wave ?? "sawtooth";
    midis.forEach((m, i) => {
      const s = this.osc(wave, hz(m), t, end);
      s.detune.value = (i % 2 ? 7 : -7) + (i - midis.length / 2) * 1.5;
      s.connect(this.pan(lp, (o.spread ?? 0.45) * (i % 2 ? 1 : -1)));
    });
    const lvl = ((o.level ?? 0.07) * vel) / Math.sqrt(midis.length);
    if (stab) {
      const c = o.cutoff ?? 2400;
      lp.frequency.setValueAtTime(c * 1.6, t);
      lp.frequency.exponentialRampToValueAtTime(c * 0.4, t + Math.max(0.08, dur));
      adsr(g.gain, t, dur, lvl * 1.3, att, 0.12, 0.4, rel);
    } else {
      adsr(g.gain, t, dur, lvl, att, 0.6, 0.85, rel);
    }
    return midis.length;
  }

  /** A drum hit from the synthesised kit. */
  drum(dest, t, name, vel, o = {}, prio = 2) {
    const buf = this.kit[name];
    if (!buf) return 0;
    const rate = o.rate ?? 1;
    const end = t + buf.duration / rate;
    if (!this.ledger.admit(t, end, 1, prio)) return 0;
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = rate;
    const g = this.gain((o.level ?? 0.5) * vel);
    s.connect(g);
    g.connect(this.pan(dest, o.pan));
    s.start(t);
    this.nodes++;
    return 1;
  }

  /** Filtered-noise sweep (risers and swooshes). */
  sweep(dest, t, dur, f0, f1, vel, o = {}, prio = 3) {
    const end = t + dur + 0.05;
    if (!this.ledger.admit(t, end, 1, prio)) return 0;
    const s = this.ctx.createBufferSource();
    s.buffer = this.kit.noise;
    s.loop = true;
    const bp = this.filter("bandpass", f0, o.q ?? 1.4);
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = this.gain(0);
    const lvl = (o.level ?? 0.1) * vel;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(lvl * 0.05, t + 0.01);
    g.gain.exponentialRampToValueAtTime(lvl, t + dur * (o.peakAt ?? 0.9));
    g.gain.linearRampToValueAtTime(0, t + dur);
    s.connect(bp);
    bp.connect(g);
    g.connect(this.pan(dest, o.pan));
    s.start(t, (t * 7.3) % 1.5);
    s.stop(end);
    this.nodes++;
    return 1;
  }
}
