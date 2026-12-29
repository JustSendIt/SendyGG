// The sky race (UNIVERSE.md §4 "The sky race", §6): one ring hangs in the sky at a time, the same
// for everyone in the world. Fly through it first and it's yours (a small amount of XP, and a count on
// the board); the moment anyone takes it a new one appears somewhere else, and everyone races for that.
// The server decides everything (game/meta/rings.mjs: it spawns the ring, checks the moves it kept
// against it, hands it to the first through and sends the next): this file only draws the ring, points
// you at it once you're near (a marker on screen, an arrow at the edge when it's off screen; always a dot
// on the minimap) and cheers. Guests see the ring but can't take it (the world doesn't hear their moves): one flying through
// is told so, once.
//
//   const rings = createRings({ meta, sky, layer, marks });  rings.onMsg(m);  rings.update(dt, t, reduced)
import { SEE, seeing } from "../vr/see.js";
import * as THREE from "three";
import { gainXP } from "../state.js";
import { toast } from "../ui.js";
import { glowColor } from "./mats.js";
import { Chip } from "./sounds.js";
import { celebrate } from "../engine/celebrate.js";

Chip.define("ringNew", (c, o) => [784, 1046, 1318].forEach((f, i) => Chip.voice(c, o, { type: "triangle", f0: f, at: i * 0.06, d: 0.16, g: 0.045 })));
Chip.define("ringWin", (c, o) => {
  [523, 659, 784, 1046, 1318, 1568].forEach((f, i) => Chip.voice(c, o, { f0: f, at: i * 0.055, d: 0.14, g: 0.045 }));
  Chip.voice(c, o, { type: "triangle", f0: 1568, f1: 2093, at: 0.34, d: 0.4, g: 0.05 });
});
Chip.define("ringLost", (c, o) => [659, 523].forEach((f, i) => Chip.voice(c, o, { type: "triangle", f0: f, at: i * 0.09, d: 0.14, g: 0.03 })));
Chip.define("skyStar", (c, o) => [1046, 1318, 1568, 2093, 2637].forEach((f, i) => Chip.voice(c, o, { type: i % 2 ? "triangle" : "square", f0: f, at: i * 0.045, d: 0.12, g: 0.04 })));

const BODY = 0.9;
const NEAR = 150, FAR = 175; // m: the cue and the ring's news show only this near it (and go again past FAR)
const swirlVert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const swirlFrag = /* glsl */ `
  uniform float uTime, uK;
  varying vec2 vUv;
  void main() {
    vec2 c = vUv - 0.5;
    float r = length(c) * 2.0, a = atan(c.y, c.x + 1e-6);
    float s = 0.5 + 0.5 * sin(a * 6.0 - r * 10.0 + uTime * 3.0);
    float k = smoothstep(1.0, 0.75, r) * (0.12 + 0.2 * s * r) * uK;
    gl_FragColor = vec4(mix(vec3(0.0, 0.9, 1.0), vec3(1.0, 0.17, 0.84), r) * k, k);
  }`;

/** Does the body moving from feet a to feet b pass through ring { p, n, r } (as the server checks it)? */
function passes(ring, a, b) {
  const [cx, cy, cz] = ring.p, [nx, ny, nz] = ring.n;
  const ax = a.x - cx, ay = a.y + BODY - cy, az = a.z - cz, bx = b.x - cx, by = b.y + BODY - cy, bz = b.z - cz;
  const sa = ax * nx + ay * ny + az * nz, sb = bx * nx + by * ny + bz * nz;
  if (sa === sb || (sa > 0 === sb > 0 && sa !== 0 && sb !== 0)) return false;
  const k = sa / (sa - sb);
  return Math.hypot(ax + (bx - ax) * k, ay + (by - ay) * k, az + (bz - az) * k) <= ring.r + 0.5;
}

