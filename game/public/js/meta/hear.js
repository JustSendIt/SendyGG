// Other players, heard from where they are (3D sound: sfx.js Space, engine/audio/space.js). Read from their
// snapshots' animation codes (entities.js): footsteps while they walk or run, a jump and a landing, lift-off into
// flight, nitro, the engine of what they ride (a jet ski, a snowmobile, a motorbike, an ATV: its note rises with
// their speed), their fight's swings, casts, rolls and knocks, their emotes and their chat lines' ping. Only the
// nearest are voiced (steps from six players, engines from four) and nothing past its hearing range, so a busy
// plaza costs a handful of panners. None of it answers in the zen score (that's for what you do).
//
//   const hear = createHearing({ entities, bus });  hear.update(dt) every frame;  hear.ping(entity) on a chat line
import { Chip } from "./sounds.js";
import { Space } from "../sfx.js";
import { hit as fightSfx } from "./combat/sounds.js";
import { FIGHT_KIND } from "./combat/core.js";
import { CAR_ANIM } from "./circuit/cars.js";
import { skateOf } from "./skate/anim.js";

/** What they're doing, by snapshot code: on foot, in the air, flying, riding (and on what), fighting. */
export function motionOf(anim) {
  const a = anim | 0;
  if (a === 1) return { foot: "walk" };
  if (a === 2) return { foot: "run" };
  if (a === 8) return { foot: "run", nitro: true };
  if (a === 3 || a === 4) return { air: true };
  if (a === 6 || a === 7) return { fly: true };
  if (a === 9) return { fly: true, nitro: true };
  if (a === 17 || (a >= 23 && a <= 30)) return { ride: "jet", nitro: a === 30, air: a >= 23 && a <= 29 };
  if (a >= 31 && a <= 39) return { ride: "sled", nitro: a === 33, air: a === 32 || a === 34 };
  if ((a >= 40 && a <= 49) || a === 65) return { ride: "bike", nitro: a === 65 };
  if (a >= 50 && a <= 60) return { ride: "moto", nitro: a === 60, air: a !== 50 && a !== 52 && a !== 60 };
  if (a >= 93 && a <= 103) return { ride: "atv", nitro: a === 103, air: a !== 93 && a !== 95 && a !== 103 };
  if (a >= CAR_ANIM.drive && a <= CAR_ANIM.drift) return { ride: "car", nitro: a === CAR_ANIM.nitro };
  if (a >= 61 && a <= 64) return { nitro: true };
  if (skateOf(a)) return { nitro: skateOf(a).pose === "nitro" };
  if (FIGHT_KIND[a]) return { fight: FIGHT_KIND[a] };
  return {};
}

/** Seconds between footsteps: a walk, a run, a nitro sprint. */
export const STRIDE = { walk: 0.44, run: 0.3, nitro: 0.2 };
// a fight's code to the fight's sound (combat/sounds.js) and its power
const FIGHT_SFX = { light: ["swing", 0.4], light2: ["swing", 0.5], heavy: ["swing", 0.9], charge: ["heavy", 0.6], aerial: ["swing", 0.7], cast: ["cast", 0.5], guard: ["block", 0.4], roll: ["dodge", 0.5], hurt: ["hurt", 0.5], down: ["ko", 0.5] };
const ENGINE = {
  jet: { wave: "sawtooth", f: 48, span: 150, cut: 380, open: 1100 },
  sled: { wave: "square", f: 40, span: 120, cut: 300, open: 900 },
  moto: { wave: "sawtooth", f: 62, span: 220, cut: 500, open: 1800 },
  atv: { wave: "square", f: 46, span: 160, cut: 400, open: 1200 },
};
const STEPS = 6, ENGINES = 4;

