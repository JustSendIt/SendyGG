// The Kingdom Realm's farm plots on the Universe's engine (land mode): the Avenues' six fenced plots, leased on-chain
// (realmClaimPlot through the game server's relay: 7 days, renewed in the last 2, one per Send ID). Walk up to a FOR
// LEASE sign and press E. On your own plot pick a seed (the seed bar; 1 2 3), E on empty soil plants it and E on a ripe
// crop harvests it; crops grow on the real clock, also while you're away. G (or 🔨 on a phone) opens build mode: the
// Growth Altar, the Clubhouse, a Scarecrow (R rotates, E places, X picks one back up for a refund), and blocks (aim with
// the mouse or a tap; a click or E places, a right-click or X breaks; on a phone a second tap on the same spot confirms,
// ⛏ switches to breaking). A building is solid (a collider, added and removed as it's built and picked up); blocks are
// solid too (the land's ground and walls, colliders.ground and push, are wrapped with blocks.js's own queries) and a
// door swings open as anyone comes near. A clubhouse's door takes its members in (/clubhouse, { plot, from: plotN }).
// Your farm is kept in your realm save (realm-state.js `farm`); who holds which plot, and everyone's farm, come from
// GET /plots, and live from `farm` frames on the realm socket. ?farmfast turns minutes into seconds.
//
// In a clubhouse (/clubhouse): its owner's name on the card, and the owner's chat commands /invite name, /kick name,
// /members, /leaveplot.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { sendyMat } from "/realm/lib/sendy3d.js";
import { CROPS, BUILDS, ALTAR } from "/realm/world3d/farm.js";
import { BLOCKS, BLOCK_IDS, MAX_H, unpack, pack, standHeight, raycast, canPlace } from "/realm/world3d/blocks.js";
import { hash } from "/realm/areas/data.js";
import { fmt, esc } from "./realm-state.js";
import { SEE } from "../../vr/see.js";
import { takes } from "../bindings.js";
import { TEST_SERVER } from "../../testhooks.js";
import { clamp } from "../../helpers.js";

const LEASE_MS = 7 * 86400000, RENEW_MS = 2 * 86400000;
const msOf = (t) => (t > 1e12 ? t : t * 1000); // (the chain counts seconds)
const gateAt = (x1, x2) => Math.floor((x1 + x2) / 2) - 1; // the first of a plot's three open gate tiles (grid.js's)
const dur = (ms) => {
  const hrs = Math.max(0, Math.round(ms / 3600000));
  return hrs >= 48 ? `${Math.round(hrs / 24)} days` : `${hrs} h`;
};
const mmss = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
// how tall each building stands, as a wall (its footprint a box; the scarecrow's a post)
const BUILD_H = { altar: 1.3, clubhouse: 2.6, scarecrow: 2.0 };

/* ---------- the models: one merged group per model, in Sendy's toy finish (the old engine's builders, as they were) ---------- */
function toyKit() {
  const GEO = { box: new THREE.BoxGeometry(1, 1, 1), sph: new THREE.SphereGeometry(1, 12, 9), cyl: new THREE.CylinderGeometry(1, 1, 1, 10), oct: new THREE.OctahedronGeometry(1, 0), tor: new THREE.TorusGeometry(1, 0.28, 8, 20) };
  for (const k in GEO) if (GEO[k].index) GEO[k] = GEO[k].toNonIndexed();
  const MATS = { toon: sendyMat({ vertexColors: true }), glow: new THREE.MeshBasicMaterial({ vertexColors: true }) };
  const M4 = new THREE.Matrix4(), BASE = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), SV = new THREE.Vector3();
  const TONES = new Map(), HSL = {};
  const tone = (color) => {
    let c = TONES.get(color);
    if (c) return c;
    c = new THREE.Color(color);
    c.getHSL(HSL);
    if (HSL.s < 0.25 && HSL.l > 0.08 && HSL.l < 0.92) c.setHSL(0.73, 0.2 + HSL.s, HSL.l);
    else c.setHSL(HSL.h, Math.min(1, HSL.s * 1.15), HSL.l);
    TONES.set(color, c);
    return c;
  };
  let parts = null;
  const at = (x, z, ry = 0) => BASE.compose(V.set(x, 0, z), Q.setFromEuler(E.set(0, ry, 0)), SV.set(1, 1, 1));
  function put(kind, geo, color, x, y, z, sx, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) {
    M4.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), SV.set(sx, sy, sz)).premultiply(BASE);
    const gm = GEO[geo].clone().applyMatrix4(M4), c = tone(color), n = gm.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) (arr[i * 3] = c.r), (arr[i * 3 + 1] = c.g), (arr[i * 3 + 2] = c.b);
    gm.setAttribute("color", new THREE.BufferAttribute(arr, 3));
    (parts[kind] ||= []).push(gm);
  }
  function group(fn) {
    parts = {};
    at(0, 0);
    fn();
    const grp = new THREE.Group();
    for (const [kind, list] of Object.entries(parts)) {
      const m = new THREE.Mesh(mergeGeometries(list), MATS[kind]);
      m.castShadow = kind !== "glow";
      m.receiveShadow = true;
      grp.add(m);
      for (const gm of list) gm.dispose();
    }
    parts = null;
    return grp;
  }
  return { put, at, group };
}

