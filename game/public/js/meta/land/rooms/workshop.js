// A guild's workshop under its booth (realm/citadel/rooms.js "workshop", one for each guild that teaches there:
// room.skill). Guild Rounds: every guild teaches by doing, so each workshop has its own drill, drawn and played its
// own way, in the guild's colour (realm/citadel/land.js GUILD) with its banners and emblem on the walls (its tutor is
// the Universe's NPC, at room.keeper beside the drill: js/meta/social/npcs.js). The drill is how its lessons are
// learned too: a lesson read with the tutor is learned by finishing the drill (the server takes a fresh drill in place
// of a quiz: realm/citadel/rooms.js LESSON_AT, realm/citadel/index.js onWorked):
//
//   attack      a training dummy; strike as the ring closes on its target (on the beat)
//   defence     a heavy sack swinging from a gallows; raise your shield as it reaches you
//   magic       five rune tablets lit in turn; strike the one the crystal marks as the light reaches it
//   vitality    stepping stones over a pool; keep the stride as the pace quickens
//   hashing     a practice crystal; let the pick's swing build, strike at its peak, till the crystal splits
//   farming     a seed tray; drop a seed as the hopper passes over each empty cell
//   fishing     a practice pool; strike when the bobber dips
//   trading     a coin balance; coins drop onto the pan, stop them when it weighs true against the weight
//   warding     a board of wax seals; the lens passes over them, catch the forged one
//   validating  a ledger belt; stamp the honest entries as they pass (never the forged ones)
//   bridging    a model bridge; drop each span joint from the crane into its gap
//
// The room (14 × 14, 7 high): the door at ld 0, the station at (0, 7) (you face +ld), the drill in front of you at
// ld 8–13, the tutor's post at (-3, 11). Benches and racks stand by the side walls, clear of the walk from the mat.
import { GUILD } from "/realm/citadel/land.js";
import { PLAYS } from "./plays.js";
import { pin as clamp, smooth01 as ease } from "../../../helpers.js";

