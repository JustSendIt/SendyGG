// The ready room's lineup (owner, 2026-12-02: "show the other player's sendlings when they have joined the party link and
// show when everyone is ready"): every member of the party as their own 3D Sendling in its outfit (sendlings/dress.js,
// as the Universe draws other players; a member with no Sendling in their own colours), Home on the left and Away on
// the right, facing you. A ring under each says where they are: lime and a hop when ready, grey while not, faint while
// their page reconnects. One small renderer of its own inside the room card, drawn only while the card shows it.
//
//   const L = createLineup();  card.append(L.el);  L.set(room.members, you);  ...  L.dispose();
import * as THREE from "three";
import { createAvatar } from "../meta/avatar.js";
import { dressAvatar } from "../meta/sendlings/dress.js";
import { ratio } from "../crisp.js";

const READY = new THREE.Color("#c6f000"), WAITING = new THREE.Color("#5d6470"), AWAY = new THREE.Color("#2b2f36");
const GAP = 1.15; // between two Sendlings of a side
const SIDES = 2.6; // between the sides
// a member with no Sendling of their own stands in the colour their row in the list has (main.js COLORS), so two of
// them never look alike: [primary, secondary]; the accent is white
const OWN = [["#9ee81f", "#c6ff5e"], ["#f4f6f0", "#c6f000"], ["#36d1ff", "#9be8ff"], ["#ffb300", "#ffd36b"], ["#c6f000", "#e2ff6b"], ["#ff7a3d", "#ffb08a"], ["#a78bff", "#cbb9ff"], ["#5ce1e6", "#a6f1f3"]];

export function createLineup() {
  const el = document.createElement("canvas");
  el.className = "sp-lineup";
  el.setAttribute("role", "img");
  let renderer = null;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true, alpha: true, powerPreference: "low-power" });
  } catch {
    el.hidden = true; // no WebGL: the list below says it all
    return { el, set() {}, dispose() {} };
  }
  renderer.setPixelRatio(ratio());
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(26, 2, 0.1, 60);
  scene.add(new THREE.HemisphereLight("#e6deff", "#2a1a3c", 1.3));
  const key = new THREE.DirectionalLight("#fff0dd", 2.3);
  key.position.set(2.5, 4, 4);
  const rim = new THREE.DirectionalLight("#c6f000", 1.1);
  rim.position.set(-3, 2.5, -2.5);
  scene.add(key, rim);
  const people = new Map(); // member id -> { av, ring, look, token, x, ready, away, hop }
  let width = 0, span = 2, raf = 0, last = 0;

  function ring() {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.46, 40), new THREE.MeshBasicMaterial({ color: WAITING, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.01;
    return m;
  }

  /** The members as the room has them now: added, dressed, moved, ringed, removed. */
  function set(members, you) {
    const colorOf = (m) => {
      const [primary, secondary] = OWN[members.indexOf(m) % OWN.length];
      return { primary, secondary, accent: "#f4f6f0" };
    };
    const seen = new Set();
    const home = members.filter((m) => m.side === 0), away = members.filter((m) => m.side === 1);
    const row = (list, side) =>
      list.forEach((m, i) => {
        const x = side === 0 ? -SIDES / 2 - (list.length - 1 - i) * GAP : SIDES / 2 + i * GAP;
        place(m, x, m.id === you);
      });
    function place(m, x, mine) {
      seen.add(m.id);
      let p = people.get(m.id);
      if (!p) {
        const av = createAvatar({ height: 1.25, shadows: false });
        av.setBlob?.(false);
        const r = ring();
        av.root.add(r);
        scene.add(av.root);
        p = { av, ring: r, look: undefined, token: {}, hop: Math.random() * 3 };
        people.set(m.id, p);
      }
      const colors = m.sendling ? null : colorOf(m);
      const look = JSON.stringify(m.sendling ?? colors);
      if (p.look !== look) {
        p.look = look;
        p.av.ready.then(() => dressAvatar(p.av, { sendling: m.sendling ?? null, colors }, p.token)).catch(() => {});
      }
      p.x = x;
      p.ready = Boolean(m.ready);
      p.away = Boolean(m.away);
      p.av.root.rotation.y = x < 0 ? 0.22 : -0.22; // turned a little to the middle
      p.ring.material.color.copy(p.away ? AWAY : p.ready ? READY : WAITING);
      p.ring.material.opacity = p.away ? 0.4 : 0.9;
      p.ring.scale.setScalar(mine ? 1.15 : 1);
    }
    row(home, 0);
    row(away, 1);
    for (const [id, p] of people) {
      if (seen.has(id)) continue;
      scene.remove(p.av.root);
      people.delete(id);
    }
    const xs = [...people.values()].map((p) => p.x);
    span = xs.length ? Math.max(2.4, Math.max(...xs) - Math.min(...xs) + 1.6) : 2.4;
    const name = (m) => `${m.name}${m.sendId ? ` (Send ID #${m.sendId})` : ""}: ${m.away ? "reconnecting" : m.ready ? "ready" : "not ready yet"}`;
    el.setAttribute("aria-label", `The party's Sendlings. Home: ${home.map(name).join(", ") || "nobody yet"}. Away: ${away.map(name).join(", ") || "nobody yet"}.`);
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function frame(now) {
    raf = 0;
    if (!renderer || !el.isConnected) return; // the card was redrawn without it, or it was put away
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016), t = now / 1000;
    last = now;
    const w = el.clientWidth;
    if (w && (w !== width || renderer.getPixelRatio() !== ratio())) {
      renderer.setPixelRatio(ratio());
      width = w;
      renderer.setSize(w, el.clientHeight || Math.round(w * 0.34), false);
      cam.aspect = w / (el.clientHeight || Math.round(w * 0.34));
    }
    // everyone in view: the distance that fits the row's width
    const fov = THREE.MathUtils.degToRad(cam.fov);
    const dist = Math.max(4.6, span / 2 / (Math.tan(fov / 2) * cam.aspect) + 1.2);
    cam.position.set(0, 1.35, dist);
    cam.lookAt(0, 0.78, 0);
    cam.updateProjectionMatrix();
    for (const p of people.values()) {
      p.hop += dt;
      // a hop now and then when ready; standing easy while not; a slow sway while away
      const up = p.ready && !p.away ? Math.max(0, Math.sin(Math.min(1, (p.hop % 2.6) / 0.45) * Math.PI)) * 0.22 : 0;
      p.av.root.position.set(p.x, up, 0);
      p.av.setMotion?.({ speed: 0, grounded: up === 0 });
      p.av.update(dt, t);
    }
    renderer.render(scene, cam);
    raf = requestAnimationFrame(frame);
  }

  return {
    el,
    set,
    dispose() {
      cancelAnimationFrame(raf);
      raf = 0;
      for (const p of people.values()) scene.remove(p.av.root);
      people.clear();
      renderer?.dispose();
      renderer?.forceContextLoss?.();
      renderer = null;
    },
  };
}
