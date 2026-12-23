// The zen garden score's composer (js/engine/audio/zen-score.js): every note it writes is in the mode playing, it
// never writes the same phrase twice, the game's own theme ("breath") keeps coming back, and every name the game
// plays (old themes, regions, realm areas, the Sendlands' regions, sound names) has a mood or a gesture. Since
// 2026-12-06 its orchestra and downbeat too: slow, never a loop, and the binaural beat in tune on the strings' ground.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ZenComposer, MODES, MOODS, MOOD_NAMES, TONIC, CHAKRAS, CHORDS, chakraAt, moodOf, moodFor, kindOf, STING_KIND, voicing, binaural, groundOf, PAD_LO, PAD_HI } from "../../public/js/engine/audio/zen-score.js";
import { rng } from "../../public/js/engine/audio/theory.js";

const PITCHED = new Set(["koto", "shamisen", "bass", "flute", "bell", "rin", "drip", "harp", "celesta", "pad", "horn", "reed", "sub"]);
const SUSTAINED = new Set(["pad", "horn", "reed", "sub"]); // the standing voices: held notes that would beat against the ground
const LEAD = new Set(["koto", "shamisen", "flute", "reed"]);
const hzOf = (m) => 440 * Math.pow(2, (m - 69) / 12);
const pcs = (mode) => new Set(MODES[mode].map((s) => s % 12));
const inMode = (midi, mode, tonic = TONIC) => pcs(mode).has((((midi - tonic) % 12) + 12) % 12);
function notesOf(events) {
  const out = [];
  for (const e of events) {
    if (!PITCHED.has(e.inst)) continue;
    if (e.notes) out.push(...e.notes.map((n) => n.midi));
    else if (e.chord) out.push(...e.chord);
    else out.push(e.midi);
  }
  return out;
}

test("every note is in the phrase's mode, in every mood, by day, by night and in a fight", () => {
  for (const mood of MOOD_NAMES) {
    const c = new ZenComposer({ seed: 7, mood });
    for (const [daylight, intensity] of [[1, 0], [0, 0], [1, 2], [0.5, 1]]) {
      c.tonic = chakraAt(daylight * 900 + intensity * 400).tonic;
      c.daylight = daylight;
      c.intensity = intensity;
      for (let i = 0; i < 40; i++) {
        const p = c.phrase();
        assert.ok(MODES[p.mode], p.mode);
        assert.ok(p.secs > 0.5 && p.secs < 90, `${mood}: ${p.secs}s`);
        for (const e of p.events) assert.ok(e.t >= -0.1 && e.t <= p.secs + 0.01, `${mood} ${e.inst} at ${e.t} of ${p.secs}`);
        for (const m of notesOf(p.events)) assert.ok(inMode(m, p.mode, p.tonic), `${mood}/${p.mode}: ${m}`);
        for (const m of notesOf(p.events)) assert.ok(m <= 86, `${mood}: ${m} is too high`); // nothing over D6
      }
    }
  }
});

test("night and combat change the mode; combat is faster", () => {
  const c = new ZenComposer({ seed: 3, mood: "garden" });
  assert.equal(c.mode, "yo");
  const calm = c.bpm;
  c.daylight = 0;
  assert.notEqual(c.mode, "yo");
  c.daylight = 1;
  c.intensity = 2;
  assert.equal(c.mode, "hira");
  assert.ok(c.bpm > calm);
});

test("never a loop: three hours of phrases, none the same, and the theme keeps coming back", () => {
  const c = new ZenComposer({ seed: 12345, mood: "garden" });
  const seen = new Set();
  let secs = 0;
  let since = 0;
  let longest = 0;
  let n = 0;
  while (secs < 3 * 3600) {
    c.daylight = (Math.sin(secs / 1800) + 1) / 2;
    c.intensity = n % 37 < 4 ? 1.6 : 0.2;
    const p = c.phrase();
    secs += p.secs;
    n++;
    const sig = p.events.map((e) => `${e.inst}${e.notes ? e.notes.map((x) => x.midi).join(".") : e.midi}@${e.t.toFixed(2)}`).join(" ");
    if (p.events.length > 3) {
      assert.ok(!seen.has(sig), `phrase ${n} repeats`);
      seen.add(sig);
    }
    since = p.motif === "breath" ? 0 : since + 1;
    longest = Math.max(longest, since);
  }
  assert.ok(n > 250, `${n} phrases`);
  assert.ok(longest <= 10, `the theme was away for ${longest} phrases`);
});