const STAND = [0, 7];
const look = (lx, ld, tx, td) => Math.atan2(tx - lx, td - ld);
/** A small seeded stream (0..1). */
const rnd = (seed) => { let s = (Math.floor(Math.abs(seed) * 2147483646) % 2147483646) + 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
const decay = (p, dt) => { p.hit = Math.max(0, p.hit - dt * 3); p.miss = Math.max(0, p.miss - dt * 3); };
/** A play in rooms/plays.js's shape; `kind` picks the meter (beat: a pulse, dial: a pointer and its mark). */
const play = (kind, prompt, meter, o) => Object.assign({ kind, hit: 0, miss: 0, prompt, meter: { value: 0, label: "", ...meter } }, o);

export default {
  look: { finish: "workshop" }, // (the house style: rooms-finish.js)
  build(k) {
    const { b } = k, skill = k.room.skill, [c, mark] = GUILD[skill] ?? ["#c8ff2e", "orb"], dark = shade(k, c, 0.3);
    // the guild's rug under where you stand, its neon edge
    k.at(STAND[0], STAND[1] - 0.4);
    b.put("toon", "box", dark, 0, 0.012, 0, 3.4, 0.02, 2.6);
    for (const s of [-1, 1]) { b.put("glow", "box", c, s * 1.66, 0.025, 0, 0.05, 0.01, 2.5); b.put("glow", "box", c, 0, 0.025, s * 1.26, 3.3, 0.01, 0.05); }
    // banners on the side walls, its emblem on the far wall over a neon band
    for (const s of [-1, 1]) for (const z of [5, 9]) {
      k.at(s * 6.92, z, -s * Math.PI / 2);
      b.put("toon", "box", "#c89a3a", 0, 5.55, 0.05, 1.3, 0.07, 0.07);
      b.put("toon", "box", c, 0, 4.35, 0, 1.1, 2.3, 0.05);
      b.put("toon", "pyr", c, 0, 3.05, 0, 0.78, 0.5, 0.025, Math.PI, Math.PI / 4);
      b.put("toon", "box", dark, 0, 4.35, 0.03, 0.8, 1.9, 0.01);
      emblem(b, mark, c, 0, 4.45, 0.05, 1.2);
    }
    k.at(0, 13.9, Math.PI);
    b.put("toon", "cyl", "#2a1e3e", 0, 4.9, -0.02, 0.95, 0.06, 0.95, Math.PI / 2);
    b.put("glow", "ring", c, 0, 4.9, 0.02, 0.92, 0.92, 0.5);
    emblem(b, mark, c, 0, 4.9, 0.08, 2.4);
    b.put("glow", "box", c, 0, 3.3, 0.06, 12.8, 0.08, 0.03);
    // a bench by the left wall, the guild's gear on a rack by the right, a chest and a barrel in the far corners
    k.at(-5.9, 4.4);
    b.put("toon", "box", "#7a5436", 0, 0.45, 0, 0.55, 0.08, 2.2);
    for (const z of [-0.95, 0.95]) b.put("toon", "box", "#5a3e2a", 0, 0.22, z, 0.45, 0.44, 0.08);
    k.solid(-5.9, 4.4, 0.6, 2.25, 0.5);
    k.at(5.95, 4.6, -Math.PI / 2);
    for (const x of [-0.95, 0.95]) b.put("toon", "box", "#5a3e2a", x, 1.0, 0, 0.1, 2.0, 0.12);
    for (const y of [0.55, 1.55]) b.put("toon", "box", "#6a4a30", 0, y, 0, 2.0, 0.07, 0.4);
    gear(b, skill, c);
    k.solid(5.95, 4.6, 0.55, 2.1, 2.0);
    k.at(5.3, 12.5, -0.3);
    b.put("toon", "box", "#7a4e30", 0, 0.32, 0, 1.2, 0.64, 0.75);
    b.put("toon", "box", "#8a5a34", 0, 0.7, -0.02, 1.22, 0.14, 0.78, -0.08);
    for (const x of [-0.45, 0.45]) b.put("toon", "box", "#3a2a3a", x, 0.4, 0, 0.08, 0.7, 0.8);
    b.put("glow", "box", c, 0, 0.5, 0.39, 0.16, 0.16, 0.02);
    k.solid(5.3, 12.5, 1.3, 0.9, 0.8, 0, true, true, -0.3);
    k.at(-5.8, 12.8);
    b.cask(0, 0, 0, 0.45, 1.1);
    k.post(-5.8, 12.8, 0.45, 1.1);
    // the drill's still parts
    DRILL[skill]?.base(k, c, dark);
  },
  update(dt, t, k) {
    const T = performance.now() / 1000;
    for (const f of k.state.ticks ?? []) f(dt, T);
  },
  parts: {
    "guild:drill": (k) => {
      const g = new k.THREE.Group();
      k.place(g, 0, 0);
      const c = GUILD[k.room.skill]?.[0] ?? "#c8ff2e";
      return edges(DRILL[k.room.skill]?.part(k, g, c) ?? { obj: g });
    },
  },
  plays: {
    "guild:drill": { type: "drill", make: (spec, k) => (DRILL[k?.room?.skill] ?? DRILL.attack).play(spec, k) },
  },
};

/** The guild's colour, darker (a rug, a banner's field). */
function shade(k, c, f) { return `#${new k.THREE.Color(c).multiplyScalar(f).getHexString()}`; }

/* ======================================================================================================================
 * The drills: base(k, c) the still parts (the room's batch, colliders), part(k, g, c) the moving ones (added to g, in
 * the room's frame; anim(s) while played, tick(dt, T) always), play(spec, k) the play.
 * ==================================================================================================================== */
const DRILL = {
  /* ---------- attack: the training dummy; strike as the ring closes ---------- */
  attack: {
    base(k) {
      const { b } = k;
      k.at(0, 8.7);
      b.put("toon", "cyl", "#c8b890", 0, 0.01, 0, 1.1, 0.02, 1.1); // trampled sand
      for (const r of [0, Math.PI / 2]) b.put("toon", "box", "#6a4a30", 0, 0.06, 0, 1.4, 0.12, 0.25, 0, r);
      b.put("toon", "cyl", "#7a5436", 0, 0.5, 0, 0.07, 1.0, 0.07);
      k.post(0, 8.7, 0.45, 2.3);
      k.at(2.1, 9.8, -0.4); // a stand of wooden swords
      b.put("toon", "box", "#5a3e2a", 0, 0.5, 0, 0.6, 1.0, 0.12);
      for (const x of [-0.18, 0.18]) { b.put("toon", "box", "#d8c8a0", x, 1.15, 0.1, 0.06, 0.9, 0.03); b.put("toon", "box", "#7a5436", x, 0.68, 0.1, 0.2, 0.04, 0.05); }
      k.solid(2.1, 9.8, 0.7, 0.4, 1.6, 0, true, true, -0.4);
    },
    part(k, g, c) {
      const dummy = k.mesh((bb) => {
        bb.put("toon", "cyl", "#e8c860", 0, 0.55, 0, 0.3, 0.95, 0.3); // straw body
        for (const y of [0.3, 0.82]) bb.put("toon", "tor", "#a87a4a", 0, y, 0, 0.31, 0.31, 0.3, Math.PI / 2);
        bb.put("toon", "box", "#7a5436", 0, 0.72, 0, 1.3, 0.1, 0.1);
        for (const s of [-1, 1]) bb.put("toon", "sph", "#e8c860", s * 0.68, 0.72, 0, 0.12);
        bb.put("toon", "sph", "#d8b880", 0, 1.25, 0, 0.22); // its sack head, button eyes, a stitched mouth
        for (const s of [-1, 1]) bb.put("toon", "sph", "#2a1a2a", s * 0.08, 1.3, -0.19, 0.035);
        bb.put("toon", "box", "#5a3a24", 0, 1.17, -0.2, 0.14, 0.02, 0.02);
        bb.put("toon", "cyl", "#ff4a4a", 0, 0.55, -0.31, 0.24, 0.02, 0.24, Math.PI / 2); // the target on its chest
        bb.put("toon", "cyl", "#fff4dc", 0, 0.55, -0.32, 0.15, 0.02, 0.15, Math.PI / 2);
        bb.put("toon", "cyl", "#ff4a4a", 0, 0.55, -0.33, 0.07, 0.02, 0.07, Math.PI / 2);
      });
      dummy.position.set(0, 0.95, 8.7);
      const ring = k.mesh((bb) => bb.put("glow", "ring", c, 0, 0, 0, 1, 1, 0.6));
      ring.position.set(0, 1.5, 8.36);
      ring.scale.setScalar(0.26);
      const sword = k.mesh((bb) => {
        bb.put("toon", "box", "#d8c8a0", 0, 0, 0.6, 0.07, 0.04, 0.9);
        bb.put("toon", "box", "#7a5436", 0, 0, 0.12, 0.3, 0.05, 0.06);
        bb.put("toon", "cyl", "#5a3a24", 0, 0, -0.02, 0.035, 0.24, 0.035, Math.PI / 2);
      });
      sword.position.set(0.32, 1.25, 7.45);
      sword.visible = false;
      g.add(dummy, ring, sword);
      let w = 0, wv = 0, swing = 0;
      tick(k, (dt) => {
        wv += (-38 * w - 4.5 * wv) * dt; // the post's spring
        w += wv * dt;
        dummy.rotation.x = w;
        dummy.rotation.z = w * 0.4;
        swing = Math.max(0, swing - dt * 4);
        sword.rotation.x = -0.9 + 1.15 * swing;
      });
      return {
        obj: g,
        anim(s) {
          sword.visible = s.active;
          const pulse = s.p?.meter?.pulse ?? 0;
          ring.visible = s.active;
          ring.scale.setScalar(0.26 * (1 + 1.8 * clamp((pulse - 0.15) / 0.85, 0, 1))); // shut on the beat, opening after it
          if (s.tap) (swing = 1), (wv += 5), k.sparks(0, 1.5, 8.4, c, 10);
          if (s.flub) swing = 0.5;
        },
        done() { wv += 8; k.sparks(0, 2.2, 8.7, "#c8ff2e", 16); },
      };
    },
    play: (spec) => PLAYS.beat({ n: 5, period: 0.8, window: 0.17, words: "Strike as the ring closes" }),
  },

  /* ---------- defence: the swinging sack; block it as it reaches you ---------- */
  defence: {
    base(k, c) {
      const { b } = k;
      k.at(0, 9.8);
      for (const s of [-1, 1]) {
        b.put("toon", "box", "#6a4a30", s * 1.6, 2.25, 0, 0.22, 4.5, 0.22);
        b.put("toon", "box", "#5a3e2a", s * 1.6, 0.05, 0, 0.8, 0.1, 0.8);
        b.put("toon", "box", "#5a3e2a", s * 1.25, 4.05, 0, 0.12, 0.9, 0.12, 0, 0, s * 0.75);
        k.solid(s * 1.6, 9.8, 0.4, 0.4, 4.6);
      }
      b.put("toon", "box", "#6a4a30", 0, 4.5, 0, 3.6, 0.24, 0.24);
      b.put("toon", "cyl", "#3a2a2a", 0, 4.36, 0, 0.08, 0.1, 0.08);
      k.at(0, 8.4);
      b.put("toon", "box", "#6a5a8a", 0, 0.012, 0, 1.6, 0.02, 2.6); // a worn mat
      b.put("glow", "box", c, 0, 0.025, -0.4, 1.4, 0.01, 0.04); // the line you hold
    },
    part(k, g, c) {
      const pend = new k.THREE.Group();
      pend.add(k.mesh((bb) => {
        bb.put("toon", "cyl6", "#c8a878", 0, -0.95, 0, 0.02, 1.9, 0.02);
        bb.put("toon", "cone6", "#a87a4a", 0, -1.92, 0, 0.12, 0.2, 0.12, Math.PI);
        bb.put("toon", "cyl", "#a87a4a", 0, -2.42, 0, 0.32, 0.85, 0.32);
        bb.put("toon", "half", "#a87a4a", 0, -2.84, 0, 0.32, 0.18, 0.32, Math.PI);
        bb.put("toon", "box", c, 0.12, -2.35, -0.3, 0.22, 0.2, 0.04, 0, 0.3); // patches
        bb.put("toon", "box", "#8a6a4a", -0.15, -2.6, -0.29, 0.18, 0.14, 0.04, 0, -0.3);
        bb.put("toon", "tor", "#6a4a30", 0, -2.05, 0, 0.3, 0.3, 0.3, Math.PI / 2);
      }));
      pend.position.set(0, 4.36, 9.8);
      const shield = k.mesh((bb) => {
        bb.put("toon", "cyl", c, 0, 0, 0, 0.42, 0.06, 0.42, Math.PI / 2);
        bb.put("toon", "tor", "#c8c4dc", 0, 0, 0, 0.42, 0.42, 0.35);
        bb.put("toon", "sph", "#c8c4dc", 0, 0, 0.04, 0.1);
      });
      shield.position.set(-0.05, 1.3, 7.5);
      shield.visible = false;
      g.add(pend, shield);
      let raise = 0, shake = 0, idle = 0;
      tick(k, (dt, T) => {
        raise = Math.max(0, raise - dt * 3);
        shake = Math.max(0, shake - dt * 3);
        shield.position.z = 7.5 + 0.18 * raise;
        shield.position.y = 1.3 + 0.12 * raise;
        shield.rotation.z = Math.sin(T * 40) * 0.25 * shake;
        if (idle > 0) pend.rotation.x *= Math.max(0, 1 - dt * 0.8), (idle -= dt); // it comes to rest
      });
      return {
        obj: g,
        anim(s) {
          shield.visible = s.active;
          const v = s.p?.view;
          if (!s.active) return void (idle = 6);
          idle = 0;
          if (v) pend.rotation.x = v.angle;
          if (s.tap) (raise = 1), k.sparks(0, 1.9, 8.35, c, 12);
          if (s.flub) (raise = 0.6), (shake = v?.knock > 0.9 ? 1 : 0);
        },
      };
    },
    play(spec) { // the sack swings at its own pace each time; a tap within `window` of it reaching you blocks it
      const n = 4, window = 0.17, A = 0.55, R = rnd(spec.seed ?? 0.3);
      let k = 0, missed = 0, ph = 0.6, T = 1.3, armed = true;
      const toArrival = () => { const f = ((0.25 - (ph % 1)) % 1 + 1) % 1; return (f > 0.5 ? f - 1 : f) * T; }; // + before, - after
      const say = () => (p.meter.label = `${k} / ${n} blocked${missed ? ` · ${missed} early, late or knocked` : ""}`);
      const p = play("beat", "Raise your shield as the sack reaches you", { pulse: 0, label: `0 / ${n} blocked` }, {
        view: { angle: 0, knock: 0 },
        tap() {
          if (armed && Math.abs(toArrival()) <= window) { k++; p.hit = 1; armed = false; }
          else { missed++; p.miss = 1; }
          p.meter.value = k / n;
          say();
        },
        update(dt) {
          const was = ph % 1;
          ph += dt / T;
          if (was < 0.75 && ph % 1 >= 0.75) (armed = true), (T = 1.05 + R() * 0.45); // furthest away: the next swing, its own pace
          const d = toArrival();
          if (armed && d < -window && d > -0.3 * T) { armed = false; missed++; p.miss = 1; p.view.knock = 1; say(); } // it got through
          p.view.knock = Math.max(0, p.view.knock - dt * 2);
          p.view.angle = A * Math.sin(ph * Math.PI * 2);
          p.meter.pulse = Math.max(0, 1 - Math.abs(d) / 0.45);
          decay(p, dt);
          return k >= n ? "done" : null;
        },
      });
      return p;
    },
  },

  /* ---------- magic: rune tablets lit in turn; strike the marked one as the light reaches it ---------- */
  magic: {
    at: [-40, -20, 0, 20, 40].map((a) => { const r = (a * Math.PI) / 180; return [3.4 * Math.sin(r), 7 + 3.4 * Math.cos(r)]; }),
    base(k, c) {
      const { b } = k;
      DRILL.magic.at.forEach(([x, z], i) => {
        k.at(x, z, look(x, z, ...STAND));
        b.put("toon", "cyl6", "#4a3a6a", 0, 0.45, 0, 0.22, 0.9, 0.22);
        b.put("toon", "cyl6", "#5a4a7a", 0, 0.94, 0, 0.3, 0.08, 0.3);
        b.put("gem", "oct", "#b45aff", 0, 1.15, 0, 0.08, 0.16, 0.08);
        b.put("toon", "box", "#5a4a7a", 0, 1.7, -0.02, 0.7, 0.9, 0.06);
        b.put("toon", "box", "#2e2248", 0, 1.7, 0.01, 0.62, 0.82, 0.04);
        runeGlyph(b, "toon", "#6a5a8a", i, 1.7, 0.035);
        k.post(x, z, 0.32, 2.2);
      });
    },
    part(k, g, c) {
      const at = DRILL.magic.at, T3 = k.THREE;
      const glyphs = at.map(([x, z], i) => {
        const m = k.mesh((bb) => runeGlyph(bb, "glow", c, i, 0, 0));
        m.position.set(x, 1.7, z);
        m.rotation.y = look(x, z, ...STAND);
        m.translateZ(0.05);
        m.visible = false;
        g.add(m);
        return m;
      });
      const light = k.mesh((bb) => bb.put("glow", "ring", "#f0e4ff", 0, 0, 0, 0.56, 0.62, 0.5));
      const marker = k.mesh((bb) => { bb.put("gem", "oct", c, 0, 0, 0, 0.14, 0.24, 0.14); bb.put("glow", "sph", c, 0, 0, 0, 0.05); });
      const bolt = k.mesh((bb) => bb.put("glow", "sph", c, 0, 0, 0, 0.09));
      const staff = k.mesh((bb) => { bb.put("toon", "cyl", "#5a3a24", 0, 0.55, 0, 0.025, 1.1, 0.025); bb.put("gem", "oct", c, 0, 1.18, 0, 0.07, 0.12, 0.07); });
      staff.position.set(0.38, 0.65, 7.4);
      for (const m of [light, marker, bolt, staff]) (m.visible = false), g.add(m);
      const from = new T3.Vector3(0.38, 1.85, 7.4), to = new T3.Vector3();
      let fly = -1, lit = [], cur = -1, target = -1;
      const place = (m, i, y, out) => { const [x, z] = at[i]; m.position.set(x, y, z); m.rotation.y = look(x, z, ...STAND); m.translateZ(out); };
      tick(k, (dt, T) => {
        if (marker.visible) (marker.position.y = 2.45 + 0.06 * Math.sin(T * 3)), (marker.rotation.y += dt * 2);
        if (fly >= 0) {
          fly += dt / 0.22;
          if (fly >= 1) return void ((fly = -1), (bolt.visible = false));
          bolt.visible = true;
          bolt.position.lerpVectors(from, to, fly);
        }
      });
      return {
        obj: g,
        anim(s) {
          const v = s.p?.view;
          for (const m of [light, marker, staff]) m.visible = s.active;
          if (!s.active || !v) { glyphs.forEach((m) => (m.visible = false)); return; }
          if (v.idx !== cur) (cur = v.idx), place(light, cur, 1.7, 0.08);
          if (v.target !== target) (target = v.target), place(marker, target, 2.45, 0);
          lit = v.lit;
          glyphs.forEach((m, i) => (m.visible = i === cur || lit.includes(i)));
          if (s.tap) { fly = 0; const [x, z] = at[v.lit[v.lit.length - 1] ?? cur]; to.set(x, 1.7, z); k.sparks(x, 1.7, z, c, 12); }
        },
        done() { k.sparks(0, 2.6, 10.2, "#c8ff2e", 18); },
      };
    },
    play(spec) {
      const n = 3, count = 5, step = 0.42, R = rnd(spec.seed ?? 0.5);
      let k = 0, t = 0;
      const lit = [], next = () => { let i; do i = Math.floor(R() * count); while (lit.includes(i)); return i; };
      const view = { idx: 0, target: next(), lit };
      const p = play("dial", "Strike the marked rune as the light reaches it", { pointer: 0.1, mark: (view.target + 0.5) / count, window: 0.45 / count, label: `rune 1 of ${n}` }, {
        view,
        tap() {
          if (view.idx === view.target) {
            k++;
            p.hit = 1;
            lit.push(view.target);
            if (k < n) (view.target = next()), (p.meter.mark = (view.target + 0.5) / count), (p.meter.label = `rune ${k + 1} of ${n}`);
          } else p.miss = 1;
          p.meter.value = k / n;
        },
        update(dt) {
          t += dt;
          const s = Math.floor(t / step) % (2 * count - 2); // the light runs along the tablets and back
          view.idx = s < count ? s : 2 * count - 2 - s;
          p.meter.pointer = (view.idx + 0.5) / count;
          decay(p, dt);
          return k >= n ? "done" : null;
        },
      });
      return p;
    },
  },

  /* ---------- vitality: stepping stones over a pool; keep the stride as it quickens ---------- */
  vitality: {
    stones: Array.from({ length: 6 }, (_, i) => [i % 2 ? 0.55 : -0.55, 8.6 + i * 0.75]),
    base(k, c) {
      const { b } = k;
      k.at(0, 10.5);
      for (const s of [-1, 1]) { b.put("toon", "box", "#8a7ab8", s * 1.45, 0.13, 0, 0.12, 0.26, 4.8); b.put("toon", "box", "#8a7ab8", 0, 0.13, s * 2.35, 3.0, 0.26, 0.12); }
      b.put("gem", "box", "#2a8ad8", 0, 0.14, 0, 2.8, 0.03, 4.6);
      for (let j = 0; j < 5; j++) b.put("glow", "box", "#8adcff", -1.0 + j * 0.5, 0.16, -2 + ((j * 1.7) % 4), 0.3, 0.005, 0.02);
      k.solid(0, 10.5, 3.0, 4.8, 0.26, 0, true, true);
      k.at(0, 13.25); // the far landing and its flag
      b.put("toon", "box", "#b7a8d8", 0, 0.2, 0, 1.6, 0.4, 0.7);
      b.put("toon", "cyl6", "#5a3e2a", 0.6, 1.2, 0.1, 0.03, 2.0, 0.03);
      b.put("toon", "box", c, 0.85, 1.95, 0.1, 0.5, 0.32, 0.02);
      k.solid(0, 13.25, 1.6, 0.7, 0.4);
    },
    part(k, g, c) {
      const S = DRILL.vitality.stones;
      const stones = S.map(([x, z]) => {
        const m = k.mesh((bb) => { bb.put("toon", "cyl", "#9a90c0", 0, 0, 0, 0.3, 0.14, 0.3); bb.put("toon", "cyl", "#b0a6d6", 0, 0.075, 0, 0.24, 0.01, 0.24); });
        m.position.set(x, 0.2, z);
        g.add(m);
        return m;
      });
      const glows = S.map(([x, z]) => { const m = k.mesh((bb) => bb.put("glow", "ring", c, 0, 0, 0, 0.34, 0.34, 0.5, Math.PI / 2)); m.position.set(x, 0.22, z); m.visible = false; g.add(m); return m; });
      const feet = k.mesh((bb) => { for (const s of [-1, 1]) bb.put("glow", "box", c, s * 0.08, 0, s * 0.04, 0.09, 0.02, 0.2); });
      g.add(feet);
      let at = -1, hop = -1, from = [0, 7.9], to = [0, 7.9], wob = 0, rest = 0;
      const put = (i) => (i < 0 ? [0, 7.9] : i >= S.length ? [0, 13.25] : S[i]);
      const reset = () => { at = -1; hop = -1; from = to = put(-1); glows.forEach((m) => (m.visible = false)); };
      tick(k, (dt, T) => {
        if (rest > 0 && (rest -= dt) <= 0) reset();
        wob = Math.max(0, wob - dt * 3);
        let x = to[0], z = to[1], y = 0.31 + (at >= S.length ? 0.15 : 0);
        if (hop >= 0) {
          hop = Math.min(1, hop + dt / 0.22);
          x = from[0] + (to[0] - from[0]) * hop;
          z = from[1] + (to[1] - from[1]) * hop;
          y += Math.sin(hop * Math.PI) * 0.35;
          if (hop >= 1) hop = -1;
        }
        feet.position.set(x + Math.sin(T * 50) * 0.04 * wob, y, z);
        feet.visible = at >= 0 || hop >= 0;
      });
      return {
        obj: g,
        anim(s) {
          const v = s.p?.view, pulse = s.p?.meter?.pulse ?? 0;
          if (!s.active) { stones.forEach((m) => (m.position.y = 0.2)); if (at >= 0) rest = 3; return; }
          rest = 0;
          if (v && at !== v.k - 1 && v.k === 0) reset();
          stones.forEach((m, i) => (m.position.y = 0.2 + (i === (v?.k ?? 0) ? 0.1 * pulse : 0))); // the next stone rises with the beat
          if (s.tap && v) {
            from = put(at);
            at = v.k - 1;
            to = put(at);
            hop = 0;
            if (glows[at]) glows[at].visible = true;
            k.sparks(to[0], 0.4, to[1], "#8adcff", 6);
          }
          if (s.flub) wob = 1;
        },
        done() { from = put(at); at = S.length; to = put(at); hop = 0; rest = 3; k.sparks(0, 0.8, 13.25, c, 14); },
      };
    },
    play() { // a beat that quickens with each good stride (one per beat)
      const n = 6, p0 = 0.85, p1 = 0.55, window = 0.15;
      let k = 0, t = 0, last = 0, next = p0, beat = 0, counted = -1;
      const period = () => p0 + (p1 - p0) * Math.min(1, k / (n - 1));
      const p = play("beat", "Step on the beat", { pulse: 1, label: `0 / ${n} stones` }, {
        view: { k: 0 },
        tap() {
          const nearLast = t - last <= next - t, off = nearLast ? t - last : next - t, which = nearLast ? beat : beat + 1;
          if (off <= window && which !== counted) { counted = which; k++; p.view.k = k; p.hit = 1; }
          else p.miss = 1;
          p.meter.value = k / n;
          p.meter.label = `${k} / ${n} stones`;
        },
        update(dt) {
          t += dt;
          while (t >= next) (last = next), (next = last + period()), beat++;
          p.meter.pulse = 1 - (t - last) / (next - last);
          decay(p, dt);
          return k >= n ? "done" : null;
        },
      });
      return p;
    },
  },

  /* ---------- hashing: the practice crystal; strike at the swing's peak till it splits ---------- */
  hashing: {
    base(k, c) {
      const { b } = k;
      k.at(0, 8.8);
      b.put("toon", "box", "#4a3a6a", 0, 0.425, 0, 1.2, 0.85, 1.0);
      b.put("toon", "box", "#5a4a7a", 0, 0.88, 0, 1.0, 0.06, 0.8);
      for (let j = 0; j < 7; j++) { const a = j * 0.9; b.put("flat", "dod", j % 2 ? "#6a5aa8" : "#5a4a8a", Math.cos(a) * 0.85, 0.08, Math.sin(a) * 0.75, 0.12 + (j % 3) * 0.04); }
      for (let j = 0; j < 4; j++) b.put("gem", "oct", c, -0.7 + j * 0.45, 0.05, 0.62 + (j % 2) * 0.1, 0.05, 0.09, 0.05, 0.4, j); // chips
      k.solid(0, 8.8, 1.25, 1.05, 0.9);
      k.at(2.1, 9.9, -0.5); // a rack of picks
      b.put("toon", "box", "#5a3e2a", 0, 0.55, 0, 0.8, 1.1, 0.12);
      for (const x of [-0.22, 0.22]) { b.put("toon", "cyl6", "#7a5436", x, 0.9, 0.1, 0.025, 0.9, 0.025); b.put("toon", "box", "#8a8aa8", x, 1.35, 0.1, 0.06, 0.06, 0.5); }
      k.solid(2.1, 9.9, 0.9, 0.4, 1.5, 0, true, true, -0.5);
    },
    part(k, g, c) {
      const half = (s) => { const m = k.mesh((bb) => bb.put("gem", "oct", c, s * 0.075, 0.62, 0, 0.21, 0.64, 0.3)); m.position.set(s * 0.02, 0.91, 8.8); return m; };
      const L = half(-1), R = half(1);
      const cracks = [[0.02, 0.75, 0.4], [-0.07, 0.95, -0.5], [0.06, 0.5, 0.7], [0, 0.62, 0]].map(([x, y, r], i) => {
        const m = k.mesh((bb) => bb.put("glow", "box", "#f0faff", 0, 0, 0, 0.025, i === 3 ? 1.1 : 0.32, 0.01, 0, 0, r));
        m.position.set(x, 0.91 + y, 8.8 - 0.31 + (i === 3 ? 0.02 : 0));
        m.visible = false;
        return m;
      });
      const pick = k.mesh((bb) => {
        bb.put("toon", "cyl", "#7a5436", 0, 0.45, 0, 0.03, 0.9, 0.03);
        bb.put("toon", "box", "#8a8aa8", 0, 0.92, 0.05, 0.07, 0.08, 0.5);
        bb.put("toon", "cone6", "#a0a0b8", 0, 0.92, 0.36, 0.04, 0.14, 0.04, Math.PI / 2);
      });
      pick.position.set(0.28, 0.95, 7.45);
      pick.visible = false;
      g.add(L, R, ...cracks, pick);
      let swing = 0, split = -1, struck = 0;
      const whole = () => { split = -1; struck = 0; L.position.x = -0.02; R.position.x = 0.02; L.rotation.z = R.rotation.z = 0; cracks.forEach((m) => (m.visible = false)); };
      tick(k, (dt) => {
        swing = Math.max(0, swing - dt * 3.5);
        if (split >= 0) {
          split += dt;
          const f = ease(split / 0.5);
          L.position.x = -0.02 - 0.22 * f; R.position.x = 0.02 + 0.22 * f;
          L.rotation.z = 0.45 * f; R.rotation.z = -0.45 * f;
          if (split > 3.2) whole();
        }
      });
      return {
        obj: g,
        anim(s) {
          pick.visible = s.active;
          const v = s.p?.view;
          if (!s.active) return;
          if (split > 0 && split < 3) return;
          if (v && v.k === 0 && struck > 0 && split < 0) whole();
          pick.rotation.x = swing > 0 ? -0.2 + 1.35 * swing : -0.2 - 1.0 * (v?.c ?? 0); // up as it builds, down on the strike
          if (s.tap && v) {
            swing = 1;
            struck = v.k;
            cracks.forEach((m, i) => (m.visible = i < struck));
            k.sparks(0, 1.5, 8.5, c, 12);
          }
          if (s.flub) (swing = 0.6), k.sparks(0.15, 1.3, 8.5, "#a0a0b8", 4);
        },
        done() { split = 0; cracks.forEach((m) => (m.visible = false)); k.sparks(0, 1.6, 8.8, c, 20); },
      };
    },
    play() { // the swing builds (the pointer rises); strike in the peak's band; then it builds again
      const n = 4, rise = 1.05, hold = 0.25, mark = 0.84, window = 0.075;
      let k = 0, t = 0;
      const p = play("dial", "Strike at the swing's peak", { pointer: 0, mark, window, label: `0 / ${n} strikes` }, {
        view: { c: 0, k: 0 },
        tap() {
          if (Math.abs(p.meter.pointer - mark) <= window) (k++, (p.hit = 1));
          else p.miss = 1;
          t = 0; // (either way: the swing is spent)
          p.view.k = k;
          p.meter.value = k / n;
          p.meter.label = `${k} / ${n} strikes`;
        },
        update(dt) {
          t += dt;
          if (t > rise + hold) t = 0; // too long at the top: it drops and builds again
          p.view.c = p.meter.pointer = Math.min(1, t / rise);
          decay(p, dt);
          return k >= n ? "done" : null;
        },
      });
      return p;
    },
  },

  /* ---------- farming: the seed tray; drop a seed as the hopper passes over each empty cell ---------- */
  farming: {
    base(k, c) {
      const { b } = k;
      k.at(0, 8.8);
      b.put("toon", "box", "#7a5436", 0, 0.86, 0, 2.6, 0.08, 0.9);
      for (const x of [-1.2, 1.2]) for (const z of [-0.36, 0.36]) b.put("toon", "box", "#5a3e2a", x, 0.41, z, 0.08, 0.82, 0.08);
      b.put("toon", "box", "#5a3a24", 0, 0.96, 0, 2.1, 0.12, 0.5); // the tray, its four cells
      for (let i = 0; i < 4; i++) b.put("toon", "box", "#4a3a26", -0.75 + i * 0.5, 1.03, 0, 0.42, 0.02, 0.4);
      for (const x of [-1.25, 1.25]) b.put("toon", "cyl6", "#5a3e2a", x, 1.4, -0.3, 0.035, 1.0, 0.035); // the hopper's rail
      b.put("toon", "box", "#6a4a30", 0, 1.9, -0.3, 2.6, 0.06, 0.06);
      b.put("toon", "sph", "#c8a878", -1.0, 1.05, 0.62, 0.22, 0.2, 0.18); // seed sacks, a can, pots
      b.put("toon", "sph", "#d8b888", 1.05, 1.03, 0.62, 0.2, 0.18, 0.17);
      for (let j = 0; j < 3; j++) { b.put("toon", "cyl", "#c86a4a", 0.6 + j * 0.3, 0.98, -0.3, 0.09, 0.16, 0.09); b.put("flat", "ico", c, 0.6 + j * 0.3, 1.13, -0.3, 0.08); }
      k.solid(0, 8.8, 2.7, 1.0, 1.0);
    },
    part(k, g, c) {
      const X = (pointer) => -1.0 + 2.0 * pointer;
      const hopper = k.mesh((bb) => {
        bb.put("toon", "box", "#3a2a2a", 0, 0.32, -0.3, 0.12, 0.08, 0.12); // its runner on the rail
        bb.put("toon", "box", "#c8a878", 0, 0.12, 0, 0.26, 0.2, 0.26);
        bb.put("toon", "cone6", "#a8885a", 0, -0.06, 0, 0.13, 0.16, 0.13, Math.PI);
        bb.put("toon", "box", "#3a2a2a", 0, 0.24, -0.15, 0.04, 0.04, 0.3);
      });
      hopper.position.set(0, 1.55, 8.8);
      const sprouts = [0, 1, 2, 3].map((i) => {
        const m = k.mesh((bb) => {
          bb.put("toon", "cyl6", "#5a9a3a", 0, 0.08, 0, 0.012, 0.16, 0.012);
          for (const s of [-1, 1]) bb.put("toon", "cone6", "#8ad43a", s * 0.05, 0.16, 0, 0.035, 0.12, 0.015, 0, 0, -s * 1.1);
          bb.put("toon", "sph", "#a8e85a", 0, 0.17, 0, 0.025);
        });
        m.position.set(-0.75 + i * 0.5, 1.04, 8.8);
        m.scale.setScalar(0.01);
        m.visible = false;
        return m;
      });
      const frame = k.mesh((bb) => { for (const s of [-1, 1]) { bb.put("glow", "box", c, s * 0.22, 0, 0, 0.025, 0.02, 0.43); bb.put("glow", "box", c, 0, 0, s * 0.21, 0.45, 0.02, 0.025); } });
      frame.position.set(-0.75, 1.05, 8.8);
      const seed = k.mesh((bb) => bb.put("toon", "sph", "#c8a878", 0, 0, 0, 0.035));
      g.add(hopper, ...sprouts, frame, seed);
      frame.visible = seed.visible = false;
      let grow = [0, 0, 0, 0], drop = -1, dropAt = 0, rest = 0;
      const clear = () => { grow = [0, 0, 0, 0]; sprouts.forEach((m) => ((m.visible = false), m.scale.setScalar(0.01))); };
      tick(k, (dt) => {
        if (rest > 0 && (rest -= dt) <= 0) clear();
        sprouts.forEach((m, i) => { if (grow[i] > 0 && m.scale.x < 1) m.scale.setScalar(Math.min(1, m.scale.x + dt * 2.5)); });
        if (drop >= 0) {
          drop = Math.min(1, drop + dt / 0.22);
          seed.visible = drop < 1;
          seed.position.set(X(dropAt), 1.45 - 0.4 * drop * drop, 8.8);
          if (drop >= 1) drop = -1;
        }
      });
      return {
        obj: g,
        anim(s) {
          const v = s.p?.view;
          frame.visible = s.active && !!v && v.k < 4;
          if (!s.active || !v) return;
          rest = 0;
          if (v.k === 0 && grow.some((x) => x)) clear();
          hopper.position.x = X(s.p.meter.pointer);
          if (v.k < 4) frame.position.x = -0.75 + v.k * 0.5;
          if (s.tap) { const i = v.k - 1; grow[i] = 1; sprouts[i].visible = true; drop = 0; dropAt = s.p.meter.pointer; k.sparks(-0.75 + i * 0.5, 1.2, 8.8, c, 6); }
          if (s.flub) (drop = 0), (dropAt = s.p.meter.pointer);
        },
        done() { rest = 5; k.sparks(0, 1.4, 8.8, "#c8ff2e", 14); },
      };
    },
    play() {
      const n = 4, speed = 0.42, window = 0.055, cells = [0.125, 0.375, 0.625, 0.875];
      let k = 0, t = 0.6;
      const p = play("dial", "Drop a seed over the lit cell", { pointer: 0, mark: cells[0], window, label: `0 / ${n} planted` }, {
        view: { k: 0 },
        tap() {
          if (Math.abs(p.meter.pointer - p.meter.mark) <= window) { k++; p.hit = 1; p.view.k = k; if (k < n) p.meter.mark = cells[k]; }
          else p.miss = 1;
          p.meter.value = k / n;
          p.meter.label = `${k} / ${n} planted`;
        },
        update(dt) {
          t += dt;
          p.meter.pointer = 0.5 - 0.5 * Math.cos(t * speed * Math.PI * 2);
          decay(p, dt);
          return k >= n ? "done" : null;
        },
      });
      return p;
    },
  },

  /* ---------- fishing: the practice pool; strike when the bobber dips ---------- */
  fishing: {
    base(k, c) {
      const { b } = k;
      k.at(0, 9.9);
      b.put("toon", "cyl", "#8a7ab8", 0, 0.175, 0, 1.85, 0.35, 1.85);
      b.put("gem", "cyl", "#2a8ad8", 0, 0.355, 0, 1.6, 0.01, 1.6);
      for (const [x, z] of [[-0.8, 0.5], [0.9, -0.3], [-0.3, 1.0]]) b.put("toon", "cyl", "#3aa848", x, 0.37, z, 0.22, 0.01, 0.22);
      b.put("toon", "sph", "#ff9ad8", -0.8, 0.4, 0.5, 0.05);
      for (let j = 0; j < 6; j++) { const a = 0.5 + j * 0.35; b.put("toon", "cyl6", "#5a9a3a", Math.cos(a) * 1.55, 0.7, Math.sin(a) * 1.55, 0.02, 0.8, 0.02); }
      k.post(0, 9.9, 1.85, 0.4);
      k.at(1.1, 7.4); // a bucket for the catch
      b.put("toon", "cyl", "#6a7aa0", 0, 0.22, 0, 0.2, 0.44, 0.2);
      b.put("toon", "tor", "#4a5a80", 0, 0.44, 0, 0.2, 0.2, 0.3, Math.PI / 2);
      k.post(1.1, 7.4, 0.22, 0.45);
    },
    part(k, g, c) {
      const T3 = k.THREE, BOB = [0.15, 10.25];
      const rod = k.mesh((bb) => { bb.put("toon", "cyl", "#5a3e2a", 0, 0.95, 0, 0.018, 1.9, 0.018); bb.put("toon", "cyl", "#8a8aa8", 0.04, 0.2, 0, 0.05, 0.06, 0.05, 0, 0, Math.PI / 2); });
      rod.position.set(0.25, 1.05, 7.35);
      rod.rotation.x = 1.0;
      const bob = k.mesh((bb) => { bb.put("toon", "sph", "#ff4a4a", 0, 0.03, 0, 0.07, 0.06, 0.07); bb.put("toon", "sph", "#fff4dc", 0, -0.01, 0, 0.065, 0.05, 0.065); bb.put("toon", "cyl6", "#2a1a2a", 0, 0.12, 0, 0.008, 0.1, 0.008); });
      bob.position.set(BOB[0], 0.37, BOB[1]);
      const line = new T3.Mesh(new T3.CylinderGeometry(0.005, 0.005, 1, 4).translate(0, 0.5, 0), k.mats.toon);
      const ripple = k.mesh((bb) => bb.put("glow", "ring", c, 0, 0, 0, 1, 1, 0.3, Math.PI / 2));
      ripple.position.set(BOB[0], 0.37, BOB[1]);
      const fish = k.mesh((bb) => { bb.put("toon", "sph", "#e0a060", 0, 0, 0, 0.16, 0.08, 0.05); bb.put("toon", "cone6", c, -0.2, 0, 0, 0.07, 0.12, 0.03, 0, 0, Math.PI / 2); bb.put("glow", "sph", "#ffffff", 0.1, 0.02, 0.04, 0.015); });
      for (const m of [rod, line, ripple, fish]) (m.visible = false), g.add(m);
      g.add(bob);
      const tip = new T3.Vector3(), dir = new T3.Vector3(), UP = new T3.Vector3(0, 1, 0), TIP = new T3.Vector3(0, 1.9, 0);
      let dip = 0, rip = -1, jump = -1, bend = 0, active = false;
      tick(k, (dt, T) => {
        bob.position.y = 0.37 + 0.015 * Math.sin(T * 2.5) - 0.12 * dip;
        if (rip >= 0) { rip += dt / 0.7; ripple.visible = rip < 1; ripple.scale.setScalar(0.08 + 0.4 * rip); if (rip >= 1) rip = -1; }
        if (jump >= 0) {
          jump += dt / 0.75;
          if (jump >= 1) { jump = -1; fish.visible = false; }
          else { fish.visible = true; fish.position.set(BOB[0] + (0.6 - BOB[0]) * jump, 0.4 + Math.sin(jump * Math.PI) * 1.4, BOB[1] + (7.6 - BOB[1]) * jump); fish.rotation.z = Math.sin(T * 30) * 0.4; fish.rotation.y = Math.PI / 2; }
        }
        bend = Math.max(0, bend - dt * 2);
        rod.rotation.x = 1.0 + 0.25 * bend + 0.12 * dip;
        if (active) { // the line from the rod's tip to the bobber
          rod.updateMatrix();
          tip.copy(TIP).applyMatrix4(rod.matrix);
          dir.set(bob.position.x - tip.x, bob.position.y + 0.12 - tip.y, bob.position.z - tip.z);
          const len = dir.length();
          line.position.copy(tip);
          line.quaternion.setFromUnitVectors(UP, dir.multiplyScalar(1 / (len || 1)));
          line.scale.set(1, len, 1);
        }
      });
      return {
        obj: g,
        anim(s) {
          active = s.active;
          rod.visible = line.visible = s.active;
          const v = s.p?.view;
          dip = s.active && v ? v.dip : 0;
          if (s.active && v?.state === "dip" && rip < 0) rip = 0;
          if (s.tap) (jump = 0), (bend = 1), (rip = 0), k.sparks(BOB[0], 0.5, BOB[1], "#8adcff", 10);
          if (s.flub) bend = 0.4;
        },
        done() { k.sparks(0.6, 1.0, 7.6, c, 12); },
      };
    },
    play(spec) { // wait for it… the bobber dips (DIP seconds): strike then; strike early and the fish is spooked a while
      const n = 2, DIP = 0.65, R = rnd(spec.seed ?? 0.7);
      let k = 0, t = 0, at = 1.0 + R() * 1.4, dipT = 0, reel = 0;
      const view = { state: "wait", dip: 0 };
      const say = (w) => (p.meter.label = `${k} / ${n} caught${w ? ` · ${w}` : ""}`);
      const p = play("beat", "Strike when the bobber dips", { pulse: 0, label: `0 / ${n} caught` }, {
        view,
        tap() {
          if (view.state === "dip") { k++; p.hit = 1; view.state = "reel"; reel = 0.8; say(); }
          else if (view.state === "wait") { p.miss = 1; at = Math.max(at, t + 0.9); say("too soon: it swam off"); }
          p.meter.value = k / n;
        },
        update(dt) {
          t += dt;
          if (view.state === "wait" && t >= at) (view.state = "dip"), (dipT = 0);
          else if (view.state === "dip" && (dipT += dt) > DIP) { view.state = "wait"; at = t + 1.0 + R() * 1.6; say("too slow"); }
          else if (view.state === "reel" && (reel -= dt) <= 0) (view.state = "wait"), (at = t + 1.0 + R() * 1.5);
          view.dip = view.state === "dip" ? Math.min(1, dipT / 0.08, (DIP - dipT) / 0.08) : 0;
          p.meter.pulse = view.dip;
          decay(p, dt);
          return k >= n ? "done" : null;
        },
      });
      return p;
    },
  },

  /* ---------- trading: the coin balance; stop the pour when it weighs true ---------- */
  trading: {
    base(k, c) {
      const { b } = k;
      k.at(0, 8.8);
      b.put("toon", "box", "#7a5436", 0, 0.86, 0, 2.4, 0.08, 1.0);
      for (const x of [-1.1, 1.1]) for (const z of [-0.4, 0.4]) b.put("toon", "box", "#5a3e2a", x, 0.41, z, 0.08, 0.82, 0.08);
      b.put("toon", "box", "#c89a3a", 0, 0.92, 0, 0.4, 0.04, 0.3);
      b.put("toon", "cyl6", "#c89a3a", 0, 1.42, 0, 0.045, 1.0, 0.045);
      b.put("toon", "sph", "#e8b84a", 0, 2.02, 0, 0.05);
      b.put("toon", "cyl6", "#5a3e2a", 1.3, 1.75, -0.2, 0.04, 1.7, 0.04); // the coin chute on its post
      b.put("toon", "box", "#8a6a4a", 1.05, 2.42, -0.05, 0.6, 0.1, 0.14, 0, 0.3, -0.5);
      b.put("toon", "cyl", "#5a3a7a", 1.28, 2.6, -0.1, 0.12, 0.2, 0.12);
      b.put("toon", "box", "#fff4dc", -0.85, 0.92, 0.25, 0.4, 0.03, 0.3); // a ledger, an abacus
      b.put("toon", "box", "#5a3e2a", -0.35, 1.0, 0.32, 0.36, 0.2, 0.03);
      for (let j = 0; j < 3; j++) b.put("toon", "cyl", c, -0.35, 0.95 + j * 0.05, 0.32, 0.03, 0.025, 0.03, 0, 0, Math.PI / 2);
      k.solid(0, 8.8, 2.5, 1.1, 1.0);
    },
    part(k, g, c) {
      const beam = k.mesh((bb) => { bb.put("toon", "box", "#c89a3a", 0, 0, 0, 1.6, 0.045, 0.05); bb.put("toon", "cone6", "#e8b84a", 0, 0.12, 0, 0.02, 0.22, 0.02); });
      beam.position.set(0, 1.95, 8.8);
      const pan = () => k.mesh((bb) => {
        for (let j = 0; j < 3; j++) { const a = (j / 3) * Math.PI * 2; bb.put("toon", "cyl6", "#8a7ab8", Math.cos(a) * 0.1, -0.21, Math.sin(a) * 0.1, 0.005, 0.42, 0.005, Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45); }
        bb.put("toon", "cyl", "#d8a840", 0, -0.42, 0, 0.2, 0.025, 0.2);
      });
      const left = pan(), right = pan();
      const weight = k.mesh((bb) => { bb.put("toon", "box", "#c89a3a", 0, -0.32, 0, 0.2, 0.17, 0.16); bb.put("toon", "tor", "#c89a3a", 0, -0.21, 0, 0.04, 0.04, 0.3); });
      left.add(weight);
      const pips = Array.from({ length: 7 }, (_, i) => { const m = k.mesh((bb) => bb.put("glow", "box", c, 0, 0, 0, 0.018, 0.09, 0.005)); m.position.set(-0.072 + i * 0.024, -0.32, -0.083); left.add(m); return m; });
      const coins = Array.from({ length: 8 }, (_, i) => { const m = k.mesh((bb) => bb.put("toon", "cyl", "#ffd23a", 0, 0, 0, 0.06, 0.014, 0.06)); m.position.set((i % 2) * 0.03 - 0.015, -0.4 + i * 0.016, 0); m.visible = false; right.add(m); return m; });
      const falling = k.mesh((bb) => bb.put("toon", "cyl", "#ffe066", 0, 0, 0, 0.06, 0.014, 0.06));
      falling.visible = false;
      g.add(beam, left, right, falling);
      let tilt = 0, want = 0, shown = -1;
      const hang = () => {
        const cx = Math.cos(tilt) * 0.75, sy = Math.sin(tilt) * 0.75;
        left.position.set(-cx, 1.95 - sy, 8.8);
        right.position.set(cx, 1.95 + sy, 8.8);
        beam.rotation.z = tilt;
      };
      hang();
      tick(k, (dt) => { tilt += (want - tilt) * Math.min(1, dt * 7); hang(); });
      return {
        obj: g,
        anim(s) {
          const v = s.p?.view;
          if (!s.active || !v) { want = 0; coins.forEach((m) => (m.visible = false)); falling.visible = false; return; }
          if (v.N !== shown) (shown = v.N), pips.forEach((m, i) => (m.visible = i < v.N));
          coins.forEach((m, i) => (m.visible = i < v.coins));
          want = -clamp(v.coins - v.N, -3, 3) * 0.075; // heavier coins: their pan sinks
          const f = v.drop; // the next coin on its way down the chute's mouth to the pan
          falling.visible = f > 0.55;
          falling.position.set(0.78 - 0.03 * f, 2.25 - (2.25 - right.position.y + 0.38) * clamp((f - 0.55) / 0.45, 0, 1), 8.75);
          if (s.tap) k.sparks(0.75, 1.7, 8.8, c, 12);
          if (s.flub) k.sparks(0.75, 1.6, 8.8, "#ffd23a", 6);
        },
        done() { k.sparks(0, 2.2, 8.8, "#c8ff2e", 16); },
      };
    },
    play(spec) { // coins drop one by one; tap when the pan weighs exactly the weight; over it, they spill and start again
      const n = 2, drip = 0.5, max = 8, R = rnd(spec.seed ?? 0.2);
      let k = 0, t = 0;
      const view = { coins: 0, N: 3 + Math.floor(R() * 4), drop: 0 };
      const say = (w) => (p.meter.label = `${view.coins} of ${view.N} coins · ${k} / ${n} weighed${w ? ` · ${w}` : ""}`);
      const p = play("dial", "Stop when it weighs true", { pointer: 0, mark: view.N / max, window: 0.45 / max }, {
        view,
        tap() {
          if (view.coins === view.N) { k++; p.hit = 1; view.N = 3 + Math.floor(R() * 4); p.meter.mark = view.N / max; view.coins = 0; t = 0; say(); }
          else { p.miss = 1; say(view.coins < view.N ? "light: try again" : "heavy: try again"); view.coins = 0; t = 0; }
          p.meter.value = k / n;
        },
        update(dt) {
          t += dt;
          if (t >= drip) { t -= drip; view.coins++; if (view.coins > max) view.coins = 0; say(); }
          view.drop = t / drip;
          p.meter.pointer = view.coins / max;
          decay(p, dt);
          return k >= n ? "done" : null;
        },
      });
      say();
      return p;
    },
  },

  /* ---------- warding: a board of seals; catch the forged one under the lens ---------- */
  warding: {
    xs: [-1.1, -0.55, 0, 0.55, 1.1],
    base(k, c) {
      const { b } = k;
      k.at(0, 9.45);
      for (const s of [-1, 1]) b.put("toon", "box", "#5a3a24", s * 1.35, 0.95, 0.08, 0.1, 1.9, 0.1, -0.08);
      b.put("toon", "box", "#3a2a1e", 0, 1.55, 0, 3.0, 1.0, 0.08);
      b.put("toon", "box", "#e8dcc0", 0, 1.55, -0.045, 2.8, 0.82, 0.01); // the parchment
      for (const x of DRILL.warding.xs) {
        b.put("toon", "cyl", "#c83a4a", x, 1.5, -0.07, 0.17, 0.04, 0.17, Math.PI / 2);
        b.put("toon", "sph", "#a82a3a", x + 0.12, 1.36, -0.07, 0.04, 0.06, 0.02);
        b.put("toon", "box", "#3a2458", x, 1.82, -0.055, 0.3, 0.03, 0.005); // its name, a line of ink
      }
      for (const s of [-1, 1]) { b.put("toon", "cyl6", "#3a2a2a", s * 1.8, 0.9, 0, 0.03, 1.8, 0.03); b.put("glow", "sph", "#ffd88a", s * 1.8, 1.85, 0, 0.09); }
      k.solid(0, 9.45, 3.8, 0.5, 2.1);
    },
    part(k, g, c) {
      const xs = DRILL.warding.xs;
      const trueEye = xs.map((x) => { const m = k.mesh((bb) => { bb.put("glow", "sph", "#ffd23a", 0, 0, 0, 0.1, 0.05, 0.01); bb.put("toon", "sph", "#5a1a2a", 0, 0, -0.005, 0.03, 0.03, 0.01); }); m.position.set(x, 1.5, 9.36); g.add(m); return m; });
      const forged = xs.map((x) => { const m = k.mesh((bb) => { bb.put("glow", "sph", "#ff6ad5", 0.015, -0.01, 0, 0.1, 0.045, 0.01, 0, 0, 0.35); bb.put("toon", "sph", "#5a1a2a", 0.03, 0, -0.005, 0.03, 0.03, 0.01); bb.put("toon", "box", "#3a0a1a", -0.05, 0.03, -0.006, 0.12, 0.012, 0.005, 0, 0, -0.8); }); m.position.set(x, 1.5, 9.36); m.visible = false; g.add(m); return m; });
      const lens = k.mesh((bb) => {
        bb.put("toon", "tor", "#c89a3a", 0, 0, 0, 0.21, 0.21, 0.4);
        bb.put("gem", "cyl", "#cfefff", 0, 0, 0, 0.19, 0.01, 0.19, Math.PI / 2);
        bb.put("toon", "cyl", "#5a3a24", 0.1, -0.33, -0.02, 0.025, 0.3, 0.025, 0, 0, 0.3);
      });
      const warn = k.mesh((bb) => bb.put("glow", "ring", c, 0, 0, 0, 0.25, 0.25, 0.4));
      const cross = k.mesh((bb) => { for (const s of [-1, 1]) bb.put("glow", "box", "#ff4a4a", 0, 0, 0, 0.42, 0.06, 0.01, 0, 0, s * 0.78); });
      for (const m of [lens, warn, cross]) (m.visible = false), g.add(m);
      let caught = -1, crossT = 0, forgedAt = -1;
      tick(k, (dt) => { if (crossT > 0 && (crossT -= dt) <= 0) cross.visible = false; });
      return {
        obj: g,
        anim(s) {
          const v = s.p?.view;
          lens.visible = s.active;
          if (!s.active || !v) { warn.visible = false; forgedAt = -1; forged.forEach((m) => (m.visible = false)); trueEye.forEach((m) => (m.visible = true)); return; }
          if (v.forged !== forgedAt) { forgedAt = v.forged; forged.forEach((m, i) => (m.visible = i === forgedAt)); trueEye.forEach((m, i) => (m.visible = i !== forgedAt)); }
          lens.position.set(xs[v.idx], 1.5, 9.2);
          warn.visible = v.idx === v.forged;
          warn.position.set(xs[v.idx], 1.5, 9.17);
          if (s.tap && v.caught !== caught) { caught = v.caught; cross.position.set(xs[caught], 1.5, 9.15); cross.visible = true; crossT = 0.8; k.sparks(xs[caught], 1.5, 9.2, "#ff4a4a", 12); }
        },
        done() { k.sparks(0, 2.2, 9.4, c, 16); },
      };
    },
    play(spec) {
      const n = 3, count = 5, step = 0.5, R = rnd(spec.seed ?? 0.9);
      let k = 0, t = 0;
      const pick = (not) => { let i; do i = Math.floor(R() * count); while (i === not); return i; };
      const view = { idx: 0, forged: pick(-1), caught: -1 };
      const p = play("dial", "Catch the forged seal under the lens", { pointer: 0.1, mark: (view.forged + 0.5) / count, window: 0.45 / count, label: `0 / ${n} forgeries caught` }, {
        view,
        tap() {
          if (view.idx === view.forged) { k++; p.hit = 1; view.caught = view.forged; view.forged = pick(view.forged); p.meter.mark = (view.forged + 0.5) / count; }
          else p.miss = 1;
          p.meter.value = k / n;
          p.meter.label = `${k} / ${n} forgeries caught`;
        },
        update(dt) {
          t += dt;
          const s = Math.floor(t / step) % (2 * count - 2);
          view.idx = s < count ? s : 2 * count - 2 - s;
          p.meter.pointer = (view.idx + 0.5) / count;
          decay(p, dt);
          return k >= n ? "done" : null;
        },
      });
      return p;
    },
  },

  /* ---------- validating: the ledger belt; stamp the honest entries ---------- */
  validating: {
    base(k, c) {
      const { b } = k;
      k.at(0, 8.9);
      b.put("toon", "box", "#7a5436", 0, 0.85, 0, 3.8, 0.1, 0.9);
      for (const x of [-1.8, 1.8]) for (const z of [-0.38, 0.38]) b.put("toon", "box", "#5a3e2a", x, 0.4, z, 0.08, 0.8, 0.08);
      b.put("toon", "box", "#2a2a3a", 0, 0.915, 0, 3.6, 0.03, 0.5); // the belt, its rollers
      for (const x of [-1.8, 1.8]) b.put("toon", "cyl", "#4a4a5e", x, 0.915, 0, 0.05, 0.52, 0.05, Math.PI / 2);
      b.put("toon", "box", "#5a3e2a", 0, 1.4, 0.42, 0.15, 1.0, 0.15); // the stamp's post and arm
      b.put("toon", "box", "#5a3e2a", 0, 1.88, 0.2, 0.12, 0.12, 0.5);
      b.put("toon", "box", "#3a2458", 0.55, 0.92, 0.33, 0.3, 0.03, 0.18); // the ink pad
      b.put("toon", "box", c, 0.55, 0.94, 0.33, 0.26, 0.01, 0.14);
      for (const x of [-2.15, 2.15]) { b.put("toon", "box", "#6a4a30", x, 0.95, 0, 0.45, 0.2, 0.6); for (let j = 0; j < 4; j++) b.put("toon", "box", "#fff4dc", x, 1.06 + j * 0.02, 0, 0.36, 0.012, 0.28); }
      k.solid(0, 8.9, 4.7, 1.0, 1.1);
    },
    part(k, g, c) {
      const head = k.mesh((bb) => {
        bb.put("toon", "cyl", "#8a5a3a", 0, 0.28, 0, 0.05, 0.3, 0.05);
        bb.put("toon", "sph", "#8a5a3a", 0, 0.45, 0, 0.08);
        bb.put("toon", "box", "#5a3e2a", 0, 0.07, 0, 0.3, 0.14, 0.24);
        bb.put("glow", "box", c, 0, -0.005, 0, 0.26, 0.01, 0.2);
      });
      head.position.set(0, 1.35, 8.9);
      const slips = Array.from({ length: 6 }, () => {
        const s = k.mesh((bb) => { bb.put("toon", "box", "#fff4dc", 0, 0, 0, 0.42, 0.012, 0.32); for (let j = 0; j < 3; j++) bb.put("toon", "box", "#8a7ab8", -0.06, 0.008, -0.09 + j * 0.07, 0.22, 0.004, 0.02); });
        const tickM = k.mesh((bb) => { bb.put("glow", "box", "#5affc8", 0.13, 0.01, 0.03, 0.03, 0.005, 0.09, 0, 0.6); bb.put("glow", "box", "#5affc8", 0.16, 0.01, -0.03, 0.03, 0.005, 0.16, 0, -0.6); });
        const crossM = k.mesh((bb) => { for (const r of [0.78, -0.78]) bb.put("glow", "box", "#ff4a4a", 0.15, 0.01, 0, 0.03, 0.005, 0.18, 0, r); });
        const seal = k.mesh((bb) => bb.put("glow", "cyl", c, 0, 0.012, 0, 0.1, 0.005, 0.1));
        s.add(tickM, crossM, seal);
        s.visible = false;
        g.add(s);
        return { s, tickM, crossM, seal };
      });
      g.add(head);
      let stamp = 0, gap = 0.75, x0 = 1.9, live = null;
      const layout = (v) => { // which entries are on the belt now, each on a slip
        const first = Math.max(0, Math.ceil((v.u - 2 * x0) / gap));
        slips.forEach((o, i) => {
          const j = first + i, x = x0 - (v.u - j * gap);
          o.s.visible = x > -x0 && x <= x0 && j >= 0;
          if (!o.s.visible) return;
          o.s.position.set(x, 0.94, 8.9);
          const h = v.honest(j);
          o.tickM.visible = h;
          o.crossM.visible = !h;
          o.seal.visible = v.stamped.has(j);
        });
      };
      tick(k, (dt) => { stamp = Math.max(0, stamp - dt * 4); head.position.y = 1.35 - 0.38 * Math.sin(Math.min(1, stamp) * Math.PI); if (!live) slips.forEach((o) => (o.s.visible = false)); });
      return {
        obj: g,
        anim(s) {
          live = s.active ? s.p?.view ?? null : null;
          if (live) layout(live);
          if (s.tap) (stamp = 1), k.sparks(0, 1.0, 8.9, c, 8);
          if (s.flub) (stamp = 1), live?.bad > 0.9 && k.sparks(0, 1.0, 8.9, "#ff4a4a", 8);
        },
        done() { k.sparks(-1.5, 1.2, 8.9, "#c8ff2e", 14); },
      };
    },
    play(spec) {
      const n = 4, speed = 1.0, gap = 0.75, x0 = 1.9, R = rnd(spec.seed ?? 0.4);
      const honest = [];
      for (let j = 0, run = 0; j < 200; j++) { const h = j < 1 || run >= 2 || R() < 0.62; honest.push(h); run = h ? 0 : run + 1; }
      let k = 0, t = 0;
      const view = { u: 0, honest: (j) => honest[j] ?? true, stamped: new Set(), bad: 0 };
      const under = () => { const j = Math.round((view.u - x0) / gap); return [j, x0 - (view.u - j * gap)]; };
      const p = play("beat", "Stamp the honest entries", { pulse: 0, label: `0 / ${n} stamped` }, {
        view,
        tap() {
          const [j, d] = under();
          if (j >= 0 && Math.abs(d) <= 0.2 && view.honest(j) && !view.stamped.has(j)) { view.stamped.add(j); k++; p.hit = 1; p.meter.label = `${k} / ${n} stamped`; }
          else { p.miss = 1; if (j >= 0 && Math.abs(d) <= 0.2 && !view.honest(j)) (view.bad = 1), (p.meter.label = `${k} / ${n} stamped · that one was forged`); }
          p.meter.value = k / n;
        },
        update(dt) {
          t += dt;
          view.u = t * speed;
          view.bad = Math.max(0, view.bad - dt * 2);
          const [j, d] = under();
          p.meter.pulse = j >= 0 && view.honest(j) && !view.stamped.has(j) ? Math.max(0, 1 - Math.abs(d) / 0.55) : 0;
          decay(p, dt);
          return k >= n ? "done" : null;
        },
      });
      return p;
    },
  },

  /* ---------- bridging: a model bridge; drop each joint from the crane into its gap ---------- */
  bridging: {
    gaps: [-0.55, 0.55],
    base(k, c) {
      const { b } = k;
      k.at(0, 9.7);
      b.put("toon", "box", "#1a1428", 0, 0.012, 0, 4.2, 0.02, 1.2); // the trench, a glint of water in it
      b.put("glow", "box", "#3ab0ff", 0, 0.03, 0, 3.4, 0.005, 0.05);
      for (const s of [-1, 1]) b.put("toon", "box", "#8a7ab8", s * 1.95, 0.45, 0, 0.6, 0.9, 1.0);
      for (const [x, w] of [[-1.2, 0.9], [0, 0.7], [1.2, 0.9]]) { b.put("toon", "box", "#c8a878", x, 0.9, 0, w, 0.1, 0.8); for (let j = 0; j < 3; j++) b.put("toon", "box", "#a8885a", x, 0.952, -0.27 + j * 0.27, w, 0.006, 0.02); }
      for (const x of [-0.75, -0.35, 0.35, 0.75]) for (const z of [-0.3, 0.3]) b.put("toon", "cyl6", "#7a5436", x, 0.43, z, 0.04, 0.86, 0.04);
      b.put("toon", "box", "#5a3e2a", 2.45, 1.5, 0, 0.2, 3.0, 0.2); // the crane: its post, arm and brace
      b.put("toon", "box", "#5a3e2a", 0.28, 2.9, 0, 4.55, 0.14, 0.14);
      b.put("toon", "box", "#5a3e2a", 2.1, 2.55, 0, 0.1, 0.9, 0.1, 0, 0, -0.75);
      k.solid(0, 9.7, 4.6, 1.2, 1.0);
      k.solid(2.45, 9.7, 0.3, 0.3, 3.0);
    },
    part(k, g, c) {
      const X = (pointer) => -1.4 + 2.8 * pointer;
      const block = (bb) => { bb.put("toon", "box", "#e0a060", 0, 0, 0, 0.38, 0.1, 0.76); for (const s of [-1, 1]) bb.put("glow", "box", c, s * 0.19, 0, 0, 0.012, 0.11, 0.7); };
      const trolley = k.mesh((bb) => {
        bb.put("toon", "box", "#3a2a2a", 0, 0, 0, 0.3, 0.12, 0.24);
        bb.put("toon", "cyl6", "#c8a878", 0, -0.62, 0, 0.012, 1.15, 0.012);
        bb.put("toon", "tor", "#8a8aa8", 0, -1.22, 0, 0.05, 0.05, 0.3);
      });
      trolley.position.set(0, 2.78, 9.7);
      const hung = k.mesh(block);
      const falling = k.mesh(block);
      const placed = DRILL.bridging.gaps.map((x) => { const m = k.mesh(block); m.position.set(x, 0.9, 9.7); m.visible = false; return m; });
      falling.visible = false;
      g.add(trolley, hung, falling, ...placed);
      let x = 0, vx = 0, drop = -1, dropFrom = 0, dropOk = false, dropGap = 0, rest = 0;
      tick(k, (dt) => {
        if (rest > 0 && (rest -= dt) <= 0) placed.forEach((m) => (m.visible = false));
        hung.position.set(x, 1.48, 9.7);
        hung.rotation.z = clamp(-vx * 0.12, -0.3, 0.3);
        if (drop >= 0) {
          drop = Math.min(1, drop + dt / (dropOk ? 0.25 : 0.35));
          falling.visible = drop < 1;
          falling.position.set(dropOk ? dropFrom + (DRILL.bridging.gaps[dropGap] - dropFrom) * drop : dropFrom, 1.48 - (dropOk ? 0.58 : 1.4) * drop * drop, 9.7);
          falling.rotation.z = dropOk ? 0 : drop * 1.4;
          if (drop >= 1) { drop = -1; if (dropOk) (placed[dropGap].visible = true), k.sparks(DRILL.bridging.gaps[dropGap], 1.0, 9.7, c, 10); else k.sparks(dropFrom, 0.1, 9.7, "#3ab0ff", 8); }
        }
      });
      return {
        obj: g,
        anim(s, dt) {
          const v = s.p?.view;
          if (!s.active || !v) { hung.visible = true; return; }
          rest = 0;
          if (v.k === 0 && placed.some((m) => m.visible) && drop < 0) placed.forEach((m) => (m.visible = false));
          const nx = X(s.p.meter.pointer);
          vx = dt > 0 ? (nx - x) / dt : 0;
          x = nx;
          trolley.position.x = x;
          hung.visible = !v.dropping;
          if ((s.tap || s.flub) && drop < 0 && v.last) { drop = 0; dropFrom = x; dropOk = v.last.ok; dropGap = v.last.gap; }
        },
        done() { rest = 5; k.sparks(0, 1.4, 9.7, "#c8ff2e", 16); },
      };
    },
    play() {
      const n = 2, speed = 0.34, window = 0.055, marks = DRILL.bridging.gaps.map((x) => (x + 1.4) / 2.8);
      let k = 0, t = 0.4, busy = 0;
      const view = { k: 0, dropping: false, last: null };
      const p = play("dial", "Drop the joint over its gap", { pointer: 0, mark: marks[0], window, label: `0 / ${n} joints fitted` }, {
        view,
        tap() {
          if (busy > 0) return; // (a block on its way down: the next is being hooked on)
          const ok = Math.abs(p.meter.pointer - p.meter.mark) <= window;
          view.last = { ok, gap: k };
          if (ok) { k++; p.hit = 1; if (k < n) p.meter.mark = marks[k]; }
          else p.miss = 1;
          busy = 0.55;
          view.dropping = true;
          view.k = k;
          p.meter.value = k / n;
          p.meter.label = `${k} / ${n} joints fitted${ok ? "" : " · it fell in the water"}`;
        },
        update(dt) {
          t += dt;
          if (busy > 0 && (busy -= dt) <= 0) view.dropping = false;
          p.meter.pointer = 0.5 - 0.5 * Math.cos(t * speed * Math.PI * 2);
          decay(p, dt);
          return k >= n && busy <= 0.2 ? "done" : null;
        },
      });
      return p;
    },
  },
};

/** A part's per-frame life (art.update runs every part's ticks, played or not). */
function tick(k, f) { (k.state.ticks ||= []).push(f); }

/** A rune tablet's glyph (its face: +z), centred (0, y, z0): five different marks. */
function runeGlyph(b, kind, c, i, y, z0) {
  const bar = (x, yy, w, h, r = 0) => b.put(kind, "box", c, x, y + yy, z0, w, h, 0.012, 0, 0, r);
  if (i === 0) { bar(0, 0, 0.05, 0.5); bar(-0.1, 0.12, 0.05, 0.24, 0.6); bar(0.1, 0.12, 0.05, 0.24, -0.6); }
  else if (i === 1) { b.put(kind, "ring", c, 0, y, z0, 0.16, 0.16, 0.3); bar(0, 0, 0.04, 0.4); bar(0, 0, 0.4, 0.04); }
  else if (i === 2) { bar(-0.1, 0.1, 0.05, 0.3, 0.5); bar(0.02, 0, 0.05, 0.3, -0.5); bar(0.12, -0.12, 0.05, 0.3, 0.5); }
  else if (i === 3) { bar(-0.12, 0, 0.05, 0.46); bar(0.12, 0, 0.05, 0.46); bar(0, 0.05, 0.28, 0.05, 0.3); }
  else for (let j = 0; j < 4; j++) { const a = (j / 4) * Math.PI * 2 + Math.PI / 4; bar(Math.cos(a) * 0.12, Math.sin(a) * 0.12, 0.05, 0.22, a); }
}

/** The guild's emblem (art.js TOWN.booth's), in its colour, at (x, y, z) facing +z. */
function emblem(b, kind, color, x, y, z, s = 1) {
  const g = (p, ...a) => b.put("glow", p, color, x + (a[0] || 0) * s, y + (a[1] || 0) * s, z + (a[2] || 0) * s, ...a.slice(3).map((v, i) => (i < 3 ? v * s : v)));
  if (kind === "sword") { g("box", 0, 0.1, 0, 0.08, 0.7, 0.04); g("box", 0, -0.2, 0, 0.32, 0.06, 0.06); }
  else if (kind === "shield") g("cyl6", 0, 0, 0, 0.28, 0.06, 0.28, Math.PI / 2);
  else if (kind === "orb" || kind === "heart") g("sph", 0, 0, 0, 0.24);
  else if (kind === "gem" || kind === "cube") g(kind === "gem" ? "oct" : "box", 0, 0, 0, 0.22, kind === "gem" ? 0.36 : 0.3, 0.22, 0.5, 0.5);
  else if (kind === "leaf") g("cone6", 0, 0, 0, 0.16, 0.5, 0.06, 0, 0, 0.5);
  else if (kind === "fish") { g("sph", 0, 0, 0, 0.26, 0.14, 0.08); g("cone6", -0.32, 0, 0, 0.12, 0.2, 0.06, 0, 0, Math.PI / 2); }
  else if (kind === "coin") g("cyl", 0, 0, 0, 0.24, 0.05, 0.24, Math.PI / 2);
  else if (kind === "eye") g("sph", 0, 0, 0, 0.28, 0.14, 0.06);
  else if (kind === "arch") g("arch", 0, -0.15, 0, 0.28, 0.28, 0.3);
  else g("cone6", 0, 0, 0, 0.18, 0.4, 0.18);
}

/** The guild's practice gear on its rack (the rack's frame: x along it, its front +z). */
function gear(b, skill, c) {
  const at = (x, y) => [x, y, 0.12];
  for (let i = 0; i < 4; i++) {
    const [x, y, z] = at(-0.7 + i * 0.46, i % 2 ? 1.75 : 0.75);
    if (skill === "attack") { b.put("toon", "box", "#d8c8a0", x, y + 0.1, z, 0.06, 0.6, 0.03); b.put("toon", "box", "#7a5436", x, y - 0.18, z, 0.2, 0.04, 0.05); }
    else if (skill === "defence") { b.put("toon", "cyl", i % 2 ? c : "#8a7ab8", x, y + 0.1, z, 0.2, 0.05, 0.2, Math.PI / 2); b.put("toon", "sph", "#c8c4dc", x, y + 0.1, z + 0.03, 0.05); }
    else if (skill === "magic") { b.put("toon", "box", ["#5a3a7a", "#3a5a8a", "#8a3a5a", "#3a7a5a"][i], x, y + 0.1, z, 0.3, 0.38, 0.08); b.put("toon", "box", "#e8dcc0", x, y + 0.1, z + 0.045, 0.26, 0.34, 0.01); }
    else if (skill === "vitality") { b.put("toon", "cyl", "#4a4a5e", x, y + 0.08, z, 0.03, 0.4, 0.03, 0, 0, Math.PI / 2); for (const s of [-1, 1]) b.put("toon", "cyl", c, x + s * 0.18, y + 0.08, z, 0.09, 0.06, 0.09, 0, 0, Math.PI / 2); }
    else if (skill === "hashing") { b.put("toon", "cyl6", "#7a5436", x, y + 0.1, z, 0.02, 0.5, 0.02); b.put("toon", "box", "#8a8aa8", x, y + 0.34, z, 0.32, 0.05, 0.05); }
    else if (skill === "farming") { b.put("toon", "sph", "#c8a878", x, y + 0.12, z, 0.15, 0.17, 0.12); b.put("toon", "cone6", "#a8885a", x, y + 0.3, z, 0.06, 0.08, 0.06); }
    else if (skill === "fishing") { b.put("toon", "cyl6", "#5a3e2a", x, y + 0.25, z, 0.012, 0.8, 0.012, 0, 0, 0.15); b.put("toon", "sph", "#ff4a4a", x + 0.06, y - 0.1, z, 0.04); }
    else if (skill === "trading") { for (let j = 0; j < 3; j++) b.put("toon", "cyl", "#ffd23a", x, y - 0.1 + j * 0.03, z, 0.07, 0.02, 0.07); b.put("toon", "box", "#c89a3a", x, y + 0.15, z, 0.14, 0.12, 0.1); }
    else if (skill === "warding") { b.put("toon", "cyl6", "#3a2a2a", x, y + 0.1, z, 0.08, 0.3, 0.08); b.put("glow", "sph", c, x, y + 0.1, z, 0.06); }
    else if (skill === "validating") { b.put("toon", "box", "#8a5a3a", x, y, z, 0.14, 0.1, 0.12); b.put("toon", "cyl", "#8a5a3a", x, y + 0.14, z, 0.03, 0.18, 0.03); b.put("toon", "cyl", "#e8dcc0", x + 0.12, y + 0.05, z, 0.05, 0.3, 0.05); }
    else { b.put("toon", "box", "#c8a878", x, y + 0.1, z, 0.42, 0.06, 0.16); b.put("toon", "tor", "#c8a878", x, y - 0.1, z, 0.1, 0.1, 0.4); }
  }
}

/** Marks a play's good and bad taps on the state its part's anim gets (s.tap, s.flub): once each, at any frame rate. */
function edges(part) {
  if (!part?.anim) return part;
  const anim = part.anim;
  let h = 0, m = 0;
  part.anim = (s, dt, t) => {
    s.tap = s.hit > h + 0.2;
    s.flub = (s.miss ?? 0) > m + 0.2;
    h = s.hit;
    m = s.miss ?? 0;
    return anim.call(part, s, dt, t);
  };
  return part;
}
