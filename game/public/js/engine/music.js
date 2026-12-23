// The adaptive procedural soundtrack. Web Audio only, no samples.
//
//   Music.play(theme, { intensity = 0, fadeMs = 1200 })  crossfade to a theme
//   Music.setIntensity(0..2)                             layers come and go on the next bar
//   Music.sting(name)                                    one-shot cue on the next beat, in key
//   Music.duck(on, { depth = 0.35, ms = 250 })           music drops to depth × level (≈ −9 dB) under dialogue
//   Music.setVolume({ master, music, sfx })              0..1 each (squared taper); the caller persists them
//   Music.stop({ fadeMs = 1000 })
//   Music.theme                                          the theme asked for (null when stopped)
//
// How it works: a lookahead scheduler (a 25 ms timer plus AudioContext time)
// asks the composer (audio/composer.js) for one bar at a time — chords, melody
// with variation, bass, drums, pads, arpeggios — and schedules each event a
// little ahead of the clock. Intensity is read at each bar line. A voice ledger
// caps running sources; every voice has an envelope that starts and ends at 0.
// The music shares sfx.js's context and ends in its master limiter. It starts
// only after the player's first press, and fades out (and stops scheduling) in
// hidden tabs, with the sound switch off, or under the motion pause.
import { Composer } from "./audio/composer.js";
import { THEMES, THEME_NAMES } from "./audio/themes.js";
import { STINGS, STING_NAMES, stingEvents, homeOf } from "./audio/stings.js";
import { Synth, Ledger } from "./audio/instruments.js";
import { hallIR } from "./audio/drums.js";
import { rng } from "./audio/theory.js";
import { setVolume as mixVolume, getVolume } from "../sfx.js";
import { Zen } from "./zen.js";
import { MOOD_NAMES } from "./audio/zen-score.js";

const LAYERS = ["drums", "bass", "pad", "lead", "counter", "arp", "tex", "fx"];
// Per-voice level before the layer mix, reverb send and delay send per layer.
const LEVEL = { bass: 0.2, pad: 0.075, lead: 0.15, counter: 0.1, arp: 0.055, tex: 0.06 };
const REV = { drums: 0.06, bass: 0, pad: 0.35, lead: 0.25, counter: 0.3, arp: 0.3, tex: 0.6, fx: 0.4 };
const DLY = { lead: 1, counter: 0.4, arp: 0.6, tex: 0.5 };
// Instruments differ in loudness; this evens them out.
const INST = { pulse: 0.8, saw: 0.95, tri: 1.25, sub: 1.35, funk: 1.0, upright: 1.45, bell: 1.15, glass: 1.2, epiano: 1.3, musicbox: 1.15, pluck: 1.15, brass: 1.0 };
const DRUM = { kick: 1, snare: 0.7, clap: 0.45, hat: 0.3, ohat: 0.26, shaker: 0.3, rim: 0.38, cowbell: 0.26, conga: 0.42, block: 0.38, tomL: 0.68, tomM: 0.62, tomH: 0.58, crash: 0.32 };
const DRUM_PAN = { hat: 0.25, ohat: 0.25, shaker: -0.3, rim: -0.15, cowbell: 0.35, conga: -0.35, block: 0.3, tomH: -0.3, tomL: 0.3, crash: -0.12 };
const DRUM_PRIO = { kick: 5, snare: 5, clap: 4, tomL: 4, tomM: 4, tomH: 4, crash: 3 };
const DRUM_BUS = 0.55;
// The music sits under the SFX and dialogue: about 11 dB below full scale, so
// the limiter only ever catches music and SFX peaking together.
const TRIM = 0.28;
// Quieter layers come up when the groove leaves, so intensity 0 is calm, not distant.
const AMBIENT = { pad: 1.5, lead: 1, tex: 0.7, counter: 0, arp: 0.4 };
// The kick is a pitched sine (G1 in the kit); each theme tunes it to its tonic.
const KICK_MIDI = 31;

