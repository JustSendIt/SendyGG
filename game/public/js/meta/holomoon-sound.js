// The Holo Moon's club music (UNIVERSE.md §4 "The Holo Moon"): a four-on-the-floor house groove made here, Web Audio
// only, no samples. Kick, claps, hats, a rolling bass, a plucked arpeggio, pads, the build's riser and the drop's
// boom, all our own, following the set in moonshow.js. It is scheduled on the server's clock (holomoon.js passes it),
// a fifth of a second ahead, so every screen in the club plays the same beat at the same moment. It goes through the
// soundtrack's own bus (sfx.js's mixer: the music switch and slider, mute all, the limiter), and stays silent in hidden
// tabs, with the sound off and under the motion pause.
//
//   const club = createClubSound();
//   club.update(serverMs, { level, muffle })   every frame: level 0..1 (0 silent), muffle 0..1 (through the shell)
//   club.stop()
import { audioCore, musicOn } from "../sfx.js";
import { BEAT_MS, CHORDS, showAt } from "./moonshow.js";
import { hzOf as F } from "../helpers.js";

const STEP_MS = BEAT_MS / 4; // a sixteenth
const AHEAD = 0.2; // s scheduled ahead of the clock
// the drop's hook, our own: two bars of eighths over the chords (0 rests), a bar's eight notes each
const HOOK = [
  [81, 0, 79, 81, 84, 0, 81, 79],
  [77, 0, 76, 77, 79, 0, 77, 76],
  [76, 0, 74, 76, 79, 0, 76, 72],
  [74, 0, 79, 0, 78, 79, 81, 0],
];

