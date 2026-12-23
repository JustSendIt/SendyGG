// Rocket launch pads (UNIVERSE.md §4 "Launch pads"): a few glowing pads round the islands (sky.json
// `pads`; in Sendy Universe at their twins, and four of its own, one in every other district: twins.js skyFor). Stand on one and it counts down, 3… 2… 1… Send It!, rumbling and smoking harder each second;
// step off (or jump) before zero and it stops. At zero it blasts you straight up, far faster than you
// could climb (a scripted boost: the camera shakes, a hot trail streams behind), up past the clouds into
// space, where the flight is yours again. The server lets that climb through only because it saw you
// stand on the pad for the countdown (game/meta/pads.mjs); others see you go up, and the pad roar.
//
//   const pads = createPads({ meta, sky, layer, marks });  pads.update(dt, t, reduced);  pads.onMsg(m)
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { P, save } from "../state.js";
import { toast } from "../ui.js";
import { glowColor, neon, toy } from "./mats.js";
import { Chip } from "./sounds.js";
import { smooth } from "../helpers.js";

const DWELL = 3; // s of countdown
const PEAK = 115; // m/s at full blast (the server lets 130 through during a launch)

// the countdown's beeps and the blast, from the same chiptune voices as everything else
Chip.define("padTick", (c, o) => {
  Chip.voice(c, o, { f0: 880, d: 0.16, g: 0.05 });
  Chip.voice(c, o, { type: "triangle", f0: 440, d: 0.2, g: 0.05 });
});
Chip.define("padGo", (c, o) => {
  Chip.voice(c, o, { f0: 1318, f1: 1760, d: 0.25, g: 0.05 });
  Chip.voice(c, o, { type: "triangle", f0: 110, f1: 55, d: 1.2, g: 0.12, curve: "lin" });
  Chip.noise(c, o, { d: 1.4, g: 0.09, hp: 150 });
  Chip.noise(c, o, { at: 0.1, d: 1.0, g: 0.05, hp: 900 });
});
Chip.define("padRumble", (c, o, { k = 0.5 } = {}) => {
  Chip.noise(c, o, { d: 0.5, g: 0.02 + k * 0.05, hp: 90 });
  Chip.voice(c, o, { type: "triangle", f0: 60 + k * 30, f1: 45, d: 0.5, g: 0.04 + k * 0.05 });
});

/** One pad's toy: a squat platform with hazard chevrons, a neon lip, corner beacons and a hologram arrow. */
function padModel(r) {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.25, r + 0.55, 0.35, 40), toy("#1d2719", { rough: 0.5, rim: "#c6f000", rimStrength: 0.4 }));
  base.position.y = 0.175;
  base.receiveShadow = base.castShadow = true;
  const top = new THREE.Mesh(new THREE.CircleGeometry(r, 40).rotateX(-Math.PI / 2), toy("#141a12", { rough: 0.35, rim: "#c6f000", rimStrength: 0.2 }));
  top.position.y = 0.352;
  top.receiveShadow = true;
  // hazard chevrons: eight lime wedges round the middle (one draw call)
  const wedges = [];
  for (let k = 0; k < 8; k++) {
    const sh = new THREE.Shape();
    sh.moveTo(-0.38, 0);
    sh.lineTo(0, 0.42);
    sh.lineTo(0.38, 0);
    sh.lineTo(0.22, 0);
    sh.lineTo(0, 0.24);
    sh.lineTo(-0.22, 0);
    const a = (k / 8) * Math.PI * 2;
    wedges.push(new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2).rotateY(a + Math.PI).translate(Math.sin(a) * r * 0.62, 0.36, Math.cos(a) * r * 0.62));
  }
  const chev = new THREE.Mesh(mergeGeometries(wedges), neon("#c6f000", 1.6));
  const lip = new THREE.Mesh(new THREE.TorusGeometry(r + 0.05, 0.09, 8, 48).rotateX(Math.PI / 2), neon("#c6f000", 3));
  lip.position.y = 0.37;
  const inner = new THREE.Mesh(new THREE.TorusGeometry(r * 0.32, 0.06, 6, 32).rotateX(Math.PI / 2), neon(glowColor("#ff2bd6"), 3));
  inner.position.y = 0.37;
  // four corner posts with blinking beacons (one draw call each)
  const posts = [], bulbs = [];
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4, x = Math.sin(a) * (r + 0.35), z = Math.cos(a) * (r + 0.35);
    posts.push(new THREE.CylinderGeometry(0.09, 0.12, 1.1, 8).translate(x, 0.9, z));
    bulbs.push(new THREE.SphereGeometry(0.17, 12, 8).translate(x, 1.5, z));
  }
  const postMesh = new THREE.Mesh(mergeGeometries(posts), toy("#1d2719", { rough: 0.4 }));
  const beacons = [new THREE.Mesh(mergeGeometries(bulbs), neon(glowColor("#ff2bd6"), 3.2))];
  g.add(postMesh, ...beacons);
  // a hologram arrow pointing up: the pad's meaning at a glance
  const arrow = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.4, 10), neon("#9fe0ff", 1.4, { transparent: true, opacity: 0.55, depthWrite: false }));
  shaft.position.y = 0.7;
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.7, 14), neon("#9fe0ff", 1.6, { transparent: true, opacity: 0.6, depthWrite: false }));
  head.position.y = 1.75;
  arrow.add(shaft, head);
  arrow.position.y = 2.2;
  g.add(base, top, chev, lip, inner, arrow);
  return { group: g, lip, inner, beacons, arrow };
}

