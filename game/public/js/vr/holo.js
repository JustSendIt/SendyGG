// The hologram on your wrist: everything the page's screen has round its edges (the map, the score, your things, the chat,
// its buttons), folded into a panel of light over your other hand, open only while you want it. Touch the ☰ there, or
// point at it and pull, press the controller's own menu button or hold its top one: it's there; the same again, or its
// Close, and it's gone. It goes with that hand, turned to your eyes, and your other hand presses it, by pointing or by
// touching. Read off the page as it is (paint.js) and folded by pieces.js, so whatever a game adds to its screen is on it.
import * as THREE from "three";
import { h } from "../ui.js";
import { faces } from "./bits.js";
import { fresh, sum } from "./paint.js";
import { createPatch, meet } from "./patch.js";
import { NOT_HERE, PINNED, VEILS, any, bare, clusters, fold, shared, steady } from "./pieces.js";

const S = 0.00056, WIDE = 0.42, TALL = 0.36; // m to a pixel of the page, and what the panel may be at most
const ROWS = [560, 640, 720, 800, 880, 960], GAP = 12, RIM = 16; // px: how wide it may be; between two pieces; round them all
const ASIDE = 0.04, OFF = [0.42, 0.52]; // m toward your other hand; and how far from your eyes, at least and at most
const LEAVE = any(NOT_HERE, VEILS, PINNED.map(bare), [".vr-tools", ".vr-acts", ".tip-bubble"]);
const UP = new THREE.Vector3(0, 1, 0);

