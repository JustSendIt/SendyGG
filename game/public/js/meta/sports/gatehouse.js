// A stadium's gates in full (venue.js): where the seats part, the way the teams walk out. A dark portal with a lit tunnel
// running down behind it, a lintel over it, and above that a wall as high as the stands carrying a big screen with the
// match's score on it, live.
//
//   const G = createGates(R, { wallH })   → { group, board(model), dispose }   (model: engine/broadcast.js bugOf)
//   `R`: the bowl's rounds (venue.js roundsOf). Gates over 14 m wide are a side left open on purpose: no gatehouse.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** The gaps in the seats at half their depth: [first place, last place] round the bowl, each under `most` m wide. */
export function gapsOf(R, most = 14) {
  const d = R.b.depth / 2, shut = (i) => !R.open((((i % R.n) + R.n) % R.n) + 0.5, d), out = [];
  for (let i = 0; i < R.n; i++) {
    if (!shut(i) || shut(i - 1)) continue;
    let j = i, w = 0;
    while (shut(j) && j - i < R.n) {
      const a = R.at(j, d), b = R.at(j + 1, d);
      (w += Math.hypot(b[0] - a[0], b[1] - a[1])), j++;
    }
    if (w > 1.5 && w <= most) out.push({ from: i, to: j, w });
  }
  return out;
}

const W = 1024, H = 512;
function drawBoard(c, m) {
  c.fillStyle = "#04100a";
  c.fillRect(0, 0, W, H);
  // a slow slant of brighter lamps behind it all
  for (let i = -2; i < 9; i++) {
    c.fillStyle = i % 2 ? "rgba(158,232,31,0.05)" : "rgba(158,232,31,0.1)";
    c.beginPath(), c.moveTo(i * 160, H), c.lineTo(i * 160 + 80, H), c.lineTo(i * 160 + 280, 0), c.lineTo(i * 160 + 200, 0), c.fill();
  }
  c.textAlign = "center", c.textBaseline = "middle";
  const text = (s, x, y, px, col, most = 440) => ((c.font = `${px}px "Luckiest Guy", Rubik, sans-serif`), (c.fillStyle = col), c.fillText(s, x, y, most));
  if (!m) {
    text("SEND SPORTS", W / 2, 215, 140, "#c6f000", 940);
    text("JUST SEND IT", W / 2, 350, 84, "#f7faf4", 900);
    return;
  }
  m.sides.slice(0, 2).forEach((s, i) => {
    const x = i ? 768 : 256;
    (c.fillStyle = i ? "#f7faf4" : "#1f9447"), c.fillRect(x - 190, 118, 380, 10); // (home in green, away in white: the kits)
    text(String(s.name).toUpperCase(), x, 76, 68, "#f7faf4", 400);
    text(String(s.score), x, 265, 230, "#c6f000", 380);
  });
  (c.fillStyle = "#c6f000"), c.fillRect(0, 398, W, H - 398);
  text([m.clock, m.period].filter(Boolean).join("   ").toUpperCase() || "SEND SPORTS", W / 2, 460, 82, "#07130a", 960);
}