export function createPads({ meta, sky, layer, marks = null }) {
  const { scene, player, colliders, fx, labels, avatar, cam, controls, bus } = meta;
  const doc = sky.doc;
  const PD = doc.pads;
  if (!PD?.list?.length) return { update() {}, onMsg() {}, pads: [] };
  const pads = PD.list.map((d) => {
    const [x, y, z] = d.p;
    const model = padModel(PD.r);
    model.group.position.set(x, 0, z);
    model.group.name = `launchpad-${d.id}`;
    scene.add(model.group);
    colliders.disc({ x, z, r: PD.r + 0.2, y, tag: `pad:${d.id}` });
    const el = document.createElement("div");
    el.className = "sky-tag sky-tag-pad";
    el.innerHTML = `<b>🚀 Launch pad</b><small>Stand on it: blast off to space</small>`;
    const label = labels.add({ anchor: new THREE.Vector3(x, 4.6, z), el, far: 46, priority: 1 });
    marks?.add({ x, z, color: "#c6f000", shape: "pad", label: "Launch pad" });
    return { ...d, x, y, z, model, label };
  });

  // the countdown overlay
  const count = document.createElement("div");
  count.className = "sky-count";
  count.setAttribute("role", "status");
  count.setAttribute("aria-live", "assertive");
  layer.append(count);
  const say = (text, cls = "") => {
    count.className = `sky-count on ${cls}`;
    count.textContent = text;
    void count.offsetWidth;
    count.classList.add("pop");
  };
  const hide = () => (count.className = "sky-count");

  const S = { pad: null, t: 0, shown: 0, launch: null, off: false, hinted: Boolean(P.meta3d?.padHint) };
  const jetAt = new THREE.Vector3();

  function onPadNow() {
    if (!player.grounded || player.flying || S.launch) return null;
    for (const p of pads) if ((player.pos.x - p.x) ** 2 + (player.pos.z - p.z) ** 2 <= PD.r * PD.r && Math.abs(player.pos.y - p.y) < 0.25) return p;
    return null;
  }
  function cancel(why) {
    if (!S.pad) return;
    S.pad = null;
    say(why ?? "Countdown off", "off");
    setTimeout(() => !S.pad && !S.launch && hide(), 900);
  }
  function blast() {
    const p = S.pad;
    S.pad = null;
    S.launch = { pad: p, t: 0, top: PD.top };
    say("SEND IT!", "go");
    setTimeout(() => S.launch && hide(), 1400);
    Chip.play("padGo");
    controls.hold("launch");
    player.fly(true);
    player.launch(30);
    const red = document.documentElement.classList.contains("motion-off") || matchMedia("(prefers-reduced-motion: reduce)").matches;
    cam.kick(14, 0.3, red);
    cam.shake(1.1, red);
    fx.liftoff(p.x, p.y, p.z);
    fx.burst(p.x, p.y + 0.3, p.z, 0, 0, true);
    fx.sparks(p.x, p.y + 0.5, p.z, "#c6f000", 36);
    fx.sparks(p.x, p.y + 0.5, p.z, glowColor("#ff2bd6"), 24);
    avatar.squash(0.9);
    bus.emit("padLaunch", { pad: p.id, p: player.pos });
  }

  return {
    pads,
    get launching() {
      return Boolean(S.launch);
    },
    get counting() {
      return S.pad ? Math.max(0, DWELL - S.t) : null;
    },
    /** A server message: someone else's launch (the pad roars where they stood). */
    onMsg(m) {
      if (m.t !== "launch") return;
      const p = pads.find((x) => x.id === m.pad || `u:${x.id}` === m.pad); // (a twin's, in Sendy Universe: the server's u:<id>)
      if (!p) return;
      fx.liftoff(p.x, p.y, p.z);
      fx.sparks(p.x, p.y + 0.5, p.z, "#c6f000", 28);
      Chip.play("padGo", { at: { x: p.x, y: p.y, z: p.z }, ref: 8, range: 90, id: m.pad, tap: false }); // (from that pad: 3D sound)
    },
    update(dt, t, reduced) {
      // the pads idle: the arrow bobs, the lights blink, faster while counting
      for (const p of pads) {
        const hot = S.pad === p ? 1 + S.t : 1;
        p.model.arrow.position.y = 2.2 + (reduced ? 0 : Math.sin(t * 2.4 * hot) * 0.25);
        p.model.arrow.rotation.y = reduced ? 0 : t * 1.2;
        const on = Math.sin(t * 4 * hot + p.x) > 0;
        for (const b of p.model.beacons) b.visible = on || reduced;
      }
      // the launch: full blast, easing off near the top, then the flight is yours
      if (S.launch) {
        const L = S.launch;
        L.t += dt;
        const left = L.top - player.pos.y;
        const v = Math.max(18, Math.min(PEAK * smooth(0, 1.1, L.t + 0.25), PEAK * smooth(0, 170, left)));
        player.launch(v);
        avatar.flameAt(jetAt);
        if (!reduced) {
          fx.jet(jetAt.x, jetAt.y, jetAt.z, 0, -1, 0, 1, 3, true);
          if (L.t < 2.5) cam.shake(0.35 * (1 - L.t / 2.5), false);
        }
        if (left < 6 || L.t > 16 || !player.flying) {
          player.launch(0);
          controls.release("launch");
          S.launch = null;
          hide();
          if (!P.meta3d?.padLanded) {
            P.meta3d = { ...(P.meta3d ?? {}), padLanded: 1 };
            save();
          }
          toast("🌌 Welcome to space! Catch the stars, race the rings, visit the Send Moon. Double-tap Space to float down.", { kind: "gold", ms: 6500 });
        }
        return;
      }
      // standing on a pad: the countdown
      const here = onPadNow();
      // a countdown starts only as you step (or land) on: standing on one as the world opens doesn't count
      if (!here) S.off = true;
      if (here && S.pad !== here && S.off) {
        S.off = false;
        S.pad = here;
        S.t = 0;
        S.shown = 0;
        say("3", "n3");
        Chip.play("padTick");
        Chip.play("padRumble", { k: 0.2 });
      } else if (!here && S.pad) cancel(player.grounded ? "Countdown off: you stepped off" : "Countdown off");
      if (S.pad) {
        S.t += dt;
        const n = Math.ceil(DWELL - S.t);
        if (n !== S.shown && n > 0 && n < 3) {
          S.shown = n;
          say(String(n), `n${n}`);
          Chip.play("padTick");
          Chip.play("padRumble", { k: (3 - n) / 2 });
        }
        if (S.shown === 0) S.shown = 3;
        // smoke from the vents, more each second; a rumble in the camera
        const k = S.t / DWELL;
        if (!reduced) {
          if (Math.random() < dt * (6 + k * 26)) {
            const a = Math.random() * Math.PI * 2;
            fx.puff(S.pad.x + Math.sin(a) * PD.r, S.pad.y + 0.2, S.pad.z + Math.cos(a) * PD.r);
          }
          if (Math.random() < dt * k * 10) fx.dust(S.pad.x + (Math.random() - 0.5) * PD.r, S.pad.y + 0.3, S.pad.z + (Math.random() - 0.5) * PD.r, 2, "#c6f000");
          cam.shake(0.05 + k * 0.35, false);
          if (k > 0.66 && Math.random() < dt * 20) {
            avatar.flameAt(jetAt);
            fx.thrust(jetAt.x, jetAt.y, jetAt.z, false);
          }
        }
        if (S.t >= DWELL) blast();
      }
      // a word the first time you come near one
      if (!S.hinted) {
        for (const p of pads)
          if ((player.pos.x - p.x) ** 2 + (player.pos.z - p.z) ** 2 < 18 * 18) {
            S.hinted = true;
            P.meta3d = { ...(P.meta3d ?? {}), padHint: 1 };
            save();
            toast("🚀 A launch pad! Stand on it for a 3… 2… 1… and it blasts you into space.", { kind: "gold", ms: 5200 });
            break;
          }
      }
    },
    dispose() {
      count.remove();
      for (const p of pads) p.model.group.removeFromParent(), p.label.remove();
    },
  };
}
