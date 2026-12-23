// Send Royale Arenas' wear and tear (arena3d.js): what makes a map look lived in and fought over, all drawn in code.
//   grime      a dark wash up the foot of every wall and crate that stands on a floor, and a soft contact shadow out
//              across the floor from it (one mesh, one gradient texture)
//   decals     weathered Sendy posters, signs and spray tags on the big walls people pass (one mesh, one atlas): SEND
//              IT, FULL SEND, the Sendy Universe billboard, the Arenas' own poster, a "Senders only" hazard sign, NO
//              CAMPING, a GG tag, sendy.gg. Picked from the map's id, so every player sees the same walls.
// Nothing per frame. Fewer decals on a phone.
import * as THREE from "three";

const h01 = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const hashStr = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 100003; return h; };

// ---- the textures ----
/** clean: a swept floor indoors: the soft shadow of a corner, no rain or scuffs. */
function grimeTexture(clean = false) {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 128, 0, 0); // (v 0, the wall's foot, is the canvas's bottom)
  grad.addColorStop(0, clean ? "rgba(14,11,8,0.4)" : "rgba(14,11,8,0.62)");
  grad.addColorStop(0.35, clean ? "rgba(14,11,8,0.13)" : "rgba(14,11,8,0.3)");
  grad.addColorStop(1, "rgba(14,11,8,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  // streaks and blots: rain run-off and scuffs
  for (let i = 0; i < (clean ? 0 : 46); i++) {
    const x = h01(i, 1) * 128, w = 1 + h01(i, 2) * 3, top = 40 + h01(i, 3) * 80;
    g.fillStyle = `rgba(14,11,8,${0.08 + h01(i, 4) * 0.16})`;
    g.fillRect(x, 128 - top, w, top);
  }
  for (let i = 0; i < (clean ? 0 : 90); i++) {
    g.fillStyle = `rgba(14,11,8,${0.1 + h01(i, 5) * 0.2})`;
    g.beginPath();
    g.arc(h01(i, 6) * 128, 128 - h01(i, 7) ** 2 * 70, 0.6 + h01(i, 8) * 2.4, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const CW = 512, CH = 256; // a cell: 2:1, 2 across, 4 down
const LIME = "#c6f432", INK = "#14161a", GOLD = "#e8c46a", PEARL = "#f4f1ea", PINK = "#ff4fa0";
function font(px, disp) { return `${px}px ${disp}`; }
/** Paint the atlas's eight designs; `disp` the page's display font. */
function paintAtlas(g, disp) {
  g.clearRect(0, 0, CW * 2, CH * 4);
  const cells = [sendIt, fullSend, universe, arenasPoster, sendersOnly, noCamping, ggTag, sendyGG];
  cells.forEach((draw, i) => {
    g.save();
    g.translate((i % 2) * CW, Math.floor(i / 2) * CH);
    g.beginPath(); g.rect(0, 0, CW, CH); g.clip();
    draw(g, disp, i);
    wear(g, i);
    g.restore();
  });
}
function drips(g, color, x0, x1, y, n, seed) {
  g.fillStyle = color;
  for (let k = 0; k < n; k++) {
    const x = x0 + h01(seed, k) * (x1 - x0), len = 10 + h01(k, seed) * 46, w = 2 + h01(seed + k, 3) * 3;
    g.fillRect(x, y, w, len);
    g.beginPath(); g.arc(x + w / 2, y + len, w * 0.8, 0, Math.PI * 2); g.fill();
  }
}
function sprayText(g, text, x, y, px, disp, fill, edge, tilt = -0.06) {
  g.save();
  g.translate(x, y); g.rotate(tilt);
  g.font = font(px, disp); g.textAlign = "center"; g.textBaseline = "middle";
  g.lineJoin = "round"; g.lineWidth = px * 0.16; g.strokeStyle = edge; g.strokeText(text, 0, 0);
  g.fillStyle = fill; g.fillText(text, 0, 0);
  g.restore();
}
function sendIt(g, disp) {
  // overspray haze, the tag, its drips
  g.fillStyle = "rgba(198,244,50,0.12)";
  g.beginPath(); g.ellipse(CW / 2, CH / 2, 230, 92, -0.06, 0, Math.PI * 2); g.fill();
  drips(g, "rgba(198,244,50,0.85)", 90, 420, 160, 9, 11);
  sprayText(g, "SEND IT", CW / 2, CH / 2, 118, disp, LIME, INK);
}
function fullSend(g, disp) {
  // a stencil: the rocket and the words, sprayed black
  g.fillStyle = "rgba(16,16,18,0.88)";
  g.save(); g.translate(96, 128); g.rotate(-0.5);
  g.beginPath(); g.moveTo(0, -78); g.quadraticCurveTo(34, -30, 26, 40); g.lineTo(-26, 40); g.quadraticCurveTo(-34, -30, 0, -78); g.fill();
  g.beginPath(); g.moveTo(-26, 18); g.lineTo(-48, 58); g.lineTo(-22, 46); g.fill();
  g.beginPath(); g.moveTo(26, 18); g.lineTo(48, 58); g.lineTo(22, 46); g.fill();
  g.globalCompositeOperation = "destination-out";
  g.beginPath(); g.arc(0, -18, 11, 0, Math.PI * 2); g.fill();
  g.globalCompositeOperation = "source-over";
  g.fillStyle = "rgba(255,120,40,0.85)";
  g.beginPath(); g.moveTo(-14, 46); g.lineTo(0, 96); g.lineTo(14, 46); g.fill();
  g.restore();
  g.fillStyle = "rgba(16,16,18,0.9)";
  g.font = font(84, disp); g.textAlign = "left"; g.textBaseline = "middle";
  g.fillText("FULL", 178, 88); g.fillText("SEND", 178, 172);
  drips(g, "rgba(16,16,18,0.7)", 180, 440, 205, 6, 23);
}
function sendling(g, x, y, s) {
  // a Sendling: the lime egg, its dark cone cap, two eyes
  g.fillStyle = LIME;
  g.beginPath(); g.ellipse(x, y, 34 * s, 44 * s, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = INK;
  g.beginPath(); g.moveTo(x - 30 * s, y - 22 * s); g.quadraticCurveTo(x, y - 40 * s, x + 30 * s, y - 22 * s); g.lineTo(x, y - 62 * s); g.fill();
  g.beginPath(); g.ellipse(x - 11 * s, y - 2 * s, 5 * s, 8 * s, 0, 0, Math.PI * 2); g.ellipse(x + 11 * s, y - 2 * s, 5 * s, 8 * s, 0, 0, Math.PI * 2); g.fill();
}
function panel(g, bg, edge) {
  g.fillStyle = bg; g.fillRect(6, 6, CW - 12, CH - 12);
  g.strokeStyle = edge; g.lineWidth = 6; g.strokeRect(12, 12, CW - 24, CH - 24);
}
function universe(g, disp) {
  panel(g, "#151a2e", GOLD);
  const sky = g.createLinearGradient(0, 20, 0, 236);
  sky.addColorStop(0, "#23305a"); sky.addColorStop(1, "#151a2e");
  g.fillStyle = sky; g.fillRect(18, 18, CW - 36, CH - 36);
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(244,241,234,${0.3 + h01(i, 9) * 0.6})`; g.fillRect(20 + h01(i, 10) * 470, 20 + h01(i, 11) * 210, 2, 2); }
  sendling(g, 110, 140, 1.5);
  g.fillStyle = PEARL; g.font = font(54, disp); g.textAlign = "left"; g.textBaseline = "alphabetic";
  g.fillText("SENDY", 200, 118); g.fillText("UNIVERSE", 200, 172);
  g.fillStyle = PINK; g.fillRect(200, 190, 150, 6); // (pink: the accent only)
  g.fillStyle = GOLD; g.font = font(24, disp); g.fillText("one world · every game", 200, 222);
}
function arenasPoster(g, disp) {
  panel(g, "#0f1012", GOLD);
  g.strokeStyle = LIME; g.lineWidth = 7;
  g.beginPath(); g.arc(120, 128, 70, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.moveTo(120, 40); g.lineTo(120, 92); g.moveTo(120, 164); g.lineTo(120, 216); g.moveTo(32, 128); g.lineTo(84, 128); g.moveTo(156, 128); g.lineTo(208, 128); g.stroke();
  g.fillStyle = LIME; g.beginPath(); g.arc(120, 128, 8, 0, Math.PI * 2); g.fill();
  g.fillStyle = GOLD; g.font = font(50, disp); g.textAlign = "left"; g.textBaseline = "alphabetic";
  g.fillText("SEND ROYALE", 226, 104);
  g.fillStyle = PEARL; g.font = font(64, disp); g.fillText("ARENAS", 226, 170);
  g.fillStyle = "#9aa0a8"; g.font = font(26, disp); g.fillText("five a side · ten maps", 226, 214);
}
function sendersOnly(g, disp) {
  g.fillStyle = "#f2c230"; g.fillRect(6, 6, CW - 12, CH - 12);
  g.save(); g.beginPath(); g.rect(6, 6, CW - 12, CH - 12); g.rect(34, 34, CW - 68, CH - 68); g.clip("evenodd");
  g.fillStyle = INK;
  for (let x = -CH; x < CW; x += 40) { g.beginPath(); g.moveTo(x, CH); g.lineTo(x + 20, CH); g.lineTo(x + 20 + CH, 0); g.lineTo(x + CH, 0); g.fill(); }
  g.restore();
  g.fillStyle = INK; g.font = font(30, disp); g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("AUTHORIZED", CW / 2, 92);
  g.font = font(62, disp); g.fillText("SENDERS ONLY", CW / 2, 150);
}
function noCamping(g, disp) {
  panel(g, "#eceae4", "#2a2c30");
  g.fillStyle = INK; // a tent
  g.beginPath(); g.moveTo(70, 170); g.lineTo(128, 82); g.lineTo(186, 170); g.fill();
  g.fillStyle = "#eceae4"; g.beginPath(); g.moveTo(116, 170); g.lineTo(128, 128); g.lineTo(140, 170); g.fill();
  g.strokeStyle = "#d42a2a"; g.lineWidth = 14;
  g.beginPath(); g.arc(128, 128, 74, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.moveTo(76, 76); g.lineTo(180, 180); g.stroke();
  g.fillStyle = INK; g.font = font(58, disp); g.textAlign = "left"; g.textBaseline = "middle";
  g.fillText("NO", 236, 96); g.fillText("CAMPING", 236, 160);
}
function ggTag(g, disp) {
  g.fillStyle = "rgba(244,241,234,0.1)";
  g.beginPath(); g.ellipse(200, 128, 160, 100, 0, 0, Math.PI * 2); g.fill();
  sprayText(g, "GG", 200, 132, 150, disp, PEARL, INK, 0.08);
  g.strokeStyle = LIME; g.lineWidth = 6;
  g.beginPath(); g.arc(200, 132, 112, 0.4, 2.6); g.stroke();
  sendling(g, 410, 150, 1.1);
  drips(g, "rgba(244,241,234,0.75)", 110, 290, 190, 6, 41);
}
function sendyGG(g, disp) {
  g.fillStyle = "rgba(16,16,18,0.86)";
  g.font = font(96, disp); g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("SENDY.GG", CW / 2, 112);
  g.fillStyle = LIME; g.fillRect(70, 170, CW - 140, 14);
  drips(g, "rgba(198,244,50,0.8)", 80, 430, 184, 7, 53);
}
/** Weather a cell: worn flecks out of the paint, a corner torn off a printed one, the sun's fade. */
function wear(g, i) {
  g.globalCompositeOperation = "destination-out";
  for (let k = 0; k < 260; k++) {
    g.fillStyle = `rgba(0,0,0,${0.25 + h01(i, k) * 0.6})`;
    g.beginPath(); g.arc(h01(k, i + 1) * CW, h01(k + 7, i) * CH, 0.8 + h01(k, i + 2) * 3.2, 0, Math.PI * 2); g.fill();
  }
  if ([2, 3, 4, 5].includes(i)) { // (printed ones: a corner torn away)
    const cx = h01(i, 3) > 0.5 ? CW : 0, cy = h01(i, 4) > 0.5 ? CH : 0, r = 30 + h01(i, 5) * 40;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(Math.abs(cx - r * 1.4), cy); g.lineTo(cx, Math.abs(cy - r)); g.fill();
  }
  g.globalCompositeOperation = "source-atop";
  g.fillStyle = "rgba(120,110,90,0.14)"; g.fillRect(0, 0, CW, CH);
  g.globalCompositeOperation = "source-over";
}

// ---- placing them ----
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
/** A box's side: its middle on the face, the way out, its length along, the axis along (x or z). */
function sideOf(o, [nx, nz]) {
  if (nx) return { x: nx > 0 ? o.maxX : o.minX, z: (o.minZ + o.maxZ) / 2, nx, nz, len: o.maxZ - o.minZ, along: [0, 1] };
  return { x: (o.minX + o.maxX) / 2, z: nz > 0 ? o.maxZ : o.minZ, nx, nz, len: o.maxX - o.minX, along: [1, 0] };
}
function quad(Q, c, ax, ay, u0, u1, v0, v1) {
  // c: a corner; ax, ay: the two edges from it (u along ax, v along ay)
  const b = Q.P.length / 3;
  for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    Q.P.push(c[0] + ax[0] * s + ay[0] * t, c[1] + ax[1] * s + ay[1] * t, c[2] + ax[2] * s + ay[2] * t);
    Q.U.push(u0 + (u1 - u0) * s, v0 + (v1 - v0) * t);
  }
  Q.I.push(b, b + 1, b + 2, b, b + 2, b + 3);
}
function geometry(Q) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(Q.P, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(Q.U, 2));
  g.setIndex(Q.I);
  g.computeVertexNormals();
  return g;
}

export function createGrit({ root, map, phone = false }) {
  const [W, D] = map.size, lid = map.look?.indoor ?? Infinity;
  const onFloor = (x, z, y) => x > 0 && x < W && z > 0 && z < D && Math.abs(map.floorAt(x, z, y + 0.3) - y) < 0.05 && !map.solidAt(x, y + 0.1, z, 0);
  const G = { P: [], U: [], I: [] };
  const faces = [];
  for (const o of map.solids) {
    const h = o.y1 - o.y0;
    if (h < 0.5 || o.y0 >= lid || map.mats[o.mat] === "glass") continue;
    for (const s of SIDES) {
      const f = sideOf(o, s);
      if (f.len < 0.35) continue;
      const ox = f.x + f.nx * 0.06, oz = f.z + f.nz * 0.06;
      if (!onFloor(ox, oz, o.y0)) continue;
      const [ax, az] = f.along, half = f.len / 2, e = 0.007;
      const c0 = [f.x - ax * half + f.nx * e, o.y0, f.z - az * half + f.nz * e];
      const gh = Math.min(0.85, h * 0.5), u1 = f.len / 1.6;
      quad(G, c0, [ax * f.len, 0, az * f.len], [0, gh, 0], 0, u1, 0, 1); // (up the wall's foot)
      const out = 0.55; // (and out over the floor, a contact shadow)
      quad(G, [c0[0], o.y0 + 0.012, c0[2]], [ax * f.len, 0, az * f.len], [f.nx * out, 0, f.nz * out], 0, u1, 0, 1); // (v: out from the wall)
      if (h >= 2.4 && f.len >= 3.4) faces.push({ o, f });
    }
  }
  const grimeTex = grimeTexture(Boolean(map.look?.indoor));
  const grimeMat = new THREE.MeshBasicMaterial({ map: grimeTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const grime = new THREE.Mesh(geometry(G), grimeMat);
  grime.name = "arena-grime";
  grime.renderOrder = 1;
  grime.matrixAutoUpdate = false;
  root.add(grime);

  // decals: the big walls, shuffled by the map's id, spaced out
  const atlas = document.createElement("canvas");
  atlas.width = CW * 2; atlas.height = CH * 4;
  const disp = getComputedStyle(document.documentElement).getPropertyValue("--font-disp").trim() || "Impact, system-ui, sans-serif";
  const ag = atlas.getContext("2d");
  paintAtlas(ag, disp);
  const decalTex = new THREE.CanvasTexture(atlas);
  decalTex.colorSpace = THREE.SRGBColorSpace;
  decalTex.anisotropy = 4;
  // (the display font may still be loading: paint again once it's in)
  document.fonts?.ready?.then(() => { paintAtlas(ag, disp); decalTex.needsUpdate = true; });
  const seed = hashStr(map.id);
  faces.sort((a, b) => h01(a.f.x + seed, a.f.z) - h01(b.f.x + seed, b.f.z));
  const want = phone ? 6 : 11, picked = [], Dq = { P: [], U: [], I: [] };
  for (const { o, f } of faces) {
    if (picked.length >= want) break;
    if (picked.some((p) => Math.hypot(p.x - f.x, p.z - f.z) < 9)) continue;
    const id = (seed + picked.length) % 8, graffiti = [0, 1, 6, 7].includes(id);
    let w = Math.min(graffiti ? 3.4 : 2.8, f.len - 0.6), hgt = w / 2;
    const y0 = o.y0 + (graffiti ? 0.55 : 1.15);
    if (y0 + hgt > o.y1 - 0.15) (hgt = Math.max(0.6, o.y1 - 0.15 - y0)), (w = hgt * 2);
    const [ax, az] = f.along, slide = (h01(f.x, seed) - 0.5) * (f.len - w - 0.4), e = 0.012;
    // u runs left to right as you face the wall: along the face's axis, flipped for the faces that look the other way
    const dir = f.nx > 0 || f.nz < 0 ? -1 : 1;
    const cx = f.x + ax * slide - ax * dir * (w / 2) + f.nx * e, cz = f.z + az * slide - az * dir * (w / 2) + f.nz * e;
    const u0 = (id % 2) / 2, v0 = 1 - (Math.floor(id / 2) + 1) / 4;
    quad(Dq, [cx, y0, cz], [ax * dir * w, 0, az * dir * w], [0, hgt, 0], u0, u0 + 0.5, v0, v0 + 0.25);
    picked.push({ x: f.x, z: f.z, id });
  }
  const decalMat = new THREE.MeshStandardMaterial({ map: decalTex, transparent: true, alphaTest: 0.03, depthWrite: false, roughness: 0.88, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const decals = new THREE.Mesh(geometry(Dq), decalMat);
  decals.name = "arena-decals";
  decals.renderOrder = 1;
  decals.receiveShadow = !phone;
  decals.matrixAutoUpdate = false;
  root.add(decals);

  return {
    stats: () => ({ grime: G.I.length / 6, decals: picked.length }),
    dispose() {
      for (const m of [grime, decals]) (root.remove(m), m.geometry.dispose(), m.material.map.dispose(), m.material.dispose());
    },
  };
}