/** Moves a param to `target` from wherever it is now, on an equal-power curve. */
function glide(param, target, t, secs) {
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(t);
  else {
    param.cancelScheduledValues(t);
    param.setValueAtTime(param.value, t);
  }
  if (secs <= 0.005) {
    param.linearRampToValueAtTime(target, t + 0.005);
    return;
  }
  const from = param.value;
  const n = 32;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1);
    const s = target > from ? Math.sin((x * Math.PI) / 2) : 1 - Math.cos((x * Math.PI) / 2);
    curve[i] = from + (target - from) * s;
  }
  try {
    param.setValueCurveAtTime(curve, t + 0.001, secs);
  } catch {
    param.linearRampToValueAtTime(target, t + secs);
  }
}

/** A ping-pong delay: in → left tap → right tap → … , low-passed on every pass. */
function pingPong(ctx, secs, fb, out) {
  const input = ctx.createGain();
  const a = ctx.createDelay(2);
  const b = ctx.createDelay(2);
  a.delayTime.value = secs;
  b.delayTime.value = secs;
  const fa = ctx.createGain();
  const fbB = ctx.createGain();
  fa.gain.value = fb;
  fbB.gain.value = fb;
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 3200;
  const pl = ctx.createStereoPanner();
  const pr = ctx.createStereoPanner();
  pl.pan.value = -0.6;
  pr.pan.value = 0.6;
  input.connect(a);
  a.connect(pl);
  pl.connect(out);
  a.connect(fa);
  fa.connect(lp);
  lp.connect(b);
  b.connect(pr);
  pr.connect(out);
  b.connect(fbB);
  fbB.connect(a);
  return { input, nodes: [input, a, b, fa, fbB, lp, pl, pr] };
}

class ThemePlayer {
  constructor(eng, name, t0, seed) {
    const ctx = eng.ctx;
    const th = THEMES[name];
    this.eng = eng;
    this.name = name;
    this.th = th;
    this.comp = new Composer(name, { seed });
    this.st = 60 / th.bpm / 4;
    const kickNote = 25 + ((((th.tonic - 25) % 12) + 12) % 12);
    this.kickRate = Math.pow(2, (kickNote - KICK_MIDI) / 12);
    this.barDur = 16 * this.st;
    this.nextBar = t0;
    this.barStart = t0;
    this.plan = null;
    this.idx = 0;
    this.paused = eng.gated;
    this.stopAt = null;
    this.lastPumpEnd = 0;
    this.arpSide = 1;
    this.fade = ctx.createGain();
    this.fade.gain.value = 0;
    this.fade.connect(eng.themeBus);
    this.revFade = ctx.createGain();
    this.revFade.gain.value = 0;
    this.revFade.connect(eng.reverbIn);
    this.delay = pingPong(ctx, this.st * (th.delay?.div ?? 3), th.delay?.fb ?? 0.3, this.fade);
    this.layers = {};
    const dl = th.lead.delay ?? 0.2;
    for (const L of LAYERS) {
      const input = ctx.createGain();
      let tail = input;
      if (L === "pad") {
        this.pumpGain = ctx.createGain();
        input.connect(this.pumpGain);
        tail = this.pumpGain;
      }
      const mix = ctx.createGain();
      mix.gain.value = (th.mix?.[L] ?? 1) * (eng.layerMix?.[L] ?? 1);
      this.mixBase = this.mixBase ?? {};
      this.mixBase[L] = mix.gain.value;
      tail.connect(mix);
      mix.connect(this.fade);
      const rv = ctx.createGain();
      rv.gain.value = (L === "lead" ? th.lead.rev ?? REV.lead : REV[L]) * (th.rev ?? 1);
      mix.connect(rv);
      rv.connect(this.revFade);
      if (DLY[L]) {
        const d = ctx.createGain();
        d.gain.value = DLY[L] * dl;
        mix.connect(d);
        d.connect(this.delay.input);
      }
      this.layers[L] = { in: input, mix };
    }
  }

  setFade(target, t, secs) {
    glide(this.fade.gain, target, t, secs);
    glide(this.revFade.gain, target, t, secs);
  }

  stop(t, secs) {
    this.setFade(0, t, secs);
    this.stopAt = t + secs;
  }

  dispose() {
    for (const n of [this.fade, this.revFade, ...this.delay.nodes]) {
      try {
        n.disconnect();
      } catch {}
    }
  }

  /** Time of a step (sixteenths from the current bar start; may run past 16), with swing. */
  time(step, base = this.barStart) {
    const sw = this.th.swing;
    let t = base + step * this.st;
    if (sw && Number.isInteger(step)) {
      const s = ((step % 16) + 16) % 16;
      if (sw.unit === 16 && s % 2 === 1) t += sw.amount * this.st;
      if (sw.unit === 8 && s % 4 === 2) t += sw.amount * 2 * this.st;
    }
    return t;
  }

