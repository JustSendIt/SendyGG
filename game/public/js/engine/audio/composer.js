// The composer: turns a theme (themes.js) into one bar of events at a time.
// It walks the theme's form as a Markov chain (never more than two of the same
// section in a row), plays each section's melody as written the first time
// and varies it on every repeat (passing and neighbour tones, anticipations,
// a new answer phrase, trills and turns, octave lifts), keeping every varied
// note that lands on a strong beat consonant with the chord under it. Bass,
// pads, arpeggios and drums follow the chords and the intensity (0..2).
// Pure: no Web Audio and no DOM, seeded, so Node can run it for tests.
import { chord, keyOf, melody, pattern, rng, hashStr, pcOf, clashes, nearestChordTone } from "./theory.js";
import { THEMES } from "./themes.js";

const DRUM = { k: "kick", s: "snare", c: "clap", h: "hat", sh: "shaker", r: "rim", cb: "cowbell", cg: "conga", b: "block", t1: "tomH", t2: "tomM", t3: "tomL" };

function parseBass(str) {
  const s = str.replace(/\s+/g, "");
  if (s.length !== 16) throw new Error(`bass pattern needs 16 steps: "${str}"`);
  const out = [];
  for (let i = 0; i < 16; i++) {
    if (!"RO537aT".includes(s[i])) continue;
    let len = 1;
    while (i + len < 16 && s[i + len] === "-") len++;
    out.push({ step: i, len, sym: s[i] });
  }
  return out;
}

const compiled = new WeakMap();
export function compile(th) {
  if (compiled.has(th)) return compiled.get(th);
  const key = keyOf(th.tonic, th.mode);
  const sections = {};
  for (const [name, s] of Object.entries(th.sections)) {
    const bars = s.chords.length;
    const chords = s.chords.map((b) => {
      const syms = b.split(/\s+/);
      return syms.map((sym, i) => ({ step: (i * 16) / syms.length, ch: chord(sym) }));
    });
    sections[name] = { name, bars, chords, mel: s.melody ? melody(s.melody, bars) : null, breakdown: !!s.breakdown };
  }
  const drums = {};
  for (const lvl of ["light", "main", "full", "fills"]) {
    drums[lvl] = (th.drums?.[lvl] ?? []).map((v) => Object.entries(v).map(([k, p]) => ({ inst: DRUM[k], hits: pattern(p) })));
  }
  const bass = {};
  for (const lvl of ["light", "main", "full"]) bass[lvl] = (th.bass?.[lvl] ?? []).map(parseBass);
  const stabs = {};
  for (const [lvl, p] of Object.entries(th.pad?.stabs ?? {})) stabs[lvl] = pattern(p);
  const c = { key, sections, drums, bass, stabs };
  compiled.set(th, c);
  return c;
}

/** What plays at intensity i (0..2). */
export function levels(i, th) {
  const lvl = i >= 1.75 ? "full" : i >= 1 ? "main" : i >= 0.5 ? "light" : null;
  return {
    bass: lvl,
    drums: lvl,
    arp: !!th.arp && i >= (th.arp.at ?? 1.5),
    counter: !!th.counter && i >= 1.75,
    tex: !!th.tex && i < th.tex.max,
    sparse: i < 0.5,
    lift: i >= 1.75,
    fills: i >= 1,
  };
}

// --- melody variation ------------------------------------------------------------------------------------------

function ornament(notes, r, key) {
  const out = [];
  for (let i = 0; i < notes.length; i++) {
    const a = notes[i];
    const b = notes[i + 1];
    if (b && a.len >= 4 && a.step + a.len === b.step && r.chance(0.35)) {
      const da = key.toDeg(a.midi);
      const db = key.toDeg(b.midi);
      let pass = null;
      if (Math.abs(db - da) >= 2) pass = key.fromDeg(da + Math.sign(db - da));
      else if (db === da) pass = key.fromDeg(da + (r.chance(0.5) ? 1 : -1));
      if (pass !== null) {
        const keep = a.len - 2;
        out.push({ ...a, len: keep });
        out.push({ step: a.step + keep, len: 2, midi: pass, v: true });
        continue;
      }
    }
    out.push(a);
  }
  return out;
}