test("two sessions sound different; the same seed is the same score", () => {
  const run = (seed) => {
    const c = new ZenComposer({ seed, mood: "lake" });
    return Array.from({ length: 20 }, () => notesOf(c.phrase().events).join(",")).join("|");
  };
  assert.equal(run(1), run(1));
  assert.notEqual(run(1), run(2));
});

test("every name the game plays has a mood", () => {
  for (const name of ["title", "forge", "kingdom", "valley", "battle", "shop", "night", "victory"]) assert.ok(MOODS[moodOf(name)], name);
  for (const r of ["citadel", "whisperwood", "lakes", "meadows", "hashrock", "gorge", "ruins", "dunes", "spires", "peaks", "mire", "reef", "void"]) assert.notEqual(moodOf(r), "garden", r === "citadel" ? "" : r);
  for (const a of ["fields", "woods", "docks", "city", "workshop", "arena", "stands", "clubhouse", "cave", "sea", "hub"]) assert.ok(MOODS[moodOf(a)], a);
  assert.equal(moodOf("anything else"), "garden");
  // land mode passes the Sendlands catalogue's music names, and the region as the place
  for (const [music, r] of [["wood", "whisperwood"], ["hills", "hashrock"], ["citadel", "citadel"]]) {
    assert.notEqual(moodOf(music), "garden", music);
    assert.equal(moodFor(music, r), moodOf(r));
  }
  assert.equal(moodFor("title", "town"), "garden");
});

test("sounds get gestures, hits raise the heat, footsteps and engines get nothing", () => {
  assert.equal(kindOf("levelup"), "triumph");
  assert.equal(kindOf("coin"), "gather");
  assert.equal(kindOf("open"), "open");
  assert.equal(kindOf("hit"), "strike");
  for (const [n, k] of [["quest-complete", "quest"], ["error-soft", "doubt"], ["gift-burst", "gather"], ["shard", "gather"], ["hitBig", "strike"]]) assert.equal(kindOf(n), k, n);
  assert.equal(kindOf("step"), null);
  assert.equal(kindOf("motoHum"), null);
  const c = new ZenComposer({ seed: 9, mood: "moonlit" });
  c.daylight = 0;
  const kinds = new Set([...Object.values(STING_KIND), "touch", "open", "close", "gather", "build", "rush", "doubt", "alarm", "water", "region"]);
  for (const k of kinds) {
    const ev = c.gesture(k);
    assert.ok(ev.length > 0, k);
    for (const e of ev) if (!e.bend && PITCHED.has(e.inst)) for (const m of notesOf([e])) assert.ok(inMode(m, c.mode, c.tonic), `${k}: ${m}`);
  }
  // a run of clicks walks the scale: not the same note over and over
  const taps = Array.from({ length: 12 }, () => c.gesture("touch")[0].midi);
  assert.ok(new Set(taps).size >= 4, taps.join(" "));
});

test("down tempo: every mood is slow, and a calm phrase's melody is followed by silence", () => {
  for (const [name, m] of Object.entries(MOODS)) assert.ok(m.bpm[1] <= 64, `${name}: ${m.bpm}`);
  const c = new ZenComposer({ seed: 5, mood: "garden" });
  let busy = 0;
  for (let i = 0; i < 100; i++) {
    const p = c.phrase();
    // the garden and the woodwind rest (ma); the strings and the downbeat may run on under the silence
    const last = Math.max(0, ...p.events.filter((e) => LEAD.has(e.inst)).map((e) => e.t + (e.notes ? e.dur : 0)));
    if (p.secs - last < 3) busy++;
  }
  assert.ok(busy < 20, `${busy} of 100 phrases leave under 3 s of silence`);
});