export function createGates(R, { wallH }) {
  const group = new THREE.Group(), b = R.b, cv = document.createElement("canvas"), c = cv.getContext("2d");
  (cv.width = W), (cv.height = H);
  const tex = new THREE.CanvasTexture(cv);
  (tex.colorSpace = THREE.SRGBColorSpace), (tex.anisotropy = 8);
  let shown = null, last = null;
  const paint = () => (drawBoard(c, last), (tex.needsUpdate = true));
  paint();
  document.fonts?.load?.(`64px "Luckiest Guy"`).then(paint, () => {});

  const stone = [], dark = [], mat = [], lights = [], screens = [], steel = [];
  const box = (list, F, w, h, d, x, y, z) => list.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z).applyMatrix4(F));
  for (const gap of gapsOf(R)) {
    // the gap's own frame at the field's edge: x along it, z out into the stands
    const p = R.at(gap.from, 0), q = R.at(gap.to, 0), mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], hw = Math.hypot(q[0] - p[0], q[1] - p[1]) / 2;
    const n = R.at((gap.from + gap.to) / 2, 0), F = new THREE.Matrix4().makeRotationY(Math.atan2(n[2], n[3])).setPosition(mid[0], 0, mid[1]);
    // the way out runs between the stands to a wall in line with the one behind the top row
    const back = b.depth, a = R.at(gap.from, back), e = R.at(gap.to, back), half = Math.hypot(e[0] - a[0], e[1] - a[1]) / 2 + 0.25;
    const door = Math.min(half * 0.62, 2.4), dh = Math.min(3.4, wallH * 0.36), depth = 9;
    // the wall: two flanks, a lintel, the face over it
    for (const s of [-1, 1]) box(stone, F, half - door, dh, 0.6, s * (door + (half - door) / 2), dh / 2, back + 0.3);
    box(stone, F, half * 2, wallH - dh, 0.6, 0, dh + (wallH - dh) / 2, back + 0.3);
    // the portal's frame stands proud of it
    for (const s of [-1, 1]) box(steel, F, 0.28, dh + 0.14, 0.9, s * (door + 0.12), dh / 2, back + 0.1);
    box(steel, F, door * 2 + 0.52, 0.3, 0.9, 0, dh + 0.1, back + 0.1);
    box(lights, F, door * 2 - 0.1, 0.05, 0.05, 0, dh - 0.09, back - 0.22);
    // the tunnel: walls, a roof and a floor, a strip of light down each side
    for (const s of [-1, 1]) {
      box(dark, F, 0.2, dh, depth, s * (door + 0.1), dh / 2, back + depth / 2);
      box(lights, F, 0.05, 0.07, depth - 1, s * (door - 0.04), dh * 0.78, back + depth / 2 + 0.4);
    }
    box(dark, F, door * 2, 0.2, depth, 0, dh + 0.1, back + depth / 2);
    box(mat, F, hw * 2 - 0.5, 0.06, depth + back, 0, 0.03, (depth + back) / 2);
    // (a line of light along the foot of each side, all the way in)
    for (const s of [-1, 1]) box(lights, F, 0.05, 0.05, back - 0.6, s * (hw - 0.3), 0.12, back / 2 + 0.2);
    box(dark, F, door * 2, dh, 0.2, 0, dh / 2, back + depth);
    // the screen, in a dark case a hand proud of the wall
    const room = wallH - dh - 2.6, sw = Math.min(half * 2 - 0.7, room * 1.9), sh = Math.min(sw / 2, room);
    if (sw > 2 && sh > 1) {
      const y = wallH - 1.9 - sh / 2;
      box(steel, F, sw + 0.3, sh + 0.3, 0.26, 0, y, back - 0.1);
      screens.push(new THREE.PlaneGeometry(sw, sh).rotateY(Math.PI).translate(0, y, back - 0.24).applyMatrix4(F));
    }
  }
  const add = (geos, mat, name) => {
    if (!geos.length) return;
    const m = new THREE.Mesh(mergeGeometries(geos), mat);
    (m.name = name), (m.receiveShadow = true), group.add(m);
  };
  add(stone, new THREE.MeshStandardMaterial({ color: "#25382b", roughness: 0.6, metalness: 0.15 }), "gate-wall");
  add(steel, new THREE.MeshStandardMaterial({ color: "#10180f", roughness: 0.35, metalness: 0.7 }), "gate-frame");
  add(dark, new THREE.MeshStandardMaterial({ color: "#39463d", roughness: 0.85 }), "gate-tunnel");
  add(mat, new THREE.MeshStandardMaterial({ color: "#2f7d38", roughness: 0.95 }), "gate-mat");
  add(lights, new THREE.MeshBasicMaterial({ color: new THREE.Color("#eaffb0").multiplyScalar(2.2) }), "gate-lights");
  add(screens, new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.35, 1.35, 1.35) }), "gate-screen");
  return {
    group,
    /** The screens' picture (the scoreboard over an indoor ground shows it too: hall.js). */
    tex,
    /** The match on the screens (null: the ground's own name card); drawn again only when a word of it changes. */
    board(m) {
      const key = m ? JSON.stringify([m.sides, m.clock, m.period]) : null;
      if (key === shown) return;
      (shown = key), (last = m), paint();
    },
    dispose() {
      tex.dispose();
    },
  };
}
