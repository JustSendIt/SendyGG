// The names over people and what they say, the prompt at a door, a flag's distance, the numbers that fly off a hit: on a
// screen the page pins them over the picture; in VR each is a small sheet in the world, right where it belongs, facing you,
// upright, and the same size from anywhere. Whoever makes one says where that is: el._at, a point in the world or a function
// that gives one (and el._op, how clear it is). One that doesn't isn't shown.
import * as THREE from "three";
import { faces } from "./bits.js";
import { bounds, createPainter, paint, sum } from "./paint.js";
import { PINNED, any } from "./pieces.js";
import { SEE } from "./see.js";

const LIST = any(PINNED), MOST = 26, K = 2;
const SIZE = 0.6, NEARBY = 0.42; // (your view here is far wider than a screen's: a name this much of its size there reads the same; a prompt, which has more to say, less)
const NEAR = 1.2, FAR = 60; // m: nearer or further than that, it's drawn that far off, just as big
const FLY = 1.5; // s a word that floats up is there (.fun-float)
const TOLD = 5; // s a prompt for what you're on ("Step off your ride") is there: then you know
/** Whether the page shows it. */
const shows = (el) => el.isConnected && !el.hidden && el.style.visibility !== "hidden" && el.style.opacity !== "0";
/** What of it stands on the spot: its own corner, its middle, or else the middle of its foot. */
const CORNER = ".gf-tag, .sky-cue", MIDDLE = ".cit-way, .sp-shot, .meta-prompt, .fun-float";

