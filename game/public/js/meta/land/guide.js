// The Sendlands' guide: always one next step, and always the way to it (realm/citadel/path.js works out both; this draws
// them). At the goal stands a shaft of light you can see across the land, with a ring turning at its foot. A marker says
// what's there and how far, and waits at the edge of the screen, its arrow turned, while the goal is out of view. When
// the goal changes, when you press Go, or when you've stood still a while, arrows run along the ground from your feet.
//
//   const guide = createGuide({ meta, ctx, S });
//   guide.update(dt, now)    every frame
//   guide.goal()             the goal now (path.js goalOf)
//   guide.point()            Go: the arrows, and the view turned that way
//   guide.dispose()
import * as THREE from "three";
import { goalOf, wayTo } from "/realm/citadel/path.js";
import { SEE } from "../../vr/see.js";
import { hide, sizeOf } from "../../onpage.js";

const ICONS = { talk: "💬", learn: "📖", kill: "⚔️", gather: "🌿", reach: "📍", craft: "🔨", meditate: "🕯️", build: "🛠️", light: "🔥", bank: "🏦", barter: "🛒", work: "🧤" };
const ARROWS = 9, GAP = 2.7; // the ground's arrows, and the metres between them
const POINT_S = 11, IDLE_S = 7; // how long they run, and how long you stand still before they come by themselves

/** Metres in a few characters: "81 m", "1.4 km". */
export const metres = (d) => (d < 995 ? `${Math.max(1, Math.round(d))} m` : `${(d / 1000).toFixed(1)} km`);
/** The goal's icon: a quest to ask for is the "!", its step what you do there. */
export function iconOf(goal, cat) {
  if (!goal) return "";
  if (goal.kind !== "step") return "❗";
  const q = cat.quests.find((k) => k.key === goal.key), step = q?.steps[goal.at ?? 0];
  if (step?.type === "gather") return cat.skills.find((s) => s.id === step.skill)?.icon ?? ICONS.gather;
  return ICONS[step?.type] ?? "📍";
}
/**
 * Where the marker goes on a w × h screen for a point in the camera's own space (x right, y up, z back) at `tan` (the
 * half-height's tangent) and `aspect`: on the point while it's in the frame, else at the frame's edge towards it.
 * → { x, y, off, turn } (turn: radians, the arrow's, 0 pointing right)
 */
export function placeMark(c, tan, aspect, w, h, pad = { l: 60, r: 60, t: 70, b: 150 }) {
  const behind = c.z > -0.2, k = 1 / Math.max(0.2, Math.abs(c.z));
  let x = (c.x * k) / (tan * aspect), y = (c.y * k) / tan;
  if (behind) (y = -Math.max(1, Math.abs(y))), (x *= 1);
  let sx = ((x + 1) / 2) * w, sy = ((1 - y) / 2) * h;
  const off = behind || sx < pad.l || sx > w - pad.r || sy < pad.t || sy > h - pad.b;
  if (off) {
    const cx = (pad.l + w - pad.r) / 2, cy = (pad.t + h - pad.b) / 2, dx = sx - cx, dy = sy - cy, m = Math.max(Math.abs(dx) / ((w - pad.r - pad.l) / 2), Math.abs(dy) / ((h - pad.b - pad.t) / 2), 1e-6);
    (sx = cx + dx / m), (sy = cy + dy / m);
    return { x: sx, y: sy, off: true, turn: Math.atan2(dy, dx) };
  }
  return { x: sx, y: sy, off: false, turn: 0 };
}

