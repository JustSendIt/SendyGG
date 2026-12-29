// AirDrop Party drops in the 3D world (UNIVERSE.md §4 "AirDrop Parties"): Sendy-style toys that float down
// from the sky on striped parachutes and rest on the ground until someone reaches them. The server decides
// everything (game/meta/party.mjs: where each lands, when it appears, who caught it); this draws them where
// the server says they are (the same fall: SKY_UP over the spot, FALL m/s, resting HOVER m over the ground),
// with a little sway of its own, a glow ring and a short beam on the ground so they are easy to find, an arrow
// at the screen's edge to the nearest one, and the catch: sparks, a chime, the amount floating up.
//
// A drop is a gold SEND coin with big glossy eyes and a smile (the toy line's rules: flat PBR colours, ink-dark
// rims, glossy eyes with a shine) under a lime, magenta and cyan parachute. Everything is instanced: four draw
// calls for every drop in the world. It runs a frame loop of its own that rests whenever the world does.
//
//   const drops = createDrops(meta, { onCatch });  drops.onMsg(m);  drops.count;  drops.nearest()
import { seeing } from "../../vr/see.js";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { reducedMotion } from "../../engine/loop.js";
import { flag, put } from "../../onpage.js";

const MAX = 160; // party.mjs MAX_LIVE
const BODY = 0.9;
const INK = "#141a12", GOLD = "#ffb340", GOLD_DEEP = "#e08a1a", LIME = "#c6f000", MAGENTA = "#ff2bd6", CYAN = "#00e5ff", WHITE = "#fff8ee";

/** Paints a geometry one colour (as vertex colours), so parts merge into one mesh. */
function paint(geo, color) {
  const c = new THREE.Color(color), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return geo.index ? geo.toNonIndexed() : geo;
}

/** The coin toy, about 0.9 m across, facing +Z, its centre at the origin. */
function coinGeometry() {
  const R = 0.42, T = 0.09;
  // a fat coin with a rounded rim (lathe about Y, then stood up to face +Z)
  const prof = [];
  for (let i = 0; i <= 10; i++) {
    const a = -Math.PI / 2 + (Math.PI * i) / 10;
    prof.push(new THREE.Vector2(R - T + Math.cos(a) * T, Math.sin(a) * T));
  }
  prof.unshift(new THREE.Vector2(0, -T));
  prof.push(new THREE.Vector2(0, T));
  const coin = paint(new THREE.LatheGeometry(prof, 40).rotateX(Math.PI / 2), GOLD);
  const rim = paint(new THREE.TorusGeometry(R - 0.02, 0.025, 8, 40), INK);
  // a lime face plate each side, a hair proud of the gold
  const plate = (z) => paint(new THREE.CylinderGeometry(R - 0.1, R - 0.1, 0.01, 36).rotateX(Math.PI / 2).translate(0, 0, z), LIME);
  const ring = (z) => paint(new THREE.TorusGeometry(R - 0.1, 0.012, 6, 36).translate(0, 0, z), GOLD_DEEP);
  // the eyes: big glossy whites, ink pupils, a shine (front only), set high like Sendy's
  const parts = [coin, rim, plate(T + 0.002), plate(-T - 0.002), ring(T + 0.008), ring(-T - 0.008)];
  for (const sx of [-1, 1]) {
    parts.push(paint(new THREE.SphereGeometry(0.1, 16, 12).scale(0.9, 1.1, 0.55).translate(sx * 0.12, 0.06, T + 0.03), WHITE));
    parts.push(paint(new THREE.SphereGeometry(0.052, 12, 10).scale(1, 1.1, 0.5).translate(sx * 0.11, 0.045, T + 0.075), INK));
    parts.push(paint(new THREE.SphereGeometry(0.018, 8, 6).translate(sx * 0.095 + 0.01, 0.08, T + 0.1), WHITE));
    // brows that carry the joy
    parts.push(paint(new THREE.CapsuleGeometry(0.014, 0.07, 3, 6).rotateZ(Math.PI / 2 + sx * 0.35).translate(sx * 0.12, 0.2, T + 0.03), INK));
  }
  // the smile
  parts.push(paint(new THREE.TorusGeometry(0.075, 0.016, 6, 16, Math.PI).rotateZ(Math.PI).translate(0, -0.1, T + 0.02), INK));
  return mergeGeometries(parts);
}

