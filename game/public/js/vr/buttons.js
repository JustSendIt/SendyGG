// Your controllers' own buttons, worn on your mittens (hands.js): the stick, the two lettered buttons, the ☰ on the left,
// the trigger's lip in front and the grip's bar inside, each where a Quest 3S's controller has it. A press sinks it and
// lights it lime; the stick leans the way you push it. Bare hands have none.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const INK = "#0b2014", CREAM = "#f4f8ee", LIME = "#c6f000";
const CELLS = ["A", "B", "X", "Y", "☰", "○", ""], CELL = 64, PLAIN = CELLS.length - 1; // (the last one is plain: every side, and what has no letter)
/** Every cap's picture in one: its letter, dark on `cap`. */
function sheet(cap) {
  const c = document.createElement("canvas");
  (c.width = CELL * CELLS.length), (c.height = CELL);
  const g = c.getContext("2d");
  (g.fillStyle = cap), g.fillRect(0, 0, c.width, CELL);
  (g.fillStyle = INK), (g.textAlign = "center"), (g.textBaseline = "middle");
  CELLS.forEach((k, i) => {
    if (k === "☰") for (const y of [20, 32, 44]) g.fillRect(i * CELL + 16, y - 3, 32, 6);
    else if (k === "○") (g.strokeStyle = INK), (g.lineWidth = 7), g.beginPath(), g.arc((i + 0.5) * CELL, CELL / 2, 15, 0, 7), g.stroke();
    else (g.font = `900 46px system-ui, sans-serif`), g.fillText(k, (i + 0.5) * CELL, CELL / 2 + 3);
  });
  const t = new THREE.CanvasTexture(c);
  (t.colorSpace = THREE.SRGBColorSpace), (t.anisotropy = 4);
  return t;
}
/** A geometry whose whole surface has cell k's middle or, where flat is given, the letter across its top. */
function celled(g, k, flat = 0) {
  const p = g.attributes.position, uv = g.attributes.uv, n = g.attributes.normal, blank = (CELLS.length - 0.5) / CELLS.length;
  for (let i = 0; i < uv.count; i++) {
    if (flat && n.getY(i) > 0.9) uv.setXY(i, (k + 0.5 + (p.getX(i) / flat) * 0.46) / CELLS.length, 0.5 - (p.getZ(i) / flat) * 0.46);
    else uv.setXY(i, blank, 0.5);
  }
  return g;
}
/** A round cap r across its middle, h high, its edge softened: up is +y. */
const cap = (r, h, k) => celled(mergeGeometries([new THREE.CylinderGeometry(r * 0.88, r, h * 0.3, 28).translate(0, h * 0.85, 0), new THREE.CylinderGeometry(r, r, h * 0.7, 28, 1, true).translate(0, h * 0.35, 0)]), k, r * 0.88);
/** A bar bent round the hand: a slice of a ring, `r` from its middle, `d` thick. */
const lip = (r, d, arc) => celled(new THREE.TorusGeometry(r, d, 10, 22, arc).rotateX(-Math.PI / 2).rotateY((Math.PI - arc) / 2), PLAIN);

let shared = null;
const looks = () =>
  (shared ??= [CREAM, LIME].map((color, lit) => {
    const map = sheet(color);
    return new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: "#ffffff", emissiveIntensity: lit ? 0.75 : 0.22, roughness: 0.5, transparent: true });
  }));

/**
 * Where they are on a Quest 3S's controllers (its own model, "meta-quest-touch-plus-v2": the right one, meters; the left
 * one's its mirror), on a face that tips forward 37 degrees: x to the right, z toward you, from the lower button.
 */
export const FACE = { at: [-0.002, 0.0085, -0.0183], tip: -0.6435, low: [-0.002, 0], high: [-0.0128, -0.0126], stick: [0.0089, -0.0172], menu: [0.0147, 0.0018] };
/** How far the mitten sits back from the real grip, so the buttons on it are where your thumb finds the real ones (and how far over those they are). */
export const BACK = [0, -0.0192, 0.0144], OVER = 0.011;

