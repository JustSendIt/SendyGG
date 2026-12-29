// The fight's HUD, in the Universe's style (/css/meta-combat.css): your health, stamina and mana in one pill at the
// bottom of the middle band (a posture line under them while it holds something), the numbers that pop off what you
// hit, the lock-on ring over your target, the charge ring at your feet, slow time's blue edge and a hurt's red one.
// Nothing here allocates per frame; a bar writes its style only when it changed.
import { SEE, seeing } from "../../vr/see.js";
import * as THREE from "three";
import { sizeOf } from "../../onpage.js";

const FLOATS = 28;

export function createCombatHud({ meta, layer }) {
  const { scene, camera } = meta;
  const root = document.createElement("div");
  root.className = "cb-vitals";
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", "Health, stamina and mana");
  root.innerHTML = `<div class="cb-bar cb-hp" data-tip="Health"><span></span><b>HP</b><small></small></div>
    <div class="cb-row"><div class="cb-bar cb-st" data-tip="Stamina: rolls, blocks and charged swings spend it"><span></span></div>
    <div class="cb-bar cb-mp" data-tip="Mana: wands and staffs spend it"><span></span></div></div>
    <div class="cb-bar cb-po" data-tip="Posture: blocks fill it; full, your guard breaks"><span></span></div>`;
  layer.append(root);
  const bar = (sel) => ({ el: root.querySelector(sel), fill: root.querySelector(`${sel} > span`), txt: root.querySelector(`${sel} > small`), k: -1, s: "" });
  const hp = bar(".cb-hp"), st = bar(".cb-st"), mp = bar(".cb-mp"), po = bar(".cb-po");
  function setBar(b, k, text) {
    k = Math.max(0, Math.min(1, k));
    const q = Math.round(k * 200) / 200;
    if (q !== b.k) (b.k = q), (b.fill.style.transform = `scaleX(${q})`);
    if (b.txt && text !== b.s) (b.s = text), (b.txt.textContent = text);
  }
  const edge = document.createElement("div");
  edge.className = "cb-slow";
  edge.hidden = true;
  const hurt = document.createElement("div");
  hurt.className = "cb-hurt";
  layer.append(edge, hurt);

  // numbers that pop off a hit and rise
  const floats = [];
  for (let i = 0; i < FLOATS; i++) {
    const el = document.createElement("div");
    el.className = "cb-float";
    el.hidden = true;
    layer.append(el);
    floats.push({ el, x: 0, y: 0, z: 0, age: 1, life: 1, sx: NaN, sy: NaN });
  }
  let nextFloat = 0;
  function floatText(x, y, z, msg, color = "#ffffff", cls = "") {
    const f = floats[nextFloat];
    nextFloat = (nextFloat + 1) % FLOATS;
    f.x = x + (Math.random() - 0.5) * 0.3;
    f.y = y;
    f.z = z;
    f.age = 0;
    f.life = cls === "crit" || cls === "heavy" ? 1.1 : 0.85;
    f.el.className = cls ? `cb-float ${cls}` : "cb-float";
    f.el.textContent = msg;
    f.el.style.color = color;
    f.el.style.opacity = "0"; // (seen from its first placed frame: never in the corner)
    f.el.hidden = false;
  }
  const V = new THREE.Vector3();
  function updateFloats(dt) {
    const { w, h } = sizeOf(layer);
    for (const f of floats) {
      if (f.age >= f.life) continue;
      f.age += dt;
      if (f.age >= f.life) {
        f.el.hidden = true;
        continue;
      }
      (f.el._at ??= new THREE.Vector3()).set(f.x, f.y + f.age * 1.1, f.z); // (right there, in VR: vr/floats.js)
      V.copy(f.el._at).project(seeing(camera));
      if (V.z > 1 || Math.abs(V.x) > 1.2 || Math.abs(V.y) > 1.2) {
        f.el.style.opacity = "0";
        continue;
      }
      const px = Math.round((V.x * 0.5 + 0.5) * w), py = Math.round((-V.y * 0.5 + 0.5) * h);
      f.el.style.transform = `translate(${px}px, ${py}px) translate(-50%, -100%) scale(${f.age < 0.12 ? 0.7 + f.age * 2.5 : 1})`;
      f.el.style.opacity = String(Math.min(1, 2.4 * (1 - f.age / f.life)));
    }
  }

  // the lock-on ring, and the charge ring at your feet
  const neonMat = (color, opacity) => {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.8), transparent: true, opacity, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    m.name = "Neon_combat";
    return m;
  };
  const lock = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.05, 6, 32), neonMat("#ff4a6a", 0.9));
  lock.rotation.x = Math.PI / 2;
  lock.visible = false;
  lock.renderOrder = 5;
  const charge = new THREE.Mesh(new THREE.RingGeometry(0.78, 0.9, 40).rotateX(-Math.PI / 2), neonMat("#f4f6f0", 0));
  charge.visible = false;
  charge.renderOrder = 4;
  scene.add(lock, charge);

  let hurtT = 0;
  return {
    floatText,
    vitals({ hp: h, maxHp, stamina, mana, posture, postureMax, stunned, endless }) {
      setBar(hp, h / maxHp, `${Math.ceil(h)} / ${Math.round(maxHp)}`);
      setBar(st, stamina / 100);
      setBar(mp, endless ? 1 : mana / 100);
      if (mp.el.classList.contains("endless") !== Boolean(endless)) mp.el.classList.toggle("endless", Boolean(endless));
      setBar(po, posture / postureMax);
      const show = posture > 0.5 || stunned;
      if (po.el.classList.contains("on") !== show) po.el.classList.toggle("on", show);
      root.classList.toggle("low", h / maxHp < 0.25);
    },
    lockOn(at, t) {
      lock.visible = Boolean(at);
      if (!at) return;
      lock.position.set(at.x, at.y, at.z);
      lock.scale.setScalar(1 + Math.sin(t * 8.3) * 0.08);
    },
    charge(on, x, y, z, lv) {
      charge.visible = on;
      if (!on) return;
      charge.position.set(x, y + 0.06, z);
      charge.scale.setScalar(0.6 + lv * 0.9);
      charge.material.opacity = 0.35 + 0.5 * lv;
      charge.material.color.set(lv >= 1 ? "#ffe14a" : "#f4f6f0").multiplyScalar(1.8);
    },
    slow(on) {
      if (edge.hidden === on) (edge.hidden = !on), (SEE.rim.cold = on);
    },
    hurt(frac) {
      hurtT = Math.min(0.85, Math.max(0.25, 0.25 + frac * 1.6));
      hurt.style.opacity = String(hurtT);
      Object.assign(SEE.rim, { hurt: Math.max(SEE.rim.hurt, hurtT), from: null });
    },
    update(dt) {
      updateFloats(dt);
      if (hurtT > 0) {
        hurtT = Math.max(0, hurtT - dt * 2.2);
        hurt.style.opacity = String(hurtT);
      }
    },
    flashMana() {
      mp.el.classList.remove("empty");
      void mp.el.offsetWidth;
      mp.el.classList.add("empty");
    },
    els: { root, edge, hurt },
    dispose() {
      SEE.rim.cold = false;
      root.remove();
      edge.remove();
      hurt.remove();
      for (const f of floats) f.el.remove();
      scene.remove(lock, charge);
    },
  };
}
