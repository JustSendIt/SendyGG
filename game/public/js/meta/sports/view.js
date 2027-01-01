// Send Sports' matches, drawn (UNIVERSE.md §4 "Send Sports"): every live match near you from its snapshots (the
// server's, or a practice match's own), 70 ms behind and eased between them; the players the shared Sendling athletes
// (athlete/motion.js moves them, athlete/draw.js draws them) in their side's kit with a ring under the humans and their
// names over them; their gear (a racket, a bat, a stick, a putter) in their hands; the ball (or the puck, the
// pins, every golfer's ball) with a shadow under it; a small-sided soccer game's own goals. And the cameras: a
// broadcast view along the side of a pitch, rink or court, end-on behind you at the net games, down the lane, behind
// the ball on the green, behind the plate at the diamond.
//
//   const view = createSportsView(meta);   view.show(fieldId, info) / view.hide(fieldId)   view.push(fieldId, snap)
//   view.update(dt, t, camera)   view.camFor(fieldId, myAthlete, { view, zoom }) → { pos, look, key } | null (a new key: a cut)
//   view.act(fieldId, i, anim)   your own athlete does it now (the server's word for it is a moment behind your press)
//   view.athleteAt(fieldId, i)   view.ballAt(fieldId) (as drawn)   view.you(fieldId, i, mate): the athlete that is you now, and the mate a pass goes to (markers.js)
import { SEE } from "../../vr/see.js";
import * as THREE from "three";
import { createAthletes } from "../athlete/draw.js";
import { createMotion, stepMotion } from "../athlete/motion.js";
import { KITS, kitOf } from "./kits.js";
import { RADIUS, ballMesh, createGlide, rollBall } from "./balls.js";
import { colorsOf } from "../sendlings/dress.js";
import { neon, toy, PAL } from "../mats.js";
import { fieldOf, fieldToWorld } from "./stadiums.js";
import { field as soccerField } from "./rules/soccer.js";
import { LANE, STANCE } from "./rules/bowling.js";
import { DECK_Y, ballTexture, pinGeometry } from "./alley.js";
import { createMarkers } from "./markers.js";
import { soccerCam, uprightCam } from "./soccer-cam.js";
import { diamondCam } from "./diamond-cam.js";
import { letGo } from "./let-go.js";
import { HOME, hillAt, upNow } from "./rules/diamond.js";
import { heightAt as greenAt, HOLES } from "./rules/putt.js";
import { delayFor } from "../../engine/broadcast.js";

const TEAM = [{ p: "#9ee81f", s: "#f6f2ff", a: "#141a12" }, { p: "#ffffff", s: "#9ee81f", a: "#141a12" }];
/** Each ball's radius (m). */
const BALL = Object.fromEntries(Object.entries(RADIUS).map(([k, r]) => [k, [r]]));
const GEAR = { tennis: "racket", slugger: "bat", hockey: "stick", putt: "putter" };
// (how far the drawing runs behind the newest snapshot follows how often they come: engine/broadcast.js delayFor)
// the numbers on the backs (keepers and goalies wear their own); the individual sports wear none
const NUMBERS = { football: [12, 88, 21, 80, 11, 85, 52, 66, 74, 71, 76], soccer: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11], hockey: [4, 8, 12, 17, 19, 22], hoops: [3, 7, 11, 23, 33], volley: [1, 4, 7, 9, 12, 15], slugger: [2, 5, 7, 9, 12, 14, 21, 24, 33] };
/** Sports whose players bunch up round the ball: an NPC's name would only be over somebody else's head. */
const CROWDED = new Set(["hoops", "hockey", "football", "volley", "slugger"]);
const KEEPER_NO = { soccer: 1, hockey: 30 };
const CUT = 110, SET = 30; // m/s: nothing is served, shot or hit that fast (the hardest serve goes about 60); and as play stops, the ball is set down for what comes next
const STOPS = new Set(["dead", "kick", "serve", "inbound", "pre"]);