function cropBuild(put, k, st) {
  put("toon", "sph", st < 2 ? "#6a4428" : "#7a5232", 0, 0, 0, 0.34, 0.1, 0.34); // the mound
  if (st === 0) {
    for (let a = 0; a < 3; a++) put("toon", "sph", "#f0dca0", Math.cos(a * 2.1) * 0.08, 0.08, Math.sin(a * 2.1) * 0.08, 0.035);
    return;
  }
  if (st === 1) {
    put("toon", "cyl", "#5aa83a", 0, 0.14, 0, 0.02, 0.18, 0.02);
    for (const s of [-1, 1]) put("toon", "sph", k === "wheat" ? "#9ad84a" : "#7ad44a", s * 0.09, 0.24, 0, 0.1, 0.03, 0.05, 0, 0, s * 0.5);
    return;
  }
  const ripe = st === 3;
  if (k === "carrot") {
    const n = ripe ? 8 : 5, L = ripe ? 0.46 : 0.3;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, t = 0.35 + hash(i, st, 601) * 0.3, tx = Math.cos(a) * Math.sin(t) * L, tz = Math.sin(a) * Math.sin(t) * L, ty = 0.08 + Math.cos(t) * L;
      put("toon", "cyl", "#4aa83a", tx / 2, (0.08 + ty) / 2, tz / 2, 0.014, L, 0.014, 0, -a, -t);
      put("toon", "sph", i % 2 ? "#4ab83a" : "#62cc44", tx, ty, tz, ripe ? 0.09 : 0.065, ripe ? 0.05 : 0.04, ripe ? 0.09 : 0.065);
    }
    if (ripe) put("toon", "sph", "#ff8a2a", 0, 0.09, 0, 0.15, 0.13, 0.15);
  } else if (k === "wheat") {
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, r = 0.06 + (i % 3) * 0.07, x = Math.cos(a) * r, z = Math.sin(a) * r, hh = (ripe ? 0.72 : 0.44) + (hash(i, st, 602) - 0.5) * 0.12;
      put("toon", "cyl", ripe ? "#e0c060" : "#8ad04a", x, hh / 2, z, 0.018, hh, 0.018);
      if (ripe) put("toon", "sph", "#f4d26a", x, hh + 0.06, z, 0.045, 0.11, 0.045);
      else put("toon", "sph", "#7ac844", x + Math.cos(a) * 0.06, hh * 0.45, z + Math.sin(a) * 0.06, 0.07, 0.025, 0.04, 0, -a, 0.6);
    }
  } else {
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05;
      put("toon", "sph", i % 2 ? "#3f9a36" : "#4fb03e", Math.cos(a) * 0.18, 0.08, Math.sin(a) * 0.18, ripe ? 0.19 : 0.15, 0.06, ripe ? 0.19 : 0.15);
    }
    if (!ripe) put("toon", "sph", "#c8d84a", 0.05, 0.1, -0.05, 0.08);
    else {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        put("toon", "sph", i % 2 ? "#ff8a1a" : "#f47a14", Math.cos(a) * 0.1, 0.2, Math.sin(a) * 0.1, 0.12, 0.16, 0.12);
      }
      put("toon", "cyl", "#5a7a2a", 0, 0.4, 0, 0.035, 0.12, 0.035);
    }
  }
}
const BUILD_MODELS = {
  altar(put) {
    put("toon", "box", "#a8a296", 0, 0.1, 0, 1.8, 0.2, 1.8);
    put("toon", "box", "#bcb6aa", 0, 0.3, 0, 1.3, 0.2, 1.3);
    put("toon", "cyl", "#d8d2c4", 0, 0.75, 0, 0.3, 0.7, 0.3);
    put("toon", "cyl", "#bcb6aa", 0, 1.14, 0, 0.42, 0.12, 0.42);
    put("glow", "oct", "#5affd8", 0, 1.6, 0, 0.24, 0.42, 0.24);
    put("glow", "tor", "#5affd8", 0, 0.42, 0, 0.85, 0.85, 0.12, Math.PI / 2);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      put("toon", "cyl", "#f4ecd8", sx * 0.55, 0.51, sz * 0.55, 0.05, 0.22, 0.05);
      put("glow", "sph", "#ffc040", sx * 0.55, 0.67, sz * 0.55, 0.04, 0.065, 0.04);
    }
    put("toon", "cyl", "#8a5a36", 0.45, 0.44, 0.62, 0.16, 0.08, 0.16);
  },
  clubhouse(put) {
    const W = 2.6, D = 2.3, H = 1.55, f = D / 2;
    put("toon", "box", "#8c8478", 0, 0.12, 0, W + 0.2, 0.25, D + 0.2);
    put("toon", "box", "#d8a46a", 0, 0.25 + H / 2, 0, W, H, D);
    for (let i = 0; i < 6; i++) put("toon", "box", "#a87444", -W / 2 + 0.25 + i * 0.43, 0.25 + H / 2, f + 0.005, 0.03, H, 0.02);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) put("toon", "box", "#7a4a28", (sx * W) / 2, 0.25 + H / 2, (sz * D) / 2, 0.16, H + 0.05, 0.16);
    const run = D / 2 + 0.35;
    for (const k of [-1, 1]) put("toon", "box", "#c4553a", 0, 0.25 + H + D / 4, ((k * run) / 2) * 0.98, W + 0.5, 0.14, run * Math.SQRT2 * 0.98, (-k * Math.PI) / 4, 0, 0);
    put("toon", "box", "#d8a46a", 0, 0.25 + H, 0, W - 0.04, D / Math.SQRT2, D / Math.SQRT2, Math.PI / 4, 0, 0); // the gables
    put("toon", "box", "#9a948a", 0.75, 0.25 + H + 0.9, -0.3, 0.3, 0.7, 0.3); // the chimney
    put("toon", "box", "#7a4428", -0.35, 0.78, f + 0.03, 0.62, 1.05, 0.06); // the door
    put("toon", "sph", "#ffcf3a", -0.12, 0.8, f + 0.08, 0.035);
    put("toon", "cyl", "#f4e2b8", -0.35, 1.62, f + 0.05, 0.28, 0.05, 0.28, Math.PI / 2, 0, 0);
    put("toon", "cyl", "#ff3fb4", -0.35, 1.62, f + 0.07, 0.2, 0.06, 0.2, Math.PI / 2, 0, 0);
    put("toon", "box", "#6a4426", 0.65, 1.15, f + 0.03, 0.62, 0.55, 0.06); // a window
    put("glow", "box", "#ffe2a0", 0.65, 1.15, f + 0.04, 0.48, 0.42, 0.06);
    put("toon", "box", "#7a4428", 0.65, 0.82, f + 0.15, 0.5, 0.2, 0.25);
    for (let i = 0; i < 4; i++) put("toon", "sph", ["#ff6ad5", "#ffd23a", "#5ab4ff", "#ffffff"][i], 0.47 + i * 0.12, 0.95, f + 0.15, 0.06);
    put("toon", "box", "#a8a296", -0.35, 0.06, f + 0.32, 1.0, 0.12, 0.45); // the step
    put("toon", "box", "#b0703e", 0.75, 0.32, f + 0.45, 0.9, 0.08, 0.3); // a bench
    for (const bx of [0.4, 1.1]) put("toon", "box", "#7a4428", bx, 0.15, f + 0.45, 0.06, 0.3, 0.25);
    put("glow", "sph", "#ffd890", -0.85, 1.32, f + 0.3, 0.09);
    put("toon", "cyl", "#3a3640", -W / 2 + 0.3, 0.25 + H + 1.25, 0, 0.025, 0.9, 0.025); // the flag
    put("toon", "box", "#ff3fb4", -W / 2 + 0.56, 0.25 + H + 1.52, 0, 0.5, 0.32, 0.03);
  },
  scarecrow(put) {
    put("toon", "cyl", "#7a4428", 0, 0.9, 0, 0.05, 1.8, 0.05);
    put("toon", "box", "#7a4428", 0, 1.35, 0, 1.2, 0.06, 0.06);
    put("toon", "box", "#4a7ae0", 0, 1.2, 0, 0.5, 0.55, 0.3);
    put("toon", "sph", "#f0d890", 0, 1.75, 0, 0.2);
    put("toon", "cyl", "#c8a048", 0, 1.9, 0, 0.32, 0.06, 0.32);
    put("toon", "cyl", "#c8a048", 0, 2.02, 0, 0.18, 0.22, 0.18);
  },
};

