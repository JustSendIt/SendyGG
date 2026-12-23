// Send Sports in Sendy's Universe (UNIVERSE.md §4 "Send Sports"): stadium islands in the sea between the islands and
// the mountains (stadiums.js), each a sport's own (scene.js draws them); in Sendy Universe only the Send Colosseum's
// stands out there (stadiumsOf), each sport's stadium standing round the Flower of Life (arenas-draw.js). The games themselves are played
// on each sport's own page by party code (/soccer, /hockey, /tennis, /volleyball, /bowling, /basketball, /baseball:
// public/sendsports/; the putting green's island is the Send Golf Clubhouse, /golf), so the islands here are their
// pictures and their doors:
// - The islands are ground: the paving, the stands' tiers (a step at a time; a tier too high is a wall), the wall round
//   the back with its gates. Swimmers climb out onto them, the rock is solid under the water, the jet skis turn back at
//   their shores. On or over one you're in the world socket's `sports` shard (the crowd that comes to look).
// - A kiosk by each stadium's gate and one by its field (E) opens the sport's page (The Sendium has Send Football's too:
//   stadiums.js HOSTS; the Send Colosseum's opens /colosseum, its fights); the Menu's 🏟️ Send Sports lists every sport
//   and the Colosseum. The minimap draws the islands.
// - Big bridges join the islands round the ring and the ring to the land (bridges.js, drawn in the world's own style:
//   bridges-draw.js), so every stadium is a walk or a ride from where you arrive.
//
//   const sports = await installSports({ meta, hud, layer });   sports.update(dt, t, reduced)   (world.js)
import * as THREE from "three";
import { trapFocus } from "../../engine/focus.js";
import { Menu } from "../menu.js";
import { h } from "../../ui.js";
import { HOSTS, STADIUMS, SPORTS_REGION, bowlDist, inGate, inWall, islandIn, stadiumAt as stadiumAtOf, stadiumsOf, standsAt, standsTop, toLocal, toWorld } from "./stadiums.js";
import { RULES } from "./rules/index.js";
import { buildStadiums } from "./scene.js";
import { installBridges } from "./bridges-draw.js";
import { neon, toy } from "../mats.js";
import { GOLF, SPORT_PAGES } from "../../routes.js";
import { expose } from "../../testhooks.js";

/** A sport's page (/soccer …), or Send Golf's for the putting green. */
const pageOf = (sport) => `/${sport === "putt" ? GOLF : SPORT_PAGES[sport]}`;
/** A stadium's door: its sport's page, or its own (the Send Colosseum's, /colosseum). */
const doorOf = (st) => (st.page ? `/${st.page}` : pageOf(st.sport));
/** What a stadium's kiosk says, and its verb. */
const kioskOf = (st) =>
  st.page ? { label: `${st.emoji} ${st.name}: fight with Frens by code, or in the open pit`, verb: "Enter" } : st.sport === "putt" ? { label: "⛳ Send Golf: 18 holes", verb: "Tee off" } : { label: `${st.emoji} ${RULES[st.sport].SPORT.name}: play with Frens by code, or vs NPCs`, verb: "Play" };