export function createClubSound() {
  let core = null, bus = null, filt = null, noise = null, last = -1, on = false;

  function ensure() {
    core = audioCore();
    if (!core) return false;
    if (bus) return true;
    const c = core.ctx;
    bus = c.createGain();
    bus.gain.value = 0;
    filt = c.createBiquadFilter();
    filt.type = "lowpass";
    filt.frequency.value = 18000;
    bus.connect(filt);
    filt.connect(core.music);
    noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const ch = noise.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    return true;
  }

  // --- the voices --------------------------------------------------------------------------------------------
  function env(at, g, a, d, node) {
    const v = core.ctx.createGain();
    v.gain.setValueAtTime(0.0001, at);
    v.gain.exponentialRampToValueAtTime(g, at + a);
    v.gain.exponentialRampToValueAtTime(0.0001, at + a + d);
    node.connect(v);
    v.connect(bus);
    return v;
  }
  function osc(type, f, at, len) {
    const o = core.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, at);
    o.start(at);
    o.stop(at + len + 0.05);
    return o;
  }
  function hiss(at, len, type, freq, q = 0.7) {
    const s = core.ctx.createBufferSource();
    s.buffer = noise;
    const f = core.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, at);
    f.Q.value = q;
    s.connect(f);
    s.start(at, Math.random() * 0.5, len + 0.05);
    return { s, f };
  }
  const kick = (at, g = 0.9) => {
    const o = osc("sine", 150, at, 0.32);
    o.frequency.exponentialRampToValueAtTime(46, at + 0.11);
    env(at, g, 0.003, 0.3, o);
  };
  const clap = (at, g = 0.22) => {
    for (const k of [0, 0.011, 0.023]) env(at + k, g, 0.002, k ? 0.03 : 0.16, hiss(at + k, 0.18, "bandpass", 1500, 1.1).f);
  };
  const hat = (at, g = 0.07, open = false) => env(at, g, 0.002, open ? 0.16 : 0.035, hiss(at, open ? 0.2 : 0.05, "highpass", 8000).f);
  function bass(at, note, len, bright) {
    const o = osc("sawtooth", F(note), at, len);
    const f = core.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.Q.value = 6;
    f.frequency.setValueAtTime(220 + 900 * bright, at);
    f.frequency.exponentialRampToValueAtTime(140, at + len);
    o.connect(f);
    env(at, 0.16, 0.004, len, f);
  }
  function pluck(at, note, bright, g = 0.05) {
    const f = core.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(900 + 5200 * bright, at);
    f.frequency.exponentialRampToValueAtTime(500, at + 0.2);
    for (const det of [-9, 9]) {
      const o = osc("sawtooth", F(note), at, 0.24);
      o.detune.value = det;
      o.connect(f);
    }
    env(at, g, 0.003, 0.22, f);
  }
  function pad(at, chord, len, g) {
    const f = core.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 1400;
    for (const n of chord)
      for (const det of [-12, 12]) {
        const o = osc("sawtooth", F(n + 12), at, len);
        o.detune.value = det;
        o.connect(f);
      }
    const v = core.ctx.createGain();
    v.gain.setValueAtTime(0.0001, at);
    v.gain.exponentialRampToValueAtTime(g, at + 0.4);
    v.gain.setValueAtTime(g, at + len - 0.3);
    v.gain.exponentialRampToValueAtTime(0.0001, at + len);
    f.connect(v);
    v.connect(bus);
  }
  function lead(at, note, len) {
    const f = core.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 3200;
    for (const [type, det] of [["square", 0], ["sawtooth", 7]]) {
      const o = osc(type, F(note), at, len);
      o.detune.value = det;
      o.connect(f);
    }
    env(at, 0.045, 0.006, len, f);
  }
  function riser(at, len, from, to) {
    const { f } = hiss(at, len, "bandpass", from, 2.5);
    f.frequency.exponentialRampToValueAtTime(to, at + len);
    env(at, 0.06, len * 0.9, 0.08, f);
  }
  function boom(at) {
    const o = osc("sine", 70, at, 1.4);
    o.frequency.exponentialRampToValueAtTime(28, at + 1.2);
    env(at, 0.8, 0.005, 1.3, o);
    env(at, 0.12, 0.004, 1.6, hiss(at, 1.7, "highpass", 3000).f);
  }

  /** One sixteenth: what the set plays on step n, at audio time `at`. */
  function play(n, at) {
    const s = showAt(n * STEP_MS + 1);
    const i = ((n % 16) + 16) % 16; // the sixteenth in the bar
    const sec = s.section;
    const bright = s.energy;
    const ch = CHORDS[((s.bar % 4) + 4) % 4];
    if (i === 0 && s.drop && s.sinceDrop < 0.1) boom(at);
    // drums
    if (sec !== "break" && i % 4 === 0) kick(at, sec === "build" && s.build > 0.94 ? 0.5 : 0.9);
    if (sec === "build") {
      const every = s.build > 0.85 ? 1 : s.build > 0.5 ? 2 : 4;
      if (i % every === 0 && (every < 4 || i % 8 === 4)) clap(at, 0.08 + 0.16 * s.build);
      if (i === 0) riser(at, (BEAT_MS * 4) / 1000, 300 + 3000 * s.build, 600 + 6000 * s.build);
    } else if (sec !== "break" && i % 8 === 4) clap(at);
    if (sec !== "break") {
      if (i % 4 === 2) hat(at, 0.08, s.drop);
      else if (s.drop && i % 2 === 1) hat(at, 0.03);
    }
    // the bass rolls on the off-sixteenths
    if ((sec === "groove" || s.drop) && i % 4 !== 0) bass(at, ch[0] - 12, STEP_MS / 1000, bright);
    if (sec === "build" && i % 4 === 2) bass(at, ch[0] - 12, (STEP_MS * 2) / 1000, bright);
    // the arpeggio: up the chord, an octave higher every other bar
    if (s.drop || (sec === "build" && s.build > 0.25) || (sec === "break" && i % 2 === 0)) {
      const note = ch[i % 3] + 12 + (s.bar % 2 ? 12 : 0) + (i % 6 === 5 ? 12 : 0);
      pluck(at, note, sec === "break" ? 0.2 : bright, sec === "break" ? 0.035 : 0.05);
    }
    // pads: the groove and the breakdown hold the chord a bar
    if (i === 0 && (sec === "groove" || sec === "break")) pad(at, ch, (BEAT_MS * 4) / 1000, sec === "break" ? 0.03 : 0.018);
    // the hook in the drops
    if (s.drop && i % 2 === 0) {
      const note = HOOK[((s.bar % 4) + 4) % 4][i / 2];
      if (note) lead(at, note, (STEP_MS * 1.8) / 1000);
    }
  }

  return {
    update(serverMs, { level = 1, muffle = 0 } = {}) {
      const live = musicOn() && !document.hidden && !document.documentElement.classList.contains("motion-off");
      if (!live || level <= 0.001) {
        if (bus && on) bus.gain.setTargetAtTime(0, core.ctx.currentTime, 0.15);
        on = false;
        last = -1;
        return;
      }
      if (!ensure()) return;
      const c = core.ctx;
      if (c.state !== "running") return;
      on = true;
      bus.gain.setTargetAtTime(0.55 * level, c.currentTime, 0.25);
      filt.frequency.setTargetAtTime(muffle > 0.5 ? 480 : 18000, c.currentTime, 0.2);
      const lat = c.outputLatency || c.baseLatency || 0;
      const want = Math.floor((serverMs + AHEAD * 1000) / STEP_MS);
      let from = last >= 0 ? last + 1 : Math.ceil(serverMs / STEP_MS);
      if (want - from > 16) from = want - 2; // the clock jumped: pick up from now
      for (let n = from; n <= want; n++) {
        const at = c.currentTime + (n * STEP_MS - serverMs) / 1000 - lat;
        if (at > c.currentTime + 0.005) play(n, at);
      }
      if (want >= from) last = want;
    },
    stop() {
      if (bus) bus.gain.setTargetAtTime(0, core.ctx.currentTime, 0.1);
      on = false;
      last = -1;
    },
  };
}