function anticipate(notes, r) {
  for (let i = 1; i < notes.length; i++) {
    const a = notes[i - 1];
    const b = notes[i];
    if (b.step % 8 === 0 && a.step + a.len === b.step && a.len >= 3 && !a.v && r.chance(0.3)) {
      a.len -= 1;
      b.step -= 1;
      b.len += 1;
      b.ant = true;
    }
  }
  return notes;
}

function answer(notes, r, key, chordAt, bars, lo, hi) {
  const targets = bars >= 8 ? [2, 6].filter(() => r.chance(0.6)) : [2];
  if (!targets.length) targets.push(bars >= 8 ? 6 : 2);
  for (const b of targets) {
    const s0 = b * 16;
    const s1 = s0 + 16;
    const inBar = notes.filter((n) => n.step >= s0 && n.step < s1);
    if (inBar.length < 2) continue;
    const before = notes.filter((n) => n.step < s0).pop();
    const after = notes.find((n) => n.step >= s1);
    let deg = key.toDeg(before ? before.midi : inBar[0].midi);
    let last = 0;
    inBar.forEach((n, j) => {
      let mv;
      if (after && inBar.length - j <= 2) mv = Math.sign(key.toDeg(after.midi) - deg) || r.pick([-1, 1]);
      else if (Math.abs(last) >= 3) mv = -Math.sign(last);
      else mv = r.pick([-2, -1, -1, 1, 1, 2, 3, -3]);
      deg += mv;
      last = mv;
      let m = key.fromDeg(deg);
      if (n.step % 8 === 0 || n.len >= 4) m = nearestChordTone(m, chordAt(n.step));
      while (m > hi) m -= 12;
      while (m < lo) m += 12;
      deg = key.toDeg(m);
      n.midi = m;
      n.v = true;
    });
  }
  return notes;
}

function trill(notes, r, key) {
  const long = notes.filter((n) => n.len >= 8);
  if (!long.length) return notes;
  const n = r.pick(long);
  const d = key.toDeg(n.midi);
  const figure = r.chance(0.5) ? [1, 0, 1, 0] : [1, 0, -1, 0];
  n.len -= 4;
  const add = figure.map((o, i) => ({ step: n.step + n.len + i, len: 1, midi: key.fromDeg(d + o), v: true }));
  return notes.flatMap((x) => (x === n ? [x, ...add] : [x]));
}

export function vary(notes, { r, rep, key, chordAt, lo, hi, bars }) {
  let out = notes.map((n) => ({ ...n }));
  if (rep === 0) return out;
  if (r.chance(0.6)) out = ornament(out, r, key);
  if (r.chance(0.4)) out = anticipate(out, r);
  if (r.chance(rep % 2 ? 0.6 : 0.35)) out = answer(out, r, key, chordAt, bars, lo, hi);
  if (r.chance(0.3)) out = trill(out, r, key);
  for (const n of out) {
    if (!n.v) continue;
    const ch = chordAt(n.ant ? n.step + 1 : n.step);
    if (clashes(pcOf(n.midi), ch) && (n.step % 4 === 0 || n.len >= 3)) n.midi = nearestChordTone(n.midi, ch);
    while (n.midi > hi) n.midi -= 12;
    while (n.midi < lo) n.midi += 12;
  }
  return out;
}

// --- harmony helpers -------------------------------------------------------------------------------------------

/** Chord tones for a pad: the closest voicing to the last one, no semitone clusters. */
export function voicing(ch, low, high, prev, power) {
  let pcs = power ? [ch.root, pcOf(ch.root + 7)] : ch.pcs.slice();
  if (pcs.length > 4) pcs = pcs.filter((pc) => pc !== pcOf(ch.root + 7));
  if (pcs.length > 4) pcs = pcs.slice(0, 4);
  const opts = pcs.map((pc) => {
    const o = [];
    for (let m = low + pcOf(pc - low); m <= high; m += 12) o.push(m);
    return o.length ? o : [low + pcOf(pc - low)];
  });
  let best = null;
  let bestScore = Infinity;
  const pick = (i, acc) => {
    if (i === opts.length) {
      const v = acc.slice().sort((a, b) => a - b);
      let score = 0;
      for (let j = 1; j < v.length; j++) if (v[j] - v[j - 1] <= 1) score += 30;
      score += Math.max(0, v[v.length - 1] - v[0] - 16) * 3;
      if (prev && prev.length === v.length) for (let j = 0; j < v.length; j++) score += Math.abs(v[j] - prev[j]);
      else score += Math.abs(v.reduce((s, x) => s + x, 0) / v.length - (low + high) / 2);
      if (score < bestScore) {
        bestScore = score;
        best = v;
      }
      return;
    }
    for (const m of opts[i]) {
      acc.push(m);
      pick(i + 1, acc);
      acc.pop();
    }
  };
  pick(0, []);
  if (power) best = [...best, best[0] + 12];
  return best;
}