export async function installSports({ meta, hud }) {
  if (!document.querySelector('link[href="/css/meta-sports.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-sports.css" }));
  const { player, colliders } = meta;
  // the stadium islands in this world's sea (stadiums.js stadiumsOf: Sendy Universe's only the Send Colosseum's, its
  // sports' stadiums standing round the Flower of Life; the Playground's all of them)
  const here = stadiumsOf(meta.layout), stadiumAt = (x, z, pad = 0) => stadiumAtOf(x, z, pad, here);
  const scene = buildStadiums(meta.scene, meta.stream, { list: here });
  const link = () => window.metaSocial?.link;

  // --- ground, walls and the camera's rays -------------------------------------------------------------------------
  const ground0 = colliders.ground, push0 = colliders.push, ray0 = colliders.ray;
  colliders.ground = (x, z, footY, step = 0.55, roofs = false) => {
    const g = ground0(x, z, footY, step, roofs), st = stadiumAt(x, z);
    if (!st || islandIn(st, x, z) < 0) return g;
    const [lx, lz] = toLocal(st, x, z), h = standsAt(st, lx, lz);
    // a tier you can step onto is ground; one too high leaves you on the step below (push() keeps you off its riser)
    const top = inWall(st, lx, lz) && roofs ? standsTop(st) + st.bowl.wall : h <= footY + step + 1e-3 ? h : Math.min(h, Math.floor((footY + step) / st.bowl.rise) * st.bowl.rise);
    return Math.max(g, top);
  };
  const nrm = (b, lx, lz, e = 0.05) => {
    const nx = bowlDist(b, lx + e, lz) - bowlDist(b, lx - e, lz), nz = bowlDist(b, lx, lz + e) - bowlDist(b, lx, lz - e), l = Math.hypot(nx, nz) || 1;
    return [nx / l, nz / l];
  };
  const moveTo = (st, pos, lx, lz, want, d) => {
    const [nx, nz] = nrm(st.bowl, lx, lz), k = want - d, wx = (nx * st.cos + nz * st.sin) * k, wz = (-nx * st.sin + nz * st.cos) * k;
    pos.x += wx;
    pos.z += wz;
    return true;
  };
  colliders.push = (pos, r, footY, headY, step = 0.55) => {
    let hit = push0(pos, r, footY, headY, step);
    const st = stadiumAt(pos.x, pos.z, 2);
    if (!st) return hit;
    const b = st.bowl, [lx, lz] = toLocal(st, pos.x, pos.z), d = bowlDist(b, lx, lz), top = standsTop(st) + b.wall;
    if (!inGate(b, lx, lz) && footY < top - 0.2) {
      // the wall round the back: back in (if you're on the top tier) or out onto the concourse
      if (d > b.depth - r && d < b.depth + 1.2 + r) hit = moveTo(st, pos, lx, lz, d < b.depth + 0.6 && footY > standsTop(st) - 0.6 ? b.depth - r : b.depth + 1.2 + r, d) || hit;
      // a tier too high to step onto: back off its riser
      else if (d > 0 && d < b.depth && standsAt(st, lx, lz) > footY + step + 0.01) {
        const k = Math.max(0, Math.floor((footY + step + 1e-3) / b.rise));
        hit = moveTo(st, pos, lx, lz, k * b.step - r, d) || hit;
      }
    }
    return hit;
  };
  colliders.ray = (o, dir, maxT) => {
    const best = ray0(o, dir, maxT);
    if (!stadiumAt(o.x, o.z, 30)) return best;
    const end = Math.min(best, maxT);
    for (let t = 0.4; t < end; t += 0.4) {
      const x = o.x + dir.x * t, z = o.z + dir.z * t, st = stadiumAt(x, z);
      if (!st) continue;
      const [lx, lz] = toLocal(st, x, z), h = inWall(st, lx, lz) ? standsTop(st) + st.bowl.wall : standsAt(st, lx, lz);
      if (o.y + dir.y * t < h + 0.3) return Math.max(0.3, t - 0.4);
    }
    return best;
  };
  // the sea: solid rock under each island, a shore you climb out on, a coast the jet skis turn back at
  meta.seaReady?.then((o) => {
    for (const st of here) o?.addRock?.({ x: st.at[0], z: st.at[1], r: st.R - 1.5, y0: -150, y1: 0.4 });
  });
  const shore0 = player.hooks.shore;
  player.hooks.shore = (x, z) => (stadiumAt(x, z, 1) ? 0 : shore0?.(x, z) ?? null);
  const land0 = meta.landAt;
  meta.landAt = (x, z) => Boolean(land0?.(x, z)) || Boolean(stadiumAt(x, z, 2.6));
  // the world socket's shard for the stadiums (space's and the mountains' come first)
  const onStadium = () => player.pos.y < 160 && Boolean(stadiumAt(player.pos.x, player.pos.z, 20));
  const net0 = meta.netRegion;
  meta.netRegion = () => (net0?.() ?? null) || (onStadium() ? SPORTS_REGION : null);

  // --- the minimap ---------------------------------------------------------------------------------------------------
  const offMap = hud?.layers?.add({
    ground(g, v) {
      for (const st of here) {
        const x = v.x(st.at[0]), y = v.y(st.at[1]), r = st.R * v.ppm;
        g.fillStyle = "#3a2a5e";
        g.beginPath();
        g.arc(x, y, Math.max(2, r), 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = st.look.trim;
        g.lineWidth = Math.max(1, v.dpr);
        g.stroke();
        // the bowl
        g.save();
        g.translate(x, y);
        g.rotate(-st.ry);
        g.fillStyle = st.look.grass;
        const bx = (st.bowl.ax + st.bowl.depth * 0.5) * v.ppm, bz = (st.bowl.az + st.bowl.depth * 0.5) * v.ppm;
        g.beginPath();
        g.ellipse(0, 0, Math.max(1.5, bx), Math.max(1.5, bz), 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
    },
    labels(g, v) {
      g.font = v.font;
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (const st of here) {
        const x = v.x(st.at[0]), y = v.y(st.at[1]);
        if (x < -20 || y < -20 || x > v.S + 20 || y > v.S + 20) continue;
        g.fillStyle = "#ffffff";
        g.fillText(st.emoji, x, y);
        if (st.R * v.ppm > v.fontPx * 2.4) {
          g.lineWidth = 3 * v.dpr;
          g.strokeStyle = "rgba(10,6,24,0.85)";
          g.strokeText(st.name, x, y + v.fontPx * 1.2);
          g.fillText(st.name, x, y + v.fontPx * 1.2);
        }
      }
    },
  });

  // --- the kiosks (E): a stadium's door to its sport's page ----------------------------------------------------------
  const kiosks = new THREE.Group();
  kiosks.name = "sports-kiosks";
  meta.scene.add(kiosks);
  const offs = [];
  const posts = [], caps = []; // every post and every cap: two instanced draws for all of them
  for (const st of here) {
    const golf = st.sport === "putt", { label, verb } = kioskOf(st);
    // by the main gate (outside) and at the field's edge inside
    for (const [k, [x, z]] of [toWorld(st, 4.2, -(st.bowl.az + st.bowl.depth + 3.5)), toWorld(st, -3, -(st.bowl.az - 1.2))].entries()) {
      posts.push([x, 0.65, z]);
      caps.push([x, 1.5, z, new THREE.Color(golf ? "#ffb340" : st.look.trim).multiplyScalar(2.6)]);
      offs.push(meta.interact.add({ id: `sport:${st.id}:${k}`, at: { x, y: 1, z }, radius: 3.2, verb, label, onInteract: () => location.assign(doorOf(st)) }));
      colliders.box?.({ x, z, hw: 0.4, hd: 0.4, y0: 0, y1: 1.4, tag: `sportKiosk:${st.id}` });
    }
  }
  // a sport sharing a stadium (Send Football in The Sendium): its own kiosk on the other side of the main gate
  for (const [sport, host] of Object.entries(HOSTS)) {
    const st = here.find((x) => x.sport === host);
    if (!st) continue;
    const [x, z] = toWorld(st, -4.2, -(st.bowl.az + st.bowl.depth + 3.5)), R = RULES[sport].SPORT;
    posts.push([x, 0.65, z]);
    caps.push([x, 1.5, z, new THREE.Color("#ffb340").multiplyScalar(2.6)]);
    offs.push(meta.interact.add({ id: `sport:${sport}`, at: { x, y: 1, z }, radius: 3.2, verb: "Play", label: `${R.emoji} ${R.name}: play with Frens by code, or vs NPCs`, onInteract: () => location.assign(pageOf(sport)) }));
    colliders.box?.({ x, z, hw: 0.4, hd: 0.4, y0: 0, y1: 1.4, tag: `sportKiosk:${sport}` });
  }
  {
    const m4 = new THREE.Matrix4();
    const p = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.35, 0.45, 1.3, 10), toy("#1d2719", { rough: 0.4 }), posts.length);
    const c = new THREE.InstancedMesh(new THREE.SphereGeometry(0.42, 12, 8), neon("#ffffff", 1, { name: "kioskCaps" }), caps.length);
    posts.forEach(([x, y, z], i) => p.setMatrixAt(i, m4.makeTranslation(x, y, z)));
    caps.forEach(([x, y, z, col], i) => (c.setMatrixAt(i, m4.makeTranslation(x, y, z)), c.setColorAt(i, col)));
    for (const m of [p, c]) m.computeBoundingSphere(), kiosks.add(m);
  }

  // --- the Menu's Send Sports: every sport's page ---------------------------------------------------------------------
  let sheet = null, sheetFree = null;
  function openSheet() {
    sheet?.remove();
    sheetFree?.();
    const close = () => (sheet?.remove(), (sheet = null), sheetFree?.(), (sheetFree = null));
    sheet = h(
      "div.sp-sheet",
      { role: "dialog", "aria-modal": "true", "aria-label": "Send Sports", onclick: (e) => e.target === sheet && close() },
      h(
        "div.sp-sheet-card",
        {},
        h("div.sp-sheet-head", {}, h("b", {}, "🏟️ Send Sports"), h("button.btn.btn-sm", { type: "button", "data-tip": "Close this sheet", onclick: close, "aria-label": "Close" }, "✕")),
        h("p", {}, "Every sport has its own page: play vs NPCs, or start a party and send your Frens its code."),
        h(
          "div.sp-sheet-list",
          {},
          ...[...STADIUMS.filter((st) => st.sport).map((st) => st.sport), ...Object.keys(HOSTS)].map((sp) => h("a.btn.btn-ghost", { href: pageOf(sp), "data-tip": sp === "putt" ? "Go play Send Golf" : `Go play ${RULES[sp].SPORT.name}` }, sp === "putt" ? "⛳ Send Golf" : `${RULES[sp].SPORT.emoji} ${RULES[sp].SPORT.name}`)),
          ...STADIUMS.filter((st) => st.page).map((st) => h("a.btn.btn-ghost", { href: doorOf(st), "data-tip": `Go to ${st.name}` }, `${st.emoji} ${st.name}`)),
          h("a.btn.btn-ghost", { href: "/skate", "data-tip": "Go skate the Send Skate Park" }, "🛹 Send Skate Park"), // (part of Send Sports: the owner, 2026-12-22)
        ),
      ),
    );
    document.body.append(sheet);
    sheetFree = trapFocus(sheet, { initial: ".sp-sheet-list a", onEscape: close }); // (engine/focus.js: focus in, Tab kept in, back on close)
  }
  Menu.register("sports", { open: openSheet, label: "Send Sports", sub: "Every sport on its own page: play with Frens by code" });

  // the region: into the sports shard on an island, back out off it (as ski/index.js does for the mountains)
  let regionT = 0;
  function regionStep(dt) {
    regionT -= dt;
    if (regionT > 0) return;
    regionT = 1;
    const L = link();
    if (!L?.open) return;
    const on = onStadium(), net = meta.netRegion?.();
    if (on && L.region_ !== SPORTS_REGION && net === SPORTS_REGION) L.region(SPORTS_REGION);
    else if (!on && L.region_ === SPORTS_REGION) L.region(meta.netRegion?.() ?? meta.layout.regionAt(player.pos.x, player.pos.z) ?? meta.region ?? "town");
  }

  // the big bridges round the ring and in to the land
  const bridges = installBridges({ meta, hud });

  const api = {
    update(dt, t) {
      regionStep(dt);
      scene.update(dt, t, meta.camera);
      bridges.update(meta.camera);
    },
    scene,
    bridges,
    openSheet,
    dispose() {
      bridges.dispose();
      offMap?.();
      for (const o of offs) o?.();
      sheet?.remove();
      colliders.ground = ground0;
      colliders.push = push0;
      colliders.ray = ray0;
      meta.netRegion = net0;
      meta.landAt = land0;
      player.hooks.shore = shore0;
      scene.dispose();
      meta.scene.remove(kiosks);
    },
  };
  expose("metaSports", api);
  return api;
}