/** The parachute: eight gores in lime, magenta and cyan, and four lines down to the coin. Origin at the coin. */
function chuteGeometry() {
  const R = 0.95, H = 1.55;
  const canopy = new THREE.SphereGeometry(R, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2.3).scale(1, 0.62, 1).translate(0, H, 0);
  const pos = canopy.attributes.position, col = new Float32Array(pos.count * 3), cs = [LIME, WHITE, CYAN, WHITE].map((c) => new THREE.Color(c));
  for (let i = 0; i < pos.count; i++) {
    const a = Math.atan2(pos.getZ(i), pos.getX(i)) + Math.PI;
    const c = cs[Math.floor((a / (Math.PI * 2)) * 8 + 0.0001) % 4];
    col.set([c.r, c.g, c.b], i * 3);
  }
  canopy.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const rimY = H + Math.cos(Math.PI / 2.3) * R * 0.62, rimR = Math.sin(Math.PI / 2.3) * R;
  const lines = [];
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const top = new THREE.Vector3(Math.cos(a) * rimR * 0.96, rimY, Math.sin(a) * rimR * 0.96), bot = new THREE.Vector3(Math.cos(a) * 0.18, 0.4, Math.sin(a) * 0.06);
    const dir = top.clone().sub(bot);
    const len = dir.length();
    const g = new THREE.CylinderGeometry(0.008, 0.008, len, 4).translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    g.translate(bot.x, bot.y, bot.z);
    lines.push(paint(g, INK));
  }
  return mergeGeometries([canopy.toNonIndexed(), ...lines]);
}

/** How a caught drop goes: yours zips up and away like a shard you touch, anyone else's just shrinks. */
const ZIP_MS = 420, POP_MS = 260;
/** A drop this close (across; and from the feet to just over the head) is one you're walking over, as a shard is. */
const TOUCH = 1.6;

/**
 * @param o.onCatch   ({ m, at: { x, y } | null }) once one of yours is caught (the server's word), with where it was on screen
 * @param o.canCatch  (partyId) => null when you may catch its drops, else why not ("guest", "host", "cap")
 * @param o.onBlocked (why, partyId) when you walk over a drop you can't catch
 */
