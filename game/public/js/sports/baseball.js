// Baseball as you play it (/baseball): at the plate and on the mound.
//   At bat    the strike zone hangs over the plate, and a ring in it is your bat: move it with the mouse, the stick or the
//             keys, and swing (or swing hard, or bunt) as the ball gets there. The page has the whole pitch and works the
//             swing out the moment you press (rules/batball.js meet: the server does the very same sums), so the bat answers
//             at once, on any connection: in time and on the ball it's hit hard, early it's pulled, late it's pushed, over
//             it or under it it's on the ground or in the air.
//   Pitching  the ring is where the catcher holds the mitt. Hold a pitch's button and the power meter fills: let go in
//             its green for a pitch at full speed that goes where you aimed; short of it is soft, past it is wild.
//   const P = createPlate({ …what it needs of the page (main.js) });
//   k = P.buttons(k, mx, my)   your buttons and stick, each time they're read     P.word()   what goes with your input (a swing, a pitch), once
//   P.frame(now, dt)           each frame, after the match is drawn               P.ball(fr)  where the ball is (view.js mine())
import * as THREE from "three";
import { clamp } from "../helpers.js";
import { A, B, C, RUN } from "../meta/sports/core.js";
import { METER, PITCHES, SWING, ZONE, flyOn, inZone, landing, meet, meterOf, pitchAt } from "../meta/sports/rules/batball.js";
import { PLATE, fair } from "../meta/sports/rules/diamond.js";
import { fieldToWorld } from "../meta/sports/stadiums.js";

/** Which button is which pitch, and which swing. */
export const THROWS = [[A, "fast"], [B, "curve"], [C, "change"], [RUN, "slide"]], SWUNG = [[A, "swing"], [C, "power"], [B, "bunt"]];
const ALL = A | B | C | RUN, r3 = (v) => Math.round(v * 1e3) / 1e3;
const REACH = { bat: [0.42, 0.42], mound: [0.42, 0.46] }; // (how far the stick moves the ring off the zone's middle, m: across, up)
const EDGE = { x: 0.56, y0: 0.24, y1: 1.5 }, PACE = 1.15; // (how far the ring goes at all; how fast the keys move it, m/s)
const LATE = 0.2, LOST = 0.9; // s: how late after the ball a press is still a swing; how long the server's word of a hit is waited for

/** What a swing did, in a few words: { text, good, foul }. */
export function told(r) {
  if (!r.hit) return { text: { early: "Too early", late: "Too late", over: "Swung over it", under: "Swung under it", reach: "Out of reach" }[r.why] ?? "Missed", good: false, foul: false };
  const L = landing(r.b), foul = Math.abs(r.way) > 46 || !fair(L.x, L.z), ft = Math.round(L.ft), when = r.tau < -0.03 ? "A little early" : r.tau > 0.026 ? "A little late" : "";
  if (foul) return { text: `Foul · ${(when || "just a piece of it").toLowerCase()}`, good: false, foul };
  if (r.mph < 30) return { text: "Bunt", good: false, foul };
  const how = r.q > 0.86 ? "Perfect" : r.q > 0.68 ? "Solid" : when || (r.lift > 40 ? "Got under it" : r.lift < 2 ? "On top of it" : "Off the end");
  return { text: `${how} · ${Math.round(r.mph)} mph${r.lift > 8 && ft > 90 ? ` · ${ft} ft` : ""}`, good: r.q > 0.68, foul };
}

/**
 * o: { scene, camera, F (fieldOf), field (view.js's id), gauge (the meter's element), view(), snap() (the newest), idx() (your athlete),
 *      keyed() ([x, y] the keys held, or null), flush() (send what you have), over(), byHand(), chip({ text, good } | null),
 *      hum(v, sweet), feel(kind), sound(name, at, k), told(event) (the match's sounds), cheer(k) }
 */
