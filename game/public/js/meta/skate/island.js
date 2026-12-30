// Skate Island (UNIVERSE.md "Sendy Skate"): a concrete skate park on its own island in Sendy Universe's sea, south of
// the islands. Step onto it and you're on your board (skate/rider.js, the same physics and tricks as the Send Skate Park
// at /skate); E steps off and back on. A curb round the edge turns the board back before the sea. The island's card has
// the board shop (skate/custom.js), the drop-in spots and the session with friends (skate/session.js, skate/net.js on
// the skate server as "island"); the Menu's Skate Island entry takes you to the plaza. world.js calls update and
// afterPlayer each frame once the sea and the mountains are up (?skate=0 leaves it out).
import * as THREE from "three";
import { toast } from "../../ui.js";
import { Menu } from "../menu.js";
import { PARKS, buildPark, ISLAND_AT } from "./park.js";
import { inSteps } from "../../engine/breath.js";
import { parkInSteps } from "./scene.js";
import { hookPark } from "./ground.js";
import { createRider } from "./rider.js";
import { createSkaters } from "./others.js";
import { createBoardShop } from "./custom.js";
import { createSessionPanel } from "./session.js";
import { createParkCard, createSpots, rideButton } from "./card.js";
import { floodTower } from "../../engine/floodtower.js";
import { lehmer, smooth } from "../../helpers.js";
import { std } from "../../racing/build.js";
import { INK, LIME, arch, banner, merge, sails } from "../../skiing/dressing.js";
import { plantNature } from "../nature.js";

const NEAR = 90; // m from the park's edge: the card, the HUD and the session are up
const CURB = 0.6; // m inside the edge: the curb turns the board back

/**
 * The island round its park: a cast sea wall over its armor of boulders, a rounded curb with a strip of Send's green let
 * into it, a floodlight tower on each corner, feather flags along the sides and the X Games arch over the way in. Lit by
 * the floodlights from dusk. → a group (its update(t, night), and dispose()).
 */