export function createDrops(meta, { onCatch = () => {}, canCatch = () => null, onBlocked = () => {} } = {}) {
  const { scene, camera, player, fx, engine: eng } = meta;
  const layer = meta.host.querySelector(".meta-layer");
  // a faint warm glow of its own, so a gold drop still reads as gold in the night (Sendy's "Send energy")
  const toy = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.1, emissive: new THREE.Color(GOLD), emissiveIntensity: 0.22 });
  toy.name = "PartyDrop";
  const silk = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0, side: THREE.DoubleSide });
  silk.name = "PartyChute";
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(LIME).multiplyScalar(2.4), transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  glow.name = "Neon_partyRing";
  // a faint thread of light over each landed drop: many of them together must stay threads, not a wall
  const beamMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(GOLD).multiplyScalar(0.8), transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  beamMat.name = "Neon_partyBeam";
  const mk = (geo, mat) => {
    const m = new THREE.InstancedMesh(geo, mat, MAX);
    m.count = 0;
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(m);
    return m;
  };
  const coins = mk(coinGeometry(), toy);
  coins.castShadow = true;
  const chutes = mk(chuteGeometry(), silk);
  const rings = mk(new THREE.TorusGeometry(0.75, 0.05, 6, 40).rotateX(Math.PI / 2), glow);
  const beams = mk(new THREE.CylinderGeometry(0.03, 0.09, 5, 6, 1, true).translate(0, 2.5, 0), beamMat);

  // the cue: an arrow at the screen's edge to the nearest drop, and how far it is
  const cue = document.createElement("div");
  cue.className = "party-cue";
  cue.setAttribute("aria-hidden", "true");
  cue.innerHTML = `<i class="party-cue-arrow"></i><span class="party-cue-txt"><b>🪂 Drop</b><small></small></span>`;
  layer?.append(cue);
  const cueTxt = cue.querySelector("small");

  const S = { fall: 1.5, hover: 0.7, reach: 2.4, drops: new Map(), raf: 0, last: performance.now(), stopped: false };
  const key = (party, i) => `${party}:${i}`;
  const myId = () => window.metaSocial?.link?.you?.id ?? null;
  /** Where drop d is at page time `now` (the server's fall), and whether it has landed. */
  function where(d, now, out) {
    const age = (now - d.born) / 1000;
    const y = d.p[1] - S.fall * age;
    const landed = y <= d.g + S.hover;
    out.set(d.p[0], landed ? d.g + S.hover : y, d.p[2]);
    return landed;
  }
  function add(w) {
    if (S.drops.size >= MAX && !S.drops.has(key(w.party, w.i))) return;
    // a drop on ground this world doesn't have (walked to in the other world: meta/worlds.js) isn't here to catch
    const C = meta.colliders;
    if (C && Array.isArray(w.p) && C.ground(w.p[0], w.p[2], (w.g ?? 0) + 1.5, 3) === -Infinity) return;
    S.drops.set(key(w.party, w.i), { party: w.party, i: w.i, p: w.p, g: w.g, born: performance.now() - (w.age ?? 0), seed: (w.party * 7919 + w.i * 104729) % 1000, landedAt: 0 });
  }

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s1 = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3(), vp = new THREE.Vector3(), sc = new THREE.Vector3(), nearV = new THREE.Vector3(), zero = new THREE.Vector3(0, 0, 0);
  function draw(now) {
    const reduced = reducedMotion();
    const t = now / 1000;
    let n = 0, near = null, nearD = Infinity, touched = null;
    const pp = player.pos;
    for (const [id, d] of S.drops) {
      const landed = where(d, now, v);
      const ph = d.seed * 0.0063;
      // caught: yours zips up and away (a shard's pick-up), anyone else's pops; then it's gone
      let gone = 0;
      if (d.goneAt) {
        gone = Math.min(1, (now - d.goneAt) / (d.mine ? ZIP_MS : POP_MS));
        if (gone >= 1) {
          S.drops.delete(id);
          continue;
        }
        if (d.mine && !reduced) v.y += gone * 1.6;
      }
      // a little sway while it floats down (never more than the server's reach can forgive)
      if (!landed && !reduced) v.x += Math.sin(t * 1.3 + ph) * 0.28, (v.z += Math.cos(t * 1.1 + ph) * 0.28);
      if (landed && !d.landedAt) {
        d.landedAt = now;
        fx?.dust?.(v.x, d.g, v.z, 5);
      }
      const bob = landed && !reduced ? Math.sin(t * 2.4 + ph) * 0.08 : 0;
      const spin = reduced ? ph : landed ? t * 1.6 + ph : Math.sin(t * 0.9 + ph) * 0.5;
      const tilt = landed || reduced ? 0 : Math.sin(t * 1.3 + ph) * 0.12;
      e.set(tilt, spin, -tilt * 0.6);
      q.setFromEuler(e);
      vp.set(v.x, v.y + bob, v.z);
      const sz = gone ? (d.mine ? (1 + gone * 0.6) * (1 - gone) : 1 - gone) : 1;
      if (d.goneAt && d.mine && !reduced) e.set(0, t * 14 + ph, 0), q.setFromEuler(e);
      m4.compose(vp, q, gone ? sc.set(sz, sz, sz) : s1);
      coins.setMatrixAt(n, m4);
      // the chute folds away as it lands
      const k = d.goneAt ? 0 : landed ? Math.max(0, 1 - (now - d.landedAt) / 350) : 1;
      e.set(tilt * 0.7, ph, -tilt * 0.4);
      q.setFromEuler(e);
      m4.compose(vp, q, k > 0 ? sc.set(k, k, k) : zero);
      chutes.setMatrixAt(n, m4);
      // on the ground: a glow ring and a short beam to find it by
      const gk = landed && !d.goneAt ? Math.min(1, (now - d.landedAt) / 300) : 0;
      q.identity();
      const pulse = gk * (1 + (reduced ? 0 : Math.sin(t * 3 + ph) * 0.08));
      m4.compose(v.set(vp.x, d.g + 0.06, vp.z), q, gk ? sc.set(pulse, 1, pulse) : zero);
      rings.setMatrixAt(n, m4);
      m4.compose(v.set(vp.x, d.g, vp.z), q, gk ? s1 : zero);
      beams.setMatrixAt(n, m4);
      if (!d.goneAt) {
        const dist = Math.hypot(vp.x - pp.x, vp.y - (pp.y + BODY), vp.z - pp.z);
        if (dist < nearD) (nearD = dist), (near = nearV.copy(vp));
        // walking over one you can't catch: say why (index.js keeps it to once in a while)
        if (!touched && Math.hypot(vp.x - pp.x, vp.z - pp.z) < TOUCH && vp.y > pp.y - 0.4 && vp.y < pp.y + 2.4) touched = d;
      }
      n++;
    }
    if (touched) {
      const why = canCatch(touched.party);
      if (why) onBlocked(why, touched.party);
    }
    for (const m of [coins, chutes, rings, beams]) {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
    }
    cueTo(near, nearD);
    S.nearP = near;
    S.nearD = nearD;
  }

  const cueOff = () => flag(cue, "on", false);
  function cueTo(p, d) {
    if (!p || !eng?.canvas || !window.metaSocial?.link?.open) return cueOff();
    v.copy(p).project(seeing(camera));
    const W = eng.w, H = eng.h;
    const behind = v.z > 1;
    let sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
    if (behind) (sx = W - sx), (sy = H - sy);
    // the frame the arrow keeps to: the HUD's free middle (hud3d.js publishes it from meta.css's region tokens)
    const f = layer?.cueFrame;
    const fl = f ? f.l : 46, ft = f ? f.t : 106, fb = f ? f.b : H - 76;
    const fr = Math.max(fl, (f ? f.r : W - 46) - 56); // (its words sit to the right of the arrow)
    const on = !behind && sx > fl && sx < fr && sy > ft && sy < fb;
    if (on || d < 6) return cueOff(); // in view (or right here): the drop says enough
    const cx = (fl + fr) / 2, cy = (ft + fb) / 2;
    let dx = sx - cx, dy = sy - cy;
    if (behind && Math.abs(dx) < 1 && Math.abs(dy) < 1) dy = 1;
    const s = Math.min(Math.max(10, (fr - fl) / 2) / Math.abs(dx || 1e-3), Math.max(10, (fb - ft) / 2) / Math.abs(dy || 1e-3));
    cue.style.transform = `translate(${Math.round(cx + dx * s)}px, ${Math.round(cy + dy * s)}px)`;
    cue.style.setProperty("--a", `${Math.atan2(dy, dx)}rad`);
    const says = d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d)} m`;
    put(cueTxt, says);
    flag(cue, "on", true);
  }

  /** A world point on the page (null when behind the camera). */
  function toScreen(p) {
    if (!eng?.canvas) return null;
    const r = eng.canvas.getBoundingClientRect();
    v.copy(p).project(seeing(camera));
    if (v.z > 1) return null;
    return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
  }

  function frame(now) {
    if (S.stopped) return;
    S.raf = requestAnimationFrame(frame);
    if (meta.paused || document.hidden) return;
    draw(now);
  }
  S.raf = requestAnimationFrame(frame);

  return {
    /** The world socket's party messages (index.js routes them here). */
    onMsg(m) {
      if (m.t === "drops") {
        S.fall = m.fall ?? S.fall;
        S.hover = m.hover ?? S.hover;
        S.reach = m.reach ?? S.reach;
        S.drops.clear();
        for (const w of m.drops ?? []) add(w);
      } else if (m.t === "drop") {
        S.fall = m.fall ?? S.fall;
        add(m.d);
      } else if (m.t === "dropGone") {
        const d = S.drops.get(key(m.party, m.i));
        if (!d || d.goneAt) return;
        const now = performance.now();
        where(d, now, v);
        if (m.why !== "caught") return void S.drops.delete(key(m.party, m.i)); // the party's time ran out
        d.mine = m.by != null && m.by === myId();
        d.goneAt = now; // drawn going for a moment (draw() lets it go)
        if (d.mine) S.mineAt = v.clone();
        else fx?.sparks?.(v.x, v.y, v.z, LIME, 10);
      } else if (m.t === "caught") {
        const at = Array.isArray(m.p) ? new THREE.Vector3(m.p[0], m.p[1], m.p[2]) : S.mineAt ?? new THREE.Vector3(player.pos.x, player.pos.y + 1.2, player.pos.z);
        S.mineAt = null;
        fx?.sparks?.(at.x, at.y, at.z, GOLD, 36);
        fx?.sparks?.(at.x, at.y, at.z, LIME, 18);
        fx?.sparks?.(at.x, at.y, at.z, MAGENTA, 12);
        onCatch({ m, at: toScreen(at) });
      }
    },
    get count() {
      let n = 0;
      for (const d of S.drops.values()) if (!d.goneAt) n++;
      return n;
    },
    /** The nearest drop now: { p: Vector3, d } or null. */
    nearest: () => (S.nearP ? { p: S.nearP.clone(), d: S.nearD } : null),
    /** Every drop's current position (tests). */
    positions() {
      const now = performance.now();
      return [...S.drops.values()].filter((d) => !d.goneAt).map((d) => {
        const landed = where(d, now, v);
        return { party: d.party, i: d.i, p: [v.x, v.y, v.z], landed };
      });
    },
    draw: () => draw(performance.now()),
    stop() {
      S.stopped = true;
      cancelAnimationFrame(S.raf);
      for (const m of [coins, chutes, rings, beams]) scene.remove(m);
      cue.remove();
    },
  };
}