const SHAFT = {
  vert: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
  frag: `uniform float uT; uniform float uK; uniform vec3 uC; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main() {
  float up = clamp(vUv.y, 0.0, 1.0), edge = abs(dot(normalize(vN + vec3(1e-5)), normalize(vV + vec3(1e-5))));
  float soft = smoothstep(0.0, 0.85, edge); // (no hard sides: brightest through its middle)
  float fall = pow(1.0 - up, 1.7) * smoothstep(0.0, 0.015, up);
  float run = 0.78 + 0.22 * sin(vUv.y * 34.0 - uT * 3.2 + sin(vUv.x * 12.566) * 1.4);
  float a = soft * fall * run * uK;
  gl_FragColor = vec4(uC * (0.9 + 0.7 * soft), a * 0.62);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
};

function arrowGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-0.62, -0.34);
  s.lineTo(0, 0.3);
  s.lineTo(0.62, -0.34);
  s.lineTo(0.62, 0.06);
  s.lineTo(0, 0.7);
  s.lineTo(-0.62, 0.06);
  s.closePath();
  return new THREE.ShapeGeometry(s).rotateX(Math.PI / 2); // (flat on the ground, its tip towards +z)
}

export function createGuide({ meta, ctx, S }) {
  const { scene, camera, player } = meta, layer = ctx.labelsEl, root = new THREE.Group();
  root.name = "land-guide";
  scene.add(root);
  const color = new THREE.Color("#ffd257").multiplyScalar(1.5), uniforms = { uT: { value: 0 }, uK: { value: 0 }, uC: { value: color } };
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1.25, 1, 28, 1, true).translate(0, 0.5, 0),
    new THREE.ShaderMaterial({ name: "Guide_shaft", uniforms, vertexShader: SHAFT.vert, fragmentShader: SHAFT.frag, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }),
  );
  shaft.frustumCulled = false;
  shaft.renderOrder = 3;
  const flat = (name, opacity) => new THREE.MeshBasicMaterial({ name, color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 56, 1, 0, Math.PI * 1.72).rotateX(-Math.PI / 2), flat("Guide_ring", 0.85));
  const inner = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.67, 48).rotateX(-Math.PI / 2), flat("Guide_ring_in", 0.5));
  const arrowsMat = flat("Guide_arrows", 0.9), arrows = new THREE.InstancedMesh(arrowGeometry(), arrowsMat, ARROWS);
  arrows.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(ARROWS * 3).fill(1), 3);
  arrows.frustumCulled = false;
  arrows.visible = false;
  root.add(shaft, ring, inner, arrows);

  const mark = document.createElement("div");
  mark.className = "cit-way";
  mark.hidden = true;
  mark.innerHTML = `<i class="turn" aria-hidden="true"></i><span class="ic" aria-hidden="true"></span><b></b>`;
  layer.append(mark);
  const els = { turn: mark.querySelector(".turn"), ic: mark.querySelector(".ic"), b: mark.querySelector("b") };

  let goal = null, way = null, at = 0, key = "", pointT = 0, stillT = 0, k = 0, text = "", run = 0, half = 50;
  const was = { x: player.pos.x, z: player.pos.z }, V = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), subs = new Set();
  const here = () => (ctx.room ? ctx.room() : null);
  const P2 = () => ({ x: player.pos.x, y: player.pos.z });
  const foes = () => (ctx.monsters ?? []).filter((m) => !m.dead && m.hp !== 0).map((m) => ({ key: m.citadel || m.type, x: m.x, y: m.z }));
  const ground = (x, z) => (ctx.groundAt ? ctx.groundAt(x, z) : 0);

  function think(now) {
    const g = goalOf(S, P2(), Date.now(), foes());
    const q = g.key && S.cat.quests.find((n) => n.key === g.key);
    g.at = Math.min(S.quests[g.key]?.step ?? 0, (q?.steps.length ?? 1) - 1);
    goal = g;
    way = wayTo(P2(), g.spot, here());
    const id = `${g.kind}|${g.key}|${g.at}|${g.count?.[0] ?? ""}`;
    if (id !== key) {
      const turned = key && key.split("|").slice(0, 3).join() !== id.split("|").slice(0, 3).join();
      key = id;
      if (turned || !at) pointT = POINT_S;
      for (const fn of subs) fn(goal);
    }
    at = now;
  }

  return {
    goal: () => goal,
    way: () => way,
    onGoal: (fn) => (subs.add(fn), () => subs.delete(fn)),
    /** Go: the arrows run from your feet, and the view turns the goal's way. */
    point() {
      pointT = POINT_S;
      if (!way || way.x == null) return;
      const dx = way.x - player.pos.x, dz = way.y - player.pos.z;
      if (meta.cam && Math.hypot(dx, dz) > 2) meta.cam.face(Math.atan2(dx, dz) + Math.PI);
    },
    update(dt, now) {
      if (now - at > 250) think(now);
      const p = player.pos, busy = Boolean(ctx.modalOpen?.()) || Boolean(ctx.fainted?.()), to = way && way.x != null ? way : null;
      const d = to ? Math.hypot(to.x - p.x, to.y - p.z) : 0, close = to ? Math.min(1, Math.max(0, (d - 3) / 9)) : 0;
      // standing still with somewhere to be: the arrows come by themselves
      stillT = Math.hypot(p.x - was.x, p.z - was.z) > 0.6 ? ((was.x = p.x), (was.z = p.z), 0) : stillT + dt;
      if (stillT > IDLE_S && !busy && pointT <= 0 && d > 8) (pointT = POINT_S * 0.6), (stillT = -8);
      pointT = Math.max(0, pointT - dt);
      run += dt;
      uniforms.uT.value = run;
      k += ((to && !goal?.near ? 1 : 0) - k) * Math.min(1, dt * 4);
      const show = k > 0.01 && to && !here();
      shaft.visible = ring.visible = inner.visible = Boolean(show);
      if (show) {
        const y = ground(to.x, to.y), wide = Math.min(16, Math.max(0.55, d * 0.0075)), tall = Math.min(460, Math.max(16, d * 0.42));
        shaft.position.set(to.x, y, to.y);
        shaft.scale.set(wide, tall, wide);
        uniforms.uK.value = k * (0.35 + 0.65 * close);
        const r = Math.min(9, Math.max(1.5, wide * 1.7));
        ring.position.set(to.x, y + 0.12, to.y), ring.scale.setScalar(r * (1 + 0.05 * Math.sin(run * 2.4))), (ring.rotation.y = run * 0.7);
        inner.position.set(to.x, y + 0.11, to.y), inner.scale.setScalar(r * (1 + 0.1 * Math.sin(run * 2.4 + 1.2)));
        ring.material.opacity = 0.85 * k;
        inner.material.opacity = 0.5 * k;
      }
      // the arrows from your feet
      const lead = to && pointT > 0 && d > 5 && !player.flying && !here();
      arrows.visible = Boolean(lead);
      if (lead) {
        const ux = (to.x - p.x) / d, uz = (to.y - p.z) / d, fade = Math.min(1, pointT / 1.5), step = (run * 2.6) % GAP;
        Q.setFromAxisAngle(UP, Math.atan2(ux, uz));
        for (let i = 0; i < ARROWS; i++) {
          const s = 2.2 + i * GAP + step, x = p.x + ux * s, z = p.z + uz * s, a = s > d - 1.5 ? 0 : fade * Math.min(1, (s - 2.2) / 2) * Math.min(1, (ARROWS * GAP + 2.2 - s) / 6);
          V.set(x, ground(x, z) + 0.1, z);
          arrows.setMatrixAt(i, M.compose(V, Q, one.setScalar(a <= 0 ? 0.0001 : 0.65 + 0.35 * a)));
          arrows.instanceColor.setXYZ(i, a, a, a);
        }
        one.setScalar(1);
        arrows.instanceMatrix.needsUpdate = arrows.instanceColor.needsUpdate = true;
        arrowsMat.opacity = 0.9 * fade;
      }
      // the marker: on the goal, or at the screen's edge towards it
      const say = to && !busy && !goal?.near && !here();
      hide(mark, !say);
      if (!say) return;
      const { w, h } = sizeOf(layer), small = w < 700 && !SEE.on;
      let m;
      V.set(to.x, ground(to.x, to.y) + (to.last ? 3.4 : 6), to.y);
      // (in VR it hangs over the goal itself: vr/floats.js. The light there and the arrows from your feet show the way)
      if (SEE.on) (mark._at = { x: V.x, y: V.y, z: V.z }), (m = { x: w / 2, y: h / 2, off: false });
      else {
        // (its own half width in from the map, the cards and the buttons)
        V.applyMatrix4(camera.matrixWorldInverse);
        m = placeMark(V, Math.tan((camera.fov * Math.PI) / 360) / (camera.zoom || 1), camera.aspect, w, h, small ? { l: 46 + half, r: 78 + half, t: 268, b: 260 } : { l: 24 + half, r: 226 + half, t: 60, b: 180 });
        if (m.off && !small && m.x < 350 && m.y < 240) m.y = 240; // (under the quest card, as the right margin is clear of the map's column)
      }
      mark.style.transform = `translate(${Math.round(m.x)}px, ${Math.round(m.y)}px) translate(-50%, -50%)`;
      if (mark.classList.contains("off") !== m.off) mark.classList.toggle("off", m.off);
      if (m.off) { // (the little arrow: just off the label's own edge, whatever its width)
        const c = Math.cos(m.turn), q = Math.sin(m.turn), reach = Math.min((half + 7) / Math.max(1e-3, Math.abs(c)), 27 / Math.max(1e-3, Math.abs(q)));
        els.turn.style.transform = `translate(${(c * reach).toFixed(1)}px, ${(q * reach).toFixed(1)}px) rotate(${m.turn.toFixed(2)}rad)`;
      }
      const t = `${iconOf(goal, S.cat)}|${metres(d)}${to.last || (small && m.off) ? "" : ` · ${to.name}`}`; // (a phone's edge has room for the distance)
      if (t !== text) (text = t), ([els.ic.textContent, els.b.textContent] = t.split("|")), (half = mark.offsetWidth / 2);
    },
    dispose() {
      scene.remove(root);
      for (const o of [shaft, ring, inner, arrows]) o.geometry.dispose(), o.material.dispose();
      arrows.dispose();
      mark.remove();
      subs.clear();
    },
  };
}