/* ---------- the blocks' looks (one InstancedMesh per type per plot; a door's panel reaches into the cell above) ---------- */
function blockLooks() {
  const tex = (draw) => {
    const c = document.createElement("canvas");
    c.width = c.height = 256; // (drawn as 64 × 64, four dots to each)
    const x = c.getContext("2d");
    x.scale(4, 4);
    draw(x);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  const toon = (o) => sendyMat(o);
  const LOOK = {
    planks: () => toon({ map: tex((x) => { for (let r = 0; r < 4; r++) { x.fillStyle = ["#c8925e", "#bb8654", "#d09a64", "#c08a58"][r]; x.fillRect(0, r * 16, 64, 16); x.fillStyle = "#7a4a28"; x.fillRect(0, r * 16 + 15, 64, 1); x.fillRect((r * 23) % 64, r * 16, 1, 16); } }) }),
    stone: () => toon({ map: tex((x) => { x.fillStyle = "#7e7a74"; x.fillRect(0, 0, 64, 64); for (let r = 0; r < 4; r++) for (let c = -1; c < 3; c++) { x.fillStyle = ["#b4b0a8", "#a8a49c", "#bcb8b0"][(r + c + 3) % 3]; x.fillRect(c * 32 + (r % 2) * 16 + 1, r * 16 + 1, 30, 14); } }) }),
    grass: () => [0, 1, 2, 3, 4, 5].map((f) => (f === 2 ? toon({ color: "#7cbf4a" }) : f === 3 ? toon({ color: "#a87e52" }) : toon({ map: tex((x) => { x.fillStyle = "#c49a68"; x.fillRect(0, 0, 64, 64); x.fillStyle = "#b08856"; x.fillRect(0, 40, 64, 10); x.fillStyle = "#7cbf4a"; x.fillRect(0, 0, 64, 14); x.fillStyle = "#4f8f2e"; x.fillRect(0, 14, 64, 4); }) }))),
    glass: () => toon({ color: "#cfeeff", transparent: true, opacity: 0.45, depthWrite: false }),
    roof: () => toon({ map: tex((x) => { x.fillStyle = "#a8402c"; x.fillRect(0, 0, 64, 64); for (let r = 0; r < 4; r++) { x.fillStyle = r % 2 ? "#c4553a" : "#cc6044"; x.fillRect(0, r * 16, 64, 13); } }) }),
    door: () => toon({ map: tex((x) => { x.fillStyle = "#8a5230"; x.fillRect(0, 0, 64, 64); x.fillStyle = "#6a3a20"; for (let c = 0; c < 4; c++) x.fillRect(c * 16, 0, 2, 64); x.fillStyle = "#ffcf3a"; x.fillRect(50, 30, 6, 6); }) }),
  };
  const GEO = {}, MAT = {};
  function geo(t) {
    if (GEO[t]) return GEO[t];
    let gm;
    if (BLOCKS[t].shape === "slope") {
      // a wedge rising toward +z (turned by r)
      const P0 = [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [0.5, 0.5, 0.5]];
      const tris = [[0, 2, 1], [0, 3, 2], [3, 4, 5], [3, 5, 2], [0, 1, 5], [0, 5, 4], [0, 4, 3], [1, 2, 5]];
      gm = new THREE.BufferGeometry();
      gm.setAttribute("position", new THREE.Float32BufferAttribute(tris.flatMap((tr) => tr.flatMap((n) => P0[n])), 3));
      gm.setAttribute("uv", new THREE.Float32BufferAttribute(tris.flatMap(() => [0, 0, 1, 0, 1, 1]), 2));
      gm.computeVertexNormals();
    } else if (BLOCKS[t].shape === "door") gm = new THREE.BoxGeometry(0.86, 1.96, 0.12).translate(0, 0.48, 0);
    else gm = new THREE.BoxGeometry(1, 1, 1);
    return (GEO[t] = gm);
  }
  return { geo, mat: (t) => (MAT[t] ||= LOOK[t]()) };
}

export async function installFarm(host) {
  const { meta, realm: R, grid: g, spec, presence } = host;
  const { scene, camera, player, colliders, controls, labels } = meta;
  const P = player.pos, A = g.A, ME = R.ME, SIGNED = R.SIGNED;
  const ctx = () => host.fight.hook.ctx;
  const CLUB = spec.area === "clubhouse" ? Number(spec.plot) || 1 : null;
  const FAST = TEST_SERVER && new URLSearchParams(location.search).has("farmfast") ? 60 : 1;
  const MIN = 60000 / FAST;
  const SEEDS = Object.keys(CROPS);
  const PLOTS = (A.plots || [])
    .filter((p) => p[4] === "player")
    .map(([x1, y1, x2, y2, , id, side]) => {
      const g0 = gateAt(x1, x2);
      return { id, x1, y1, x2, y2, side, i0: x1 + 1, j0: y1 + 1, nx: x2 - x1 - 1, nz: y2 - y1 - 1, sign: { x: g0 + 4.3, z: side === "s" ? y2 + 1.55 : y1 - 0.55 } };
    });
  if (!PLOTS.length && !CLUB) return null;
  const phone = matchMedia("(pointer: coarse)").matches;
  const myName = ME.name || "You";

  // --- who holds what: your lease (the GET's), every plot's holder and farm (/plots), your farm (the save's) ---
  const holders = new Map(); // plot id → { account, name, until (ms) }
  const farms = new Map(); // plot id → { id, owner, claimed, crops: { "i,j": { k, t } }, builds: [{ k, i, j, r }], boost: [from, to], members, blocks }
  const myLease = () => (SIGNED && ME.plot && msOf(ME.plot.until) > Date.now() ? ME.plot : null);
  let myFarm = R.farm; // (realm-state.js: this device's copy, the save's, or a blank one until /plots)
  if (myFarm) farms.set(myFarm.id, myFarm);
  R.farm = myFarm;
  const setMine = (f) => ((myFarm = f), (R.farm = f));
  const plotOf = (id) => PLOTS.find((p) => p.id === id);
  const sendFarm = () => myFarm && presence.channel.send({ event: "farm", payload: { farm: myFarm } });
  const farmChanged = (what = "farm") => (R.save(what), sendFarm());

  // a farm frame is drawn only for the plot its sender holds on-chain; an unknown one asks /plots again
  const pendingFarms = new Map();
  function onFarm(payload) {
    const f = payload?.farm;
    if (!f || typeof f !== "object" || !(f.id >= 1 && f.id <= 6) || (myFarm && f.id === myFarm.id)) return;
    const hd = holders.get(f.id);
    if (!hd || hd.name !== payload.name) return pendingFarms.set(f.id, payload), refreshPlotsSoon();
    if (!farms.has(f.id) && PLOTS.length) presence.chatLine("", `${hd.name} farms Plot ${f.id}`, true);
    farms.set(f.id, { crops: {}, builds: [], boost: [0, 0], members: [], ...f, owner: hd.name });
    if (CLUB === f.id) showClub();
  }
  presence.channel.on("broadcast", { event: "farm" }, ({ payload }) => onFarm(payload));
  async function loadPlots() {
    if (ME.online === false) return;
    let got;
    try {
      got = await R.plots();
    } catch {
      return;
    }
    const list = got?.plots;
    if (!Array.isArray(list) || got.down) return; // (the chain didn't answer: nobody's lease has ended)
    holders.clear();
    for (const row of list) {
      const until = msOf(+row.until || 0);
      if (!(+row.account > 0) || until < Date.now()) continue;
      holders.set(+row.id, { account: +row.account, name: row.name || `Send ID #${row.account}`, until });
      if (SIGNED && +row.account === +ME.account) {
        ME.plot = { id: +row.id, until: row.until };
        if (!myFarm || (myFarm.id === +row.id && !R.farmKnown && row.farm)) {
          // leased on another page or device, or nothing of it here: the server's copy of the farm
          const blank = myFarm;
          setMine(Object.assign({ crops: {}, builds: [], boost: [0, 0], members: [], claimed: Date.now() }, blank ?? {}, row.farm ?? {}, { id: +row.id, owner: myName }));
          if (blank) farms.delete(blank.id);
          farms.set(+row.id, myFarm);
        }
        R.farmKnown = true;
        if (myFarm.id === +row.id) continue; // (mine: my copy is the newest)
      }
      const f = row.farm && typeof row.farm === "object" ? row.farm : {};
      farms.set(+row.id, { crops: {}, builds: [], boost: [0, 0], members: [], ...f, id: +row.id, owner: holders.get(+row.id).name });
    }
    for (const id of [...farms.keys()]) {
      if (holders.has(id)) continue;
      const f = farms.get(id);
      if (f === myFarm && Date.now() - (myFarm.claimed || 0) < 180000) continue; // (just leased: the chain is catching up)
      farms.delete(id);
      if (f === myFarm) {
        setMine(null);
        ME.plot = null;
        R.save("farm");
        presence.chatLine("", `Your lease on Plot ${id} has ended.`, true);
      }
    }
    for (const [id, payload] of pendingFarms) {
      pendingFarms.delete(id);
      const hd = holders.get(id);
      if (hd && hd.name === payload.name) onFarm(payload);
    }
    if (CLUB) showClub();
  }
  let plotsTimer = 0, plotsAt = 0;
  function refreshPlotsSoon() {
    if (plotsTimer) return;
    plotsTimer = setTimeout(() => ((plotsTimer = 0), (plotsAt = Date.now()), loadPlots()), Math.max(0, 10000 - (Date.now() - plotsAt)));
  }
  const plotsReady = loadPlots();
  const poll = setInterval(loadPlots, 60000);

  // --- the moves: leases are on-chain (the relay), the rest is your save ---
  let plotBusy = false;
  async function plotMove(fn, args, busyText) {
    if (plotBusy) return false;
    plotBusy = true;
    host.toast(busyText);
    try {
      await R.relay(fn, args);
      return true;
    } catch (e) {
      host.toast(e.message);
      presence.chatLine("", e.message, true);
      return false;
    } finally {
      plotBusy = false;
    }
  }
  async function leavePlot() {
    const f = myFarm;
    if (!f || !(await plotMove("realmLeavePlot", [], `Leaving Plot ${f.id}…`))) return;
    farms.delete(f.id);
    holders.delete(f.id);
    setMine(null);
    ME.plot = null;
    R.save("farm");
    presence.chatLine("", `You gave up Plot ${f.id}. Its sign says FOR LEASE again.`, true);
  }
  // --- a clubhouse: whose it is, and its owner's commands ---
  function showClub() {
    const f = farms.get(CLUB);
    const name = f ? `${f.owner}'s Clubhouse` : null;
    if (name) host.setWhere(name), (document.title = `${name} · Kingdom Realm`);
  }
  function command(txt) {
    const [cmd, ...rest] = txt.trim().split(/\s+/), who = rest.join(" ");
    if (!["/invite", "/kick", "/members", "/leaveplot"].includes(cmd)) return false;
    if (!myFarm) return presence.chatLine("", "You need a plot (and a clubhouse) first.", true), true;
    if (cmd === "/leaveplot") return leavePlot(), true;
    myFarm.members ||= [];
    if (cmd === "/invite" && who && !myFarm.members.includes(who)) myFarm.members.push(who), farmChanged();
    if (cmd === "/kick") (myFarm.members = myFarm.members.filter((m) => m !== who)), farmChanged();
    presence.chatLine("", `Clubhouse members: ${myFarm.members.length ? myFarm.members.join(", ") : "nobody yet (type /invite name)"}`, true);
    return true;
  }
  const offCmd = presence.command?.(command) ?? (() => {});
  if (CLUB) {
    plotsReady.then(() => presence.chatLine("", myFarm?.id === CLUB ? "Your clubhouse. Type /invite name in chat to let a friend in (/kick name, /members)." : "Welcome in! Walk out the door to go back to the Avenues.", true));
    showClub();
    return { dispose: () => (clearInterval(poll), clearTimeout(plotsTimer), offCmd()) };
  }

  /* ---------- the Avenues: plots, crops, buildings, blocks ---------- */
  const kit = toyKit();
  const model = (() => {
    const cache = {};
    return (key, fn) => (cache[key] ||= kit.group(() => fn(kit.put))).clone();
  })();
  const looks = blockLooks();
  const roots = new THREE.Group();
  roots.name = "realm-farms";
  scene.add(roots);

  // the decor crop strips (ripe carrot and pumpkin rows), one merged group
  roots.add(
    kit.group(() => {
      for (const [x1, y1, x2, y2] of (A.plots || []).filter((p) => p[4] === "crops"))
        for (let z = y1 + 1.5, rw = 0; z < y2 + 0.6; z += 1, rw++)
          for (let x = x1 + 1.5; x < x2 + 0.6; x += 1) {
            kit.at(x, z, hash(Math.round(x), Math.round(z), 604) * 6.28);
            cropBuild(kit.put, rw % 2 ? "pumpkin" : "carrot", 3);
          }
    }),
  );
  // each plot: its sign (post and board), its label, its view
  const views = new Map();
  const signModel = kit.group(() => {
    kit.put("toon", "cyl", "#7a4428", 0, 0.75, 0, 0.06, 1.5, 0.06);
    kit.put("toon", "box", "#b0703e", 0, 1.35, 0, 1.5, 0.6, 0.1);
    kit.put("toon", "box", "#e8c890", 0, 1.35, 0.06, 1.35, 0.45, 0.03);
  });
  for (const p of PLOTS) {
    const sign = signModel.clone();
    sign.position.set(p.sign.x, 0, p.sign.z);
    if (p.side === "n") sign.rotation.y = Math.PI;
    roots.add(sign);
    const el = document.createElement("div");
    el.className = "meta-ringsign realm-plot";
    const label = labels.add({ anchor: new THREE.Vector3(p.sign.x, 2.3, p.sign.z), el, near: 0, far: 22, priority: 0.6 });
    const post = colliders.circle({ x: p.sign.x, z: p.sign.z, r: 0.12, y1: 1.7, tag: "realm:plot-sign" });
    views.set(p.id, { group: null, sig: null, label, text: "", cols: [post], blocks: null, blocksSrc: null, doorAng: new Map() });
  }

  // --- the farm's numbers ---
  const buildAt = (f, i, j) => (f.builds || []).find((b) => BUILDS[b.k] && i >= b.i && i < b.i + BUILDS[b.k].size && j >= b.j && j < b.j + BUILDS[b.k].size);
  const boosted = (f, now = Date.now()) => f.boost && now < f.boost[1];
  function cropProgress(f, c, now = Date.now()) {
    const [b0, b1] = f.boost || [0, 0], extra = Math.max(0, Math.min(now, b1) - Math.max(c.t, b0)) * (ALTAR.speed - 1);
    return Math.min(1, (now - c.t + extra) / (CROPS[c.k].grow * MIN));
  }
  const stageOf = (pr) => (pr >= 1 ? 3 : pr >= 0.5 ? 2 : pr >= 0.12 ? 1 : 0);
  const timeLeft = (f, c) => ((1 - cropProgress(f, c)) * CROPS[c.k].grow * MIN) / (boosted(f) ? ALTAR.speed : 1);
  const soilAt = (x, z) => PLOTS.find((p) => x >= p.i0 && x < p.i0 + p.nx && z >= p.j0 && z < p.j0 + p.nz);
  const onPlot = (p) => p && P.x >= p.x1 && P.x < p.x2 + 1 && P.z >= p.y1 && P.z < p.y2 + 1;
  function farmTile() {
    const p = soilAt(P.x, P.z);
    return p && { p, i: Math.floor(P.x) - p.i0, j: Math.floor(P.z) - p.j0 };
  }
  const plotSig = (f) => {
    if (!f) return "";
    const now = Date.now();
    return `${f.owner}|${Object.entries(f.crops || {}).map(([k, c]) => k + c.k + (CROPS[c.k] ? stageOf(cropProgress(f, c, now)) : "")).join()}|${(f.builds || []).map((b) => b.k + b.i + b.j + b.r).join()}`;
  };

  // --- blocks: each farm keeps them packed in farm.blocks; unpacked copies are cached per plot ---
  const voxCache = new Map();
  function voxOf(p) {
    const src = farms.get(p.id)?.blocks || "";
    let c = voxCache.get(p.id);
    if (!c || c.src !== src) voxCache.set(p.id, (c = { src, vox: unpack(src, p.nx, p.nz) }));
    return c.vox;
  }
  // the plot whose soil (plus a body's margin) covers (x, z), with blocks on it
  const blockPlotAt = (x, z) => {
    for (const p of PLOTS) if (x > p.i0 - 0.6 && x < p.i0 + p.nx + 0.6 && z > p.j0 - 0.6 && z < p.j0 + p.nz + 0.6) return farms.get(p.id)?.blocks ? p : null;
    return null;
  };
  // the land's ground and walls, with the blocks in them (what you stand on, what stops you)
  const ground0 = colliders.ground, push0 = colliders.push;
  colliders.ground = (x, z, footY, step = 0.55, roofs = false) => {
    const gr = ground0(x, z, footY, step, roofs), p = blockPlotAt(x, z);
    if (!p) return gr;
    const top = standHeight(voxOf(p), x - p.i0, z - p.j0, footY + Math.max(0, step - 0.35));
    return top > 0 ? Math.max(gr, top) : gr;
  };
  colliders.push = (pos, r, footY, headY, step = 0.55) => {
    let hit = push0(pos, r, footY, headY, step);
    const p = blockPlotAt(pos.x, pos.z);
    if (!p) return hit;
    const vox = voxOf(p);
    const lx = pos.x - p.i0, lz = pos.z - p.j0, k0 = Math.max(0, Math.floor(footY + 0.05)), k1 = Math.min(MAX_H - 1, Math.floor(headY - 0.01));
    for (let i = Math.floor(lx - r); i <= Math.floor(lx + r); i++)
      for (let j = Math.floor(lz - r); j <= Math.floor(lz + r); j++) {
        if (i < 0 || j < 0 || i >= p.nx || j >= p.nz) continue;
        let wall = false;
        for (let k = k0; k <= k1 && !wall; k++) {
          const c = vox.get(i, j, k);
          if (!c || !BLOCKS[c.t].solid) continue;
          // a cube you can't step onto is a wall; a slope only where it rises past a step
          if (BLOCKS[c.t].shape === "slope") wall = k + 1 > footY + Math.max(step, 0.35) + 0.6;
          else wall = k + 1 > footY + step + 0.01;
        }
        if (!wall) continue;
        const qx = clamp(lx, i, i + 1), qz = clamp(lz, j, j + 1), dx = lx - qx, dz = lz - qz, d = Math.hypot(dx, dz);
        if (d >= r) continue;
        let nx, nz;
        if (d > 1e-6) (nx = qx + (dx / d) * r), (nz = qz + (dz / d) * r);
        else {
          // the centre is inside the block: out through the nearest face
          const f = [lx - i, i + 1 - lx, lz - j, j + 1 - lz], m = Math.min(...f);
          nx = m === f[0] ? i - r : m === f[1] ? i + 1 + r : lx;
          nz = m === f[2] ? j - r : m === f[3] ? j + 1 + r : lz;
        }
        pos.x = p.i0 + nx;
        pos.z = p.j0 + nz;
        hit = true;
      }
    return hit;
  };

  // --- drawing a plot: crops and buildings (and their colliders), blocks ---
  function rebuildPlot(p, f) {
    const v = views.get(p.id);
    if (v.group) roots.remove(v.group);
    for (const c of v.cols.splice(1)) colliders.remove(c); // (the sign's post stays)
    const grp = new THREE.Group();
    if (f) {
      const now = Date.now();
      for (const [key, c] of Object.entries(f.crops || {})) {
        if (!CROPS[c.k]) continue;
        const [i, j] = key.split(",").map(Number), st = stageOf(cropProgress(f, c, now));
        const m = model(c.k + st, (put) => cropBuild(put, c.k, st));
        m.position.set(p.i0 + i + 0.5, 0, p.j0 + j + 0.5);
        m.rotation.y = hash(i, j, 603) * 6.28;
        grp.add(m);
      }
      for (const b of f.builds || []) {
        const it = BUILDS[b.k];
        if (!it || !BUILD_MODELS[b.k]) continue;
        const m = model(b.k, BUILD_MODELS[b.k]);
        const cx = p.i0 + b.i + it.size / 2, cz = p.j0 + b.j + it.size / 2;
        m.position.set(cx, 0, cz);
        m.rotation.y = ((b.r || 0) * Math.PI) / 2;
        grp.add(m);
        v.cols.push(b.k === "scarecrow" ? colliders.circle({ x: cx, z: cz, r: 0.18, y1: BUILD_H.scarecrow, tag: "realm:build" }) : colliders.box({ x: cx, z: cz, ry: 0, hw: it.size / 2 - 0.12, hd: it.size / 2 - 0.12, y0: 0, y1: BUILD_H[b.k] ?? 1.5, walk: false, roof: false, tag: "realm:build" }));
      }
    }
    roots.add(grp);
    v.group = grp;
  }
  const BM = new THREE.Matrix4(), BQ = new THREE.Quaternion(), BV = new THREE.Vector3(), BS = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), ZERO = new THREE.Vector3();
  const HINGE_A = new THREE.Matrix4().makeTranslation(-0.43, 0, 0), HINGE_B = new THREE.Matrix4().makeTranslation(0.43, 0, 0), SWING = new THREE.Matrix4();
  // one block's instance: hidden ones shrink to nothing; a door swings on its left edge
  function writeBlock(p, e, hide, ang) {
    BM.compose(BV.set(p.i0 + e.i + 0.5, e.k + 0.5, p.j0 + e.j + 0.5), BQ.setFromAxisAngle(UP, (e.r * Math.PI) / 2), hide ? ZERO : BS);
    if (ang) BM.multiply(HINGE_A).multiply(SWING.makeRotationY(ang)).multiply(HINGE_B);
    e.mesh.setMatrixAt(e.n, BM);
    e.mesh.instanceMatrix.needsUpdate = true;
  }
  const hidden = new Set(); // "plotId:i,j,k": blocks hidden over your head and between the camera and you
  function rebuildBlocks(p) {
    const v = views.get(p.id);
    for (const m of v.blocks?.meshes ?? []) roots.remove(m), m.dispose();
    v.blocks = { meshes: [], entries: new Map(), doors: [] };
    if (!farms.get(p.id)) return;
    const lists = {};
    voxOf(p).forEach((i, j, k, t, r) => (lists[t] ||= []).push([i, j, k, r]));
    for (const [t, list] of Object.entries(lists)) {
      const im = new THREE.InstancedMesh(looks.geo(t), looks.mat(t), list.length);
      list.forEach(([i, j, k, r], n) => {
        const e = { t, n, i, j, k, r, mesh: im, key: `${i},${j},${k}` };
        v.blocks.entries.set(e.key, e);
        if (t === "door") v.blocks.doors.push(e);
        writeBlock(p, e, hidden.has(`${p.id}:${e.key}`), v.doorAng.get(e.key) || 0);
      });
      im.castShadow = !BLOCKS[t].see;
      im.receiveShadow = true;
      im.computeBoundingSphere();
      roots.add(im);
      v.blocks.meshes.push(im);
    }
  }
  // indoors (in the third person): the roof over you and anything between the camera and your head hide
  const SEG = new THREE.Vector3();
  function updateIndoor(dt) {
    const want = new Set();
    const p = blockPlotAt(P.x, P.z);
    if (p && meta.cam?.view !== "first") {
      const vox = voxOf(p), lx = P.x - p.i0, lz = P.z - p.j0, ci = Math.floor(lx), cj = Math.floor(lz);
      let roofK = -1;
      for (let k = 0; k < MAX_H && roofK < 0; k++) if (k + 1 > P.y + 1.6 && k <= P.y + 4 && vox.get(ci, cj, k)) roofK = k;
      if (roofK >= 0) vox.forEach((i, j, k) => k >= roofK && Math.hypot(i + 0.5 - lx, j + 0.5 - lz) <= 4 && want.add(`${p.id}:${i},${j},${k}`));
      const hx = lx, hy = P.y + 1.4, hz = lz, cx = camera.position.x - p.i0, cy = camera.position.y, cz = camera.position.z - p.j0;
      const len = Math.hypot(cx - hx, cy - hy, cz - hz);
      for (let d = 0.6; d < len; d += 0.25) {
        SEG.set(hx + ((cx - hx) * d) / len, hy + ((cy - hy) * d) / len, hz + ((cz - hz) * d) / len);
        const i = Math.floor(SEG.x), j = Math.floor(SEG.z), k = Math.floor(SEG.y);
        const c = k >= 0 && k < MAX_H ? vox.get(i, j, k) : null;
        if (c) want.add(`${p.id}:${i},${j},${c.upper ? k - 1 : k}`);
      }
    }
    const changed = [...want].filter((k) => !hidden.has(k)).concat([...hidden].filter((k) => !want.has(k)));
    hidden.clear();
    for (const k of want) hidden.add(k);
    for (const key of changed) {
      const [id, cell] = key.split(":"), q = plotOf(+id), v = views.get(+id), e = v?.blocks?.entries.get(cell);
      if (e) writeBlock(q, e, want.has(key), v.doorAng.get(cell) || 0);
    }
    // doors swing open while anyone is near
    const people = [P, ...presence.players.list.map((o) => o.e?.root?.position).filter(Boolean)];
    for (const q of PLOTS) {
      const v = views.get(q.id);
      for (const e of v.blocks?.doors ?? []) {
        const dx = q.i0 + e.i + 0.5, dz = q.j0 + e.j + 0.5;
        const open = people.some((o) => Math.hypot(o.x - dx, o.z - dz) < 1.3 && Math.abs(o.y - e.k) < 2);
        const cur = v.doorAng.get(e.key) || 0, target = open ? (-Math.PI / 2) * 0.9 : 0, next = cur + (target - cur) * Math.min(1, dt * 12);
        if (Math.abs(next - cur) > 1e-3) v.doorAng.set(e.key, next), writeBlock(q, e, hidden.has(`${q.id}:${e.key}`), next);
      }
    }
  }

  async function claimPlot(p) {
    if (myFarm || farms.has(p.id) || holders.has(p.id)) return;
    if (!(await plotMove("realmClaimPlot", [p.id], `Leasing Plot ${p.id}…`))) return;
    ME.plot = { id: p.id, until: Math.floor((Date.now() + LEASE_MS) / 1000) };
    holders.set(p.id, { account: ME.account, name: myName, until: Date.now() + LEASE_MS });
    setMine({ id: p.id, owner: myName, claimed: Date.now(), crops: {}, builds: [], boost: [0, 0], members: [] });
    farms.set(p.id, myFarm);
    farmChanged();
    ctx().floatText(P.x, 2.2, P.z, `Plot ${p.id} is yours for 7 days!`, "#c8ff2e");
    ctx().burst(p.sign.x, 1.4, p.sign.z, "#c8ff2e", 14);
    presence.chatLine("", `You leased Plot ${p.id} for 7 days (renew in its last 2). Buy seeds at the Seed Shop, then press E on the soil to plant. G builds.`, true);
  }
  async function renewPlot() {
    const l = myLease();
    if (!l || !(await plotMove("realmRenewPlot", [], `Renewing Plot ${l.id}…`))) return;
    ME.plot = { id: l.id, until: Math.floor((msOf(l.until) + LEASE_MS) / 1000) };
    ctx().floatText(P.x, 2.2, P.z, `Plot ${l.id} is yours for 7 more days`, "#c8ff2e");
  }
  let selSeed = SEEDS[0];
  function plant(key) {
    const id = `${selSeed}_seed`;
    if (!(R.field.bag[id] > 0) || myFarm.crops[key]) return;
    R.field.bag[id] -= 1;
    myFarm.crops[key] = { k: selSeed, t: Date.now() };
    farmChanged("bag");
    ctx().burst(P.x, 0.3, P.z, "#8a5a36", 6);
  }
  function harvest(key) {
    const c = myFarm.crops[key];
    if (!c || cropProgress(myFarm, c) < 1) return;
    const n = CROPS[c.k].yield;
    R.field.bag[c.k] = (R.field.bag[c.k] || 0) + n;
    delete myFarm.crops[key];
    farmChanged("bag");
    ctx().floatText(P.x, 1.7, P.z, `+${n} ${CROPS[c.k].name}`, "#ffb04a");
    ctx().burst(P.x, 0.5, P.z, "#ffd23a", 8);
  }
  function offerAltar() {
    if (!(R.field.bag[ALTAR.offering] > 0) || boosted(myFarm)) return;
    R.field.bag[ALTAR.offering] -= 1;
    const now = Date.now();
    myFarm.boost = [now, now + ALTAR.minutes * MIN];
    farmChanged("bag");
    ctx().floatText(P.x, 2.2, P.z, `Crops grow ${ALTAR.speed}x faster!`, "#5affd8");
  }

  // --- build mode: a building in front of you, or a block where you aim ---
  const BAR = [...Object.keys(BUILDS), ...BLOCK_IDS.map((id) => `block:${id}`)];
  let building = null; // { k, r, ghost }
  const blockMode = () => Boolean(building?.k.startsWith("block:"));
  const blockType = () => building.k.slice(6);
  function buildTarget() {
    const p = plotOf(myFarm.id), s = BUILDS[building.k].size;
    const tx = Math.floor(P.x + Math.sin(player.yaw) * (1 + s / 2)) - p.i0, tz = Math.floor(P.z + Math.cos(player.yaw) * (1 + s / 2)) - p.j0;
    const i = clamp(tx - Math.floor((s - 1) / 2), 0, p.nx - s), j = clamp(tz - Math.floor((s - 1) / 2), 0, p.nz - s); // (snapped inside the soil)
    let why = "";
    for (let y = j; y < j + s && !why; y++)
      for (let x = i; x < i + s; x++) {
        if (voxOf(p).get(x, y, 0)) (why = "blocks in the way");
        else if (myFarm.crops[`${x},${y}`]) why = "crops in the way";
        else if (buildAt(myFarm, x, y)) why = "something is already there";
        else if (Math.floor(P.x) === p.i0 + x && Math.floor(P.z) === p.j0 + y) why = "you are standing there";
        if (why) break;
      }
    const count = myFarm.builds.filter((b) => b.k === building.k).length;
    if (!why && count >= BUILDS[building.k].max) why = `you have the most you can (${BUILDS[building.k].max})`;
    if (!why && R.field.coins < BUILDS[building.k].cost) why = `needs ${BUILDS[building.k].cost} coins`;
    return { p, i, j, s, why, hit: buildAt(myFarm, tx, tz) };
  }
  function placeBuild() {
    const t = buildTarget(), it = BUILDS[building.k];
    if (t.why) return host.toast(`${it.name}: ${t.why}`);
    R.field.coins -= it.cost;
    myFarm.builds.push({ k: building.k, i: t.i, j: t.j, r: building.r });
    farmChanged("build");
    ctx().burst(t.p.i0 + t.i + t.s / 2, 1, t.p.j0 + t.j + t.s / 2, "#c8ff2e", 16);
    ctx().floatText(P.x, 2.2, P.z, `Built a ${it.name}!`, "#c8ff2e");
  }
  function pickUpBuild() {
    const { hit } = buildTarget();
    if (!hit) return;
    myFarm.builds.splice(myFarm.builds.indexOf(hit), 1);
    R.field.coins += BUILDS[hit.k].cost;
    farmChanged("build");
    ctx().floatText(P.x, 2.2, P.z, `Picked up the ${BUILDS[hit.k].name} (+${BUILDS[hit.k].cost} coins)`, "#ffd34a");
  }
  // where you aim a block: the pointer (a mouse's spot, a phone's last tap), else the middle of the view
  const aim = { x: 0, y: 0, has: false };
  const RAY = new THREE.Raycaster(), NDC = new THREE.Vector2();
  function aimBlock() {
    if (!myFarm || !building) return null;
    const p = plotOf(myFarm.id), vox = voxOf(p);
    const pointer = aim.has && !document.pointerLockElement;
    if (SEE.gun) RAY.set(SEE.gun.o, SEE.gun.d); // (in VR it goes where your hand points)
    else RAY.setFromCamera(NDC.set(pointer ? aim.x : 0, pointer ? aim.y : 0), camera);
    const seeThrough = (i, j, k) => {
      const c = vox.get(i, j, k);
      return hidden.has(`${p.id}:${i},${j},${c?.upper ? k - 1 : k}`);
    };
    const o = RAY.ray.origin, d = RAY.ray.direction, hit = raycast(vox, o.x - p.i0, o.y, o.z - p.j0, d.x, d.y, d.z, 60, seeThrough);
    if (!hit) return null;
    const place = [hit.i + hit.nx, hit.j + hit.nz, hit.k + hit.ny], t = blockMode() ? blockType() : null;
    const ctxB = { crops: new Set(Object.keys(myFarm.crops || {})), builds: (myFarm.builds || []).map((b) => ({ i: b.i, j: b.j, size: BUILDS[b.k]?.size ?? 1 })), players: [P, ...presence.players.list.map((o) => o.e?.root?.position).filter(Boolean)].map((q) => ({ x: q.x - p.i0, z: q.z - p.j0, y: q.y })) };
    const why = !t ? "" : !(R.field.bag[`block_${t}`] > 0) ? `no ${BLOCKS[t].name} in your bag (the Builder's Yard sells them)` : canPlace(vox, place[0], place[1], place[2], t, ctxB);
    return { i: hit.i, j: hit.j, k: hit.k, place, breakable: !hit.soil, why };
  }
  function setBlocks(p, vox) {
    const packed = pack(vox);
    voxCache.set(p.id, { src: packed, vox });
    myFarm.blocks = packed;
    views.get(p.id).blocksSrc = packed;
    rebuildBlocks(p); // (drawn this frame, not on the next farm tick)
    farmChanged("blocks");
  }
  function placeBlock() {
    const a = aimBlock();
    if (!a || !blockMode()) return false;
    if (a.why) return host.toast(`${BLOCKS[blockType()].name}: ${a.why}`), false;
    const p = plotOf(myFarm.id), t = blockType(), vox = voxOf(p);
    R.field.bag[`block_${t}`] -= 1;
    vox.set(a.place[0], a.place[1], a.place[2], t, building.r);
    setBlocks(p, vox);
    return true;
  }
  function breakBlock() {
    const a = aimBlock();
    if (!a?.breakable) return false;
    const p = plotOf(myFarm.id), vox = voxOf(p), c = vox.get(a.i, a.j, a.k);
    if (!c) return false;
    vox.del(a.i, a.j, a.k);
    R.field.bag[`block_${c.t}`] = (R.field.bag[`block_${c.t}`] || 0) + 1;
    setBlocks(p, vox);
    ctx().burst(p.i0 + a.i + 0.5, a.k + 0.5, p.j0 + a.j + 0.5, "#d8c8a8", 8);
    return true;
  }
  let tapMode = "place"; // a phone's confirmed tap: place or break
  function setBuilding(on) {
    if (building?.ghost) roots.remove(building.ghost);
    building = on ? { k: building?.k || BAR[0], r: building?.r ?? (plotOf(myFarm.id).side === "s" ? 0 : 2), ghost: null } : null;
    document.documentElement.classList.toggle("realm-building", Boolean(building));
    if (building) document.exitPointerLock?.(); // (the mouse aims)
    renderBars();
  }
  const pick = (k) => {
    if (!building) return;
    building.k = k;
    if (building.ghost) roots.remove(building.ghost), (building.ghost = null);
    renderBars();
  };
  const nextItem = () => pick(BAR[(BAR.indexOf(building.k) + 1) % BAR.length]);

  // --- the bars: seeds on your plot, the pieces in build mode (the Universe's bottom band); a phone's build buttons ---
  const bar = document.createElement("div");
  bar.className = "realm-bar";
  bar.hidden = true;
  bar.setAttribute("role", "toolbar");
  const tools = document.createElement("div");
  tools.className = "realm-tools";
  tools.hidden = true;
  tools.innerHTML = `<button type="button" data-b="build" data-tip="Build on your plot (G)"></button><button type="button" data-b="next" data-tip="The next piece">▶ Next</button><button type="button" data-b="rot" data-tip="Turn it (R)">⟳ Turn</button><button type="button" data-b="break" data-tip="A tap breaks the block you tap twice">⛏ Break</button>`;
  const dock = document.createElement("div"); // (the build buttons over the bar, both over the prompt)
  dock.className = "realm-farmbar";
  dock.append(tools, bar);
  host.layer.append(dock);
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("[data-k]");
    if (!b) return;
    if (building) pick(b.dataset.k);
    else (selSeed = b.dataset.k), renderBars();
    b.blur();
  });
  tools.addEventListener("click", (e) => {
    const b = e.target.closest("[data-b]")?.dataset.b;
    if (!b) return;
    if (b === "build") building ? setBuilding(false) : myFarm && onPlot(plotOf(myFarm.id)) && setBuilding(true);
    else if (b === "next" && building) nextItem();
    else if (b === "rot" && building) building.r = (building.r + 1) % 4;
    else if (b === "break") tapMode = tapMode === "break" ? "place" : "break";
    e.target.closest("button").blur();
    renderTools();
  });
  let barSig = "";
  function renderBars() {
    const mine = myFarm && onPlot(plotOf(myFarm.id));
    bar.hidden = !mine;
    if (!mine) return renderTools();
    const sig = building ? `b|${building.k}|${BAR.map((k) => (k.startsWith("block:") ? R.field.bag[k.replace(":", "_")] || 0 : myFarm.builds.filter((b) => b.k === k).length)).join()}|${R.field.coins}` : `s|${selSeed}|${SEEDS.map((k) => R.field.bag[`${k}_seed`] || 0).join()}`;
    if (sig !== barSig) {
      barSig = sig;
      const n = (i) => (phone ? "" : `<kbd>${i + 1}</kbd>`);
      bar.classList.toggle("build", Boolean(building));
      bar.innerHTML = building
        ? `<span class="h">🔨 Build · Plot ${myFarm.id} · 🪙 ${fmt(R.field.coins)}</span>` +
          BAR.map((k, i) => {
            if (k.startsWith("block:")) {
              const b = BLOCKS[k.slice(6)], have = R.field.bag[k.replace(":", "_")] || 0;
              return `<button type="button" data-k="${k}" data-tip="Pick this piece to place it" class="${k === building.k ? "on" : ""}" aria-pressed="${k === building.k}">${n(i)}<span class="e" aria-hidden="true">${b.emoji}</span><b>${esc(b.name)}</b><i>×${have}</i></button>`;
            }
            const it = BUILDS[k], count = myFarm.builds.filter((b) => b.k === k).length;
            return `<button type="button" data-k="${k}" data-tip="Pick this piece to place it" class="${k === building.k ? "on" : ""}" aria-pressed="${k === building.k}" data-tip="${esc(`${it.size}×${it.size} · ${it.about}`)}">${n(i)}<span class="e" aria-hidden="true">${it.emoji}</span><b>${esc(it.name)}</b><i>${count >= it.max ? "all built" : `🪙${it.cost}`}</i></button>`;
          }).join("")
        : `<span class="h">🌱 Seeds</span>` +
          SEEDS.map((k, i) => {
            const c = CROPS[k], have = R.field.bag[`${k}_seed`] || 0, gm = c.grow / FAST;
            return `<button type="button" data-k="${k}" data-tip="Pick this piece to place it" class="${k === selSeed ? "on" : ""}" aria-pressed="${k === selSeed}" data-tip="Ready in ${gm >= 60 ? `${gm / 60} hour` : gm >= 1 ? `${gm} min` : `${Math.round(gm * 60)} s`}">${n(i)}<span class="e" aria-hidden="true">${c.emoji}</span><b>${c.name}</b><i>×${have}</i></button>`;
          }).join("");
      bar.querySelector(".on")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }
    renderTools();
  }
  let toolSig = "";
  function renderTools() {
    const mine = Boolean(myFarm && onPlot(plotOf(myFarm.id)));
    const sig = `${mine}|${Boolean(building)}|${mine && blockMode()}|${tapMode}`; // (every frame: the DOM only when it changes)
    if (sig === toolSig) return;
    toolSig = sig;
    tools.hidden = !mine;
    tools.querySelector('[data-b="build"]').textContent = building ? "✔ Done" : "🔨 Build";
    tools.querySelector('[data-b="build"]').dataset.tip = building ? "Done building (G)" : "Build on your plot (G)";
    tools.querySelector('[data-b="next"]').hidden = true; // (the bar's pieces are a tap each)
    tools.querySelector('[data-b="rot"]').hidden = !building || !phone;
    const brk = tools.querySelector('[data-b="break"]');
    brk.hidden = !blockMode() || !phone;
    brk.classList.toggle("on", tapMode === "break");
  }

  // --- the pointer: a mouse aims a block where it points; a click places, a right-click breaks; a phone's tap aims
  // (and doesn't walk you there), a second tap on the same spot places or breaks ---
  const cv = meta.engine.canvas;
  const ndcOf = (e) => {
    const r = cv.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1];
  };
  const onMove = (e) => {
    if (e.pointerType !== "mouse") return;
    [aim.x, aim.y] = ndcOf(e);
    aim.has = true;
  };
  let lastTap = null;
  const onUp = (e) => {
    if (!blockMode() || e.pointerType === "mouse") return;
    const s = controls.state;
    if (!s.tap) return; // (a drag turned the camera)
    s.tap = null; // (a tap in build mode aims: it doesn't walk you there)
    [aim.x, aim.y] = ndcOf(e);
    aim.has = true;
    const a = aimBlock(), cell = a && (tapMode === "break" ? `${a.i},${a.j},${a.k}` : a.place.join());
    if (cell && lastTap?.cell === cell && performance.now() - lastTap.t < 1500) {
      if (tapMode === "break") breakBlock();
      else placeBlock();
      lastTap = null;
    } else lastTap = cell ? { cell, t: performance.now() } : null;
  };
  cv.addEventListener("pointermove", onMove);
  cv.addEventListener("pointerup", onUp);
  const noMenu = (e) => blockMode() && e.preventDefault();
  cv.addEventListener("contextmenu", noMenu);
  // the fight's mouse in build mode: a click places (it would swing), a right-click breaks (it would cast)
  let clickOk = false; // (a drag between the press and the release turns the camera: no block)
  function takeClicks() {
    const q = controls.state.fight?.queue;
    if (!building || !q?.length) return;
    const mine = q.filter((e) => e.src === "mouse" && ["swingDown", "swingUp", "swingCancel", "cast"].includes(e.act));
    if (!mine.length) return;
    q.splice(0, q.length, ...q.filter((e) => !mine.includes(e)));
    for (const e of mine) {
      if (e.act === "swingDown") clickOk = true;
      else if (e.act === "swingCancel") clickOk = false;
      else if (e.act === "swingUp" && clickOk && blockMode()) (clickOk = false), placeBlock();
      else if (e.act === "cast" && blockMode()) breakBlock();
    }
  }

  // --- keys: G build mode, R turns, X breaks or picks up, digits pick a seed or a piece (only on your own plot, so
  // the Universe's emotes stay everywhere else) ---
  const typing = (t) => Boolean(t?.closest?.("input, textarea, select, [contenteditable]"));
  function onKey(e) {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || controls.held) return;
    const mine = myFarm && onPlot(plotOf(myFarm.id));
    if (!mine) return;
    const take = () => (e.preventDefault(), e.stopImmediatePropagation());
    const n = /^Digit([1-9])$/.exec(e.code)?.[1];
    if (building) {
      if (e.code === "KeyG") return take(), setBuilding(false);
      if (e.code === "KeyR") return take(), (building.r = (building.r + 1) % 4);
      if (e.code === "KeyX") return take(), blockMode() ? breakBlock() : pickUpBuild();
      if (n && +n <= BAR.length) return take(), pick(BAR[n - 1]);
      return;
    }
    if (e.code === "KeyG") return take(), setBuilding(true);
    if (n && +n <= SEEDS.length) return take(), (selSeed = SEEDS[n - 1]), renderBars();
  }
  addEventListener("keydown", onKey, true);
  // the world's controls would have R (a clip), X (a ride's roll) and the digits (emotes) first: on your own plot they're
  // the farm's (meta/bindings.js "farm" and "farm-build"), only as many digits as there are seeds or pieces
  const onMine = () => Boolean(myFarm && onPlot(plotOf(myFarm.id)));
  const upTo = (codes, n) => codes.filter((c) => !/^Digit/.test(c) || Number(c.slice(5)) <= n);
  const offClaims = [
    controls.claim("farm", upTo(takes("farm"), SEEDS.length), () => !building && onMine()),
    controls.claim("farm-build", upTo(takes("farm-build"), BAR.length), () => Boolean(building) && onMine()),
  ];

  // --- E: what's here (the old engine's farmAction), or a line on the card when there's nothing to press ---
  const act = host.action("realm:farm", 3);
  function farmAction() {
    if (building) {
      if (blockMode()) {
        const a = aimBlock(), it = BLOCKS[blockType()];
        if (!a) return { tip: phone ? `${it.name} · tap your soil` : `${it.name} · point at your soil · R turns · G done` };
        if (tapMode === "break" && phone) return { tip: a.breakable ? "Break · tap the block again to break it" : "Break · tap a block" };
        if (a.why) return { tip: `${it.name} · ${a.why}` };
        return { verb: "Place", label: `${it.name} (${R.field.bag[`block_${blockType()}`]} left)`, run: placeBlock, tip: phone ? "Tap the same spot again to place it" : SEE.on ? "X breaks · R turns" : "Click to place · right-click or X breaks · R turns" };
      }
      const t = buildTarget(), it = BUILDS[building.k];
      if (t.why) return { tip: `${it.name} · ${t.why}${t.hit ? ` · X picks up the ${BUILDS[t.hit.k].name}` : ""}` };
      return { verb: "Build", label: `a ${it.name} (🪙${it.cost})`, run: placeBuild, tip: "R turns it · X picks one back up · G done" };
    }
    for (const p of PLOTS)
      if (Math.hypot(P.x - p.sign.x, P.z - p.sign.z) < 2.2) {
        const f = farms.get(p.id), hd = holders.get(p.id);
        if (f && f === myFarm) {
          const l = myLease(), left = l ? msOf(l.until) - Date.now() : 0;
          if (l && left < RENEW_MS) return { verb: "Renew your lease on", label: `Plot ${p.id} (ends in ${dur(left)})`, run: renewPlot };
          return { tip: `Your farm · Plot ${p.id}${l ? ` · lease ends in ${dur(left)}` : ""} · G builds · /leaveplot gives it up` };
        }
        if (f || hd) return { tip: `${hd?.name || f.owner}'s Farm · Plot ${p.id}` };
        if (myFarm) return { tip: `Plot ${p.id} is for lease (you farm Plot ${myFarm.id}: one plot per Send ID)` };
        if (!SIGNED) return { tip: `Plot ${p.id} is for lease · sign in at Sendy Universe to farm it` };
        if (!ME.module) return { tip: `Plot ${p.id} opens for lease once the Realm is on this world` };
        if (!ME.hero) return { verb: "Make your hero to lease", label: `Plot ${p.id}`, run: () => host.goTo("kingdomrealm", { view: "create" }), tip: "A plot is leased by a realm hero: make yours in the Realm's hall" };
        return { verb: "Lease", label: `Plot ${p.id} for 7 days (free)`, run: () => claimPlot(p) };
      }
    // the buildings: anyone's clubhouse (members only), your own altar
    for (const f of farms.values())
      for (const b of f.builds || []) {
        const p = plotOf(f.id), s = BUILDS[b.k]?.size ?? 1, cx = p.i0 + b.i + s / 2, cz = p.j0 + b.j + s / 2, d = Math.hypot(P.x - cx, P.z - cz);
        if (b.k === "clubhouse" && d < 2.6) {
          const ok = f === myFarm || (f.members || []).includes(myName);
          return ok ? { verb: "Go into", label: f === myFarm ? "your clubhouse" : `${f.owner}'s clubhouse`, run: () => host.goTo("clubhouse", { plot: f.id, from: `plot${f.id}` }) } : { tip: `${f.owner}'s Clubhouse · members only` };
        }
        if (b.k === "altar" && f === myFarm && d < 2) {
          if (boosted(f)) return { tip: `Growth Altar · crops grow ${ALTAR.speed}x faster for ${mmss(f.boost[1] - Date.now())}` };
          if (R.field.bag[ALTAR.offering] > 0) return { verb: "Offer", label: `a ${R.nameOf(ALTAR.offering)}: crops grow ${ALTAR.speed}x faster for ${ALTAR.minutes} min`, run: offerAltar };
          return { tip: `Growth Altar · offer a ${R.nameOf(ALTAR.offering)} to make your crops grow ${ALTAR.speed}x faster` };
        }
      }
    const t = farmTile();
    if (!t || !myFarm || t.p.id !== myFarm.id || buildAt(myFarm, t.i, t.j) || P.y > 0.3 || voxOf(t.p).get(t.i, t.j, 0)) return null;
    const key = `${t.i},${t.j}`, c = myFarm.crops[key];
    if (c && CROPS[c.k]) {
      if (cropProgress(myFarm, c) >= 1) return { verb: "Harvest", label: CROPS[c.k].name, run: () => harvest(key) };
      return { tip: `${CROPS[c.k].name} · growing · ${mmss(timeLeft(myFarm, c))} left` };
    }
    const have = R.field.bag[`${selSeed}_seed`] || 0;
    if (!have) return { tip: `No ${CROPS[selSeed].name} seeds · buy some at the Seed Shop (1 2 3 switch seeds)` };
    return { verb: "Plant", label: `${CROPS[selSeed].name} (${have} seeds)`, run: () => plant(key) };
  }

  const GHOST_OK = new THREE.MeshBasicMaterial({ color: "#7aff6a", transparent: true, opacity: 0.45, depthWrite: false });
  const GHOST_BAD = new THREE.MeshBasicMaterial({ color: "#ff5a5a", transparent: true, opacity: 0.45, depthWrite: false });
  let tick = 0;
  const offSave = R.on(() => (barSig = ""));
  host.farm = { PLOTS, farms, holders, mine: () => myFarm, plant, harvest, claimPlot, leavePlot, setBuilding, pick, placeBuild, pickUpBuild, placeBlock, breakBlock, aimBlock, aim, building: () => building, voxOf, loadPlots, selSeed: (k) => (selSeed = k) }; // (tests)

  return {
    beforeFight: () => takeClicks(),
    update(dt) {
      updateIndoor(dt);
      if ((tick -= dt) <= 0) {
        tick = 0.5;
        for (const p of PLOTS) {
          const f = farms.get(p.id), v = views.get(p.id), sig = plotSig(f);
          if (sig !== v.sig) (v.sig = sig), rebuildPlot(p, f);
          const src = f?.blocks || "";
          if (src !== v.blocksSrc) (v.blocksSrc = src), rebuildBlocks(p);
          const head = f ? `${f.owner}'s Farm` : "FOR LEASE", sub = f ? `Plot ${p.id}${boosted(f) ? " · altar glowing" : ""}` : `Plot ${p.id} · 7 days, free`;
          if (v.text !== head + sub) {
            v.text = head + sub;
            v.label.el.innerHTML = `<b>${esc(head)}</b><small>${esc(sub)}</small>`; // (the owner's name as text, never markup)
            v.label.el.style.setProperty("--fam", f ? "#ffd23a" : "#c8ff2e");
          }
        }
      }
      const mine = myFarm && onPlot(plotOf(myFarm.id));
      if (building && !mine) setBuilding(false);
      renderBars();
      // the ghost: where the piece would go, green or red
      if (building && blockMode()) {
        const a = aimBlock();
        if (!building.ghost) roots.add((building.ghost = new THREE.Mesh(looks.geo(blockType()), GHOST_OK)));
        building.ghost.visible = Boolean(a);
        if (a) {
          const p = plotOf(myFarm.id);
          building.ghost.position.set(p.i0 + a.place[0] + 0.5, a.place[2] + 0.5, p.j0 + a.place[1] + 0.5);
          building.ghost.rotation.y = (building.r * Math.PI) / 2;
          building.ghost.material = a.why ? GHOST_BAD : GHOST_OK;
        }
      } else if (building) {
        const t = buildTarget(), it = BUILDS[building.k];
        if (!building.ghost) {
          building.ghost = model(building.k, BUILD_MODELS[building.k]);
          building.ghost.traverse((o) => o.isMesh && (o.castShadow = false));
          roots.add(building.ghost);
        }
        building.ghost.position.set(t.p.i0 + t.i + it.size / 2, 0.02, t.p.j0 + t.j + it.size / 2);
        building.ghost.rotation.y = (building.r * Math.PI) / 2;
        const mat = t.why ? GHOST_BAD : GHOST_OK;
        building.ghost.traverse((o) => o.isMesh && (o.material = mat));
      }
      const a = host.fight.hook.fainted ? null : farmAction();
      act.set(a?.run ? a : null);
      host.tip("farm", a?.tip ?? null);
    },
    escape() {
      if (building) return setBuilding(false), true;
      return false;
    },
    dispose() {
      clearInterval(poll);
      clearTimeout(plotsTimer);
      offCmd();
      offSave();
      act.dispose();
      host.tip("farm", null);
      removeEventListener("keydown", onKey, true);
      for (const off of offClaims) off();
      cv.removeEventListener("pointermove", onMove);
      cv.removeEventListener("pointerup", onUp);
      cv.removeEventListener("contextmenu", noMenu);
      colliders.ground = ground0;
      colliders.push = push0;
      for (const v of views.values()) {
        v.label.remove();
        for (const c of v.cols) colliders.remove(c);
      }
      scene.remove(roots);
      dock.remove();
      document.documentElement.classList.remove("realm-building");
    },
  };
}