test("the downbeat is slow: 30–80 bpm in every mood and fight, whole bars, kicks and backbeats never hurried", () => {
  for (const mood of MOOD_NAMES) {
    const c = new ZenComposer({ seed: 21, mood });
    for (const [daylight, intensity] of [[1, 0], [0, 0], [1, 2], [0.5, 1]]) {
      c.daylight = daylight;
      c.intensity = intensity;
      for (let i = 0; i < 30; i++) {
        const p = c.phrase();
        assert.ok(p.bpm >= 30 && p.bpm <= 80, `${mood}: ${p.bpm} bpm`);
        const bars = p.secs / ((4 * 60) / p.bpm);
        assert.ok(Math.abs(bars - Math.round(bars)) < 1e-6 && bars >= 1, `${mood}: ${bars} bars`);
        const kicks = p.events.filter((e) => e.inst === "kick").map((e) => e.t);
        const backs = p.events.filter((e) => e.inst === "brush" && e.accent).map((e) => e.t);
        for (let k = 1; k < kicks.length; k++) assert.ok(kicks[k] - kicks[k - 1] >= 0.75, `${mood}: kicks ${kicks[k - 1]} → ${kicks[k]}`);
        for (let k = 1; k < backs.length; k++) assert.ok(backs[k] - backs[k - 1] >= 1.5, `${mood}: backbeats ${backs[k - 1]} → ${backs[k]}`);
        for (const e of p.events) if (e.inst === "brush") assert.ok(e.vel <= 0.7, "brushes stay soft");
      }
    }
  }
  // the downbeat comes and goes: over an hour of the garden it is sometimes out, sometimes a heartbeat, sometimes in
  const c = new ZenComposer({ seed: 8, mood: "garden" });
  const seen = {};
  for (let s = 0; s < 3600; ) {
    const p = c.phrase();
    s += p.secs;
    seen[p.groove] = (seen[p.groove] ?? 0) + 1;
  }
  for (const g of ["groove", "heartbeat"]) assert.ok(seen[g] > 3, JSON.stringify(seen));
  assert.ok((seen.none ?? 0) + (seen.sub ?? 0) > 3, JSON.stringify(seen));
});

test("the orchestra's chords: in the mode, never a semitone or tritone against the ground, voices moving by small steps", () => {
  for (const [mode, list] of Object.entries(CHORDS)) {
    assert.ok(list.length >= 1, mode);
    for (const c of list) {
      for (const p of c) assert.ok(MODES[mode].includes(p), `${mode}: ${p}`);
      for (const a of [0, ...c]) for (const b of c) assert.ok(![1, 6, 11].includes((((a - b) % 12) + 12) % 12), `${mode}: ${a}/${b}`);
    }
  }
  const r = rng(4);
  for (const T of [55, 60, 62, 66]) {
    let prev = null;
    for (let i = 0; i < 200; i++) {
      const mode = Object.keys(CHORDS)[i % 6];
      const pcs = r.pick(CHORDS[mode]);
      const v = voicing(pcs, T, prev, r);
      for (const p of pcs) assert.ok(v.some((m) => (((m - T) % 12) + 12) % 12 === p), `T${T}: ${pcs} in ${v}`);
      for (const m of v) assert.ok(m >= T + PAD_LO && m <= T + PAD_HI && m !== groundOf(T), `T${T}: ${m}`);
      for (let k = 1; k < v.length; k++) assert.ok(v[k] - v[k - 1] >= 2, `T${T}: ${v}`);
      prev = v;
    }
  }
  // in the music: the strings move by small steps from chord to chord
  const c = new ZenComposer({ seed: 77, mood: "meadow" });
  let moves = 0;
  let steps = 0;
  let prev = null;
  for (let i = 0; i < 200; i++) {
    for (const e of c.phrase().events) {
      if (e.inst !== "pad") continue;
      if (prev && prev.length === e.chord.length) for (let k = 0; k < e.chord.length; k++) (moves += Math.abs(e.chord[k] - prev[k])), steps++;
      prev = e.chord;
    }
  }
  assert.ok(moves / steps < 3, `the strings move ${(moves / steps).toFixed(2)} semitones a voice`);
});

