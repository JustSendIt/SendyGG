// Send Royale's jetpack (owner, 2026-12-27: "make the mechanics work like flying in the Sendy Universe with double space
// to activate flying with a jet pack"). It is the Universe's own flight (player.js): a double-tap of jump lifts off, jump
// held climbs, S (⤓, B) comes down, Shift and nitro go faster, let go and you hang there, sinking a little, both hands
// free to aim; a double-tap again, or an empty tank, and you float down. All this does is lend it to whoever wears a
// jetpack (layout.noFly), keep its tank, say how, and hang the pack on every back that has one.
//
//   const jet = createJetpack({ meta, S, H, brief, low })
//   jet.step(dt, t, { can, stands, hide })   once a frame: can you fly here; are you on something the tank refills on; its
//     gauge out of the way (riding: the vehicle's is there)
//   jet.told(fuel)                     the server's word on the tank → what to believe
//   jet.wear(avatar, { fly, nitro }, dt, t)   the pack on someone's back this frame
// (the tank's own rule, and its numbers: arsenal.js; what the server lets it do: meta/royale-match.mjs move)
import * as THREE from "three";
import { ITEMS, tank } from "./arsenal.js";
import { gearModel } from "./gear3d.js";
import { haptic } from "./haptics.js";
import { measureBody } from "../ski/wear.js";
import { Chip } from "../sounds.js";

export const JET = ITEMS.jetpack;
const LOW = 3; // s left: it warns you
const TRUST = 1.5; // s the page's tank and the server's may differ (its word is a trip old) before the server's is taken