  /** The next beat (or eighth, when the beat is far) at or after t. */
  nextGrid(t) {
    const base = this.barStart > t ? this.barStart - this.barDur : this.barStart;
    let eighth = null;
    for (let s = 0; s < 64; s += 2) {
      const ts = this.time(s, base);
      if (ts < t) continue;
      if (s % 4 === 0) return eighth !== null && ts - t > 0.3 ? eighth : ts;
      if (eighth === null) eighth = ts;
    }
    return t;
  }

  resume(t) {
    this.paused = false;
    this.plan = null;
    this.nextBar = t;
  }

  pump(until) {
    if (this.paused) return;
    for (;;) {
      if (!this.plan) {
        if (this.nextBar >= until) return;
        this.barStart = this.nextBar;
        this.nextBar += this.barDur;
        this.plan = this.comp.next(this.eng.intensity);
        this.idx = 0;
        this.balance(this.eng.intensity, this.barStart);
        this.eng.onBar(this, this.plan, this.barStart);
      }
      const evs = this.plan.events;
      while (this.idx < evs.length) {
        const e = evs[this.idx];
        const t = this.time(e.step);
        if (t >= until) return;
        this.idx++;
        this.play(e, t);
      }
      this.plan = null;
    }
  }

  /** On the bar line: lift the melodic layers as the groove thins out (intensity below 1). */
  balance(i, t) {
    const lift = 1 - Math.min(1, i);
    this.amb = this.amb ?? {};
    for (const [L, k] of Object.entries(AMBIENT)) {
      const v = this.mixBase[L] * (1 + k * lift);
      if (this.amb[L] === v) continue;
      if (this.amb[L] === undefined) this.layers[L].mix.gain.value = v;
      else glide(this.layers[L].mix.gain, v, t, 0.5);
      this.amb[L] = v;
    }
  }

  pumpAt(tk) {
    const depth = this.th.pump;
    if (!depth || tk < this.lastPumpEnd) return;
    const p = this.pumpGain.gain;
    const back = Math.min(0.22, this.st * 3.6);
    p.setValueAtTime(1, tk);
    p.linearRampToValueAtTime(1 - depth, tk + 0.015);
    p.linearRampToValueAtTime(1, tk + back);
    this.lastPumpEnd = tk + back;
  }