/** rename(el): a hint's keys by your controllers' names (screen.js). */
export function createFloats({ rename = () => {} } = {}) {
  const root = new THREE.Group(), painter = createPainter(), live = new Map(), pool = [];
  root.name = "vr-floats";
  const O = new THREE.Vector3(), P = new THREE.Vector3(), D = new THREE.Vector3(), X = new THREE.Vector3(), F = new THREE.Vector3();
  let list = [], looked = -1e9, turn = 0;
  function sheet(el, now) {
    let s = pool.pop();
    if (!s) {
      const c = document.createElement("canvas"), map = new THREE.CanvasTexture(c);
      (map.colorSpace = THREE.SRGBColorSpace), (map.generateMipmaps = false), (map.minFilter = THREE.LinearFilter);
      s = { c, g: c.getContext("2d"), map, m: new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false })) };
    }
    const asks = el.matches(".meta-prompt");
    s.m.renderOrder = asks ? 8810 : 8800;
    s.m.visible = false;
    root.add(s.m), live.set(el, s);
    return Object.assign(s, { says: null, sum: 0, next: 0, came: now, since: now, w: 0, h: 0, dx: 0, dy: 0, asks, flies: el.matches(".fun-float"), by: el.matches(CORNER) ? 0 : el.matches(MIDDLE) ? 1 : 2, from: null });
  }
  /** Read off the page and painted, if it's not what's there already. */
  function draw(s, el) {
    const ops = painter.now(el, { solid: true }), b = bounds(ops), r = el.getBoundingClientRect();
    if (!b || b.w < 2 || b.h < 2) return void (s.w = 0);
    const x = Math.floor(b.x), y = Math.floor(b.y), w = Math.min(512, Math.ceil(b.x + b.w) - x), h = Math.min(320, Math.ceil(b.y + b.h) - y);
    // (how far its middle is from the spot: px to the right and down)
    (s.dx = x + w / 2 - (s.by ? (r.left + r.right) / 2 : r.left)), (s.dy = y + h / 2 - (s.by === 0 ? r.top : s.by === 1 ? (r.top + r.bottom) / 2 : r.bottom));
    const n = (sum(ops, x, y, w, h) + w * 17 + h) >>> 0;
    if (n === s.sum && s.w) return;
    // (a texture keeps its first size: another size is another texture)
    if (s.c.width !== w * K || s.c.height !== h * K) (s.c.width = w * K), (s.c.height = h * K), s.map.dispose();
    paint(s.g, ops, x, y, w, h, K);
    (s.w = w), (s.h = h), (s.sum = n), (s.map.needsUpdate = true);
  }
  /** A prompt for something right at your feet, or for what you're on: before you, a little low, where you looked as you came to it. */
  function atFeet(s, cam) {
    if (Math.hypot(P.x - O.x, P.z - O.z) > 1) return Boolean((s.from = null));
    if (!s.from || s.from.distanceTo(O) > 0.8) (s.from = O.clone()), F.set(0, 0, -1).applyQuaternion(cam.quaternion).setY(0), (s.to = F.clone().normalize());
    P.copy(s.from).addScaledVector(s.to, 1.15), (P.y = O.y - 0.38);
    return true;
  }
  return {
    root,
    get count() {
      return live.size;
    },
    /** What there is, and where (the playtests): [{ el, says, at, w, k }]. */
    get list() {
      return [...live].map(([el, s]) => ({ el: el.className, says: el.textContent.trim().slice(0, 60), at: s.m.position.toArray(), w: s.w, k: s.m.visible ? s.m.material.opacity : 0 }));
    },
    /** Each frame, after the game has had its own. */
    update() {
      const cam = SEE.cam, now = performance.now();
      turn++;
      if (cam) {
        // (all of them ten times a second: a world has a few hundred, and most are out of sight)
        if (now - looked > 100) (looked = now), (list = [...document.querySelectorAll(LIST)].filter(shows));
        cam.getWorldPosition(O);
        const unit = (2 * Math.tan((cam.fov * Math.PI) / 360)) / innerHeight; // (m to a pixel, 1 m off)
        SEE.px = unit * SIZE;
        let n = 0, drawn = 0;
        for (const el of list) {
          if (n >= MOST) break;
          if (!shows(el)) continue;
          const to = typeof el._at === "function" ? el._at() : el._at;
          if (!to) continue;
          n++;
          const s = live.get(el) ?? sheet(el, now);
          s.turn = turn;
          // (read again when it says something else, and now and then for what it doesn't say: a foe's health)
          const news = `${el.className}|${el.textContent}` !== s.says;
          if ((news || now >= s.next) && drawn < 3) {
            drawn++, rename(el), draw(s, el);
            if (news) s.since = now;
            (s.says = `${el.className}|${el.textContent}`), (s.next = now + (el.classList.contains("holding") ? 50 : 500));
          }
          s.m.visible = s.w > 0;
          if (!s.m.visible) continue;
          const age = (now - s.came) / 1000;
          P.set(to.x, to.y + (s.flies ? 0.5 * (1 - (1 - Math.min(1, age / FLY)) ** 3) : 0), to.z);
          const last = s.asks && atFeet(s, cam) ? Math.max(0, Math.min(1, (TOLD - (now - s.since) / 1000) * 3)) : 1;
          const d = D.copy(P).sub(O).length() || 1, far = Math.max(NEAR, Math.min(FAR, d)), px = unit * far * (s.asks ? NEARBY : SIZE);
          P.copy(O).addScaledVector(D, far / d), faces(s.m.quaternion, P, O);
          s.m.position.copy(P).addScaledVector(X.set(1, 0, 0).applyQuaternion(s.m.quaternion), s.dx * px).addScaledVector(X.set(0, 1, 0).applyQuaternion(s.m.quaternion), -s.dy * px);
          s.m.scale.set(s.w * px, s.h * px, 1);
          s.m.material.opacity = last * Math.min(1, age / 0.12) * (el._op ?? Math.min(1, parseFloat(el.style.opacity || "1"))) * (s.flies ? Math.max(0, Math.min(1, (FLY - age) * 3)) : 1);
        }
      }
      for (const [el, s] of live) if (s.turn !== turn) live.delete(el), s.m.removeFromParent(), pool.push(s);
    },
    dispose() {
      for (const s of [...live.values(), ...pool]) s.m.removeFromParent(), s.map.dispose(), s.m.geometry.dispose(), s.m.material.dispose();
      live.clear();
      pool.length = 0;
    },
  };
}