export function createRings({ meta, sky, layer, marks = null }) {
  const { scene, camera, player, fx, engine: eng } = meta;
  const R = sky.doc.rings;
  // --- the ring: a fat neon hoop (cyan to magenta round it), a swirl inside, a beam to find it by -----------------------
  const g = new THREE.Group();
  g.name = "raceRing";
  g.visible = false;
  const torus = new THREE.TorusGeometry(R.r, R.tube, 14, 72);
  {
    const n = torus.attributes.position.count, col = new Float32Array(n * 3), c = new THREE.Color(), a1 = new THREE.Color("#00e5ff"), a2 = new THREE.Color(glowColor("#ff2bd6")); // (cyan to white in the worlds: mats.js)
    for (let i = 0; i < n; i++) {
      const x = torus.attributes.position.getX(i), y = torus.attributes.position.getY(i);
      c.copy(a1).lerp(a2, 0.5 + 0.5 * Math.sin(Math.atan2(y, x) * 2)).multiplyScalar(2.6);
      col.set([c.r, c.g, c.b], i * 3);
    }
    torus.setAttribute("color", new THREE.BufferAttribute(col, 3));
  }
  const hoop = new THREE.Mesh(torus, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
  hoop.material.name = "Neon_raceRing";
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R.r - R.tube - 0.25, 0.12, 8, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffb340").multiplyScalar(3), fog: false }));
  rim.material.name = "Neon_raceRingGold";
  const swirlU = { uTime: { value: 0 }, uK: { value: 1 } };
  const swirl = new THREE.Mesh(new THREE.CircleGeometry(R.r - R.tube, 48), new THREE.ShaderMaterial({ uniforms: swirlU, vertexShader: swirlVert, fragmentShader: swirlFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
  // the beam stands on the ring (not through it), so it's a mark from afar and never a bar across the hoop
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 500, 8, 1, true).translate(0, 250 + R.r + 3, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffb340").multiplyScalar(0.9), transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
  beam.material.name = "Neon_raceBeam";
  const spin = new THREE.Group();
  spin.add(hoop, rim, swirl);
  g.add(spin, beam);
  g.traverse((o) => (o.frustumCulled = false));
  scene.add(g);

  // --- the cue: on screen, a marker round it; off screen, an arrow at the edge; always the distance ------------------------
  const cue = document.createElement("div");
  cue.className = "sky-cue";
  cue.setAttribute("aria-hidden", "true");
  cue.innerHTML = `<i class="sky-cue-arrow"></i><span class="sky-cue-txt"><b>🛸 Ring</b><small></small></span>`;
  layer.append(cue);
  const cueTxt = cue.querySelector("small");
  const feed = document.createElement("div");
  feed.className = "sky-feed";
  feed.setAttribute("role", "status");
  feed.setAttribute("aria-live", "polite");
  layer.append(feed);
  let feedT = 0;
  // (a phone: 3 s, and a tap clears it)
  const phone = matchMedia("(max-width: 760px), (pointer: coarse)");
  feed.addEventListener("pointerdown", () => (clearTimeout(feedT), (feed.className = "sky-feed")));
  function say(text, cls = "") {
    feed.textContent = text;
    feed.className = `sky-feed on ${cls}`;
    clearTimeout(feedT);
    feedT = setTimeout(() => (feed.className = "sky-feed"), phone.matches ? 3000 : 4200);
  }
  const mark = marks?.add({ x: 0, z: 0, color: "#ffb340", shape: "ring", label: "Race ring", hidden: true });

  const S = { ring: null, born: 0, mine: 0, guestSaid: null, last: new THREE.Vector3(), has: false, wonId: null, near: false };
  const quat = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1), nv = new THREE.Vector3(), v = new THREE.Vector3(), rp = new THREE.Vector3();
  const me = () => window.metaSocial?.link?.you ?? null;

  function show(ring) {
    S.ring = ring;
    if (!ring) {
      g.visible = false;
      cue.classList.remove("on");
      if (mark) mark.hidden = true;
      return;
    }
    rp.set(...ring.p);
    g.position.copy(rp);
    nv.set(...ring.n).normalize();
    quat.setFromUnitVectors(Z, nv);
    spin.quaternion.copy(quat);
    g.visible = true;
    S.born = performance.now();
    if (mark) Object.assign(mark, { x: ring.p[0], z: ring.p[2], hidden: false });
  }
  const dist = () => (S.ring ? Math.hypot(S.ring.p[0] - player.pos.x, S.ring.p[1] - (player.pos.y + BODY), S.ring.p[2] - player.pos.z) : Infinity);
  const fmt = (d) => (d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d)} m`);

  return {
    get ring() {
      return S.ring;
    },
    /** World socket messages: the ring now (on hello, after a win, when one moves on), and our own win. */
    onMsg(m) {
      if (m.t === "ring") {
        const was = S.ring;
        show(m.ring);
        if (!m.ring) return;
        const won = m.prev && !m.prev.expired && m.prev.id === was?.id;
        // news of a ring only when you're near it (or were near the one just taken)
        const near = dist() < NEAR || Boolean(was && Math.hypot(was.p[0] - player.pos.x, was.p[1] - player.pos.y, was.p[2] - player.pos.z) < NEAR);
        if (!near) S.has = true;
        else if (m.why === "won" && won && m.prev.id !== S.wonId) {
          say(`🛸 ${m.prev.name ?? "Someone"} took the ring! A new one is up, ${fmt(dist())} away. Go!`);
          Chip.play("ringLost");
        } else if (m.why === "moved") say(`🛸 The ring moved on: it's ${fmt(dist())} away now.`);
        else if (m.why === "hello" && !S.has) say(`🛸 A race ring is up, ${fmt(dist())} away: fly through it first for ${R.xp} XP.`);
        S.has = true;
        if (m.why !== "hello" && near) Chip.play("ringNew");
        if (m.why !== "hello") {
          fx.sparks(m.ring.p[0], m.ring.p[1], m.ring.p[2], "#ffb340", 30);
        }
      } else if (m.t === "ringWon") {
        S.wonId = m.id;
        S.mine = m.all ?? S.mine + 1;
        Chip.play("ringWin");
        const [x, y, z] = m.p ?? [player.pos.x, player.pos.y, player.pos.z];
        fx.sparks(x, y, z, "#ffb340", 48);
        fx.sparks(x, y, z, "#00e5ff", 24);
        fx.sparks(x, y, z, "#ff2bd6", 24);
        gainXP(m.xp ?? R.xp);
        // `uxp`: what the server paid toward your level (0 once today's ring XP is used up)
        const paid = m.uxp ?? m.xp ?? R.xp;
        window.metaFun?.hud?.starBanner?.("Ring!", `${paid > 0 ? `+${paid} XP` : "Today's ring XP is used up"} · ${m.today ?? 1} today${m.rankToday ? ` (#${m.rankToday})` : ""} · ${m.all ?? 1} all-time`, { drawn: false });
        celebrate({ kind: "checkpoint", tier: "small", title: "First through!", sub: paid > 0 ? `+${paid} XP` : "The ring is yours" });
        say(`🏁 First through! A new ring is up: race for it.`, "win");
      }
    },
    update(dt, t, reduced) {
      const ring = S.ring;
      if (!ring || !window.metaSocial?.link?.open) {
        if (cue.classList.contains("on")) cue.classList.remove("on");
        g.visible = Boolean(ring) && Boolean(window.metaSocial?.link?.open);
        return;
      }
      g.visible = true;
      // it turns slowly, swirls, and grows in when it appears
      const age = (performance.now() - S.born) / 1000;
      const k = Math.min(1, age / 0.6);
      spin.scale.setScalar(reduced ? 1 : 0.2 + 0.8 * (1 - (1 - k) ** 3));
      hoop.rotation.z = reduced ? 0 : t * 0.4;
      swirlU.uTime.value = reduced ? 0 : t;
      const d = dist();
      beam.material.opacity = 0.02 + 0.16 * Math.min(1, d / 200); // close by, the hoop says enough
      swirlU.uK.value = Math.min(1, d / 40) * 0.8 + 0.2;
      // a guest flying through: told, once per ring, that only a Send ID can take one
      v.copy(player.pos);
      if (S.last.lengthSq() && me()?.guest && S.guestSaid !== ring.id && passes(ring, S.last, v)) {
        S.guestSaid = ring.id;
        toast("🛸 Nice flying! Guests can't take rings: a Send ID races for real (and keeps the count).", { ms: 5200 });
      }
      S.last.copy(v);
      // the cue: only near it (the minimap's dot and the beam point the way from further off)
      S.near = d < (S.near ? FAR : NEAR);
      if (!S.near) {
        if (cue.classList.contains("on")) cue.classList.remove("on");
        return;
      }
      // (in VR it hangs at the ring itself: vr/floats.js)
      cue._at = { x: ring.p[0], y: ring.p[1], z: ring.p[2] };
      v.set(...ring.p).project(seeing(camera));
      const W = eng.canvas.clientWidth, H = eng.canvas.clientHeight;
      const behind = v.z > 1;
      let sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
      if (behind) (sx = W - sx), (sy = H - sy);
      // the frame it keeps to: the HUD's free middle (hud3d.js publishes it from meta.css's region tokens), clear of the
      // chat and the minimap's columns and of the buttons at the bottom
      const f = layer.cueFrame;
      const fl = f ? f.l : 56, ft = f ? f.t : 70, fr = f ? f.r : W - 56, fb = f ? f.b : H - (W < 700 ? 330 : 160);
      const on = SEE.on || (!behind && sx > fl && sx < fr && sy > ft && sy < fb);
      if (SEE.on) (sx = W / 2), (sy = H / 2);
      let ax = 0;
      if (!on) {
        const cx = (fl + fr) / 2, cy = (ft + fb) / 2;
        let dx = sx - cx, dy = sy - cy;
        if (behind && Math.abs(dx) < 1 && Math.abs(dy) < 1) dy = 1;
        const s = Math.min(Math.max(10, (fr - fl) / 2) / Math.abs(dx || 1e-3), Math.max(10, (fb - ft) / 2) / Math.abs(dy || 1e-3));
        sx = cx + dx * s;
        sy = cy + dy * s;
        ax = Math.atan2(dy, dx);
      }
      cue.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
      cue.classList.toggle("edge", !on);
      cue.style.setProperty("--a", `${ax.toFixed(3)}rad`);
      if (!cue.classList.contains("on")) cue.classList.add("on");
      const txt = d < 12 ? "Fly through!" : fmt(d);
      if (cueTxt.textContent !== txt) cueTxt.textContent = txt;
    },
    dispose() {
      g.removeFromParent();
      cue.remove();
      feed.remove();
      mark?.remove?.();
    },
  };
}