  play(e, t) {
    const eng = this.eng;
    const now = eng.ctx.currentTime;
    if (t < now) {
      eng.stats.late++;
      if (now - t > 0.05 && e.layer !== "pad") return;
      t = now + 0.003;
    }
    const syn = eng.synth;
    const th = this.th;
    const L = this.layers[e.layer];
    const st = this.st;
    const i = eng.intensity;
    switch (e.layer) {
      case "drums": {
        const jitter = (eng.r.next() - 0.5) * 0.004;
        const rate = (e.inst === "kick" ? this.kickRate : 1) * (1 + (eng.r.next() - 0.5) * (e.inst === "kick" ? 0.002 : 0.02));
        syn.drum(L.in, Math.max(now, t + jitter), e.inst, e.vel, { level: (DRUM[e.inst] ?? 0.4) * DRUM_BUS, pan: DRUM_PAN[e.inst], rate }, DRUM_PRIO[e.inst] ?? 2);
        if (e.inst === "kick") this.pumpAt(t);
        break;
      }
      case "bass": {
        const b = th.bass;
        syn.note(b.inst, L.in, t, e.len * st * (b.gate ?? 0.8), e.midi, e.vel, { level: LEVEL.bass * (INST[b.inst] ?? 1), cutoff: b.cutoff }, 5);
        break;
      }
      case "pad": {
        const p = th.pad;
        const [lo, hi] = p.cutoff ?? [800, 3000];
        const cutoff = lo * Math.pow(hi / lo, Math.min(1, i / 2));
        if (e.stab && p.stabInst) {
          const k = p.stabInst;
          const lvl = (LEVEL.pad * 2.2 * (INST[k] ?? 1)) / Math.sqrt(e.midis.length);
          for (const m of e.midis) syn.note(k, L.in, t, e.len * st, m, e.vel, { level: lvl, cutoff: cutoff * 1.4, width: 0.25 }, 3);
        } else {
          syn.chord(L.in, t, e.len * st, e.midis, e.vel, { level: LEVEL.pad * (p.level ?? 1), cutoff, attack: p.attack, wave: p.wave, stab: e.stab }, 3);
        }
        break;
      }
      case "lead": {
        const spec = e.alt && th.lead.alt ? { ...th.lead, ...th.lead.alt } : th.lead;
        syn.note(spec.inst, L.in, t, e.len * st * 0.92, e.midi, e.vel, {
          level: LEVEL.lead * (INST[spec.inst] ?? 1),
          width: spec.width,
          vib: spec.vib,
          glideFrom: e.glideFrom,
          glide: th.lead.glide,
          cutoff: spec.cutoff,
          ratio: spec.ratio,
          double: i >= 1.75 && spec.inst === "pulse",
        }, 4);
        break;
      }
      case "counter": {
        const c = th.counter;
        syn.note(c.inst, L.in, t, e.len * st * 0.9, e.midi, e.vel, { level: LEVEL.counter * (INST[c.inst] ?? 1), width: c.width, pan: -0.25 }, 2);
        break;
      }
      case "arp": {
        const a = th.arp;
        this.arpSide = -this.arpSide;
        syn.note(a.inst, L.in, t, e.len * st, e.midi, e.vel, { level: LEVEL.arp * (INST[a.inst] ?? 1), width: a.width, ratio: a.ratio, pan: 0.3 * this.arpSide }, 1);
        break;
      }
      case "tex": {
        const x = th.tex;
        syn.note(x.inst, L.in, t, e.len * st, e.midi, e.vel, { level: LEVEL.tex * (INST[x.inst] ?? 1), ratio: x.ratio, pan: (eng.r.next() - 0.5) * 0.9 }, 0);
        break;
      }
      case "fx":
        syn.sweep(L.in, t, e.len * st, 400, 7000, e.vel, { level: 0.05 }, 3);
        break;
    }
  }
}

/**
 * The engine on one AudioContext (the live one, or an OfflineAudioContext in
 * tests). dest: where the music goes. realtime: run the timer (false: call
 * pump() yourself). Options for tests: seed, log (bar/chord log), layerMix.
 */
export class MusicEngine {
  constructor(ctx, dest, { realtime = true, lookahead, seed, log = false, cap = 56, layerMix } = {}) {
    this.ctx = ctx;
    this.realtime = realtime;
    this.lookahead = lookahead ?? (realtime ? 0.3 : 0.2);
    this.seed = (seed ?? Math.floor(Math.random() * 2 ** 31)) >>> 0;
    this.r = rng(this.seed);
    this.ledger = new Ledger(cap);
    this.synth = new Synth(ctx, this.ledger);
    this.layerMix = layerMix ?? null;
    this.intensity = 0;
    this.players = [];
    this.cur = null;
    this.gated = false;
    this.log = log ? [] : null;
    this.stats = { pumps: 0, pumpMs: 0, maxPumpMs: 0, late: 0, stings: 0 };
    this.last = null;
    // DC blocker: FM voices with a 1:1 ratio (the e-piano) put a sideband at 0 Hz.
    this.dcBlock = ctx.createBiquadFilter();
    this.dcBlock.type = "highpass";
    this.dcBlock.frequency.value = 20;
    this.dcBlock.Q.value = 0.707;
    this.dcBlock.connect(dest);
    this.trim = ctx.createGain();
    this.trim.gain.value = TRIM;
    this.trim.connect(this.dcBlock);
    this.out = ctx.createGain(); // the gate (hidden tab, sound off, motion pause)
    this.out.connect(this.trim);
    this.duckG = ctx.createGain(); // dialogue ducking
    this.duckG.connect(this.out);
    this.stingDuck = ctx.createGain(); // dips the themes under a sting
    this.stingDuck.connect(this.duckG);
    this.themeBus = ctx.createGain();
    this.themeBus.connect(this.stingDuck);
    this.reverbIn = ctx.createGain();
    this.reverbIn.gain.value = 0.9;
    const rev = ctx.createConvolver();
    rev.buffer = hallIR(ctx, 2.4);
    const revOut = ctx.createGain();
    revOut.gain.value = 0.5;
    this.reverbIn.connect(rev);
    rev.connect(revOut);
    revOut.connect(this.duckG);
    this.stingBus = ctx.createGain();
    this.stingBus.connect(this.out);
    this.stingRev = ctx.createGain();
    this.stingRev.gain.value = 0.25;
    this.stingBus.connect(this.stingRev);
    this.stingRev.connect(this.reverbIn);
    this.timer = null;
  }