function islandShell(b, mats, { tier, colliders }) {
  const g = new THREE.Group(), own = [], keep = (x) => (own.push(x), x), animated = [], low = tier === 1, [x0, z0, x1, z1] = b;
  g.name = "skate-island-shell";
  const add = (geo, mat, shadow = true) => { const m = new THREE.Mesh(keep(geo), mat); (m.castShadow = shadow), (m.receiveShadow = true), g.add(m); return m; };
  // a profile ([out, up], …) drawn round all four sides, its corners mitered; smooth where it bends gently
  const round = (P, mat, shadow = true) => {
    const pos = [], nor = [], uv = [], idx = [], S = [[x0, z0, x1, z0, 0, -1], [x1, z0, x1, z1, 1, 0], [x1, z1, x0, z1, 0, 1], [x0, z1, x0, z0, -1, 0]];
    const n = P.slice(1).map((q, i) => { const a = q[0] - P[i][0], c = q[1] - P[i][1], l = Math.hypot(a, c); return [c / l, -a / l]; }), at = (i, k) => { const o = n[k], q = n[i]; if (!q || o[0] * q[0] + o[1] * q[1] < 0.7) return o; const s = [o[0] + q[0], o[1] + q[1]], l = Math.hypot(...s); return [s[0] / l, s[1] / l]; };
    for (const [ax, az, bx, bz, nx, nz] of S) {
      const l = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / l, uz = (bz - az) / l;
      let v = 0;
      for (let k = 0; k < n.length; k++) {
        const j = pos.length / 3, h = Math.hypot(P[k + 1][0] - P[k][0], P[k + 1][1] - P[k][1]);
        for (const [i, w] of [[k, 0], [k + 1, h]]) for (const e of [0, 1]) {
          const [o, y] = P[i], N = at(i === k ? k - 1 : k + 1, k), along = e ? l + o : -o;
          pos.push(ax + ux * along + nx * o, y, az + uz * along + nz * o), nor.push(nx * N[0], N[1], nz * N[0]), uv.push(along, v + w);
        }
        v += h, idx.push(j, j + 3, j + 1, j, j + 2, j + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)), geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)), geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)), geo.setIndex(idx);
    return add(geo, mat, shadow);
  };
  const H = 0.3, W = 1.5; // (the curb's height; how far out the wall's top runs)
  const bend = (cx, cy, r, a0, a1) => Array.from({ length: 7 }, (_, i) => { const a = ((a0 + ((a1 - a0) * i) / 6) * Math.PI) / 180; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; });
  // (from the sea bed up, over the top and down to the park: battered a little, a lip the water drips off)
  round([[W + 1.1, -7], [W + 0.25, -1.1], [W + 0.25, -0.62], [W + 0.4, -0.5], [W + 0.4, H - 0.14], ...bend(W + 0.28, H - 0.12, 0.12, 0, 90), [0.66, H]], mats.concSide);
  round([[0.5, H], ...bend(0.14, H - 0.12, 0.12, 90, 180), [0.02, -0.05]], mats.concSide);
  const strip = keep(new THREE.MeshStandardMaterial({ color: "#c6f000", emissive: "#a8f000", emissiveIntensity: 0.3, roughness: 0.35, name: "Island strip" }));
  round([[0.66, H], [0.64, H - 0.012], [0.52, H - 0.012], [0.5, H]], strip, false);
  // boulders against the wall's foot, breaking the water
  const at = [], rnd = lehmer(7341), R = (p, q) => p + rnd() * (q - p);
  for (let s = 0; s < 4; s++) {
    const [ax, az, bx, bz, nx, nz] = [[x0, z0, x1, z0, 0, -1], [x1, z0, x1, z1, 1, 0], [x1, z1, x0, z1, 0, 1], [x0, z1, x0, z0, -1, 0]][s], l = Math.hypot(bx - ax, bz - az);
    for (let d = -1; d < l + 1; d += R(1.5, 3) * (low ? 1.9 : 1)) { const o = W + R(1.2, 3), k = d / l; at.push({ x: ax + (bx - ax) * k + nx * o, z: az + (bz - az) * k + nz * o, y: R(-2.9, -2.1), s: R(0.9, 1.9), sy: R(0.7, 1.3), ry: R(0, 6.28) }); }
  }
  const rocks = plantNature("rock", "forge", at, { colliders, detail: low ? 3 : 5, tag: "skate-island-rock" });
  g.add(rocks);
  // the towers, on the wall's corners
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, frame = [], lamps = [];
  for (const [x, z] of [[x0 - 0.8, z0 - 0.8], [x1 + 0.8, z0 - 0.8], [x0 - 0.8, z1 + 0.8], [x1 + 0.8, z1 + 0.8]]) {
    const T = floodTower(14, { cols: 4, wide: 0.45 }), ry = Math.atan2(cx - x, cz - z);
    for (const [to, from] of [[frame, T.frame], [lamps, T.lamps]]) to.push(...from.map((q) => q.rotateY(ry).translate(x, H - 0.05, z)));
  }
  add(merge(frame), keep(std({ vertexColors: true, roughness: 0.45, metalness: 0.7, name: "Island towers" })));
  const lamp = keep(new THREE.MeshBasicMaterial({ vertexColors: true, name: "Island lamps" }));
  add(merge(lamps), lamp, false);
  // the arch, and the flags along the sides
  arch(g, keep, { x: 0, z: z1 + 0.85, y: [H, H], wide: 17, h: 7.2, r: 0.55, yaw: Math.PI, front: keep(banner("SEND IT!", INK, LIME)), back: keep(banner("SEND X GAMES", INK, LIME)), night: 1, guys: false });
  const flags = [];
  for (let x = x0 + 9; x <= x1 - 9; x += 13) { flags.push({ x, y: H, z: z0 - 0.95, ry: 0 }); if (Math.abs(x) > 12) flags.push({ x, y: H, z: z1 + 0.95, ry: Math.PI }); }
  for (let z = z0 + 11; z <= z1 - 11; z += 13) flags.push({ x: x0 - 0.95, y: H, z, ry: Math.PI / 2 }, { x: x1 + 0.95, y: H, z, ry: -Math.PI / 2 });
  sails(g, keep, flags, animated, 1);
  let was = -1;
  g.update = (t, night) => {
    for (const f of animated) f(t);
    if (Math.abs(night - was) < 0.01) return;
    was = night;
    const on = smooth(0.15, 0.7, night);
    lamp.color.setScalar(0.85 + 4.5 * on), (strip.emissiveIntensity = 0.25 + 2.6 * on), mats.flood(b, 1.05 * on);
  };
  g.dispose = () => { for (const o of own) o.dispose?.(); rocks.dispose?.(); };
  return g;
}