/* ---------- the pack on a back ---------- */
let flameGeo = null;
/** A flame: a soft cone, bright at the nozzle, gone at its tip. */
function flame() {
  if (!flameGeo) {
    flameGeo = new THREE.ConeGeometry(0.075, 0.6, 12, 4, true).rotateX(Math.PI).translate(0, -0.3, 0);
    const P = flameGeo.attributes.position, C = new Float32Array(P.count * 3), a = new THREE.Color("#fff3c4"), b = new THREE.Color("#ff8a1e"), c = new THREE.Color();
    for (let i = 0; i < P.count; i++) { const k = -P.getY(i) / 0.6; c.copy(a).lerp(b, Math.min(1, k * 1.8)).multiplyScalar((1 - k) ** 1.4); C.set([c.r, c.g, c.b], i * 3); }
    flameGeo.setAttribute("color", new THREE.BufferAttribute(C, 3));
  }
  const m = new THREE.Mesh(flameGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  m.visible = false;
  return m;
}
function createPack(avatar, low) {
  const pack = new THREE.Group(), flames = [-1, 1].map((s) => { const f = flame(); f.position.set(s * 0.13, 0.03, 0); pack.add(f); return f; });
  pack.name = "jetpack";
  pack.add(gearModel("item", "jetpack", { low }));
  const hid = [];
  let model = null, k = 0;
  /** Onto this Sendling's back, its size (what they wear there steps aside while it's on: nothing of theirs changes). */
  function fit() {
    model = avatar.model;
    pack.removeFromParent();
    const F = model && measureBody(avatar);
    if (F) {
      const u = 1 / F.unit, size = Math.max(0.65, Math.min(1.35, (F.H * F.unit) / 1.25)) * u, y = F.y0 + F.H * 0.52;
      const back = F.Q(Math.PI, y, 0), n = F.N(Math.PI, y).setY(0).normalize();
      pack.position.copy(back).addScaledVector(n, 0.12 * size);
      pack.position.y -= 0.3 * size;
      pack.scale.setScalar(size);
      F.node.add(pack);
    } else {
      pack.position.set(0, 0.45, -0.5), pack.scale.setScalar(1);
      avatar.root.add(pack);
    }
    for (const c of avatar.attach?.back?.children ?? []) if (c.visible) (c.visible = false), hid.push(c);
  }
  return {
    update({ fly, nitro }, dt, t, still) {
      if (avatar.model !== model) fit();
      k += ((fly ? (nitro ? 1.7 : 1) : 0) - k) * Math.min(1, dt * 12);
      flames.forEach((f, i) => {
        f.visible = k > 0.04;
        const w = still ? 1 : 1 + 0.16 * Math.sin(t * 47 + i * 2.1) + 0.1 * Math.sin(t * 83 + i);
        f.scale.set(0.8 + 0.25 * k, k * w, 0.8 + 0.25 * k);
      });
    },
    dispose() {
      pack.removeFromParent();
      for (const f of flames) f.material.dispose();
      for (const c of hid) c.visible = true;
    },
  };
}

/* ---------- its sounds ---------- */
// on your back (two buckles and a breath of gas), the tank low (a soft double beep), run dry (a cough and a sigh)
Chip.define("royalePack", (c, o) => {
  for (const at of [0, 0.13]) Chip.noise(c, o, { at, d: 0.05, g: 0.05, hp: 2200 }), Chip.voice(c, o, { type: "triangle", f0: 880, f1: 520, at, d: 0.05, g: 0.05 });
  Chip.noise(c, o, { at: 0.26, d: 0.4, g: 0.03, hp: 1400 });
  Chip.voice(c, o, { f0: 392, f1: 784, at: 0.28, d: 0.26, g: 0.04 });
});
Chip.define("royaleFuel", (c, o) => { for (const at of [0, 0.09]) Chip.voice(c, o, { type: "triangle", f0: 740, f1: 740, at, d: 0.06, g: 0.045 }); });
Chip.define("royaleSputter", (c, o) => {
  for (const at of [0, 0.11, 0.2]) Chip.noise(c, o, { at, d: 0.06, g: 0.06, hp: 260 }), Chip.voice(c, o, { type: "triangle", f0: 130, f1: 70, at, d: 0.07, g: 0.07 });
  Chip.noise(c, o, { at: 0.3, d: 0.5, g: 0.025, hp: 900 });
});

/* ---------- yours ---------- */
export function createJetpack({ meta, S, H, brief, low = false }) {
  const { player, layout, bus } = meta, packs = new Map(), still = matchMedia("(prefers-reduced-motion: reduce)");
  let idle = 9, had = false, flown = false, beepAt = 0, full = true;
  const st = () => meta.controls?.state ?? {};
  const key = () => (st().touch ? "⤒" : st().pad ? "A" : "Space");
  const down = () => (st().touch ? "⤓" : st().pad ? "B" : "S");
  // asked for with too little in it: it says why
  bus.on("flyNot", () => {
    if (S.me.jet == null || S.phase !== "match" || player.state.ride) return;
    Chip.play("notReady");
    brief(player.grounded ? "Jetpack refilling…" : "Land to refill your jetpack", 1400);
  });
  bus.on("flyStart", () => {
    if (S.me.jet == null || flown) return;
    flown = true;
    brief(`${key()} up · ${down()} down · ${key()} ×2 stops`, 4500);
  });

  return {
    step(dt, t, { can, stands, hide = false }) {
      const me = S.me, on = me.jet != null && me.alive;
      if (on && !had) brief(`🚀 Jetpack on!<small>${key()} twice to fly</small>`, 5000), Chip.play("royalePack");
      had = on;
      let flying = player.flying;
      if (flying && (!can || !on || me.jet <= JET.reserve)) {
        player.fly(false);
        flying = false;
        if (on && can) Chip.play("royaleSputter"), haptic("land", 0.8, true), brief("Out of fuel: land to refill", 2200);
      }
      layout.noFly = !(on && can && (flying || me.jet >= JET.start));
      if (!on) return H.jet(null);
      const f = me.jet;
      me.jet = tank(f, dt, { flying, stands, idle });
      idle = flying ? 0 : idle + dt;
      if (flying) {
        S.burned += f - me.jet; // (told with the next move: the server burns what you did)
        if (me.jet < LOW && t - beepAt > (me.jet < 1.5 ? 0.35 : 0.7)) (beepAt = t), Chip.play("royaleFuel"), haptic("step", 0.7, true);
      }
      const isFull = me.jet >= JET.fuel;
      if (isFull && !full) Chip.play("nitroReady");
      full = isFull;
      const s = Math.max(0, me.jet - JET.reserve);
      if (hide) return H.jet(null);
      H.jet({
        k: me.jet / JET.fuel,
        left: Math.ceil(s),
        state: flying ? (me.jet < LOW ? "low" : "fly") : me.jet >= JET.start ? "ready" : stands ? "fill" : "empty",
        word: flying ? `${Math.ceil(s)} s` : me.jet >= JET.start ? `${key()} ×2: fly` : stands ? "Refilling" : "Land to refill",
      });
    },
    told(fuel) {
      const mine = S.me.jet;
      if (fuel == null || mine == null) return fuel;
      return player.flying ? Math.min(mine, fuel) : Math.abs(mine - fuel) > TRUST ? fuel : mine;
    },
    wear(avatar, how, dt, t) {
      if (!avatar) return;
      let p = packs.get(avatar);
      if (!how) return void (p && (p.dispose(), packs.delete(avatar)));
      if (!p) packs.set(avatar, (p = createPack(avatar, low)));
      p.seen = t;
      p.update(how, dt, t, still.matches);
    },
    /** Packs whose wearer is gone (out of sight, out of the match). */
    sweep(t) { for (const [a, p] of packs) if (t - p.seen > 1.5) p.dispose(), packs.delete(a); },
    get packs() { return packs.size; },
  };
}