function arpTones(ch, low, oct) {
  let pcs = ch.pcs.slice();
  if (pcs.length > 4) pcs = pcs.filter((pc) => pc !== pcOf(ch.root + 7));
  const out = [];
  for (let o = 0; o < oct; o++) for (const pc of pcs) out.push(low + pcOf(pc - low) + 12 * o);
  return [...new Set(out)].sort((a, b) => a - b);
}

function patIndex(pat, pos, n) {
  if (Array.isArray(pat)) return pat[pos % pat.length] % n;
  if (pat === "down") return n - 1 - (pos % n);
  if (pat === "updown") {
    const k = pos % Math.max(1, 2 * n - 2);
    return k < n ? k : 2 * n - 2 - k;
  }
  return pos % n;
}

function bassNote(sym, ch, low, target, key, r) {
  const R = low + pcOf(ch.bass - low);
  const root = low + pcOf(ch.root - low);
  switch (sym) {
    case "O":
      return R + 12;
    case "5": {
      const f = root + (ch.iv.includes(6) && !ch.iv.includes(7) ? 6 : 7);
      return f > low + 14 ? f - 12 : f;
    }
    case "3": {
      const t = ch.iv.find((x) => x === 3 || x === 4) ?? ch.iv.find((x) => x === 5 || x === 2) ?? 7;
      return root + t;
    }
    case "7": {
      const s = ch.iv.find((x) => x === 10 || x === 11);
      return s ? root + s : root + 12;
    }
    case "T":
      return low + pcOf(key.tonic - low);
    case "a": {
      const tm = low + pcOf(target.bass - low);
      const d = key.toDeg(tm);
      return key.fromDeg(d + (r.chance(0.35) ? 1 : -1));
    }
    default:
      return R;
  }
}

// --- the composer ----------------------------------------------------------------------------------------------

export class Composer {
  constructor(name, { seed = 1 } = {}) {
    this.name = name;
    this.th = THEMES[name];
    if (!this.th) throw new Error(`no theme "${name}"`);
    this.c = compile(this.th);
    this.r = rng(((seed >>> 0) ^ hashStr(name)) >>> 0);
    this.bar = 0;
    this.sec = null;
    this.secBar = 0;
    this.reps = {};
    this.same = 0;
    this.upcoming = "A";
    this.prevVoicing = null;
    this.lastLead = null;
    this.arpPos = 0;
    this.arpPat = null;
    this.drumVar = 0;
    this.bassVar = 0;
    this.lift = 0;
  }

  enter() {
    const name = this.upcoming;
    this.same = this.sec && this.sec.name === name ? this.same + 1 : 0;
    this.sec = this.c.sections[name];
    this.rep = this.reps[name] = (this.reps[name] ?? -1) + 1;
    this.secBar = 0;
    this.lastLead = null;
    const opts = { ...this.th.form[name] };
    if (this.same >= 1 && Object.keys(opts).length > 1) delete opts[name];
    this.upcoming = this.r.weighted(opts);
    const sec = this.sec;
    const chordAt = (step) => {
      const segs = sec.chords[Math.min(sec.bars - 1, Math.max(0, Math.floor(step / 16)))];
      const s = step - Math.floor(step / 16) * 16;
      let c = segs[0];
      for (const x of segs) if (s >= x.step) c = x;
      return c.ch;
    };
    this.mel = sec.mel ? vary(sec.mel, { r: this.r, rep: this.rep, key: this.c.key, chordAt, lo: this.th.lead.low, hi: this.th.lead.high, bars: sec.bars }) : null;
    this.alt = !!this.th.lead.alt && this.rep > 0 && this.r.chance(0.45);
  }