let defined = false;
function define() {
  if (defined) return;
  defined = true;
  // a ride's running note, one beat of it (played again every 0.2 s while they ride: each beat at where they are now)
  Chip.define("rideHum", (ctx, out, { kind = "jet", rpm = 0, air = false } = {}) => {
    const E = ENGINE[kind] ?? ENGINE.jet, t = ctx.currentTime, f0 = E.f + rpm * E.span * (air ? 1.25 : 1);
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = E.wave;
    o2.type = "square";
    o.frequency.setValueAtTime(f0, t);
    o2.frequency.setValueAtTime(f0 * 0.5, t);
    f.type = "lowpass";
    f.frequency.value = E.cut + rpm * E.open;
    const v = 0.03 + rpm * 0.05;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + 0.04);
    g.gain.setValueAtTime(v, t + 0.17);
    g.gain.linearRampToValueAtTime(0.0001, t + 0.24);
    o.connect(f);
    o2.connect(f);
    f.connect(g).connect(out);
    o.start(t);
    o2.start(t);
    o.stop(t + 0.26);
    o2.stop(t + 0.26);
  });
  // an emote, heard: a wave's two notes, a dance's bounce, a cheer's rising run, a gm's sunrise, WAGMI's launch
  const notes = (seq, step, type = "triangle", g = 0.035, d = 0.12) => (c, o) => seq.forEach((f, i) => Chip.voice(c, o, { type: i % 2 ? "square" : type, f0: f, at: i * step, d, g }));
  const EM = {
    wave: notes([784, 988], 0.09),
    dance: notes([523, 659, 523, 784], 0.11, "square", 0.028),
    cheer: notes([523, 659, 784, 1046], 0.06),
    gm: notes([784, 988, 1175, 1568], 0.07, "square", 0.03),
    wagmi: notes([392, 523, 784, 1046, 1568], 0.045, "triangle", 0.03, 0.1),
    sit: notes([392, 294], 0.08, "triangle", 0.03),
  };
  Chip.define("emote", (c, o, { name = "wave" } = {}) => (EM[name] ?? EM.wave)(c, o));
}

export function createHearing({ entities, bus }) {
  define();
  const near = []; // [d, e] this frame
  const off = bus?.on?.("entityEmote", ({ id, emote }) => {
    const e = entities.get(id);
    if (e?.kind === "player") Chip.play("emote", { at: e.root, name: emote, ref: 5, range: 60, id, tap: false });
  });

  function voice(e, d, rank) {
    const h = (e._hear ??= { step: 0, hum: 0, anim: -1, m: {} });
    const m = motionOf(e.anim), was = h.m, at = e.root.position, id = e.id;
    const speed = Math.hypot(e.vx ?? 0, e.vz ?? 0);
    const changed = e.anim !== h.anim && h.anim !== -1; // (first seen: nothing to answer yet)
    h.anim = e.anim;
    h.m = m;
    if (changed) {
      if (m.air && !was.air && !was.fly && !m.ride) Chip.play("jump", { at, ref: 3, range: 40, id, tap: false });
      else if (was.air && !m.air && !m.fly && !m.ride) Chip.play("land", { at, impact: 0.4, ref: 3, range: 40, id, tap: false });
      if (m.fly && !was.fly) Chip.play("flyOn", { at, ref: 4, range: 60, id, tap: false });
      if (m.nitro && !was.nitro) Chip.play("nitro", { at, ref: 6, range: 90, id, tap: false });
      if (m.fight && m.fight !== was.fight) {
        const [name, power] = FIGHT_SFX[m.fight] ?? [];
        if (name) fightSfx(name, power, { x: at.x, y: at.y + 1, z: at.z });
      }
    }
    // footsteps from the nearest six
    if (m.foot && rank < STEPS && d < 24) {
      h.step -= e._dt;
      if (h.step <= 0) {
        h.step = m.nitro ? STRIDE.nitro : STRIDE[m.foot];
        Chip.play("step", { at, ref: 2, range: 24, id, tap: false, secs: 0.2 });
      }
    } else h.step = 0;
    // engines from the nearest four riders
    if (m.ride && ENGINE[m.ride] && rank < ENGINES) {
      h.hum -= e._dt;
      if (h.hum <= 0) {
        h.hum = 0.2;
        Chip.play("rideHum", { at, kind: m.ride, rpm: Math.min(1, speed / 25), air: !!m.air, ref: 6, range: 90, id, tap: false, secs: 0.3 });
      }
    }
  }

  return {
    /** Every frame, after entities.update: the nearest players voiced by rank. */
    update(dt) {
      near.length = 0;
      entities.each((e) => {
        if (e.kind !== "player" || e.anim == null) return;
        const d = Space.distance(e.root.position);
        if (d < 100) near.push([d, e]);
        e._dt = dt;
      });
      near.sort((a, b) => a[0] - b[0]);
      for (let i = 0; i < near.length; i++) voice(near[i][1], near[i][0], i);
    },
    /** A chat line's ping from where they stand (close enough to see), else as ever, centred. */
    ping(e) {
      if (e?.root && Space.distance(e.root.position) < 60) Chip.play("blip", { at: e.root.position, ref: 8, range: 60, id: e.id });
      else Chip.play("blip");
    },
    dispose() {
      off?.();
    },
  };
}