/** One hand's: side -1 left, 1 right. → { root, set(h, dt) }, h as map.js raw() reads it, `pull` and `squeeze` 0 … 1. */
export function createButtons(side) {
  const [plain, lit] = looks(), root = new THREE.Group(), deck = new THREE.Group(), inner = -side, parts = [];
  // the small dark face they stand on, set in the mitten
  const dark = new THREE.MeshStandardMaterial({ color: INK, roughness: 0.55, transparent: true, emissive: INK, emissiveIntensity: 0.5 });
  const put = (o, x, y, z, order = 9203) => (o.position.set(x, y, z), (o.renderOrder = order), o), on = ([x, z], y = 0) => [side * x, y, z];
  const plate = put(new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), dark), side * -0.001, -0.0055, -0.0065, 9202);
  plate.scale.set(0.0285, 0.0085, 0.0245);
  deck.add(plate);
  deck.rotation.x = FACE.tip;
  deck.position.set(0, FACE.at[1] - BACK[1] + OVER * Math.cos(FACE.tip), FACE.at[2] - BACK[2] + OVER * Math.sin(FACE.tip));
  root.add(deck);
  /** One button: its name, how it's pressed (0 … 1, from h), and which way it goes in. */
  const add = (name, parent, mesh, press, dir) => {
    mesh.name = name;
    const at = mesh.position.clone();
    parent.add(mesh), parts.push({ mesh, press, dir, at, k: 0 });
    return mesh;
  };
  const [low, high] = side < 0 ? ["X", "Y"] : ["A", "B"], down = new THREE.Vector3(0, -0.0028, 0);
  add(low, deck, put(new THREE.Mesh(cap(0.0074, 0.0066, CELLS.indexOf(low)), plain), ...on(FACE.low)), (h) => (h.a ? 1 : 0), down);
  add(high, deck, put(new THREE.Mesh(cap(0.0074, 0.0066, CELLS.indexOf(high)), plain), ...on(FACE.high)), (h) => (h.b ? 1 : 0), down);
  // (the left one's menu button; on the right one it's the headset's own, which no page is told of)
  add("menu", deck, put(new THREE.Mesh(cap(0.0046, 0.004, CELLS.indexOf(side < 0 ? "☰" : "○")), plain), ...on(FACE.menu)), (h) => (h.menu ? 1 : 0), down);
  // the stick: a neck and a dished cap, leaning about its foot
  const stick = put(new THREE.Mesh(mergeGeometries([celled(new THREE.CylinderGeometry(0.0036, 0.0048, 0.008, 14).translate(0, 0.004, 0), PLAIN), celled(new THREE.CylinderGeometry(0.0088, 0.0079, 0.0034, 28).translate(0, 0.0096, 0), PLAIN), celled(new THREE.TorusGeometry(0.0074, 0.0015, 8, 28).rotateX(Math.PI / 2).translate(0, 0.0113, 0), PLAIN)]), plain), ...on(FACE.stick));
  const lean = add("stick", deck, stick, (h) => (h.click ? 1 : 0), down);
  // the trigger, under the face's front edge and a little to the inside, for your first finger; the grip, on the handle's
  // inside for your second (each in a dark bed, so it shows on a mitten of any color, lit or not)
  const pull = new THREE.Group();
  pull.position.set(side * -0.006, -0.012, -0.0145);
  pull.add(put(new THREE.Mesh(lip(0.0262, 0.0082, 1.75), dark), 0, -0.004, 0, 9202));
  deck.add(pull);
  add("trigger", pull, put(new THREE.Mesh(lip(0.0285, 0.0064, 1.55), plain), 0, 0.0015, 0), (h) => h.pull, new THREE.Vector3(0, -0.002, 0.005));
  root.add(put(new THREE.Mesh(new THREE.CapsuleGeometry(0.0092, 0.026, 6, 14).rotateX(Math.PI / 2), dark), inner * 0.0405, 0.012, 0.012, 9202));
  add("grip", root, put(new THREE.Mesh(celled(new THREE.CapsuleGeometry(0.0066, 0.022, 6, 14).rotateX(Math.PI / 2), PLAIN), plain), inner * 0.0455, 0.0165, 0.012), (h) => h.squeeze, new THREE.Vector3(side * 0.0014, -0.001, 0));
  return {
    root,
    set(h, dt) {
      root.visible = !h.hand;
      if (h.hand) return;
      const f = Math.min(1, dt * 30);
      for (const p of parts) {
        const to = p.press(h) || 0;
        p.k += (to - p.k) * f;
        p.mesh.position.copy(p.at).addScaledVector(p.dir, p.k);
        const look = to > 0.15 || (p.mesh === lean && Math.hypot(h.x, h.y) > 0.25) ? lit : plain;
        if (p.mesh.material !== look) p.mesh.material = look;
        p.mesh.userData.lit = look === lit;
      }
      lean.rotation.set(lean.rotation.x + (h.y * 0.42 - lean.rotation.x) * f, 0, lean.rotation.z + (-h.x * 0.42 - lean.rotation.z) * f);
    },
  };
}
