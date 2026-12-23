// How a room's stations are played (rooms-3d.js runs them; realm/citadel/rooms.js says where they are). Every play is
// driven by taps of the one Use button (E, a gamepad's A, the phone's Act), so it plays the same everywhere, and by
// standing where you are; the station's moving part (rooms/<kind>.js) shows it in 3D, the meter (rooms-3d.js) in words.
//
//   const p = PLAYS[type](opts)     p.tap()   p.update(dt, still) -> 'done' | 'fail' | null   p.meter -> { value, ... }
//   p.prompt: the words on the Use button now; p.hit: 1 just after a good tap, falling to 0 (the part's swing, its sparks)
//
// Types:
//   pump    tap n times (the bellows, a candle's taper, the hedge shears)
//   beat    tap on the beat: n good taps (a tap off the beat counts nothing); the hammer, the drill's strikes
//   dial    a pointer sweeps; tap as it crosses each of `marks` marks in turn (a miss starts that mark over)
//   breathe stand still for `secs` seconds (moving starts it over): the breathing stones, the trial's bell's last ring
//   tap     one tap (take a writ, begin the trial, pick up a box)
import { pin01 as clamp01 } from "../../../helpers.js";

function pump({ n = 6, words = "Tap to pump" } = {}) {
  let k = 0;
  const p = {
    kind: "pump", hit: 0, prompt: words,
    meter: { value: 0, label: `0 / ${n}` },
    tap() { k++; p.hit = 1; p.meter.value = k / n; p.meter.label = `${k} / ${n}`; },
    update(dt) { p.hit = Math.max(0, p.hit - dt * 3); return k >= n ? "done" : null; },
  };
  return p;
}

function beat({ n = 5, period = 0.9, window = 0.17, words = "Tap on the beat" } = {}) {
  let k = 0, t = 0, missed = 0;
  const p = {
    kind: "beat", hit: 0, miss: 0, prompt: words,
    meter: { value: 0, label: `0 / ${n}`, pulse: 0 },
    tap() {
      const ph = (t % period) / period, off = Math.min(ph, 1 - ph) * period; // seconds from the nearest beat
      if (off <= window) (k++, (p.hit = 1));
      else (missed++, (p.miss = 1));
      p.meter.value = k / n;
      p.meter.label = `${k} / ${n}${missed ? ` · ${missed} off the beat` : ""}`;
    },
    update(dt) {
      t += dt;
      p.hit = Math.max(0, p.hit - dt * 3);
      p.miss = Math.max(0, p.miss - dt * 3);
      p.meter.pulse = 1 - (t % period) / period; // 1 on the beat, falling
      return k >= n ? "done" : null;
    },
  };
  return p;
}

function dial({ marks = 3, speed = 0.55, window = 0.06, words = "Tap as the pointer meets the mark", seed = 0.37 } = {}) {
  // the pointer runs 0 → 1 → 0 along the dial; each mark sits somewhere else on it
  const at = Array.from({ length: marks }, (_, i) => 0.15 + (((seed + i * 0.618) % 1) * 0.7));
  let k = 0, t = 0;
  const p = {
    kind: "dial", hit: 0, miss: 0, prompt: words,
    meter: { value: 0, label: `mark 1 of ${marks}`, pointer: 0, mark: at[0], window },
    tap() {
      if (Math.abs(p.meter.pointer - at[k]) <= window) {
        k++;
        p.hit = 1;
        if (k < marks) (p.meter.mark = at[k]), (p.meter.label = `mark ${k + 1} of ${marks}`);
      } else p.miss = 1;
      p.meter.value = k / marks;
    },
    update(dt) {
      t += dt * speed;
      p.meter.pointer = 1 - Math.abs(1 - ((t * 2) % 2)); // a sweep back and forth
      p.hit = Math.max(0, p.hit - dt * 3);
      p.miss = Math.max(0, p.miss - dt * 3);
      return k >= marks ? "done" : null;
    },
  };
  return p;
}

function breathe({ secs = 6, words = "Stand still and breathe" } = {}) {
  let t = 0;
  const p = {
    kind: "breathe", hit: 0, prompt: words,
    meter: { value: 0, label: "in… and out", breath: 0 },
    tap() {},
    update(dt, still) {
      t = still ? t + dt : 0; // moving starts it over
      p.meter.value = clamp01(t / secs);
      p.meter.breath = 0.5 - 0.5 * Math.cos((t / 4) * Math.PI * 2); // four seconds a breath
      p.meter.label = still ? (p.meter.breath > 0.5 ? "out…" : "in…") : "stand still";
      return t >= secs ? "done" : null;
    },
  };
  return p;
}

function tap({ words = "Tap" } = {}) {
  let done = false;
  return { kind: "tap", hit: 0, prompt: words, meter: { value: 0, label: "" }, tap() { done = true; }, update: () => (done ? "done" : null) };
}

export const PLAYS = { pump, beat, dial, breathe, tap };