export async function installSkateIsland({ meta, hud }) {
  const { scene, player, colliders, bus } = meta;
  const park = buildPark(PARKS.island, { at: ISLAND_AT });
  const b = park.bounds;

  // --- the island: the park on its slab, the sea wall round it, its ground in the colliders ---
  const tier = meta.engine?.tier ?? 3;
  const meshes = await inSteps(parkInSteps(park, { size: [b[2] - b[0], b[3] - b[1]], origin: [b[0], b[1]], cell: 7, look: { low: tier === 1 } }));
  const shell = islandShell(b, meshes.userData.mats, { tier, colliders });
  scene.add(meshes, shell);
  const offGround = hookPark(colliders, park);

  // --- you, on your board: on when you step onto the island, off with E (and not straight back on till you leave) ---
  let wasIn = park.inside(player.pos.x, player.pos.z);
  let net = null, netAsked = false, gone = false;
  const rider = createRider({
    meta,
    hud,
    park,
    fly: true, // (three quick taps of Space: off the board and flying, as anywhere in the Universe)
    onBanked: (r) => net?.banked(r),
    onEvent: (e) => net?.event?.(e),
    autoMount: (x, z) => {
      const inn = park.inside(x, z) && player.pos.y > -0.5;
      const arrive = inn && !wasIn;
      wasIn = inn;
      return arrive;
    },
  });
  rider.showHud(false);

  function dropIn(sp) {
    if (!sp) return;
    meta.fx?.warp?.(player.pos.x, player.pos.y, player.pos.z, "#9ee81f");
    meta.snapTo([sp.x, sp.y + 0.6, sp.z], sp.ry);
    meta.cam?.snap?.(player);
    meta.cam?.face?.(sp.ry + Math.PI);
    rider.mount(sp.x, sp.z, sp.ry, sp.y);
    wasIn = true;
    meta.cam?.snap?.(player);
    net?.flush?.();
    meta.fx?.warp?.(sp.x, sp.y, sp.z, "#9ee81f");
    bus?.emit?.("teleport", { reason: "warp", p: player.pos, region: "skate" });
  }
  const plaza = () => park.spots.find((s) => s.id === "middle") ?? park.spots[0];

  // --- swum up to the sea wall: E climbs you onto the island, just inside the curb ---
  const vC = new THREE.Vector3();
  const edgeOf = () => [Math.min(b[2] - 1.5, Math.max(b[0] + 1.5, player.pos.x)), Math.min(b[3] - 1.5, Math.max(b[1] + 1.5, player.pos.z))];
  const offClimb = meta.interact?.add({
    id: "skate:climb",
    at: () => vC.set(player.pos.x, player.pos.y, player.pos.z),
    radius: 3,
    verb: "Climb onto",
    label: "Skate Island",
    priority: 2,
    enabled: () => Boolean(player.state.swim) && (() => { const [x, z] = edgeOf(); return Math.hypot(x - player.pos.x, z - player.pos.z) < 8; })(), // (from over the boulders at its foot, too)
    onInteract: () => {
      const [x, z] = edgeOf();
      meta.snapTo([x, park.heightAt(x, z) + 0.1, z], player.yaw);
      meta.cam?.snap?.(player);
    },
  });

  // --- the board shop, the spots, the session ---
  const shop = createBoardShop({ look: rider.look, onChange: (l) => rider.setLook(l), onSave: (l) => (rider.setLook(l), net?.look(l), toast("Board saved")) });
  const panel = createSessionPanel({ getNet: () => net, toast });
  const spots = createSpots({ spots: park.spots, label: "Drop in somewhere on Skate Island", onPick: (sp) => dropIn(sp) });
  const card = createParkCard({
    where: "🏝️ Skate Island",
    fold: "🏝️ Island",
    buttons: [
      { go: "spots", icon: "📍", label: "Spots", tip: "Drop in somewhere on the island" },
      { go: "ride", icon: "🛹", label: "Skateboard", tip: "Switch ride: skateboard, BMX or scooter" },
      { go: "board", icon: "🎨", label: "Board", tip: "Customize your board" },
      { go: "party", icon: "👥", label: "Frens", tip: "Skate with Frens by party code" },
      { go: "park", icon: "🏟", label: "Skate Park", tip: "The big park: the Mega Ramp, vert and street" },
    ],
    onGo: (g) => {
      if (g === "spots") spots.open();
      else if (g === "ride") rides.next();
      else if (g === "board") shop.open();
      else if (g === "party") panel.open();
      else if (g === "park") location.assign("/skate");
    },
  });
  const rides = rideButton(card, rider);
  card.hidden = true;

  // --- the Menu: Skate Island takes you to the plaza, on your board ---
  Menu.register("skateisland", { open: () => dropIn(plaza()), label: "Skate Island", sub: "A skate park on its own island: a half pipe, a bowl, ledges, rails and a funbox" });

  // --- the minimap: the island and its pieces ---
  const offMap =
    hud?.layers?.add({
      ground(g, v) {
        g.fillStyle = "#b9bcc2";
        g.fillRect(v.x(b[0]), v.y(b[1]), (b[2] - b[0]) * v.ppm, (b[3] - b[1]) * v.ppm);
        g.fillStyle = "#7f8a96";
        for (const q of park.pieces) {
          const [x0, z0, x1, z1] = q.box;
          g.fillRect(v.x(x0), v.y(z0), Math.max(1, (x1 - x0) * v.ppm), Math.max(1, (z1 - z0) * v.ppm));
        }
      },
    }) ?? (() => {});

  // --- the session with others: the skate server, opened the first time you come near ---
  function openNet() {
    netAsked = true;
    import("./net.js")
      .then((m) => {
        if (gone) return;
        net = m.createSkateNet({ meta, rider, where: "island", draw: false, onRoom: () => panel.update(), onNews: (t) => toast(t), onEnd: (r) => panel.ended(r), onBoard: (rows) => panel.board(rows), onScore: (ok) => ok.best && ok.total >= 1000 && toast(`Your best line yet: ${ok.total.toLocaleString("en-US")}`) });
      })
      .catch(() => {}); // (skating needs nothing from the server)
  }

  /** The curb: the board can't leave the island; it turns back off the edge, slower. */
  function keepOn() {
    if (!rider.riding) return;
    const S = rider.board.state;
    let hit = false;
    if (S.x < b[0] + CURB) (S.x = b[0] + CURB), S.vx < 0 && ((S.vx = -S.vx), (S.d[0] = -S.d[0])), (hit = true);
    if (S.x > b[2] - CURB) (S.x = b[2] - CURB), S.vx > 0 && ((S.vx = -S.vx), (S.d[0] = -S.d[0])), (hit = true);
    if (S.z < b[1] + CURB) (S.z = b[1] + CURB), S.vz < 0 && ((S.vz = -S.vz), (S.d[2] = -S.d[2])), (hit = true);
    if (S.z > b[3] - CURB) (S.z = b[3] - CURB), S.vz > 0 && ((S.vz = -S.vz), (S.d[2] = -S.d[2])), (hit = true);
    if (hit) {
      S.sp *= 0.5;
      S.vx *= 0.5;
      S.vz *= 0.5;
      player.pos.x = S.x;
      player.pos.z = S.z;
    }
  }

  if (meta.entities) meta.entities.skaters = createSkaters({ park, kickup: rider.kickup, lookOf: (e) => net?.lookOf(e) ?? null }); // the others, on what they ride

  let near = false;
  return {
    park,
    rider,
    get near() { return near; },
    afterPlayer(dt, t, reduced) {
      keepOn();
      rider.update(dt, t, reduced);
    },
    update(dt, t, reduced) {
      const p = player.pos;
      const dx = Math.max(b[0] - p.x, 0, p.x - b[2]), dz = Math.max(b[1] - p.z, 0, p.z - b[3]);
      const was = near;
      near = Math.hypot(dx, dz) < NEAR;
      if (near !== was) {
        card.hidden = !near;
        rider.showHud(near);
        if (near) {
          if (!netAsked) openNet();
          net?.flush?.();
        } else {
          if (rider.riding) rider.dismount();
          shop.isOpen && shop.close();
          panel.isOpen && panel.close();
          spots.close();
        }
      }
      shell.update(reduced ? 0 : t, meta.daynight?.state.night ?? 0.6);
      if (near) net?.update(dt, t, reduced);
    },
    escape: () => {
      if (card.isOpen) return card.fold(false), true;
      if (shop.isOpen) return shop.close(), true;
      if (spots.isOpen) return spots.close(), true;
      if (panel.isOpen) return panel.close(), true;
      return false;
    },
    dispose() {
      gone = true;
      if (meta.entities) meta.entities.skaters = null;
      net?.dispose();
      panel.dispose();
      rider.dispose();
      shop.dispose();
      offGround?.();
      offClimb?.();
      offMap();
      scene.remove(meshes, shell);
      meshes.dispose?.();
      shell.dispose();
      card.dispose();
      spots.dispose();
    },
  };
}