/** The glass: dark, its corners round, lit lime along its edge, faint lines across it. */
const glassMaterial = () =>
  new THREE.ShaderMaterial({
    uniforms: { uSize: { value: new THREE.Vector2(0.4, 0.3) }, uK: { value: 0 }, uDark: { value: new THREE.Color("#0a2415") }, uLime: { value: new THREE.Color("#c6f000") } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    vertexShader: "varying vec2 vAt; void main() { vAt = uv - 0.5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform vec2 uSize; uniform float uK; uniform vec3 uDark, uLime; varying vec2 vAt;
      void main() {
        vec2 p = vAt * uSize, q = abs(p) - uSize * 0.5 + 0.016;
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.016, w = max(fwidth(d), 1e-5);
        float body = 1.0 - smoothstep(-w, w, d), line = 1.0 - smoothstep(0.0009, 0.0009 + 2.0 * w, abs(d + 0.0012)), glow = exp(d / 0.007);
        vec3 c = mix(uDark * (1.0 + 0.35 * sin(p.y * 1900.0)), uLime, clamp(line + glow * 0.22, 0.0, 1.0));
        gl_FragColor = vec4(c, body * uK * mix(0.82, 1.0, line));
        #include <colorspace_fragment>
      }`,
  });

/** painter: paint.js's; stir(): the page is about to look different; rename(): the hints' keys, by your controllers' names. */
export function createHolo({ painter, stir = () => {}, rename = () => {} }) {
  const root = new THREE.Group();
  root.name = "vr-holo";
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), glassMaterial());
  (glass.renderOrder = 9020), (glass.visible = false);
  // the light it's made of: a thin fan from the wrist to its lower edge
  const fan = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: "#c6f000", vertexColors: true, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide, forceSinglePass: true }));
  const FP = new Float32Array(18), FC = new Float32Array(24).fill(1);
  fan.geometry.setAttribute("position", new THREE.BufferAttribute(FP, 3).setUsage(THREE.DynamicDrawUsage)), fan.geometry.setAttribute("color", new THREE.BufferAttribute(FC, 4).setUsage(THREE.DynamicDrawUsage));
  (fan.renderOrder = 9019), (fan.frustumCulled = false), (fan.visible = false);
  root.add(fan, glass);

  // { box: its part of the page, patch, ops, x, y: where it is on the panel (px, NaN: nowhere yet), tx, ty: where it goes, k }
  const slots = [], pool = [];
  let open = false, k = 0, scan = null, done = 0, dirty = true, queue = [], w = 0, tall = 0, s = S, row = null, wide = ROWS[2], set = false, canvas = null, began = 0, stale = false, held = false, pressedAt = 0, alone = false, away = 0, shown = () => false;
  const at = new THREE.Vector3(), turn = new THREE.Quaternion(), T = new THREE.Vector3(), V = new THREE.Vector3(), D = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), Q = new THREE.Quaternion();
  const under = (e) => Boolean(canvas && e.contains(canvas));

  function add(box) {
    const patch = pool.pop() ?? createPatch(9030, 2), t = { patch, box, ops: null, x: NaN, y: NaN, tx: 0, ty: 0, k: 0, sum: 0, now: 0, gone: false };
    (patch.mesh.visible = false), root.add(patch.mesh), slots.push(t);
    return t;
  }
  const drop = (t) => (t.patch.mesh.removeFromParent(), pool.push(t.patch), slots.splice(slots.indexOf(t), 1));
  const number = (t) => (sum(t.ops, t.box.x, t.box.y, t.box.w, t.box.h) + t.box.x * 7 + t.box.y * 13 + t.box.w * 17 + t.box.h + 1) >>> 0;

  /** What a reading found → its pieces, each with its own part of the page. */
  function settle(ops) {
    const W = innerWidth, H = innerHeight, kept = [], boxes = [];
    for (const o of ops) {
      const p = o.pad ?? 0, c = o.clip ?? { x: 0, y: 0, w: W, h: H };
      const x = Math.max(0, o.x + p, c.x), y = Math.max(0, o.y + p, c.y), r = Math.min(W, o.x + o.w - p, c.x + c.w), b = Math.min(H, o.y + o.h - p, c.y + c.h);
      // (a bar's backing from side to side holds nothing together)
      if (r - x < 1 || b - y < 1 || r - x > W * 0.62) continue;
      kept.push(o), boxes.push({ x, y, w: r - x, h: b - y });
    }
    // each is the one that was there, if it's still the same place on the page
    const free = new Set(slots.filter((t) => t !== row));
    for (const c of clusters(boxes, 10)) {
      if (c.w < 8 || c.h < 8) continue;
      const box = steady({ x: c.x - 1, y: c.y - 1, w: c.w + 2, h: c.h + 2 });
      let was = null, most = 0;
      for (const t of free) {
        const n = shared(t.box, box);
        if (n > most) (most = n), (was = t);
      }
      if (was) free.delete(was);
      else was = add(box);
      (was.box = box), (was.ops = c.of.map((i) => kept[i])), (was.gone = false);
    }
    for (const t of free) t.gone = true;
    lay();
    for (const t of slots) if (t !== row && !t.gone && t.ops && (t.now = number(t)) !== t.sum && !queue.includes(t)) queue.push(t);
  }
  /** The pieces in their places on the panel (not while a hand is on it: a button never slips from under your finger). */
  function lay() {
    if ((stale = held && performance.now() - pressedAt > 1200)) return;
    for (const t of [...slots]) if (t.gone) drop(t);
    const list = slots.filter((t) => t !== row && t.ops), rw = row?.box.w ?? 0, rh = row ? row.box.h + (list.length ? GAP : 0) : 0;
    const as = (n) => {
      const f = fold(list.map((t) => t.box), { wide: n, gap: GAP });
      return { ...f, n, s: Math.min(S, WIDE / (Math.max(f.w, rw) + RIM * 2), TALL / (f.h + rh + RIM * 2)) };
    };
    // (as wide as reads best; and as it was, unless another is a good deal better)
    let f = as(wide);
    for (const n of ROWS) {
      const g = n === wide ? f : as(n);
      if (g.s > f.s * 1.08) f = g;
    }
    (wide = f.n), (s = f.s), (w = Math.max(f.w, rw)), (tall = f.h + rh);
    list.forEach((t, i) => ((t.tx = f.at[i].x + (w - f.w) / 2), (t.ty = f.at[i].y)));
    if (row) (row.tx = (w - rw) / 2), (row.ty = tall - row.box.h);
    for (const t of slots) if (Number.isNaN(t.x)) (t.x = t.tx), (t.y = t.ty);
  }
  /** The row of its own buttons, there from the first moment. */
  function own() {
    const ops = painter.now(tools, { solid: true }), b = tools.getBoundingClientRect(), box = { x: Math.floor(b.left) - 3, y: Math.floor(b.top) - 3, w: Math.ceil(b.width) + 6, h: Math.ceil(b.height) + 6 };
    if (!ops.length || !b.width) return;
    const was = row?.box;
    row ??= add(box);
    (row.box = box), (row.ops = ops), (row.now = number(row));
    if (row.now !== row.sum) (row.sum = row.now), row.patch.show(ops, box);
    if (was?.w !== box.w || was?.h !== box.h) lay();
  }

  /** A few ms of reading the page and painting what's new on it. */
  function work(ms) {
    const t0 = performance.now(), end = t0 + ms;
    if (!scan && !queue.length && t0 - done > (dirty ? 200 : 900) && (dirty || slots.some((t) => t.ops?.some((o) => o.live)))) {
      dirty = false;
      rename(), own();
      scan = painter.scan(document.body, { skip: (e) => e === canvas || e.matches(LEAVE) || shown(e), clear: under });
    }
    while (scan && performance.now() < end) {
      let r;
      for (let i = 0; i < 6 && !r?.done; i++) r = scan.next();
      if (r.done) (scan = null), (done = performance.now()), settle(r.value);
    }
    // (one of them a picture at least, however slow the headset: it fills in before your eyes)
    for (let first = true; queue.length && (first || performance.now() < end); first = false) {
      const t = queue.shift();
      if (!t.gone && slots.includes(t)) (t.sum = t.now), t.patch.show(t.ops, t.box);
    }
  }

  let act = {};
  const button = (tip, name, text) => h("button.vr-tool", { type: "button", "data-tip": tip, "aria-label": tip, onclick: () => act[name]?.() }, text);
  const tools = h("div.vr-tools", { role: "toolbar", "aria-label": "Your wrist" }, button("The Menu: every place and game", "menu", "☰ Menu"), button("Everything you can do right now, as buttons", "actions", "🎮 Actions"), button("Put yourself in the middle again, looking ahead", "recenter", "⌖ Recenter"), button("Close this: the ☰ on your wrist brings it back", "close", "✕ Close"));

  /** A place on the panel (px from its corner) in the rig's space. */
  const onto = (x, y, lift, out) => out.set((x - w / 2) * s, (tall / 2 - y) * s, lift).applyQuaternion(turn).add(at);
  const covers = (b, x, y) => x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h;
  /** What of the page a slot shows at that pixel. */
  const shows = (t, x, y) => {
    for (const e of document.elementsFromPoint(x, y)) {
      if (t === row ? !tools.contains(e) : e.closest(LEAVE) || elsewhere(e)) continue;
      return under(e) ? null : e;
    }
    return null;
  };
  /** (it's on show somewhere else: a sign, a card, the watch) */
  const elsewhere = (e) => {
    for (; e && e !== document.body; e = e.parentElement) if (shown(e)) return true;
    return false;
  };

  return {
    root,
    tools,
    get open() {
      return open;
    },
    get stats() {
      return { open, k, w, tall, s, owed: queue.length, at: at.toArray(), pieces: slots.map((t) => ({ box: t.box, x: t.x, y: t.y, painted: t.sum !== 0, own: t === row })) };
    },
    /** What its own buttons do: { menu, actions, recenter, close }. */
    set does(to) {
      act = to;
    },
    set canvas(el) {
      canvas = el;
    },
    stir: () => (dirty = true),
    /** Opens or closes it; whether it's open now. */
    toggle(on = !open) {
      if (on === open) return open;
      open = on;
      if (open) document.body.append(tools), (set = false), (dirty = true), (done = -1e9), (began = performance.now());
      else tools.remove();
      stir();
      return open;
    },
    /** The middle of its upper edge while it's up (messages go over it), or null. */
    lid: (out) => (k > 0.5 && glass.visible ? out.set(0, (tall / 2 + RIM) * s, 0).applyQuaternion(turn).add(at) : null),
    /** The stick has turned the room by that (screen.js turned): one that stands by itself stays where it was. */
    turned(m) {
      if (alone) at.applyMatrix4(m), turn.premultiply(Q.setFromRotationMatrix(m));
    },
    /** Straight ahead again, if it stands by itself. */
    recenter() {
      if (alone) set = false;
    },
    /**
     * Each frame. head: { p, q, yaw }; wrist: your other hand: { at: the ☰ there, up: which way is up as you see it, top: m
     * from the ☰ to clear of that hand }, or null (then it stands before you); side: 1 if your main hand is the right one;
     * hide: a menu is up; shown(el): what's on show by itself; ms: what it may take.
     */
    update(dt, { head, wrist, side, hide = false, ms = 2, shown: by }) {
      const up = open && !hide, eye = head.p;
      shown = by ?? shown;
      k = Math.max(0, Math.min(1, k + (up ? dt / 0.18 : -dt / 0.12)));
      glass.visible = k > 0;
      fan.visible = glass.visible && Boolean(wrist);
      for (const t of slots) t.patch.mesh.visible = false;
      if (!glass.visible) {
        scan = null;
        // (closed: its pictures go, but for the row of its own buttons; hidden by a menu they stay for afterwards)
        if (!open) for (const t of [...slots]) if (t !== row) drop(t);
        if (!open) (queue = []), lay();
        return;
      }
      if (up && !row) own();
      if (stale && !held) lay();
      // where it goes: over that hand as you see it, a little to your other one's side, and as far off as reads well; or
      // before you, low and to that hand's own side
      const half = (tall / 2 + RIM) * s;
      if (wrist) {
        // (its foot is what stands right over the hand, however near it comes)
        const d = D.copy(wrist.at).sub(eye).length();
        T.copy(D).cross(wrist.up).setLength(side * ASIDE).add(wrist.at).addScaledVector(wrist.up, wrist.top);
        V.copy(T).sub(eye).setLength(Math.max(OFF[0], Math.min(OFF[1], d)));
        T.copy(eye).add(V).addScaledVector(wrist.up, half);
      } else {
        // (turned away from it for a while, it comes round)
        away = set && (V.copy(at).sub(eye).normalize().dot(D.set(0, 0, -1).applyQuaternion(head.q)) < 0.35 || at.distanceTo(eye) > 1) ? away + dt : 0;
        if (!set || away > 0.7) T.set(-side * 0.16, -0.2, -0.52).applyAxisAngle(UP, head.yaw).add(eye), (set = false);
        else T.copy(at);
      }
      alone = !wrist;
      // (it follows calmly: a hand is never quite still, and what you point at should be)
      const slack = held ? 0.03 : 0.01, far = V.copy(T).sub(at).length();
      if (!set) at.copy(T), faces(turn, at, eye), (set = true);
      else if (far > slack) at.addScaledVector(V, ((far - slack) / far) * (1 - Math.exp(-dt * 16)));
      const off = turn.angleTo(faces(Q, at, eye));
      if (off > 0.8) turn.copy(Q);
      else if (off > (held ? 0.12 : 0.03)) turn.slerp(Q, 1 - Math.exp(-dt * 10));
      // it opens out of the light: from a line to its height
      const e = 1 - (1 - k) ** 3, W = (w + RIM * 2) * s, H = (tall + RIM * 2) * s, f = Math.min(1, dt * 12);
      glass.position.copy(at), glass.quaternion.copy(turn), glass.scale.set(W * (0.85 + 0.15 * e), H * Math.max(0.03, e), 1);
      glass.material.uniforms.uSize.value.set(glass.scale.x, glass.scale.y), (glass.material.uniforms.uK.value = e);
      for (const t of slots) {
        if (!t.sum || t.gone || Number.isNaN(t.x)) continue;
        (t.x += (t.tx - t.x) * f), (t.y += (t.ty - t.y) * f), (t.k = Math.min(1, t.k + dt / 0.15));
        const { mesh, box } = t.patch;
        (mesh.visible = k > 0.6), (mesh.material.opacity = t.k * Math.max(0, k * 2.5 - 1.5));
        onto(t.x + box.w / 2, t.y + box.h / 2, 0.001, mesh.position), mesh.quaternion.copy(turn), t.patch.size(s);
      }
      if (fan.visible) {
        onto(-RIM, tall + RIM, 0, A), onto(w + RIM, tall + RIM, 0, B), D.copy(B).sub(A).normalize();
        const w0 = wrist.at;
        [[w0, -0.008, 0.42], [w0, 0.008, 0.42], [B, 0, 0.03], [w0, -0.008, 0.42], [B, 0, 0.03], [A, 0, 0.03]].forEach(([p, x, o], i) => ((FP[i * 3] = p.x + D.x * x), (FP[i * 3 + 1] = p.y + D.y * x), (FP[i * 3 + 2] = p.z + D.z * x), (FC[i * 4 + 3] = o * e)));
        (fan.geometry.attributes.position.needsUpdate = true), (fan.geometry.attributes.color.needsUpdate = true);
      }
      // (read only while you can see it; quickly as it opens)
      if (up && V.copy(at).sub(eye).normalize().dot(D.set(0, 0, -1).applyQuaternion(head.q)) > 0.4) work(performance.now() - began < 900 ? ms * 3 : ms);
    },
    /** What a hand can press of it (pointer.js): anywhere on the panel takes its trigger. */
    face: {
      whole: true,
      hit(h) {
        if (k < 0.6 || !glass.visible) return null;
        const g = meet(glass, h);
        // (the finger that touched the ☰ is on its way back past it)
        if (!g || (g.by === "tip" && performance.now() - began < 450)) return null;
        const px = g.u * (w + RIM * 2) - RIM, py = g.v * (tall + RIM * 2) - RIM, t = slots.find((q) => q.sum && !q.gone && px >= q.x && py >= q.y && px <= q.x + q.box.w && py <= q.y + q.box.h) ?? null;
        return { x: t ? t.box.x + px - t.x : -1, y: t ? t.box.y + py - t.y : -1, px, py, far: g.far, tip: g.by === "tip" ? g.deep : null, t };
      },
      el: (g) => (g.t ? shows(g.t, g.x, g.y) : null),
      at: (g, x, y, lift, out) => (g.t ? onto(g.t.x + x - g.t.box.x, g.t.y + y - g.t.box.y, lift, out) : onto(g.px, g.py, lift, out)),
      turn: (g, x, q) => q.copy(turn),
    },
    /** Whether a hand is on it now (then it holds still), and when one last pressed something. */
    hold(on, at = 0) {
      (held = on), (pressedAt = at);
    },
    /** A canvas of the page's has been copied anew: what shows it is painted again. */
    grabbed(a) {
      for (const t of slots) {
        if (!t.ops || t.gone) continue;
        let has = false;
        for (const o of t.ops) if (o.art === a) (o.sig = fresh(o)), (has = true);
        if (has && !queue.includes(t)) (t.now = number(t)), queue.push(t);
      }
    },
    /** Where a pixel of the page is in the room, if it's on here: a Vector3, or null. */
    where(x, y) {
      if (k < 0.6) return null;
      const mine = Boolean(tools.isConnected && document.elementsFromPoint(x, y).some((e) => tools.contains(e))), t = slots.find((q) => q.sum && !q.gone && (q === row) === mine && covers(q.box, x, y));
      return t ? onto(t.x + x - t.box.x, t.y + y - t.box.y, 0, new THREE.Vector3()) : null;
    },
    stop() {
      open = false;
      tools.remove();
      for (const t of [...slots]) drop(t);
      for (const p of pool) p.dispose();
      (pool.length = 0), (row = null);
      for (const m of [glass, fan]) m.geometry.dispose(), m.material.dispose();
    },
  };
}