  get theme() {
    return this.cur?.name ?? null;
  }

  play(name, { intensity, fadeMs = 1200 } = {}) {
    if (!THEMES[name]) return false;
    if (intensity != null) this.setIntensity(intensity);
    const now = this.ctx.currentTime;
    const secs = Math.max(0, fadeMs / 1000);
    if (this.cur && this.cur.name === name) {
      if (this.cur.stopAt !== null) {
        this.cur.stopAt = null;
        this.cur.setFade(1, now, secs);
      }
      return true;
    }
    if (this.cur) this.cur.stop(now, Math.max(0.05, secs));
    const p = new ThemePlayer(this, name, now + 0.06, this.r.int(2 ** 31));
    p.setFade(1, now, Math.max(0.01, secs));
    this.players.push(p);
    this.cur = p;
    this.ensureTimer();
    this.pump();
    return true;
  }

  setIntensity(x) {
    const v = Number(x);
    this.intensity = Number.isFinite(v) ? Math.max(0, Math.min(2, v)) : this.intensity;
  }

  stop({ fadeMs = 1000 } = {}) {
    if (!this.cur) return;
    this.cur.stop(this.ctx.currentTime, Math.max(0.05, fadeMs / 1000));
    this.cur = null;
  }

  duck(on, { depth = 0.35, ms = 250 } = {}) {
    const d = Math.max(0, Math.min(1, Number(depth)));
    glide(this.duckG.gain, on ? d : 1, this.ctx.currentTime, Math.max(0.01, ms / 1000));
  }

  setGate(open, secs = 0.3) {
    const now = this.ctx.currentTime;
    if (open === !this.gated) return;
    this.gated = !open;
    glide(this.out.gain, open ? 1 : 0, now, secs);
    if (open) {
      for (const p of this.players) p.resume(now + 0.12);
      this.ensureTimer();
      this.pump();
    } else {
      for (const p of this.players) p.paused = true;
      this.stopTimer();
    }
  }

  sting(name) {
    if (!STINGS[name] || this.gated) return false;
    const now = this.ctx.currentTime;
    const p = this.cur && this.cur.stopAt === null && !this.cur.paused ? this.cur : null;
    const s = stingEvents(name, { home: homeOf(p?.th), bpm: p ? p.th.bpm : 120 });
    const t0 = p ? p.nextGrid(now + 0.03) : now + 0.03;
    const syn = this.synth;
    const bus = this.stingBus;
    let prevLead = null;
    for (const e of s.events) {
      const t = t0 + e.t;
      switch (e.inst) {
        case "lead":
          syn.note("pulse", bus, t, e.dur * 0.95, e.midi, e.vel, { level: 0.13, width: e.width ?? 0.25, vib: e.vib, double: e.double, glideFrom: e.siren ? prevLead : null, glide: e.glide }, 5);
          prevLead = e.midi;
          break;
        case "brass":
          for (const m of e.midis) syn.note("brass", bus, t, e.dur, m, e.vel, { level: 0.11 / Math.sqrt(e.midis.length), cutoff: 2800 }, 5);
          break;
        case "pad":
          syn.chord(bus, t, e.dur, e.midis, e.vel, { level: 0.1, cutoff: 1800, attack: 0.08, release: 0.6 }, 5);
          break;
        case "bell":
          syn.note("bell", bus, t, e.dur, e.midi, e.vel, { level: 0.06, ratio: e.ratio ?? 3.5, pan: e.pan }, 4);
          break;
        case "tri":
          syn.note("tri", bus, t, e.dur * 0.95, e.midi, e.vel, { level: 0.2 }, 5);
          break;
        case "drum":
          syn.drum(bus, t, e.name, e.vel, { level: (DRUM[e.name] ?? 0.4) * DRUM_BUS, pan: DRUM_PAN[e.name] }, 5);
          break;
        case "riser":
          syn.sweep(bus, t, e.dur, 250, 6500, e.vel, { level: 0.07 }, 5);
          break;
      }
    }
    // Dip the theme under the cue, then bring it back.
    const g = this.stingDuck.gain;
    glide(g, s.duck, now, Math.max(0.02, t0 - now));
    g.setValueAtTime(s.duck, t0 + s.secs * 0.85);
    g.linearRampToValueAtTime(1, t0 + s.secs + 0.6);
    this.stats.stings++;
    return { at: t0, secs: s.secs };
  }