  /** The next bar at intensity i: { bar, section, secBar, bars, rep, chords, events }. */
  next(i) {
    if (!this.sec || this.secBar >= this.sec.bars) this.enter();
    const th = this.th;
    const c = this.c;
    const sec = this.sec;
    const b = this.secBar;
    const r = this.r;
    const L = levels(i, th);
    const segs = sec.chords[b];
    const nextSegs = b + 1 < sec.bars ? sec.chords[b + 1] : c.sections[this.upcoming].chords[0];
    const chordAt = (step) => {
      let x = segs[0];
      for (const s of segs) if (step >= s.step) x = s;
      return x.ch;
    };
    const nextChordAfter = (step) => segs.find((s) => s.step > step)?.ch ?? nextSegs[0].ch;
    const ev = [];
    const key = c.key;

    if (b % 4 === 0) {
      if (r.chance(0.4)) this.drumVar = r.int(8);
      if (r.chance(0.5)) this.bassVar = r.int(8);
      if (th.arp && (!this.arpPat || r.chance(0.5))) this.arpPat = r.pick(th.arp.pats);
      this.lift = 0;
      if (L.lift && th.lead.lift && this.mel && r.chance(0.5)) {
        const ph = this.mel.filter((n) => n.step >= b * 16 && n.step < (b + 4) * 16);
        if (ph.length && Math.max(...ph.map((n) => n.midi)) + 12 <= th.lead.high) this.lift = 12;
      }
    }

    // Pads: sustained chords, or rhythmic stabs once the groove is in.
    const pad = th.pad;
    const stab = !sec.breakdown && L.drums && pad.stabs ? c.stabs[L.drums] ?? (L.drums === "full" ? c.stabs.main : null) : null;
    segs.forEach((s, j) => {
      const end = segs[j + 1]?.step ?? 16;
      const v = voicing(s.ch, pad.low, pad.high, this.prevVoicing, pad.power);
      this.prevVoicing = pad.power ? v.slice(0, -1) : v;
      if (stab) {
        for (const h of stab) if (h.step >= s.step && h.step < end) ev.push({ layer: "pad", step: h.step, len: 1.5, midis: v, vel: h.vel, stab: true });
      } else {
        ev.push({ layer: "pad", step: s.step, len: end - s.step, midis: v, vel: 0.9 });
      }
    });

    // Bass.
    if (L.bass) {
      const pats = c.bass[sec.breakdown ? "light" : L.bass];
      const p = pats.length ? pats[this.bassVar % pats.length] : [];
      for (const n of p) {
        const ch = chordAt(n.step);
        const m = bassNote(n.sym, ch, th.bass.low, nextChordAfter(n.step), key, r);
        ev.push({ layer: "bass", step: n.step, len: n.len, midi: m, vel: n.step % 4 === 0 ? 1 : 0.8 });
      }
    }

    // Drums.
    if (L.drums && !sec.breakdown) {
      const lvl = L.drums;
      const variants = c.drums[lvl].length ? c.drums[lvl] : c.drums.main;
      let pat = variants[this.drumVar % variants.length];
      const last = b === sec.bars - 1;
      const fill = L.fills && c.drums.fills.length && ((last && (sec.bars >= 8 || r.chance(0.5))) || (lvl === "full" && b === 3 && sec.bars >= 8 && r.chance(0.5)));
      if (fill) pat = r.pick(c.drums.fills);
      for (const lane of pat) {
        for (const h of lane.hits) {
          let inst = lane.inst;
          if (inst === "hat" && h.open) inst = "ohat";
          let vel = h.vel;
          if (inst === "hat" || inst === "shaker") vel *= 0.85 + 0.3 * r.next();
          if (inst === "hat" && !fill && lvl !== "light" && h.step === 14 && r.chance(0.15)) inst = "ohat";
          ev.push({ layer: "drums", inst, step: h.step, vel });
        }
      }
      if (lvl === "full" && !fill) {
        for (let k = 0; k < 2; k++) {
          const s = r.pick([3, 7, 11, 15, 6, 14]);
          if (r.chance(0.3) && !ev.some((e) => e.inst === "snare" && e.step === s)) ev.push({ layer: "drums", inst: "snare", step: s, vel: 0.3 });
        }
      }
      if (b === 0 && lvl !== "light" && this.bar > 0) ev.push({ layer: "drums", inst: "crash", step: 0, vel: 0.75 });
    } else if (sec.breakdown && L.fills && b === sec.bars - 1) {
      for (let s = 0; s < 16; s++) if (s >= 8 || s % 2 === 0) ev.push({ layer: "drums", inst: "snare", step: s, vel: 0.22 + (0.6 * s) / 15 });
      ev.push({ layer: "fx", inst: "riser", step: 0, len: 16, vel: 0.8 });
    } else if (sec.breakdown && L.fills) {
      const light = c.drums.light[0] ?? [];
      for (const lane of light) for (const h of lane.hits) if (lane.inst !== "kick") ev.push({ layer: "drums", inst: lane.inst === "hat" && h.open ? "ohat" : lane.inst, step: h.step, vel: h.vel * 0.7 });
    }

    // Lead (and the counter-melody under it).
    const firstPhrase = b < Math.min(4, sec.bars / 2);
    if (this.mel && (!L.sparse || firstPhrase)) {
      const lo = b * 16;
      for (const n of this.mel) {
        if (n.step < lo || n.step >= lo + 16) continue;
        const m = n.midi + this.lift;
        const prev = this.lastLead;
        const glideFrom = th.lead.glide && prev && prev.end === n.step && Math.abs(prev.midi - m) <= 7 ? prev.midi : null;
        const vel = (n.step % 16 === 0 ? 1 : 0.88) * (L.sparse ? 0.72 : i < 1 ? 0.86 : 1) * (0.94 + 0.12 * r.next());
        ev.push({ layer: "lead", step: n.step - lo, len: n.len, midi: m, vel, glideFrom, alt: this.alt });
        this.lastLead = { midi: m, end: n.step + n.len };
        if (L.counter && n.len >= 2) {
          const ch = chordAt(n.step - lo);
          let h = key.fromDeg(key.toDeg(m) + (th.counter.interval ?? -2));
          if (clashes(pcOf(h), ch) || h >= m - 2) {
            h = null;
            for (let d = 3; d <= 9 && h === null; d++) if (ch.pcs.includes(pcOf(m - d))) h = m - d;
          }
          if (h !== null) ev.push({ layer: "counter", step: n.step - lo, len: n.len, midi: h, vel: vel * 0.8 });
        }
      }
    }

    // Arpeggios (also through breakdowns once the groove is in, to keep the motion).
    if (th.arp && (L.arp || (sec.breakdown && L.fills))) {
      const a = th.arp;
      const rate = a.rate ?? 1;
      for (let s = 0; s < 16; s += rate) {
        const tones = arpTones(chordAt(s), a.low, a.oct ?? 2);
        ev.push({ layer: "arp", step: s, len: rate * 0.8, midi: tones[patIndex(this.arpPat ?? "up", this.arpPos++, tones.length)], vel: s % 4 === 0 ? 1 : 0.72 });
      }
    }

    // Texture: sparse bells on chord tones, more of them where the lead rests.
    if (L.tex) {
      const t = th.tex;
      const p = (t.prob / 4) * (L.sparse && !firstPhrase ? 1.8 : 1);
      let n = 0;
      for (let s = 0; s < 16; s += 2) {
        if (n < 3 && r.chance(p)) {
          const pc = r.pick(chordAt(s).pcs);
          ev.push({ layer: "tex", step: s, len: 6, midi: t.low + pcOf(pc - t.low) + (r.chance(0.3) ? 12 : 0), vel: 0.5 + 0.5 * r.next() });
          n++;
        }
      }
    }

    this.secBar++;
    this.bar++;
    return {
      bar: this.bar - 1,
      section: sec.name,
      secBar: b,
      bars: sec.bars,
      rep: this.rep,
      chords: segs.map((s) => ({ step: s.step, sym: s.ch.sym, pcs: s.ch.pcs, root: s.ch.root })),
      events: ev.sort((x, y) => x.step - y.step),
    };
  }
}