export function createPlate(o) {
  const at0 = fieldToWorld(o.F, 0, PLATE.mid);
  // --- what hangs in the air over the plate: the zone, the ring, where the last pitch went -----------------------------------
  const g = new THREE.Group(), flat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false, fog: false });
  g.name = "strike-zone";
  g.position.set(at0.x, 0.04, at0.z);
  g.rotation.y = at0.ry;
  g.visible = false;
  const w = ZONE.x, h2 = (ZONE.y1 - ZONE.y0) / 2, box = (path, e) => [[-w - e, -h2 - e], [w + e, -h2 - e], [w + e, h2 + e], [-w - e, h2 + e]].forEach(([x, y], k) => (k ? path.lineTo(x, y) : path.moveTo(x, y)));
  const frame = (mat, t) => {
    const s = new THREE.Shape(), hole = new THREE.Path();
    box(s, t), box(hole, -t), s.holes.push(hole);
    return new THREE.Mesh(new THREE.ShapeGeometry(s), mat).translateY(ZONE.mid);
  };
  const round = (r, t, mat) => new THREE.Mesh(t ? new THREE.RingGeometry(r - t, r + t, 56) : new THREE.CircleGeometry(r, 32), mat);
  const spotMat = flat("#f7faf4", 1), ring = new THREE.Group(), spot = new THREE.Group();
  // (each line has a dark one under it: seen on grass, on earth and on a white shirt)
  const lines = [frame(flat("#0a0d06", 0.45), 0.0095), frame(flat("#f7faf4", 0.9), 0.0048)];
  spot.add(round(0.046, 0, flat("#0a0d06", 0.75)), round(0.037, 0, spotMat));
  ring.add(round(0.088, 0.013, flat("#0a0d06", 0.62)), round(0.088, 0.007, flat("#c6f000", 1)), round(0.011, 0, flat("#c6f000", 1)));
  g.add(...lines, spot, ring);
  [...lines, ...spot.children, ...ring.children].forEach((m, k) => (m.renderOrder = 20 + k));
  o.scene.add(g);

  // --- what you do --------------------------------------------------------------------------------------------------------------
  const aim = { x: 0, y: ZONE.mid, by: "" };
  let role = null, was = 0, n = Math.floor(Date.now() / 100) % 1e9, go = null, batting = "";
  let swing = null; // this pitch's: { n (the pitch's number), w (as it was sent), r (meet's answer), own ({ b, t }: your ball), at, out (it's off the bat, in the picture) }
  let wind = null, thrown = null; // the pitch being wound up: { s, bit, t0 }; the last one let go: { at, m (meterOf) }
  let said = null, lastP = null, mark = null, crack = null, kick = 0, pointer = null;
  const say = (text, good = false, ms = 2000) => (said = { text, good, till: performance.now() + ms });
  const middle = () => ((aim.x = 0), (aim.y = ZONE.mid));
  const keep = () => ((aim.x = clamp(aim.x, -EDGE.x, EDGE.x)), (aim.y = clamp(aim.y, EDGE.y0, EDGE.y1)));
  const right = () => (role === "mound" ? 1 : -1); // (right on the screen: +x from center field, -x from behind the plate)
  const roleIn = (s) => (!s || o.idx() < 0 ? null : s.bat === o.idx() ? "bat" : s.pt === o.idx() && s.ph !== "play" ? "mound" : null);
  const drawn = () => o.view()?.drawn(o.field) ?? null;

  /** A swing at the pitch in your picture. */
  function press(s) {
    const d = drawn(), P = d?.p;
    if (!P || swing?.n === P.n || d.at == null || d.at < P.t0 + 0.02 || d.at > P.t0 + P.T + LATE) return;
    const word = { s, at: r3(d.at), x: r3(aim.x), y: r3(aim.y) }, side = Math.sign(d.s.a[o.idx() * 5]) || 1;
    const r = meet(P, word, side, { win: P.o[0], pop: P.o[1], help: P.o[2] });
    swing = { n: P.n, w: word, r, own: r.hit ? { b: { ...r.b }, t: r.at } : null, at: d.at, out: false };
    go = { n: ++n, ...word };
    o.view().act(o.field, o.idx(), s === "bunt" ? 9 : 7, 0.75);
    if (s !== "bunt") o.sound("spWhoosh", o.view().ballAt(o.field), s === "power" ? 1 : 0.7);
  }
  const held = () => (performance.now() - wind.t0) / 1000;
  /** The pitch let go (a tap is none: the meter has to be held). */
  function letGo() {
    const h = Math.min(held(), METER.fill + METER.over), m = meterOf(h);
    const s = wind.s;
    wind = null;
    if (h < METER.min) return say("Hold it to fill the meter, let go in the green", false, 2600);
    go = { n: ++n, s, x: r3(aim.x), y: r3(aim.y), h: r3(h) };
    thrown = { at: performance.now(), m };
    o.feel(m.zone === "band" ? "head" : "metal");
  }
  /** Your buttons as they're read (the bits held), and the stick. Answers the buttons the server hears of. */
  function buttons(k, mx, my) {
    const down = k & ~was, s = o.snap();
    was = k;
    role = roleIn(s);
    if (!o.keyed()) {
      // (a stick, a thumb on the glass: the ring is where it points, and in the middle when it's let go)
      const [rx, ry] = REACH[role] ?? REACH.bat;
      if (Math.hypot(mx, my) > 0.1) (aim.x = mx * rx * right()), (aim.y = ZONE.mid + my * ry), (aim.by = "stick"), keep();
      else if (aim.by === "stick") middle();
    }
    if (role === "bat" && down) {
      const hit = SWUNG.find(([bit]) => down & bit);
      if (hit) press(hit[1]);
    }
    if (role !== "mound" || s.ph !== "pitch" || o.over()) return (wind = null), k;
    if (!wind && s.w >= 0 && !(thrown && performance.now() - thrown.at < 1200)) {
      const hold = THROWS.find(([bit]) => k & bit); // (held since before they were ready: it counts from now)
      if (hold) (wind = { s: hold[1], bit: hold[0], t0: performance.now() }), (said = null);
    }
    if (wind && !(k & wind.bit)) letGo();
    // (the server sees the wind-up begin once it's more than a tap)
    return wind && held() < METER.min ? k & ~ALL : k;
  }
  /** What goes with your input, once: { go } or nothing. */
  function word() {
    const g1 = go;
    go = null;
    return g1 ? { go: g1 } : null;
  }

  // --- the ball, as your own picture has it ----------------------------------------------------------------------------------------
  /** view.js mine(): the pitch along its own curve, and off your bat the moment they meet, till the server's picture has that too. */
  function ball({ a, b, k }) {
    const t = o.view().clockAt({ a, b, k }), P = b.p ?? a.p;
    if (t == null || !P) return null;
    if (swing?.own && swing.n === P.n && t >= swing.own.t && a.ph === "flight") {
      if (t - swing.r.at > LOST) return null; // (the server never heard of it)
      flyOn(swing.own.b, t - swing.own.t);
      swing.own.t = t;
      return [swing.own.b.x, swing.own.b.y, swing.own.b.z];
    }
    return t < P.t0 || b.ph === "play" ? null : pitchAt(P, Math.min(t, P.t0 + P.T * 1.068));
  }

  // --- each frame -------------------------------------------------------------------------------------------------------------------
  const world = new THREE.Vector3(), ray = new THREE.Raycaster(), plane = new THREE.Plane(), nor = new THREE.Vector3(), ndc = new THREE.Vector2();
  /** The mouse moved over the picture: the ring goes with it. */
  function point(x, y) {
    (pointer = [x, y]), (aim.by = "mouse");
  }
  function follow() {
    ray.setFromCamera(ndc.set((pointer[0] / innerWidth) * 2 - 1, 1 - (pointer[1] / innerHeight) * 2), o.camera);
    plane.setFromNormalAndCoplanarPoint(nor.set(0, 0, 1).applyQuaternion(g.quaternion), g.position);
    if (!ray.ray.intersectPlane(plane, world)) return;
    g.updateMatrixWorld();
    g.worldToLocal(world);
    (aim.x = world.x), (aim.y = world.y);
    keep();
  }
  function each(now, dt) {
    const d = o.over() ? null : drawn(), v = o.view(), s = d?.s, ph = d?.ph, quiet = o.byHand();
    if (!d) return (g.visible = false), (swing = wind = thrown = said = mark = lastP = crack = null), (kick = 0), meter(null), o.chip(null);
    role = roleIn(s);
    const eye = v.shown.get(o.field)?.eye;
    // a new pitch: the ring's in the middle again (a mouse has it where it is)
    const turn = `${s.cnt}${s.outs}${s.bat}${s.inn}${ph === "pitch"}`;
    if (turn !== batting) {
      batting = turn;
      if (ph === "pitch") (swing = null), aim.by !== "mouse" && middle();
    }
    const [kx, ky] = o.keyed() ?? [0, 0];
    if (role && (kx || ky)) (aim.by = "keys"), (aim.x += kx * right() * PACE * dt), (aim.y += ky * PACE * dt), keep();
    else if (role && pointer && aim.by === "mouse" && eye !== "play") follow();
    // the pitch in the picture, and what it was as it gets there
    const P = d.p;
    if (P && P.n !== lastP?.n) (lastP = P), (mark = null), (said = null);
    if (lastP && !mark && d.at >= lastP.t0 + lastP.T && d.at < lastP.t0 + lastP.T + 1) {
      mark = { at: now };
      const mine = swing?.n === lastP.n ? swing : null, what = `${PITCHES[lastP.k].name} · ${lastP.mph} mph`;
      spot.position.set(lastP.p[0], lastP.p[1], 0);
      spotMat.color.set(inZone(lastP.p) ? "#c6f000" : "#f7faf4");
      if (!mine?.r.hit && ph !== "play") o.sound("spMitt", v.ballAt(o.field), 0.5 + 0.5 * clamp((lastP.mph - 70) / 28, 0, 1));
      if (mine && !mine.r.hit) say(`${told(mine.r).text} · ${what}`, false, 2400);
      else if (!mine) say(what);
    }
    // the moment your bat meets the ball; anyone else's is heard as it's seen
    if (swing?.r.hit && !swing.out && d.at >= swing.r.at) {
      swing.out = true;
      const t = told(swing.r), q = swing.r.q, bunt = swing.w.s === "bunt";
      o.told({ e: "contact", q, bunt });
      o.feel(q > 0.68 ? "kill" : "hit");
      (kick = bunt ? 0.2 : 0.35 + 0.65 * q), say(t.text, t.good, 2800);
      if (t.good && q > 0.86) o.cheer(0.45);
    }
    if (crack && (ph === "play" || now - crack.at > 400)) o.told(crack.e), (crack = null);
    kick = kick < 0.01 ? 0 : kick * Math.exp(-dt * 11);
    // the zone and the ring, while there's a pitch to see
    const marked = Boolean(mark) && now - mark.at < 1400, on = (ph === "pitch" || ph === "flight" || (ph === "dead" && marked)) && eye !== "play" && !v.replaying(o.field);
    g.visible = on;
    if (on) {
      ring.visible = Boolean(role) && !quiet && (role === "bat" ? ph !== "dead" : ph === "pitch");
      ring.position.set(aim.x, aim.y, 0);
      ring.scale.setScalar(role === "mound" ? 1.35 : swing ? 1 - 0.25 * clamp((d.at - swing.at) / SWING.lead, 0, 1) : 1);
      spot.visible = marked;
      // (in an easy game you're shown where it's going as it comes)
      if (!marked && role === "bat" && P?.o[2] > 0.7 && d.at > P.t0 + P.T * 0.4) (spot.visible = true), spot.position.set(P.p[0], P.p[1], 0), spotMat.color.set("#f7faf4");
    }
    // the power meter, and how it was let go
    if (wind && ph !== "flight") {
      const h = held(), m = meterOf(h);
      if (h > METER.fill + METER.over) letGo(), o.flush();
      else if (h >= METER.min) o.hum(m.v, m.zone === "band"), meter({ cap: `${PITCHES[wind.s].name} · let go in the green`, v: m.v, sweet: m.zone === "band", over: m.zone === "hard" });
    } else if (thrown && now - thrown.at < 1500) meter({ said: { band: "✓ Full power, right at the mitt", soft: "Soft: hold it a little longer", hard: "Overthrown: it may miss" }[thrown.m.zone] });
    else meter(null);
    o.chip(said && now < said.till ? said : null);
  }
  const cap = o.gauge.querySelector(".sp-gauge-cap"), band = o.gauge.querySelector(".sp-gauge-band"), fill = o.gauge.querySelector(".sp-gauge-fill");
  (band.style.left = `${METER.band[0] * 100}%`), (band.style.width = `${(METER.band[1] - METER.band[0]) * 100}%`);
  /** The meter: { cap, v, sweet, over } as it fills, { said } once it's let go, null for none. */
  function meter(m) {
    if (o.gauge.hidden !== !m) o.gauge.hidden = !m;
    if (!m) return;
    const text = m.said ?? m.cap;
    if (cap.textContent !== text) cap.textContent = text;
    o.gauge.classList.toggle("said", Boolean(m.said));
    o.gauge.classList.toggle("sweet", Boolean(m.sweet));
    o.gauge.classList.toggle("over", Boolean(m.over));
    if (!m.said) fill.style.width = `${m.v * 100}%`;
  }
  return {
    buttons, word, ball, point, frame: each, aim,
    get role() { return role; },
    /** Something to tell the server now? */
    get waiting() { return Boolean(go); },
    /** When your own swing met the ball (the match's time), once it's seen; null if it didn't. */
    get hitAt() { return swing?.out ? swing.r.at : null; },
    /** How hard the picture is knocked just now (0 … 1). */
    get kick() { return kick; },
    /** An event's sound that's heard here, as it's seen: the bat on the ball, the ball in the catcher's mitt. */
    heard(e) {
      if (e.e === "contact") return (e.by === o.idx() && swing?.r.hit) || (crack = { e, at: performance.now() }), true;
      return e.e === "strike" || e.e === "ball" || e.e === "swingMiss";
    },
  };
}