  onBar(player, plan, t) {
    if (player === this.cur) this.last = { theme: player.name, bar: plan.bar, section: plan.section, secBar: plan.secBar, chord: plan.chords[0].sym, t };
    if (this.log) this.log.push({ theme: player.name, t, bar: plan.bar, section: plan.section, rep: plan.rep, intensity: this.intensity, chords: plan.chords.map((c) => ({ t: player.time(c.step), sym: c.sym, pcs: c.pcs, root: c.root })) });
  }

  pump() {
    const t0 = typeof performance !== "undefined" ? performance.now() : 0;
    const now = this.ctx.currentTime;
    const until = now + this.lookahead;
    this.ledger.prune(now);
    for (const p of this.players) p.pump(until);
    this.players = this.players.filter((p) => {
      if (p.stopAt !== null && now > p.stopAt + 0.3) {
        p.dispose();
        return false;
      }
      return true;
    });
    const ms = typeof performance !== "undefined" ? performance.now() - t0 : 0;
    this.stats.pumps++;
    this.stats.pumpMs += ms;
    if (ms > this.stats.maxPumpMs) this.stats.maxPumpMs = ms;
  }

  // The lookahead clock: a 25 ms setTimeout chain wakes the scheduler, which books
  // everything due before AudioContext time + lookahead.
  ensureTimer() {
    if (!this.realtime || this.timer || this.gated) return;
    const tick = () => {
      this.timer = null;
      this.pump();
      if (this.players.length && !this.gated) this.timer = setTimeout(tick, 25);
    };
    this.timer = setTimeout(tick, 25);
  }

  stopTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  info() {
    const now = this.ctx.currentTime;
    return {
      theme: this.theme,
      intensity: this.intensity,
      bpm: this.cur?.th.bpm ?? null,
      ...(this.last && this.last.theme === this.theme ? { bar: this.last.bar, section: this.last.section, chord: this.last.chord } : {}),
      gated: this.gated,
      voices: this.ledger.load(now),
      peakVoices: this.ledger.peak,
      dropped: this.ledger.dropped,
      nodes: this.synth.nodes,
      late: this.stats.late,
      pumpMsAvg: this.stats.pumps ? this.stats.pumpMs / this.stats.pumps : 0,
      pumpMsMax: this.stats.maxPumpMs,
    };
  }
}

// --- the game's one soundtrack ---------------------------------------------------------------------------------
// Since 2026-11-30 it is the zen garden score (zen.js, audio/zen-score.js): every theme, region and sting the game
// names maps onto its moods and gestures. MusicEngine above (the themed soundtrack) stays for tools and tests.

export const Music = {
  /** Moves to a mood (an old theme name, a region, an area); before the first press it waits and starts on it. */
  play(theme, { intensity = 0, fadeMs = 1200, place = "" } = {}) {
    return Zen.play(theme, { intensity, fadeMs, place });
  },
  /** 0 (calm) … 1 … 2 (combat); hits raise it on their own. */
  setIntensity(x) {
    Zen.setIntensity(x);
  },
  /** A one-shot gesture in key (levelup, achievement, chapter, build, victory, defeat, chest, rocket, raid, quest). */
  sting(name) {
    return Zen.sting(name);
  },
  duck(on, { depth = 0.35, ms = 250 } = {}) {
    Zen.duck(on, { depth, ms });
  },
  setVolume(v) {
    return mixVolume(v);
  },
  get volume() {
    return getVolume();
  },
  stop({ fadeMs = 1000 } = {}) {
    Zen.stop({ fadeMs });
  },
  get theme() {
    return Zen.mood;
  },
  get intensity() {
    return Zen.intensity;
  },
  /** What is playing right now (for dev tools): mood, phrase, voices… */
  info() {
    return Zen.info();
  },
  themes: MOOD_NAMES,
  stings: STING_NAMES,
};