/** The aim line's strip: 3 cm wide, 1 m long down its +z (scaled to the lane's length), flat on the lane. */
const aimGeo = () => new THREE.PlaneGeometry(0.03, 1).rotateX(-Math.PI / 2);
/** Its dashes, bright by the bowler and fading toward the pins (the canvas's top is the bowler's end). */
function aimTexture() {
  const c = document.createElement("canvas");
  (c.width = 4), (c.height = 256);
  const x = c.getContext("2d");
  for (let y = 0; y < 256; y += 16) {
    x.fillStyle = `rgba(255,255,255,${(0.95 * (1 - y / 300)).toFixed(3)})`;
    x.fillRect(0, y, 4, 10);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export function createSportsView(meta) {
  const scene = meta.scene, athletes = createAthletes(scene, { cap: 48 });
  const shown = new Map(); // fieldId → its drawing
  const hers = new Map(); // fieldId → who says where the ball is (mine())
  const sideTint = (side) => athletes.tint({ primary: TEAM[side].p, secondary: TEAM[side].s, accent: TEAM[side].a });
  const root = new THREE.Group();
  root.name = "sports-view";
  scene.add(root);
  const ringGeo = new THREE.RingGeometry(0.55, 0.72, 24).rotateX(-Math.PI / 2), shadowGeo = new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({ color: "#040604", transparent: true, opacity: 0.35, depthWrite: false });

  function show(id, info) {
    let D = shown.get(id);
    const f = fieldOf(id);
    if (!f) return;
    if (!D) {
      D = { id, f, sport: info?.sport ?? f.stadium.sport, snaps: [], g: new THREE.Group(), labels: [], motion: [], ballMesh: null, info: null, mine: hers.get(id) ?? null };
      root.add(D.g);
      D.ballMesh = ballMesh(D.sport, D.sport === "bowling" ? ballTexture() : null);
      D.ballShadow = new THREE.Mesh(shadowGeo, shadowMat);
      D.g.add(D.ballMesh, D.ballShadow);
      if (D.sport === "bowling") {
        D.pins = pinMesh(D.g);
        D.pinFx = Array.from({ length: 10 }, () => ({ fall: 0, hop: 0 }));
        // the pinsetter's sweep: drops in front of the deck after each ball and clears the fallen pins into the pit
        D.sweep = new THREE.Mesh(new THREE.BoxGeometry(LANE.half * 2 + 0.06, 0.2, 0.03), toy("#2b1f4d", { rough: 0.5 }));
        D.sweep.add(new THREE.Mesh(new THREE.BoxGeometry(LANE.half * 2 + 0.07, 0.035, 0.035), neon(PAL.lime, 1.6)));
        D.sweep.visible = false;
        D.g.add(D.sweep);
        // the aim line: from where the ball meets the lane to the pins, as Q and E turn it (while a person's ball waits)
        D.aimLine = new THREE.Mesh(aimGeo(), new THREE.MeshBasicMaterial({ map: aimTexture(), color: PAL.lime, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
        D.aimLine.visible = false;
        D.aimLine.renderOrder = 2;
        D.g.add(D.aimLine);
        // the hall's own rack on this lane steps aside: the match's pins are these
        D.alley = meta.scene.getObjectByName("alley")?.userData.alley ?? null;
        D.alley?.rack(f.n, false);
      }
      if (D.sport === "putt") D.balls = new THREE.InstancedMesh(new THREE.SphereGeometry(0.03, 10, 8), toy("#f6f2ff"), 8), D.g.add(D.balls);
      D.rings = new THREE.InstancedMesh(ringGeo, neon(PAL.acid, 2.4, { transparent: true, opacity: 0.9 }), 24);
      D.rings.count = 0;
      D.g.add(D.rings);
      // soccer: your ring and arrow, the glowing ball (markers.js); the other people's rings are white and thinner
      if (D.sport !== "putt") (D.marks = createMarkers(D.g, D.sport, { soft: Boolean(meta.full), r: BALL[D.sport]?.[0] })), D.rings.material.color.set("#f4f6f0"), (D.me = -1), (D.ballAt = new THREE.Vector3()); // (you, and the ball: every sport)
      shown.set(id, D);
    }
    setInfo(D, info);
    return D;
  }
  function setInfo(D, info) {
    if (!info) return;
    const fresh = D.info?.id !== info.id, recast = fresh || D.info?.rv !== info.rv;
    D.info = info;
    if (!recast) return;
    if (fresh) {
      D.snaps = [];
      D.replay = D.tap = D.drawn = D.force = D.cam = D.eye = D.pair = null;
      D.peak = 66;
      D.hz = 15;
      D.times = [];
      D.first = null;
      D.motion = info.roster.map((_, i) => createMotion(((i * 7919) % 97) / 9.7 + 0.13));
      D.look = info.roster.map(() => ({}));
      D.anims = info.roster.map(() => 0);
      D.since = info.roster.map(() => 9);
      D.roots = info.roster.map(() => new THREE.Object3D());
      const bySide = [0, 0];
      D.numbers = info.roster.map((r) => (r.gk ? KEEPER_NO[D.sport] ?? 1 : (NUMBERS[D.sport]?.[bySide[r.side]++ % NUMBERS[D.sport].length] ?? -1)));
    }
    // the Sendling under the kit: a person's own colours; an NPC is its side's, green or white, so the sides read at a glance
    const own = (D.tints = info.roster.map((r) => (r.human ? athletes.tint(r.colors ?? null) : sideTint(r.side))));
    // a human's place: the Sendling they chose to play as (sendlings/chosen.js), its tint pack under the kit
    info.roster.forEach((r, i) => r.sendling && colorsOf({ sendling: r.sendling }).then((c) => D.tints === own && (own[i] = athletes.tint(c))).catch(() => {}));
    // the names over them: the other people's, and an NPC's only where nobody crowds the play (tennis, bowling);
    // none in soccer. You are the ring and the arrow
    for (const L of D.labels) L?.remove();
    (D.named = null), (D.me = -1);
    D.labels = info.roster.map((r, i) => {
      if (!meta.labels || D.sport === "soccer" || (!r.human && (!r.npc || CROWDED.has(D.sport)))) return null;
      const el = document.createElement("div");
      el.className = `meta-plate sport-plate${r.human ? "" : " npc"}`;
      el.textContent = r.name;
      el.style.borderColor = TEAM[r.side].p;
      // (the broadcast camera stands well back; at the lanes the bowler's own name would sit on the pins and the aim
      // line from the camera behind them, so plates there are for the far views only: the card says who's up)
      return meta.labels.add({ anchor: D.roots[i], el, y: 2.3, near: D.sport === "bowling" ? 14 : 0, far: 160, priority: r.human ? 1 : 0.4 });
    });
    if (!fresh) return;
    // a small-sided soccer game plays on a smaller pitch with its own goals
    if (D.smallGoals) D.g.remove(D.smallGoals), (D.smallGoals = null);
    if (D.sport === "soccer" && info.size < 9 && !meta.full) { // (a sport's own page has real goals: venue.js)
      const F = soccerField(info.size), g = new THREE.Group(), white = toy("#f6f2ff", { rough: 0.3 });
      for (const s of [-1, 1]) {
        for (const x of [-F.goalW / 2, F.goalW / 2]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, F.goalH, 8), white);
          const w = fieldToWorld(D.f, x, s * F.goalZ);
          post.position.set(w.x, F.goalH / 2, w.z);
          g.add(post);
        }
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, F.goalW, 8), white), w = fieldToWorld(D.f, 0, s * F.goalZ);
        bar.position.set(w.x, F.goalH, w.z);
        bar.rotation.set(0, w.ry, Math.PI / 2);
        g.add(bar);
      }
      D.g.add((D.smallGoals = g));
    }
  }
  function hide(id) {
    const D = shown.get(id);
    if (!D) return;
    for (const L of D.labels) L?.remove();
    D.alley?.rack(D.f.n, true);
    root.remove(D.g);
    D.g.traverse((o) => o.geometry && o.geometry !== ringGeo && o.geometry !== shadowGeo && o.geometry.dispose());
    shown.delete(id);
  }
  function push(id, s, at = performance.now()) {
    const D = shown.get(id);
    if (!D) return;
    // the snapshots' own pace: the widest gap lately (it sets how far behind to draw, so there is always a next one to
    // draw toward) and how many came in the last second (a speed is a step between two of them times that)
    const last = D.snaps[D.snaps.length - 1];
    if (last) D.peak = Math.max(Math.min(at - last.at, 120), (D.peak ?? 66) - 0.25);
    (D.times ??= []).push(at);
    while (D.times.length > 1 && D.times[0] < at - 1000) D.times.shift();
    D.hz = at - (D.first ??= at) < 500 ? 15 : Math.max(8, Math.min(40, D.times.length));
    D.snaps.push({ s, at });
    if (D.snaps.length > 6) D.snaps.shift();
    nameThem(D);
  }
  /** A person's name goes with whoever they play now (`h`: person → athlete, after a switch); none over yourself: the arrow is there. */
  function nameThem(D) {
    const h = D.snaps[D.snaps.length - 1]?.s.h, key = `${D.me}|${h ? Object.values(h) : ""}`;
    if (!D.info || key === D.named) return;
    D.named = key;
    D.info.roster.forEach((r, i) => {
      const L = D.labels[i], at = r.human ? h?.[r.id] ?? i : i;
      if (!L) return;
      if (D.roots[at]) L.item.anchor = D.roots[at];
      L.el.classList.toggle("me", at === D.me);
    });
  }
  /**
   * A replay: the field draws `clip` (snapshots as createTape().clip gives them, engine/broadcast.js) at `speed`
   * instead of the live match, then goes back to it by itself; stopReplay ends it now. The match itself never stops.
   */
  function replay(id, clip, { speed = 0.75 } = {}) {
    const D = shown.get(id);
    if (!D || !clip || clip.length < 3) return false;
    D.replay = { clip, t0: performance.now(), speed };
    return true;
  }
  const stopReplay = (id) => shown.get(id) && (shown.get(id).replay = null);
  const replaying = (id) => Boolean(shown.get(id)?.replay);
  /** Your own press, seen at once: the ring under athlete `i` pulses (the athlete answers a moment later, from the server). */
  function tap(id, i) {
    const D = shown.get(id);
    if (D && i >= 0) D.tap = { i, at: performance.now() };
  }
  /** The snapshot pair to draw now and how far between them. */
  function frameOf(D, now) {
    if (D.replay) {
      const c = D.replay.clip, t = c[0].at + (now - D.replay.t0) * D.replay.speed;
      if (t < c[c.length - 1].at) {
        let i = 0;
        while (i < c.length - 2 && c[i + 1].at <= t) i++;
        return { a: c[i].s, b: c[i + 1].s, k: Math.max(0, Math.min(1, (t - c[i].at) / Math.max(1, c[i + 1].at - c[i].at))) };
      }
      D.replay = null; // (played out: back to the match)
    }
    const sn = D.snaps;
    if (!sn.length) return null;
    const t = now - delayFor(D.peak);
    let a = sn[0], b = sn[sn.length - 1];
    for (let i = sn.length - 1; i > 0; i--)
      if (sn[i - 1].at <= t) {
        a = sn[i - 1];
        b = sn[i];
        break;
      }
    const k = b.at > a.at ? Math.max(0, Math.min(1, (t - a.at) / (b.at - a.at))) : 1;
    // (what the newest snapshot already knows, and how soon it's drawn: a strike is wound up just before it lands)
    const last = sn[sn.length - 1];
    return { a: a.s, b: b.s, k, next: last !== b ? last.s : null, lead: Math.max(0, (b.at - t) / 1000) };
  }
  const P = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), ONE = new THREE.Vector3(1, 1, 1), SC = new THREE.Vector3(1, 1, 1), CARRY = new THREE.Vector3();
  const lerpA = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

  /** Somebody stood on your very spot (a dugout's bench is one spot): in VR you'd be looking out from inside them. */
  const inside = (me, root) => Boolean(me) && Math.hypot(me.position.x - root.position.x, me.position.z - root.position.z) < 0.6;
  function update(dt, t, camera) {
    const now = performance.now();
    athletes.begin();
    for (const D of shown.values()) {
      const fr = frameOf(D, now);
      if (!fr || !D.info) continue;
      const { a, b, k, next = null, lead = 0 } = fr, n = D.info.roster.length, hz = D.hz ?? 15;
      D.drawn = b;
      D.pair = fr;
      if (b.sc && a.sc && b.sc !== a.sc) for (const e of [0, 1]) if (b.sc[e] > a.sc[e]) D.scored = e; // (whose cheer it is)
      const tapK = D.tap ? Math.max(0, 1 - (now - D.tap.at) / 180) : 0;
      let rings = 0;
      // the rings: who the humans play, and who a pass (or a throw) of theirs would go to
      const ctl = b.h ? new Set([...Object.values(b.h), ...Object.values(b.tg ?? {})]) : null;
      // who is winding a shot up, and how far; who holds the ball for a throw-in
      const winds = new Map(Object.entries(b.gg ?? {}).map(([key, v]) => [b.h?.[key], Math.min(1, v)]));
      if (D.sport === "slugger" && b.w > 0) winds.set(b.pt, b.w);
      const overhead = D.sport === "soccer" && b.ph === "dead" && b.rs?.[1] && b.rs[3] === "throw" ? b.rs[0] : -1, inHands = D.sport === "hoops" && b.ph === "inbound" && b.ib?.[1] ? b.ib[0] : -1;
      for (let i = 0; i < n; i++) {
        const o = i * 5;
        if (b.a[o] === undefined) continue;
        const fx = a.a[o] + (b.a[o] - a.a[o]) * k, fz = a.a[o + 1] + (b.a[o + 1] - a.a[o + 1]) * k, ry = lerpA(a.a[o + 2], b.a[o + 2], k);
        // (your own press, seen at once: till the server's picture has it too)
        const own1 = D.force?.i === i && !D.replay ? D.force : null, y = a.a[o + 4] + (b.a[o + 4] - a.a[o + 4]) * k;
        if (own1 && (b.a[o + 3] === own1.anim || now > own1.till)) D.force = null;
        const anim = D.force && own1 ? own1.anim : b.a[o + 3];
        const w = fieldToWorld(D.f, fx, fz), root = D.roots[i];
        const gy = D.sport === "putt" ? greenAt(fx, fz) + 0.05 : D.sport === "bowling" && fz > LANE.foul - 4.6 ? DECK_Y : D.sport === "slugger" ? 0.04 + hillAt(fx, fz) : 0.04; // (the bowler on the approach, a step up from the settees; a pitcher on the mound)
        root.position.set(w.x, gy + (anim === 4 ? 0 : Math.max(0, y)), w.z);
        root.rotation.y = ry + D.f.stadium.ry + (D.f.frame[2] ?? 0);
        // how they move (athlete/motion.js), from what the rules say they're doing
        if (anim !== D.anims[i]) {
          // (baseball: whoever hit it lets go of the bat as they run: back and off to the side, out of everyone's way)
          const g = D.motion[i].gear;
          if (D.sport === "slugger" && b.ph === "play" && (D.anims[i] === 7 || D.anims[i] === 9) && g.on) {
            const to = fieldToWorld(D.f, fx + (fx > 0 ? 0.6 : -0.1), fz - 0.7);
            D.bat = { t: 0, B: letGo(g, [to.x - w.x, to.z - w.z], gy) };
          }
          (D.anims[i] = anim), (D.since[i] = 0);
        }
        // (a swing the server only heard of as the ball left the bat: it's at the plate already)
        if (anim === 7 && !D.since[i] && D.sport === "slugger" && b.ph === "play") D.since[i] = 0.085;
        D.since[i] += dt;
        const r = D.info.roster[i], how = D.motion[i], dive = b.a[o + 4] || 1;
        const gy1 = root.position.y - (anim === 4 ? 0 : Math.max(0, y)), nextAnim = next?.a[o + 3];
        const own = b.o === i || i === inHands || (D.sport === "football" && b.held === i);
        // (baseball: who has a bat, at the plate or on deck, and through their swing; who's behind the plate)
        const batter = D.sport === "slugger" && (b.bat === i || b.dk === i || anim === 7 || anim === 9), catcher = D.sport === "slugger" && !batter && r.side !== upNow(b) && fz < HOME[1] - 0.7 && Math.abs(fx) < 1.2;
        stepMotion(how, {
          x: w.x, y: gy1, z: w.z, ry: root.rotation.y, air: anim === 4 ? 0 : Math.max(0, y), sport: D.sport, anim, act: D.since[i],
          pre: nextAnim !== undefined && nextAnim !== anim && !D.force ? [nextAnim, lead] : null, wind: winds.get(i) ?? 0, power: Math.min(1, D.ballSpeed / 24),
          ball: D.ballMesh.visible ? D.ballMesh.position : null, bv: D.bv, own, over: overhead === i, held: i === inHands || (D.sport === "soccer" && own && r.gk),
          guard: b.o >= 0 && b.o < n && D.info.roster[b.o].side !== r.side && Math.hypot(b.a[b.o * 5] - fx, b.a[b.o * 5 + 1] - fz) < 3.2,
          gear: D.sport === "slugger" ? batter : D.sport === "putt" ? (b.cur ?? 0) === i : Boolean(GEAR[D.sport]), gk: Boolean(r.gk),
          joy: b.ph === "goal" && D.scored === r.side && !r.gk, dive, plate: batter ? (b.bat === i || anim === 7 || anim === 9 ? Math.sign(fx) || 1 : 0) : D.sport === "putt" ? 1 : 0,
          crouch: catcher, mound: D.sport === "slugger" && b.pt === i && b.ph === "pitch", pocket: D.sport === "football" && b.ph === "play" && b.held === i && b.qb !== false && Math.hypot(b.a[o] - a.a[o], b.a[o + 1] - a.a[o + 1]) * hz < 3,
        }, dt);
        if (!SEE.eyes ? !(catcher && D.eye === "bat") : i !== SEE.who && !inside(D.roots[SEE.who], root)) athletes.put(how, lookFor(D, i, r, b, batter, catcher)); // (in VR you look from its eyes; at bat, from where the catcher is)
        if (D.marks && i === D.mate) (D.mateFeet ??= new THREE.Vector3()).set(w.x, gy, w.z);
        if (D.marks && i === D.me) (D.feet ??= new THREE.Vector3()).set(w.x, gy, w.z);
        else if ((ctl ? ctl.has(i) : r.human) && rings < 24) {
          // (your own press pulses your ring at once: tap())
          M.compose(P.set(w.x, gy + 0.03, w.z), Q.identity(), tapK > 0 && D.tap.i === i ? SC.setScalar(1 + 0.45 * tapK) : ONE);
          D.rings.setMatrixAt(rings++, M);
        }
      }
      D.rings.count = rings;
      D.rings.instanceMatrix.needsUpdate = true;
      if (D.bat && b.ph !== "play" && b.ph !== "dead") D.bat = null; // (the next pitch: it's been picked up)
      if (D.bat) {
        const at = D.bat.B.at((D.bat.t += dt));
        athletes.lay("bat", at.pos, at.dir);
      }
      // the ball (and its shadow on the ground under it)
      // (faster than any ball goes, it has been put somewhere: for a serve, a face-off, a kick. It's there, not a streak across the field)
      const cut = Math.hypot(b.b[0] - a.b[0], b.b[2] - a.b[2]) * hz > (a.ph !== b.ph && STOPS.has(b.ph) && D.sport !== "slugger" ? SET : CUT), kb = cut ? 1 : k;
      let bx = a.b[0] + (b.b[0] - a.b[0]) * kb, bz = a.b[2] + (b.b[2] - a.b[2]) * kb;
      let by = a.b[1] + (b.b[1] - a.b[1]) * kb, way = -1; // (way: who says where it is, for createGlide)
      // a dribble: the bounce drawn from the server's phase (hand to floor, smooth between snapshots, the same for all)
      if (D.sport === "hoops" && b.o >= 0 && a.o === b.o && a.dp != null && b.dp != null) {
        const o = b.o * 5;
        const w = winds.get(b.o), floor = Math.max(0, a.a[o + 4] + (b.a[o + 4] - a.a[o + 4]) * k);
        // (wound up for a shot it's in both hands, rising over the head; else it's bouncing)
        (by = floor + (w ? 1.15 + 0.5 * w : 0.12 + 0.85 * Math.abs(Math.sin(a.dp + (b.dp - a.dp) * k)))), (way = (w ? 200 : 100) + b.o);
      }
      // (played by hand, in VR: where your own hand has it, or sent it, till the server's picture has that too)
      const hand = D.mine && !D.replay ? D.mine(fr, dt, [bx, by, bz]) : null;
      D.at = [bx, by, bz];
      if (hand) [bx, by, bz] = hand;
      (D.spot ??= [0, 0, 0]).splice(0, 3, bx, by, bz);
      const wb = fieldToWorld(D.f, bx, bz);
      // (a bowling ball rolls on the lane's bed, down in the gutter's pipe once it's in it)
      const base = D.sport === "bowling" ? DECK_Y - (Math.abs(bx) > LANE.half + 0.05 && bz > LANE.foul ? 0.118 : 0) : 0.04;
      D.ballMesh.position.set(wb.x, by + base, wb.z);
      // (in somebody's hands: where the hands are)
      const carried = hand ? null : carrier(D, b, winds, overhead, inHands);
      if (carried) D.ballMesh.position.copy(carried);
      (D.glide ??= createGlide())(D.ballMesh.position, hand ? -2 : carried ? 300 + D.by : way, dt);
      const now3 = D.ballMesh.position, dtb = Math.max(dt, 1e-3);
      P.copy(now3).sub(D.last3 ?? now3).divideScalar(dtb);
      if (P.lengthSq() > CUT * CUT) P.set(0, 0, 0); // (put there, not flown)
      (D.bv ??= new THREE.Vector3()).lerp(P, 1 - Math.exp(-dt * 22));
      (D.last3 ??= new THREE.Vector3()).copy(now3);
      D.ballSpeed = Math.max(D.bv.length(), (D.ballSpeed ?? 0) * Math.exp(-dt * 2));
      if (carried) D.ballMesh.quaternion.slerp(Q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, D.motion[b.o]?.t ?? 0), 0.1);
      else if (D.sport === "football") D.ballMesh.rotation.set(0, Math.atan2(b.b[0] - a.b[0], b.b[2] - a.b[2]) + D.f.stadium.ry, D.ballMesh.rotation.z + dt * 14, "YXZ"); // the spiral, nose first
      else if (D.sport === "bowling") D.ballMesh.rotation.set(D.ballMesh.rotation.x + dt * Math.hypot(b.b[0] - a.b[0], b.b[2] - a.b[2]) * hz / BALL.bowling[0] * (b.ph === "roll" ? 1 : 0), wb.ry ?? 0, 0, "YXZ");
      else rollBall(D.ballMesh, D.bv, BALL[D.sport][0], dt, now3.y - base < BALL[D.sport][0] * 2.2);
      const floor = D.sport === "putt" ? greenAt(bx, bz) + 0.06 : D.sport === "bowling" ? base + 0.006 : 0.06, R = BALL[D.sport][0];
      D.ballShadow.position.set(now3.x, floor, now3.z);
      D.ballShadow.scale.setScalar(Math.max(R, 0.05) * (1.3 + Math.max(0, by) * 0.12));
      D.ballShadow.visible = D.ballMesh.visible = !(D.sport === "putt" && b.balls);
      if (D.marks) D.marks.update(SEE.eyes && SEE.cam ? SEE.cam : camera, t, D.me >= 0 && D.me < n && !SEE.eyes && !(D.eye && D.eye !== "play") ? D.feet ?? null : null, D.tap?.i === D.me ? tapK : 0, D.ballAt.copy(D.ballMesh.position), floor, D.mate >= 0 && D.mate < n && D.mate !== D.me ? D.mateFeet ?? null : null, Boolean(b.pf), meta.full && behind(D, camera), D.sport === "slugger" && !SEE.eyes && (D.eye === "bat" || D.eye === "mound") ? (b.ph === "flight" ? Math.tan((camera.fov * Math.PI) / 360) : 0) : null);
      if (D.pins && b.pins) setPins(D, a, b, k, dt);
      if (D.aimLine) aimAt(D, b);
      if (D.balls && b.balls) setBalls(D, b.balls);
    }
    athletes.end();
  }
  const HEAD_OF = { hockey: "helmet", football: "helmet", hoops: "headband", tennis: "visor", putt: "cap" };
  const FEET_OF = { soccer: "studs", football: "studs", slugger: "studs", hockey: "skates" }, STYLE_OF = { hockey: "bands", slugger: "pinstripe", football: "yoke" };
  /** What athlete i has on (one object each, filled in again every frame). */
  function lookFor(D, i, r, s, bat = false, catcher = false) {
    const L = D.look[i], sp = D.sport;
    L.tint = D.tints[i];
    L.kit = kitOf(sp, r.side, Boolean(r.gk));
    L.style = STYLE_OF[sp] ?? "plain";
    L.number = D.numbers[i] ?? -1;
    L.head = sp === "slugger" ? (upNow(s) === r.side || catcher ? "helmet" : "cap") : sp === "hockey" && r.gk ? "helmet" : HEAD_OF[sp] ?? null;
    L.cage = sp === "hockey" || sp === "football" || catcher;
    L.gear = sp === "slugger" ? (bat ? "bat" : null) : GEAR[sp] ?? null;
    L.mitt = sp === "slugger" && upNow(s) !== r.side; // (a fielder's glove)
    L.feet = FEET_OF[sp] ?? null;
    L.sleeves = sp === "hockey" || r.gk ? "long" : "short";
    L.gloves = sp === "hockey" ? (r.side ? KITS.hockey.away.trim : "#141a12") : sp === "soccer" && r.gk ? "#c6f000" : sp === "football" ? (r.side ? "#f7faf4" : "#141a12") : null;
    return L;
  }
  /** Where the ball is when somebody has it in their hands (world), or null: a shot being wound up, a throw-in, a keeper's catch, a runner's tuck. */
  function carrier(D, s, winds, overhead, inHands) {
    const i = overhead >= 0 && s.rs?.[1] ? overhead : inHands >= 0 ? inHands : D.sport === "hoops" && s.o >= 0 && winds.get(s.o) ? s.o : D.sport === "soccer" && s.o >= 0 && D.info.roster[s.o]?.gk ? s.o : D.sport === "football" && s.held >= 0 ? s.held : D.sport === "slugger" && s.ph === "pitch" ? s.pt : -1;
    const M = D.motion[i];
    if (i < 0 || !M?.live) return null;
    D.by = i;
    const [p, q] = [M.mitt[0].pos, M.mitt[1].pos];
    // (tucked under one arm on the run: football's; else between both hands)
    if (D.sport === "football" && M.hand[0].w < 0.4) return CARRY.copy(q).add(P.set(0, 0.05, 0));
    // (a pitcher's: in the glove with the throwing hand on it, then in that hand as the arm comes round)
    if (D.sport === "slugger") return p.distanceToSquared(q) < 0.14 ? CARRY.copy(p).add(q).multiplyScalar(0.5) : CARRY.copy(q).add(P.set(0, 0.07, 0));
    return M.hand[0].w > 0.3 && M.hand[1].w > 0.3 ? CARRY.copy(p).add(q).multiplyScalar(0.5) : null;
  }
  /** Is somebody standing between the camera and the ball? (their middle within half a body of the line of sight) */
  function behind(D, camera) {
    const c = camera.position, b = D.ballMesh.position, dx = b.x - c.x, dy = b.y - c.y, dz = b.z - c.z, L2 = dx * dx + dz * dz;
    if (!(L2 > 1)) return false;
    return D.motion.some((M) => {
      if (!M?.live) return false;
      const k = ((M.x - c.x) * dx + (M.z - c.z) * dz) / L2;
      return k > 0.05 && k < 0.995 && Math.hypot(c.x + dx * k - M.x, c.z + dz * k - M.z) < 0.42 && c.y + dy * k > M.y + 0.4 && c.y + dy * k < M.y + 1.6;
    });
  }
  /** The aim line down the lane from the foul line at the aim's x along its angle (field +z with +ang to +x), to the pins. */
  function aimAt(D, s) {
    const on = s.ph === "aim" && s.clk != null && Array.isArray(s.aim);
    D.aimLine.visible = on;
    if (!on) return;
    const [x0, ang] = s.aim, z0 = LANE.foul + 0.15, z1 = LANE.head - 0.25, L = (z1 - z0) / Math.cos(ang);
    const mx = x0 + Math.tan(ang) * (z1 - z0) * 0.5, w = fieldToWorld(D.f, mx, (z0 + z1) / 2);
    D.aimLine.position.set(w.x, DECK_Y + 0.004, w.z);
    D.aimLine.rotation.set(0, (w.ry ?? 0) + ang, 0);
    D.aimLine.scale.set(1, 1, L);
  }
  /**
   * The pins: each eased between its snapshots, a knocked one falling over its foot in the way it was hit (and hopping
   * when it's hit hard), the sweep's run after each ball pushing the fallen ones into the pit, a new rack let down.
   */
  function setPins(D, a, b, k, dt) {
    const pa = a.pins ?? b.pins, pins = b.pins;
    if (b.ph !== D.lastPh) {
      if (b.ph === "count") D.sweepT = 0;
      if (b.ph === "aim" && D.lastPh === "count" && pins.every((_, i) => i % 4 !== 2 || pins[i] === 0)) D.rackT = 0;
      D.lastPh = b.ph;
    }
    // the sweep: down in front of the deck, back through it into the pit, up out of sight behind the masking
    let sz = null;
    if (D.sweepT != null) {
      const t = (D.sweepT += dt), front = LANE.head - 0.6, back = LANE.pit + 0.4, ease = (u) => u * u * (3 - 2 * u);
      const y = t < 0.3 ? 1.1 - (1.1 - 0.12) * ease(t / 0.3) : t < 1.05 ? 0.12 : 0.12 + 0.98 * ease(Math.min(1, (t - 1.05) / 0.25));
      sz = t < 0.45 ? front : t < 1.05 ? front + (back - front) * ease((t - 0.45) / 0.6) : back;
      const w = fieldToWorld(D.f, 0, sz);
      D.sweep.position.set(w.x, DECK_Y + y, w.z);
      D.sweep.rotation.y = w.ry;
      D.sweep.visible = t < 1.3;
      if (t >= 1.3) D.sweepT = null;
    }
    const drop = D.rackT != null ? 0.5 * (1 - Math.min(1, (D.rackT += dt) / 0.45) ** 2) : 0;
    if (D.rackT >= 0.45) D.rackT = null;
    for (let i = 0; i < 10; i++) {
      const st = pins[i * 4 + 2], fx = D.pinFx[i];
      let x = pins[i * 4], z = pins[i * 4 + 1];
      if (pa[i * 4 + 2] === st) (x = pa[i * 4] + (x - pa[i * 4]) * k), (z = pa[i * 4 + 1] + (z - pa[i * 4 + 1]) * k);
      if (st === 3) {
        D.pins.setMatrixAt(i, M.makeScale(0, 0, 0));
        continue;
      }
      if (st === 0) (fx.fall = 0), (fx.hop = 0);
      else {
        fx.fall = Math.min(1, fx.fall + dt / 0.3);
        const sp = Math.hypot(pins[i * 4] - pa[i * 4], pins[i * 4 + 1] - pa[i * 4 + 1]) * (D.hz ?? 15);
        fx.hop = Math.max(fx.hop * (1 - dt * 3), st === 1 ? Math.min(0.22, sp * 0.03) : 0);
      }
      if (sz != null && st !== 0 && z < sz + 0.06) z = sz + 0.06; // pushed along by the sweep
      const w = fieldToWorld(D.f, x, z), tilt = pins[i * 4 + 3];
      Q.setFromEuler(E.set(fx.fall * Math.PI * 0.5, w.ry + tilt, 0, "YXZ"));
      M.compose(P.set(w.x, DECK_Y + 0.06 * Math.sin(fx.fall * Math.PI * 0.5) + fx.hop * Math.sin(fx.fall * Math.PI) + drop, w.z), Q, ONE);
      D.pins.setMatrixAt(i, M);
    }
    D.pins.instanceMatrix.needsUpdate = true;
  }
  function setBalls(D, balls) {
    const n = Math.min(8, balls.length / 3);
    for (let k = 0; k < n; k++) {
      const x = balls[k * 3], z = balls[k * 3 + 1], holed = balls[k * 3 + 2];
      const w = fieldToWorld(D.f, x, z);
      M.compose(P.set(w.x, greenAt(x, z) + (holed ? -0.05 : 0.075), w.z), Q.identity(), ONE);
      D.balls.setMatrixAt(k, M);
    }
    D.balls.count = n;
    D.balls.instanceMatrix.needsUpdate = true;
  }

  // --- the cameras --------------------------------------------------------------------------------------------------
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
  /** The match's own time in the picture between two snapshots that tell it (baseball's do), or null. */
  const clockAt = ({ a, b, k }) => (b.t == null ? null : (a.t ?? b.t) + (b.t - (a.t ?? b.t)) * k);
  /** Where the camera goes for a field now: `me` your athlete's index (or -1, watching on the screen). */
  function camFor(id, me = -1, want = null) {
    const D = shown.get(id);
    // (a replay: the camera follows what is drawn, from nearer and lower: the slow-motion angle)
    const s = D?.replay && D.drawn ? D.drawn : D?.snaps[D.snaps.length - 1]?.s;
    if (!s) return null;
    const ball = s.b, mine = me >= 0 ? [s.a[me * 5], s.a[me * 5 + 1]] : null, side = me >= 0 ? D.info.roster[me]?.side ?? 0 : 0;
    let p, l, h, key = D.sport, fov = null, ease = null;
    switch (D.sport) {
      case "soccer": {
        // the angle and the zoom the player picked (soccer-cam.js); a replay is always the broadcast's
        const c = soccerCam({ ...(D.replay ? {} : want), size: D.info.size, ball, mine, dir: (s.d ?? 1) * (side ? -1 : 1), bowl: D.f.stadium.bowl });
        ({ p, h, l, key } = c);
        break;
      }
      case "hockey":
      case "hoops": {
        // broadcast: along the near side, following the ball (or you), high enough to read the play
        // (and near enough that the players are the picture: it comes in over the line as the play goes to the far side)
        if (want?.upright && !D.replay) {
          ({ p, h, l, key } = uprightCam({ sport: D.sport, ball, mine, dir: (s.d ?? 1) * (side ? -1 : 1), bowl: D.f.stadium.bowl }));
          break;
        }
        const S = { hockey: [20, 11, 26, 0.3], hoops: [12.6, 6.4, 12, 0.42] }[D.sport];
        const fz = Math.max(-S[2], Math.min(S[2], (ball[2] * 2 + (mine ? mine[1] : ball[2])) / 3));
        p = [-S[0] + ball[0] * S[3], fz * 0.9];
        h = S[1];
        l = [ball[0] * 0.6, fz, D.sport === "hoops" ? 1 : 0];
        break;
      }
      case "tennis":
      case "volley": {
        // (over the end line, high enough that you are in the picture at the back of the court)
        const f = me >= 0 ? (side === 0 ? -1 : 1) : -1, base = D.sport === "tennis" ? Math.max(18.3, Math.abs(mine?.[1] ?? 0) + 7) : 13;
        p = me >= 0 ? [(mine?.[0] ?? 0) * 0.5, f * base] : [-14, 0];
        h = me >= 0 ? (D.sport === "tennis" ? 7.4 : 7.2) : 10;
        l = me >= 0 ? [(mine?.[0] ?? 0) * 0.25, f * (D.sport === "tennis" ? 4 : 1), 0.5] : [0, 0, 0];
        break;
      }
      case "bowling": {
        // behind and above the bowler on the approach, down the lane to the pins; easing after the ball as it rolls, then
        // the pins' own view as it gets there (and while the deck is counted and swept)
        const ax = s.aim?.[0] ?? 0, run = s.ph === "roll" ? Math.max(0, ball[2] - LANE.foul) * 0.35 : 0;
        // (high enough that the line to the pins clears the bowler's head: they stand in the frame's foot)
        p = [ax * 0.6, STANCE - 3.2 + run];
        h = DECK_Y + 3.0;
        l = [ax * 0.25 + (s.ph === "roll" ? ball[0] * 0.3 : 0), LANE.foul + 7 + run, DECK_Y];
        if ((s.ph === "roll" && ball[2] > LANE.head - 7) || s.ph === "count") (p = [ball[0] * 0.2, LANE.head - 6.2]), (h = DECK_Y + 1.85), (l = [0, LANE.head + 0.5, DECK_Y + 0.2]);
        break;
      }
      case "putt": {
        const bi = s.cur ?? 0, bx = s.balls?.[bi * 3] ?? ball[0], bz = s.balls?.[bi * 3 + 1] ?? ball[2], cup = HOLES[s.hole ?? 0]?.[1] ?? [0, 0];
        const ux = cup[0] - bx, uz = cup[1] - bz, d = Math.hypot(ux, uz) || 1;
        p = [bx - (ux / d) * 5.2 + (uz / d) * 1.2, bz - (uz / d) * 5.2 - (ux / d) * 1.2];
        h = 3.1 + greenAt(bx, bz);
        l = [bx + (ux / d) * Math.min(d, 6), bz + (uz / d) * Math.min(d, 6), greenAt(cup[0], cup[1])];
        break;
      }
      case "football": {
        // behind the offense, Madden-style: over the ball's shoulder before the snap and through the play, up the field
        const d = s.dir ?? 1, fwd = s.ph === "play" ? ball[2] : s.los ?? ball[2];
        const at = fwd;
        p = [ball[0] * 0.55, at - d * 15];
        h = 8.5;
        l = [ball[0] * 0.75, at + d * 14, 0];
        break;
      }
      case "slugger": {
        // behind the plate, from center field, after the ball (diamond-cam.js): by the picture that's drawn, not the newest one
        const fr = D.pair ?? { a: s, b: s, k: 0 }, now = fr.a, C = D.replay ? (D.replay.cam ??= {}) : (D.cam ??= {});
        const role = now.bat === me ? "bat" : now.pt === me ? "mound" : me >= 0 && side === upNow(now) ? "bat" : "mound";
        ({ p, h, l, fov, key, ease } = diamondCam(C, { s: now, t: clockAt(fr), ball: D.spot ?? ball, role, aspect: want?.aspect, hit: D.replay ? null : want?.hit ?? null }));
        (D.eye = C.view), (key = D.replay ? `again:${key}` : key);
        break;
      }
    }
    const wp = fieldToWorld(D.f, p[0], p[1]), wl = fieldToWorld(D.f, l[0], l[1]);
    camPos.set(wp.x, h, wp.z);
    camLook.set(wl.x, l[2] ?? 0, wl.z);
    if (D.replay && !fov) camPos.lerp(camLook, 0.36), (camPos.y = Math.max(2.4, h * 0.6));
    return { pos: camPos, look: camLook, key, fov, ease };
  }
  /** The ball as it is drawn now (world), or null. */
  const ballAt = (id) => shown.get(id)?.ballAt ?? null;
  /** Which athlete is you (their ring and arrow), and the mate your pass goes to now (a white ring), -1 for none. */
  function you(id, i, mate = -1) {
    const D = shown.get(id);
    if (!D) return;
    (D.me = i), (D.mate = mate);
    nameThem(D);
  }
  /** Your own athlete i does `anim` from now on, for `secs` at most: the server's word for it comes a moment later, and doesn't start it again. */
  function act(id, i, anim, secs = 0.6) {
    const D = shown.get(id);
    if (!D?.motion[i]) return;
    D.force = { i, anim, till: performance.now() + secs * 1000 };
    if (D.anims[i] === anim) D.since[i] = 0;
  }
  /** An athlete as drawn now: an Object3D (its place and its turn), or null. */
  const drawnAt = (id, i) => (shown.get(id)?.drawn ? shown.get(id).roots?.[i] ?? null : null);
  /** Where athlete i of a field stands now (world { x, z }) or null. */
  function athleteAt(id, i) {
    const D = shown.get(id), s = D?.snaps[D.snaps.length - 1]?.s;
    if (!s || s.a[i * 5] === undefined) return null;
    return fieldToWorld(D.f, s.a[i * 5], s.a[i * 5 + 1]);
  }
  /** The ball is yours to say (sports/hands.js): fn(the two snapshots drawn, dt, where they have it) → [x, y, z] in the field, or null. */
  const mine = (id, fn) => void (hers.set(id, fn), shown.get(id) && (shown.get(id).mine = fn));
  /** The match as it's drawn: { s (the snapshot), ph, at, p (the phase the picture is in, the match's time there and the pitch on its way, where a sport tells them), t (the server's time, once it tells it), b (its ball), v (how that goes, m/s), seen (the ball in the world, in whoever's hands), go(i) (how fast athlete i goes: { vx, vz }) }, or null. */
  function drawn(id) {
    const D = shown.get(id), f = D?.pair;
    if (!f || !D.at || D.replay) return null;
    const { a, b, k } = f, T = a.vr && b.vr ? b.vr.t - a.vr.t : 0, h = T > 0.001 ? T : 1 / 30;
    return { s: b, ph: a.ph, at: clockAt(f), p: b.p ?? a.p ?? null, t: b.vr ? (a.vr ? a.vr.t + T * k : b.vr.t) : null, b: D.at, seen: D.ballAt ?? null, v: b.b.map((c, i) => (c - a.b[i]) / h), go: (i) => ({ vx: (b.a[i * 5] - a.a[i * 5]) / h, vz: (b.a[i * 5 + 1] - a.a[i * 5 + 1]) / h }) };
  }
  return { show, hide, push, mine, act, clockAt, drawn, update, camFor, athleteAt, drawnAt, ballAt, you, replay, stopReplay, replaying, tap, shown, athletes, dispose: () => (scene.remove(root), athletes.dispose()) };
}
function pinMesh(g) {
  // a pin: its real turned profile, white with its two red neck stripes (alley.js pinGeometry)
  const m = new THREE.InstancedMesh(pinGeometry(16), toy("#ffffff", { vertexColors: true, rough: 0.22, rimStrength: 0.15 }), 10);
  m.frustumCulled = false;
  g.add(m);
  return m;
}