test("binaural in tune: on the strings' ground (the tonic an octave down), following the key, 4–7.83 Hz, nothing beating against it", () => {
  for (const ch of CHAKRAS) {
    assert.ok(ch.beat >= 4 && ch.beat <= 7.83, `${ch.name}: ${ch.beat}`);
  }
  const c = new ZenComposer({ seed: 31, mood: "garden" });
  let pads = 0;
  for (let s = 0; s < 1800; s += 15) {
    const j = chakraAt(s);
    c.tonic = j.tonic;
    c.beat = j.chakra.beat;
    c.daylight = (s / 900) % 1;
    c.intensity = s % 300 < 30 ? 1.8 : 0.1;
    const p = c.phrase();
    for (const e of p.events) {
      if (e.inst === "pad") {
        pads++;
        assert.equal(e.ground, p.tonic - 12, "the ground is the tonic an octave down");
        assert.equal((((e.ground % 12) + 12) % 12), j.chakra.pc, "on the chakra's note");
        assert.equal(e.beat, j.chakra.beat);
        const [l, r] = binaural(e.ground, e.beat);
        assert.ok(Math.abs((l + r) / 2 - hzOf(e.ground)) < 1e-9, "the pair sounds the ground itself");
        assert.ok(Math.abs(r - l - e.beat) < 1e-9, "and beats at the chakra's rate between the ears");
        assert.ok(l > 90 && r < 190, `${l}–${r} Hz`);
        const [lo, ro] = binaural(e.ground, e.beat, false);
        assert.equal(lo, ro, "off: both ears hear the ground");
        assert.ok(e.chord.every((m) => m > e.ground), "the strings sit over their ground");
      }
      // no held note on the ground's own pitch: in one ear it would beat with that ear's tone
      if (SUSTAINED.has(e.inst)) for (const m of notesOf([e])) assert.notEqual(m, p.tonic - 12, `${e.inst} on the ground`);
      if (e.inst === "bass") assert.notEqual(e.midi, p.tonic - 12, "the low koto off the ground");
    }
  }
  assert.ok(pads > 100, `${pads} chords`);
});

test("never a loop, the orchestra too: chord walks, woodwind lines and drum bars keep changing", () => {
  const c = new ZenComposer({ seed: 2026, mood: "garden" });
  const chords = [];
  const reeds = new Set();
  const bars = new Set();
  let reedN = 0;
  for (let s = 0; s < 3 * 3600; ) {
    c.daylight = (Math.sin(s / 1800) + 1) / 2;
    const p = c.phrase();
    s += p.secs;
    const beat = 60 / p.bpm;
    for (const e of p.events) {
      if (e.inst === "pad") chords.push(e.chord.join("."));
      if (e.inst === "reed") {
        reedN++;
        reeds.add(e.notes.map((n) => `${n.midi}:${(n.dur / beat).toFixed(2)}`).join(" "));
      }
    }
    for (let b = 0; b < p.secs / beat / 4 - 0.5; b++) {
      const bar = p.events.filter((e) => (e.inst === "kick" || e.inst === "brush" || e.inst === "taiko") && e.t >= b * 4 * beat - 0.02 && e.t < (b + 1) * 4 * beat - 0.02);
      if (bar.length) bars.add(bar.map((e) => `${e.inst[0]}${Math.round((e.t / beat - b * 4) * 4)}`).join(""));
    }
  }
  // no run of sixteen chords comes back
  const runs = new Set();
  for (let i = 0; i + 16 <= chords.length; i++) {
    const k = chords.slice(i, i + 16).join("|");
    assert.ok(!runs.has(k), `chords ${i}…${i + 15} repeat`);
    runs.add(k);
  }
  assert.ok(new Set(chords).size >= 12, `${new Set(chords).size} voicings`);
  assert.ok(reedN > 30 && reeds.size === reedN, `${reeds.size} different woodwind lines of ${reedN}`);
  assert.ok(bars.size >= 20, `${bars.size} different drum bars`);
});

test("the chakra journey: root to crown in order, each a chakra note, then round again", () => {
  assert.deepEqual(CHAKRAS.map((c) => c.name), ["root", "sacral", "solar plexus", "heart", "throat", "third eye", "crown"]);
  assert.deepEqual(CHAKRAS.map((c) => c.pc), [0, 2, 4, 5, 7, 9, 11]); // C D E F G A B
  const seen = [];
  for (let s = 0; s < 1800; s += 30) {
    const j = chakraAt(s);
    if (seen.at(-1) !== j.i) seen.push(j.i);
    assert.equal(((j.tonic % 12) + 12) % 12, j.chakra.pc);
    assert.ok(j.tonic >= 55 && j.tonic <= 66, `${j.tonic}`);
    assert.ok(j.chakra.beat >= 4 && j.chakra.beat <= 8);
  }
  assert.deepEqual(seen, [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(chakraAt(1800).i, 0);
  const c = new ZenComposer({ seed: 1, mood: "garden" });
  c.tonic = chakraAt(800).tonic;
  const p = c.phrase();
  assert.equal(p.tonic, c.tonic);
});
