// Quirks (UNIVERSE.md §4 "Quirks"): random, quirky toys scattered over the
// islands for anyone to poke: Boing Shrooms, the HODL Button, the Hat-o-Matic,
// Pebble the Talking Rock, Disco Floors, Glitch-a-Mole, Confetti Cannons,
// Wishing Wells, Neon Ziplines, Mega Beach Balls, the Big Gong, Selfie Spots,
// Biscuit the Napping Cat, DO NOT PRESS, Quackers the teleporting duck, Wobble
// Portals and Grumpy Clouds.
//
//   import("./quirks.js").then((m) => m.attachQuirks(world, funApi));   (fun/index.js, once the fun is up)
//
// Where they stand is planned from a seed (quirk-place.js), so every player sees
// the same toy in the same spot. What they do is in quirk-kinds.js; how they look
// in quirk-models.js; their sounds in quirk-sounds.js; their words in
// quirk-words.js; the Menu's Quirks sheet in quirk-panel.js. This file is the
// core they share: building and culling them (only the near ones draw and
// think), the "E to …" prompts, a pool of confetti, rings and rubber ducklings,
// the silly hats, the server's `quirk` message (a press other players should
// see goes out; theirs come back as the bus's "worldMsg"), the Quirk Hunt
// (quirk-hunt.js: one of each on the main islands; a first find is game XP,
// never Send Power, the server's record for a Send ID), and window.metaQuirks for tests.
import { seeing } from "../../vr/see.js";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { LOCATIONS } from "../../engine/locations.js";
import { reducedMotion } from "../../engine/loop.js";
import { P, gainXP, save, today } from "../../state.js";
import { toast } from "../../ui.js";
import { Menu, panelIsOpen } from "../menu.js";
import { TUNE } from "../player.js";
import { BUILDERS, lw } from "./quirk-kinds.js";
import { FRONT_BUILDERS } from "./front-kinds.js";
import { HAT_COUNT, duckling, makeHat } from "./quirk-models.js";
import { CROWNS, NPC_BODY, NPC_WANDER, SIZE, crystalCandidates, doorway, groundOf, npcPosts, planPrint, planQuirks } from "./quirk-place.js";
import { qplay } from "./quirk-sounds.js";
import { beachLayout } from "../beach/layout.js";
import { DUCK_HAT, HAT_NAMES, KINDS, KIND_ORDER } from "./quirk-words.js";
import { toScreen } from "./things.js";
import { HUNT_ALL_XP, HUNT_KINDS, HUNT_XP, huntPlan, setHuntTwins } from "./quirk-hunt.js";
import { rhApi, rhSignedIn } from "../../sendrh/rh.js";
import { celebrate } from "../../engine/celebrate.js";
import { loadTwins, skyFor } from "../twins.js";
import { skyPortOf, summitDock } from "../ski/resort.js";
import { breath } from "../../engine/breath.js";

let HUNT_PLAN = huntPlan(null); // (planQuirks' `hunt`: this world's spots, planFor)
const HEAR = 46; // metres: past this a quirk is silent
const SCENERY = /^(tree|pine|bush|crystal|rock|palm|cactus|lamp)-/;
const SCENERY_R = { tree: 1.8, pine: 1.6, bush: 1.2, crystal: 1.3, rock: 1.1, palm: 1.1, cactus: 1.0, lamp: 0.6 };
const MOW = /^(flower|grass)-/; // small things a quirk may stand on: cleared from under it
const TALL = new Set(["tree", "pine", "palm", "crystal", "cactus", "lamp"]); // in a zipline rider's way

let attached = null;
let planned = null;

/**
 * Plans where the quirks stand (quirk-place.js), once per world, from things every player shares: the layout,
 * the Send Blocks and shards (things: the fun on the way's), every spot a save crystal may take, the launch pads,
 * the NPCs' posts and the scenery. fun/world.js calls it before planting the Glitchling grass, which keeps clear.
 * The plan carries `ground` ([{ x, z, r }]: the ground the quirks stand on).
 */
export async function planFor(world, things = null) {
  if (planned?.world === world) return planned.plan;
  const avoid = [];
  // (each with what it is, `cat`, for metaQuirks.why(); a crystal's spot is only a spot one might take: `spot`)
  for (const b of things?.blocks ?? []) avoid.push({ x: b.x, z: b.z, r: 2.6, tall: true, cat: "block" });
  for (const s of things?.shards ?? []) avoid.push({ x: s.x, z: s.z, r: 1.6, cat: "shard" });
  for (const c of crystalCandidates(world.layout)) avoid.push({ ...c, spot: true, cat: "crystal" });
  const [sky, roster] = await Promise.all([fetch("/meta/sky.json").then((r) => (r.ok ? r.json() : null)).then((d) => skyFor(world.layout, d)).catch(() => null), fetch("/api/rh/npc").then((r) => (r.ok ? r.json() : null)).catch(() => null)]);
  for (const pad of sky?.pads?.list ?? []) if (Array.isArray(pad.p)) avoid.push({ x: pad.p[0], z: pad.p[2], r: (sky.pads.r ?? 3) + 7, cat: "pad" });
  // the Sky Port's foot in Send Town (ski/resort.js; on a palace's Deck it's up out of the way): a toy there took its E
  const port = sky?.bounds ? skyPortOf(world.layout, summitDock(sky.bounds)) : null;
  if (port && !port.deck) avoid.push({ x: port.x, z: port.z, r: 6, tall: true, cat: "skyport" });
  // the NPCs: beside their home places' doors, and the ground each one strolls round its post (npcPosts works the posts
  // out as npcs.js does; a doorstep reads differently on different screens, so both answers are kept clear)
  for (const n of roster?.npcs ?? []) {
    const p = n.home?.sea ? null : world.layout.places.get(n.home?.near);
    if (p) avoid.push({ ...doorway(p), r: 10, cat: "npcDoor" });
  }
  const posts = new Map();
  const standin = new Map(); // the doorsteps as the stand-ins have them (built from the layout: the same on every screen)
  for (const [id, pl] of world.places ?? []) {
    const dz = pl.sb?.doorLocal?.[2];
    if (Number.isFinite(dz)) standin.set(id, { x: pl.p.x + Math.sin(pl.p.ry) * (dz + 2.3), z: pl.p.z + Math.cos(pl.p.ry) * (dz + 2.3) });
  }
  for (const how of [{ doors: true, fronts: standin }, { doors: true }, { doors: false }])
    for (const o of npcPosts(world.layout, roster?.npcs ?? [], how)) posts.set(`${o.x.toFixed(2)},${o.z.toFixed(2)}`, o);
  for (const o of posts.values()) avoid.push({ x: o.x, z: o.z, r: NPC_WANDER + NPC_BODY, cat: "npc" });
  // the scenery (placed from the layout, the same for everyone): trunks, rocks, lamps, bushes; the tall ones with their
  // shape (CROWNS, scaled as each stands), for the ziplines' riders
  const m4 = new THREE.Matrix4(), v = new THREE.Vector3(), sc = new THREE.Vector3(), qu = new THREE.Quaternion(), scenery = [];
  world.scene.traverse((o) => o.isInstancedMesh && SCENERY.test(o.name) && scenery.push(o));
  for (const o of scenery) {
    await breath(); // (in short steps, a picture in between: engine/breath.js)
    const kind = o.name.split("-")[0];
    const r0 = SCENERY_R[kind] ?? 1;
    // (a tree's or a pine's mesh is named <kind>-<region>-<species>[-far] by trees.js: its species' own shape)
    const crown = TALL.has(kind) ? (CROWNS[o.name.split("-")[2]] ?? CROWNS[kind]) : null;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m4);
      m4.decompose(v, qu, sc);
      const a = { x: v.x, z: v.z, r: r0 * Math.max(sc.x, sc.z), tall: TALL.has(kind), soft: kind === "bush", cat: kind };
      if (crown) a.slabs = crown.map(([y0, y1, r]) => [y0 * sc.y, y1 * sc.y, r * Math.max(sc.x, sc.z)]);
      avoid.push(a);
    }
  }
  if (world.layout?.kind === "spiral") setHuntTwins(await loadTwins()); // (Sendy Universe: the hunt at its twins)
  HUNT_PLAN = huntPlan(world.layout);
  await breath();
  const plan = planQuirks(world.layout, avoid, null, HUNT_PLAN);
  if (plan.huntClash.length) console.warn("Quirk Hunt spots with something in the way (quirk-hunt.js)", plan.huntClash);
  plan.ground = groundOf(plan);
  planned = { world, plan, avoid };
  return plan;
}

/** A door-side toy's moving parts show and think within this share of a quirk's distance; its still parts are merged. */
const FRONT_NEAR = 0.35;
/**
 * The door-side toys' still meshes (front-kinds.js `still`), one island at a time, merged by material into a few
 * meshes in world space, so a whole island's benches, boards, kiosks and posts are a handful of draw calls. Returns
 * [{ mesh, x, z, r }] (its middle and reach, for culling).
 */
function mergeFrontage(group, instances) {
  const byRegion = new Map();
  for (const inst of instances) {
    if (!inst.q.front || !inst.still?.length) continue;
    inst.root.updateMatrixWorld(true);
    if (!byRegion.has(inst.q.region)) byRegion.set(inst.q.region, []);
    byRegion.get(inst.q.region).push(inst);
  }
  const out = [];
  for (const [region, list] of byRegion) {
    const byMat = new Map();
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    // two meshes an island: the lit parts (the glossy ones join the satin, their colours kept) and the neon
    const solid = list.flatMap((i) => i.still).find((m) => m.material.name === "Toy_quirk")?.material;
    for (const inst of list) {
      x0 = Math.min(x0, inst.q.x), x1 = Math.max(x1, inst.q.x), z0 = Math.min(z0, inst.q.z), z1 = Math.max(z1, inst.q.z);
      for (const m of inst.still) {
        const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
        const mat = m.material.isMeshBasicMaterial || !solid ? m.material : solid;
        if (!byMat.has(mat)) byMat.set(mat, { geos: [] });
        byMat.get(mat).geos.push(g);
        m.parent?.remove(m);
        m.geometry.dispose();
      }
    }
    const holder = new THREE.Group();
    holder.name = `frontage-${region}`;
    for (const [mat, { geos }] of byMat) {
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = false; // (each shadow cascade would draw it again: they are small, and stand on the ground)
      mesh.receiveShadow = true;
      mesh.name = `frontage-${region}-${mat.name}`;
      holder.add(mesh);
    }
    group.add(holder);
    out.push({ mesh: holder, x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2 + 4 });
  }
  return out;
}

/**
 * A World Kit world's own quirks (kit/install.js): its quirk pieces ({ id, ref, x, z, ry° }) as a plan, none of Sendy
 * Universe's (no Quirk Hunt, so no hunt XP). A zipline's far tower stands 24 m in front of it; the first rubber duck's
 * hiding spots are round where it was put.
 */
export function kitPlan(list) {
  const quirks = [];
  let duckSpots = [];
  list.forEach((o, n) => {
    const q = { id: `kit.${o.id}`, kind: o.ref, region: "kit", n, x: o.x, z: o.z, ry: ((o.ry ?? 0) * Math.PI) / 180, hunt: false };
    if (q.kind === "zip") q.b = lw(q, 0, 24);
    if (q.kind === "duck") return void (duckSpots.length || (duckSpots = [{ x: q.x, z: q.z }, lw(q, 7, 2), lw(q, -6, 5), lw(q, 2, -8)]));
    if (KINDS[q.kind]) quirks.push(q);
  });
  const plan = { quirks, duckSpots, huntClash: [] };
  plan.ground = groundOf(plan);
  return plan;
}

/**
 * Puts the quirks into a mounted world (once). fun: the fun on the way's API (its things, grass and HUD); plan: a world's
 * own (kitPlan) in place of Sendy Universe's.
 */
export async function attachQuirks(world, fun = null, { plan: own = null } = {}) {
  if (attached?.world === world) return attached.api;
  if (!document.querySelector('link[href="/css/meta-quirks.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-quirks.css" }));
  const layer = world.host.querySelector(".meta-layer");
  const group = new THREE.Group();
  group.name = "quirks";
  world.scene.add(group);
  const offs = [];
  const S = { busy: 0, moonUntil: 0, gravity: TUNE.gravity, dnp: { step: 0, at: 0 }, hatAt: -1e9, lastHat: -1, myDuck: false };

  const plan = own ?? (await planFor(world, fun?.things));
  mow(world, plan);

  // --- shared bits: confetti and rain, rings, flying rubber ducklings ---------------------------------------
  const bits = createBits(group, world);
  const rings = createRings(group, world.camera);
  const ducks = createDucks(group, world);

  // --- the player's own record (in the game save, P.quirks) -------------------------------------------------
  const store = () => {
    const st = (P.quirks ??= {});
    st.seen ??= {};
    return st;
  };
  const saveStore = () => save();
  const daily = () => {
    const st = store();
    if (st.daily?.day !== today()) st.daily = { day: today() };
    return st.daily;
  };

  // --- words over the world --------------------------------------------------------------------------------
  const fv = new THREE.Vector3();
  function float(x, y, z, text, kind = "") {
    if (fv.set(x, y, z).project(seeing(world.camera)).z > 1) return; // behind the camera
    const pt = toScreen(world, x, y, z), r = layer.getBoundingClientRect();
    if (pt.x < r.left - 40 || pt.x > r.right + 40 || pt.y < r.top - 40 || pt.y > r.bottom + 40) return;
    const el = document.createElement("span");
    el.className = `fun-float quirk-float${kind ? ` fun-float-${kind} quirk-float-${kind}` : ""}`;
    el.textContent = text;
    el._at = { x, y, z }; // (right there, in VR: vr/floats.js)
    el.style.left = `${pt.x - r.left}px`;
    el.style.top = `${pt.y - r.top}px`;
    layer.append(el);
    setTimeout(() => el.remove(), 1600);
  }
  function say(anchor, text, { ms = 5000, y = 0, cls = "" } = {}) {
    const el = document.createElement("div");
    el.className = `meta-bubble quirk-bubble${cls ? ` ${cls}` : ""}`;
    el.textContent = text;
    const tag = world.labels.add({ anchor, el, y, far: 42, priority: 3, inside: true });
    tag.force = true;
    const t = setTimeout(() => tag.remove(), ms);
    return { el, remove: () => (clearTimeout(t), tag.remove()) };
  }
  function pop(anchor, emoji, word) {
    const wrap = document.createElement("div");
    wrap.className = "meta-emote-pop quirk-pop";
    const inner = document.createElement("span");
    const i = document.createElement("i");
    i.textContent = emoji;
    const b = document.createElement("b");
    b.textContent = word;
    inner.append(i, b);
    wrap.append(inner);
    const tag = world.labels.add({ anchor, el: wrap, y: 3.1, far: 60, priority: 4 });
    tag.force = true;
    setTimeout(() => tag.remove(), 1900);
  }
  function bang(anchor, y = 1.4) {
    const el = document.createElement("span");
    el.className = "fun-bang quirk-bang";
    el.textContent = "!";
    const tag = world.labels.add({ anchor, el, y, far: 50, priority: 5 });
    tag.force = true;
    setTimeout(() => tag.remove(), 900);
  }
  function label(anchor, text, { y = 1, cls = "", far = 30 } = {}) {
    const el = document.createElement("span");
    el.className = `quirk-label${cls ? ` ${cls}` : ""}`;
    el.textContent = text;
    el.setAttribute("aria-hidden", "true");
    return world.labels.add({ anchor, el, y, far, priority: -1 });
  }
  function flash() {
    if (reducedMotion()) return;
    const el = document.createElement("div");
    el.className = "quirk-flash";
    layer.append(el);
    setTimeout(() => el.remove(), 700);
  }

  // --- found: the Quirk Hunt (quirk-hunt.js), the first time you use each of the main islands' quirks -----------------
  // A guest's finds are this browser's; a Send ID's are the server's record (it must have seen you there on the world
  // socket), mirrored into the save. Each first find is HUNT_XP game XP, the last HUNT_ALL_XP more.
  const hunt = () => (store().hunt ??= {});
  const huntN = () => HUNT_KINDS.filter((k) => hunt()[k]).length;
  const asking = new Set();
  function found(q) {
    if (!q.hunt || hunt()[q.kind] || asking.has(q.kind)) return;
    if (rhSignedIn()) return void claim(q);
    credit(q, HUNT_XP + (huntN() === HUNT_KINDS.length - 1 ? HUNT_ALL_XP : 0));
  }
  async function claim(q, tries = 0) {
    asking.add(q.kind);
    let again = false;
    try {
      const r = await rhApi("meta/quirkhunt", { kind: q.kind });
      credit(q, (r.xp ?? 0) + (r.bonus ?? 0));
      if (r.uxp > 0) import("../uxp.js").then((u) => u.noteUxp(r.uxp)).catch(() => {}); // the server's level counted it
    } catch (e) {
      if (e?.body?.already) (hunt()[q.kind] = today()), huntChanged();
      else if (e?.body?.notHere && tries < 3) again = true; // (the world socket hasn't caught up with you yet)
      else toast("The Quirk Hunt couldn't save that find just now: try it again in a moment.", { kind: "warn", ms: 3600 });
    } finally {
      asking.delete(q.kind);
    }
    if (again) setTimeout(() => !hunt()[q.kind] && claim(q, tries + 1), 1500);
  }
  function credit(q, xp) {
    hunt()[q.kind] = today();
    const n = huntN(), K = KINDS[q.kind];
    qplay("found");
    const pp = world.player.pos;
    setTimeout(() => float(pp.x, pp.y + 3.1, pp.z, `Quirk found: ${K.name}!`, "gold"), 350);
    if (xp) gainXP(xp, null);
    toast(`${K.icon} Quirk Hunt: ${K.name} found! ${n} of ${HUNT_KINDS.length}${xp ? ` · +${xp} XP` : ""}`, { kind: "gold", ms: 4200 });
    // Sendy's moment (engine/celebrate.js): a small pop for a find; the last one, the whole hunt, is a cut scene
    celebrate(n === HUNT_KINDS.length ? { kind: "perfect", tier: "big", title: "Quirk Hunter!", sub: `Every quirk found: all ${n}`, emoji: "🏅" } : { kind: "find", title: "Quirk found!", sub: `${K.name} · ${n} of ${HUNT_KINDS.length}`, emoji: K.icon });
    if (n === HUNT_KINDS.length) fun?.hud?.say?.("Every quirk in the world, found! You're a Quirk Hunter: your badge is on the Quirk Hunt card.", { ms: 8000 });
    else if (n === 1) fun?.hud?.say?.(`You found a quirk! ${HUNT_KINDS.length} are hiding round the world, and Menu → Quirk Hunt has a hint for each one.`, { ms: 8000 });
    huntChanged();
  }
  function huntChanged() {
    registerHunt();
    save();
  }
  /** A Send ID's finds as the server has them (the record), into the save; a guest's stay as they are. */
  async function syncHunt() {
    if (!rhSignedIn()) return;
    const r = await rhApi("meta/quirkhunt").catch(() => null);
    if (!Array.isArray(r?.found)) return;
    const was = JSON.stringify(hunt());
    const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
    store().hunt = Object.fromEntries(r.found.filter((f) => HUNT_KINDS.includes(f.kind)).map((f) => [f.kind, dayOf(f.at)]));
    if (JSON.stringify(hunt()) !== was) huntChanged();
  }
  function xpDaily(key, n, q) {
    const d = daily();
    if (d[key]) return;
    d[key] = 1;
    gainXP(n, null);
    save();
    void q;
  }

  // --- the network: a press others should see, and theirs ----------------------------------------------------
  const r2 = (v) => Math.round(v * 100) / 100;
  // a world server from before quirks answers `quirk` with "unknown type": that refusal is swallowed (it isn't the
  // player's business) and nothing more goes out this session
  function heedOldServer() {
    const chat = window.metaSocial?.chat;
    if (!chat?.refusal || chat.refusal.quirks) return;
    const refusal = chat.refusal;
    chat.refusal = (m) => (m?.code === "bad" && /^unknown type quirk/.test(m.msg ?? "") ? void (S.noServer = true) : refusal(m));
    chat.refusal.quirks = true;
  }
  function send(q, k, extra = {}) {
    const L = window.metaSocial?.link;
    if (S.noServer || !L?.open || !L.you || L.you.guest) return false;
    heedOldServer();
    const at = extra.at ?? (extra.p ? [extra.p[0], extra.p[2]] : [q.x, q.z]);
    const msg = { t: "quirk", q: q.id, k, at: [r2(at[0]), r2(at[1])] };
    if (extra.p) msg.p = extra.p.map(r2);
    if (extra.v) msg.v = extra.v.map(r2);
    if (Number.isFinite(extra.of) && extra.of > 0) msg.of = extra.of; // (a ball's rest: the kick it settles)
    return L.send(msg);
  }
  /** Asks the server for its last word on a beach ball (guests may: it's only a question). */
  function ask(q) {
    const L = window.metaSocial?.link;
    if (S.noServer || !L?.open || !L.you) return false;
    const pp = world.player.pos;
    return L.send({ t: "quirk", q: q.id, k: 2, at: [r2(pp.x), r2(pp.z)] });
  }
  // which instance we're in (the balls ask again in a new one): updated each frame, allocating only on a change
  const link = { key: "", region: null, inst: -1, id: -1 };
  function linkNow() {
    const L = window.metaSocial?.link;
    const inst = L?.open && L.you ? L.instance : -1, id = L?.open && L.you ? L.you.id : -1;
    if (inst === link.inst && id === link.id && (L?.region ?? null) === link.region) return;
    link.inst = inst;
    link.id = id;
    link.region = L?.region ?? null;
    link.key = inst >= 0 ? `${inst}:${id}` : "";
  }
  const players = (x, z, r) => {
    const out = [];
    for (const p of window.metaSocial?.players?.list ?? []) {
      const pos = p.e?.root?.position;
      if (pos && (pos.x - x) ** 2 + (pos.z - z) ** 2 < r * r) out.push({ id: p.id, e: p.e });
    }
    return out;
  };
  const npcs = (x, z, r) => {
    const out = [];
    world.entities.each((e) => {
      if (e.kind !== "npc") return;
      const pos = e.root.position;
      if ((pos.x - x) ** 2 + (pos.z - z) ** 2 < r * r) out.push(e);
    });
    return out;
  };
  const entity = (id) => window.metaSocial?.players?.get(id)?.e ?? null;
  const NO_AT_CHECK = new Set(["ball", "duck", "cloud"]);
  offs.push(
    world.bus.on("worldMsg", (m) => {
      if (m?.t !== "quirk") return;
      const inst = byId.get(m.q);
      if (!inst || !Number.isInteger(m.k) || m.k < 0) return;
      const q = inst.q;
      if (m.id != null && m.id === window.metaSocial?.players?.youId) {
        // our own press, back from the server: only a beach ball's comes back (with the server's stamp on it)
        if (q.kind === "ball") inst.echo?.(m);
        return;
      }
      const atOk = NO_AT_CHECK.has(q.kind) || (q.kind === "hats" && m.k >= 100) || (Array.isArray(m.at) && Math.hypot(m.at[0] - q.x, m.at[1] - q.z) < 4);
      if (!atOk) return;
      try {
        inst.remote?.(m);
      } catch (e) {
        console.warn("a quirk tripped over someone else's press", e);
      }
    }),
  );

  // --- hats (yours, and theirs) ----------------------------------------------------------------------------------
  const worn = new Map(); // "you" | "p:<id>" -> { hat, node, hid, until, idx }
  function unwear(key) {
    const w = worn.get(key);
    if (!w) return;
    w.hat.removeFromParent();
    for (const o of w.hid) o.visible = true;
    worn.delete(key);
  }
  async function wearOn(key, avatar, idx, secs) {
    if (!avatar) return;
    await avatar.ready;
    unwear(key);
    const node = avatar.attach?.head;
    const hat = makeHat(idx);
    const hid = [];
    if (node) {
      for (const c of node.children) if (c.visible) (c.visible = false), hid.push(c);
      hat.scale.setScalar(1 / (avatar.model?.scale.x || 1));
      node.add(hat);
    } else {
      hat.position.y = 1.85;
      avatar.root.add(hat);
    }
    worn.set(key, { hat, node, hid, until: secs === Infinity ? Infinity : performance.now() + secs * 1000, idx });
  }
  function wearMine(idx, secs) {
    S.hatAt = performance.now();
    S.lastHat = idx;
    S.myDuck = false;
    return wearOn("you", world.avatar, idx, secs);
  }
  function wearTheirs(id, k) {
    const e = entity(id);
    if (!e?.avatar) return;
    if (k === 255) return unwear(`p:${id}`);
    const idx = k >= 100 ? k - 100 : k;
    if (idx < 0 || idx >= HAT_COUNT) return;
    wearOn(`p:${id}`, e.avatar, idx, k >= 100 ? 600 : 60);
  }
  /** The Duck Hat (earned from Quackers): on or off, and everyone near you sees it. */
  function setDuckHat(on) {
    const st = store();
    if (!st.duckHat) return false;
    st.wearDuck = on;
    save();
    const hatsQ = plan.quirks.find((q) => q.kind === "hats");
    const pp = world.player.pos;
    if (on) {
      wearOn("you", world.avatar, DUCK_HAT, Infinity);
      S.myDuck = true;
      if (hatsQ) send(hatsQ, 100 + DUCK_HAT, { at: [pp.x, pp.z] });
    } else {
      unwear("you");
      S.myDuck = false;
      if (hatsQ) send(hatsQ, 255, { at: [pp.x, pp.z] });
    }
    return true;
  }
  // a player who arrives near you sees your Duck Hat too
  let duckSaid = 0;
  offs.push(
    world.bus.on("entityAdd", ({ kind }) => {
      if (kind !== "player" || !S.myDuck || performance.now() - duckSaid < 8000) return;
      duckSaid = performance.now();
      const hatsQ = plan.quirks.find((q) => q.kind === "hats");
      const pp = world.player.pos;
      if (hatsQ) setTimeout(() => send(hatsQ, 100 + DUCK_HAT, { at: [pp.x, pp.z] }), 600);
    }),
  );

  // --- the DO NOT PRESS button's patience, moon gravity, shrinking --------------------------------------------------
  function dnpStep() {
    const now = performance.now();
    if (now - S.dnp.at > 5 * 60_000) S.dnp.step = 0;
    S.dnp.step = Math.min(7, S.dnp.step + 1);
    S.dnp.at = now;
    return S.dnp.step;
  }
  function moonGravity(secs) {
    TUNE.gravity = S.gravity * 0.42;
    S.moonUntil = performance.now() + secs * 1000;
    toast(`🌙 Moon gravity for ${secs} seconds`, { kind: "gold", ms: 2600 });
  }
  const shrunk = new Map(); // key -> { root, until }
  function shrink(id, secs) {
    const key = id == null ? "you" : `p:${id}`;
    const root = id == null ? world.avatar.root : entity(id)?.avatar?.root;
    if (!root) return;
    root.scale.setScalar(0.5);
    shrunk.set(key, { root, until: performance.now() + secs * 1000 });
  }

  // --- going places: a portal (or the Quirks sheet) puts you beside a quirk -------------------------------------
  function teleportTo(x, z, ry) {
    const p = world.player;
    if (p.state.frozen || S.busy) return false;
    const from = p.pos;
    world.fx.warp(from.x, from.y, from.z, "#ff2bd6");
    const g = world.colliders.ground(x, z, 4, 4);
    world.snapTo([x, g > -Infinity ? g : 0.4, z], ry);
    world.cam.snap(p);
    world.cam.face(ry + Math.PI);
    world.fx.warp(x, g > -Infinity ? g : 0, z, "#ff2bd6");
    world.bus.emit("teleport", { reason: "warp", p: p.pos, region: world.layout.regionAt(x, z) });
    return true;
  }
  /** Beside quirk q, facing it: its front if the camera has room there, else the side with the most. */
  const rayDir = new THREE.Vector3(), rayFrom = new THREE.Vector3(), probe = new THREE.Vector3();
  function visit(q) {
    const inst = byId.get(q.id);
    const at = inst?.at?.() ?? inst?.spot?.() ?? (q.kind === "selfie" ? lw(q, 0, 3.6) : q);
    const D = q.kind === "selfie" ? 2.6 : q.kind === "disco" ? 3.9 : q.kind === "mole" ? 3.2 : 3.4;
    const base = q.kind === "duck" || q.kind === "ball" || q.kind === "cloud" ? 0 : q.ry;
    let best = null;
    for (const k of [0, 1, -1, 2, -2, 3, -3, 4]) {
      const a = base + (k * Math.PI) / 4;
      const x = at.x + Math.sin(a) * D, z = at.z + Math.cos(a) * D;
      if (world.layout.islandAt(x, z) == null || Math.abs(world.colliders.ground(x, z, 1, 0.6)) > 0.6) continue;
      probe.set(x, 0, z);
      if (world.colliders.push(probe, 0.45, 0.05, 1.8)) continue;
      // room for the camera behind you (looking at the quirk)
      rayFrom.set(x, 1.35, z);
      rayDir.set(Math.sin(a) * Math.cos(0.34), Math.sin(0.34), Math.cos(a) * Math.cos(0.34));
      const room = world.colliders.ray(rayFrom, rayDir, 9);
      if (!best || room > best.room + 0.5) best = { x, z, room };
      if (room >= 8.9) break;
    }
    if (!best) best = { x: at.x + 2, z: at.z + 2 };
    qplay("portal");
    return teleportTo(best.x, best.z, Math.atan2(at.x - best.x, at.z - best.z));
  }
  function portalTo(from) {
    const pool = instances.filter((i) => i.q.hunt && i.q.kind !== "portal" && i.q.kind !== "zip" && i.q.kind !== "duck" && i.q.id !== from.id);
    const away = pool.filter((i) => i.q.region !== from.region);
    const list = away.length && Math.random() < 0.7 ? away : pool;
    const dest = list[Math.floor(Math.random() * list.length)];
    if (!dest) return;
    const ok = visit(dest.q);
    if (ok) setTimeout(() => float(world.player.pos.x, world.player.pos.y + 2.6, world.player.pos.z, `Wheee! ${KINDS[dest.q.kind].icon}`, "gold"), 250);
  }
  const nearPlace = (spot) => {
    let best = null, bd = Infinity;
    for (const pl of world.places.values()) {
      const d = Math.hypot(pl.p.x - spot.x, pl.p.z - spot.z);
      if (d < bd) (bd = d), (best = pl.p.id);
    }
    return best ? LOCATIONS[best]?.name ?? best : "the world";
  };

  // --- the context every quirk is built with ---------------------------------------------------------------------
  let building = null; // the instance being built (its prompts and colliders belong to it)
  const vol = (x, z) => {
    const c = world.camera.position;
    return Math.max(0, 1 - Math.hypot(c.x - x, c.z - z) / HEAR);
  };
  const ctx = {
    world,
    scene: group,
    get player() {
      return world.player;
    },
    get avatar() {
      return world.avatar;
    },
    colliders: world.colliders,
    fx: world.fx,
    bits,
    rings,
    ducks,
    reduced: reducedMotion,
    vol,
    play(name, x, z, opts = {}) {
      const v = (opts.v ?? 1) * vol(x, z);
      if (v > 0.04) qplay(name, { ...opts, v });
    },
    float,
    say,
    pop,
    bang,
    label,
    flash,
    toast: (t) => toast(t, { kind: "good", ms: 3800 }),
    panel: (o) => Menu.panel(o),
    openPlace: (id) => Menu.openPlace(id),
    /** The Sendy box with someone else's name and buttons (a noticeboard): fun/hud.js say's options. */
    aside: (text, o = {}) => (fun?.hud?.say ? fun.hud.say(text, { ms: 9000, ...o }) : toast(text, { kind: "good", ms: 6000 })),
    sendy: (text) => (fun?.hud?.say ? fun.hud.say(text, { ms: 7000 }) : toast(text, { kind: "gold", ms: 5000 })),
    shake: (a) => world.cam.shake(a, reducedMotion()),
    found,
    xpDaily,
    store,
    saveStore,
    send,
    ask,
    link,
    players,
    npcs,
    entity,
    youNear: (x, z, r) => (world.player.pos.x - x) ** 2 + (world.player.pos.z - z) ** 2 < r * r,
    busy: () => S.busy > 0 || world.flags.warping || world.player.state.frozen,
    hold: (why) => (S.busy++, world.controls.hold(why)),
    release: (why) => ((S.busy = Math.max(0, S.busy - 1)), world.controls.release(why)),
    wearMine,
    wearTheirs,
    hatWait: () => Math.max(0, 20 - (performance.now() - S.hatAt) / 1000),
    lastHat: () => S.lastHat,
    dnpStep,
    moonGravity,
    shrink,
    portalTo,
    nearPlace,
    /** The Quirk Hunt quirk nearest (x, z) you haven't found yet: { kind, hint, d } (null: all found). The noticeboards. */
    huntHint(x, z) {
      let best = null;
      for (const h of HUNT_PLAN.spots) {
        if (hunt()[h.kind]) continue;
        const d = Math.hypot(h.x - x, h.z - z);
        if (!best || d < best.d) best = { kind: h.kind, hint: h.hint, d };
      }
      return best;
    },
    openHunt: () => openPanel(),
    interact(o) {
      const inst = building;
      const kind = o.q.kind;
      let off = null;
      const h = {
        verb: o.verb ?? KINDS[kind].verb,
        label: o.label ?? KINDS[kind].name,
        hold: o.hold ?? null, // what holding E does (o.onHold), shown in the prompt
      };
      const add = () => {
        off?.();
        off = world.interact.add({
          id: o.id ?? `quirk:${o.q.id}`,
          at: o.at,
          radius: o.radius ?? 2.6,
          verb: h.verb,
          label: h.label,
          priority: o.priority ?? 0.1,
          enabled: () => inst.root.visible && !(S.busy > 0) && (o.enabled ? o.enabled() : true),
          onInteract: () => {
            if (S.busy > 0 || world.player.state.frozen) return;
            o.onInteract?.();
          },
          hold: h.hold,
          onHold: o.onHold
            ? () => {
                if (S.busy > 0 || world.player.state.frozen) return;
                o.onHold();
              }
            : null,
        });
      };
      add();
      inst.offs.push(() => off?.());
      (inst.acts ??= []).push(() => o.onInteract?.());
      return {
        get verb() {
          return h.verb;
        },
        set verb(v) {
          if (v !== h.verb) (h.verb = v), add();
        },
        get label() {
          return h.label;
        },
        set label(v) {
          if (v !== h.label) (h.label = v), add();
        },
        set hold(v) {
          if (v !== h.hold) (h.hold = v), add();
        },
      };
    },
    collide({ circle, box }) {
      const tag = `quirk:${building.q.id}`;
      const c = circle ? world.colliders.circle({ ...circle, tag }) : world.colliders.box({ ...box, tag });
      building.offs.push(() => world.colliders.remove(c));
      return c;
    },
    on(name, fn) {
      const off = world.bus.on(name, fn);
      building.offs.push(off);
      return off;
    },
  };

  // --- build them ------------------------------------------------------------------------------------------------
  const instances = [];
  const byId = new Map();
  const make = (q) => {
    building = { q, offs: [], root: { visible: true } };
    try {
      if (q.front) q.placeName = LOCATIONS[q.place]?.name ?? q.place;
      const inst = (q.front ? FRONT_BUILDERS : BUILDERS)[q.kind](ctx, q);
      Object.assign(building, inst);
      building.root.name ||= `quirk-${q.id}`;
      group.add(building.root);
      instances.push(building);
      byId.set(q.id, building);
    } catch (e) {
      console.warn(`the ${q.kind} quirk could not be built`, e);
      for (const off of building.offs) off();
    }
    building = null;
  };
  for (const q of plan.quirks) await breath(), make(q);
  await breath();
  // Mega Beach Balls on Sendy Beach round the mountains (beach/layout.js), once they're up: in the mountains' region ("ski")
  world.skiReady?.then((ski) => {
    if (!ski?.M || attached?.world !== world) return;
    beachLayout(ski.M).balls.forEach((b, n) => make({ id: b.id, kind: "ball", region: "beach", net: "ski", n, x: b.x, y: b.y, z: b.z, ry: 0 }));
  });
  const frontage = mergeFrontage(group, instances);
  if (plan.duckSpots.length) make({ id: "duck.town.0", kind: "duck", region: "town", n: 0, x: plan.duckSpots[0].x, z: plan.duckSpots[0].z, ry: 0, spots: plan.duckSpots, hunt: true });
  if (store().wearDuck && store().duckHat) setTimeout(() => setDuckHat(true), 1500);

  // --- each frame: the near ones think and draw (resting whenever the world does) ------------------------------------
  let raf = 0, last = 0, t = 0, cullT = 0;
  const camPos = new THREE.Vector3();
  function cull() {
    const tier = world.engine.tier ?? 3;
    const far = tier >= 3 ? 95 : tier === 2 ? 72 : 52;
    camPos.copy(world.camera.position);
    for (const inst of instances) {
      const c = inst.cull ?? {};
      const at = c.dynamic ? c.dynamic() : c.x != null ? c : inst.q;
      const d = Math.hypot(at.x - camPos.x, at.z - camPos.z) - (c.r ?? 6);
      inst.root.visible = d < (inst.q.front ? far * FRONT_NEAR : far);
    }
    for (const f of frontage) f.mesh.visible = Math.hypot(f.x - camPos.x, f.z - camPos.z) - f.r < far * 1.6;
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const f = world.flags;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    if (!f.visible || !f.running || f.under || Menu.isOpen() || panelIsOpen()) return;
    t += dt;
    const reduced = reducedMotion();
    linkNow();
    cullT -= dt;
    if (cullT <= 0) {
      cullT = 0.25;
      cull();
    }
    for (const inst of instances) {
      if (!inst.root.visible && !inst.active?.()) continue;
      try {
        inst.update?.(dt, t, reduced);
      } catch (e) {
        console.warn(`the ${inst.q.kind} quirk tripped`, e);
        inst.update = null;
      }
    }
    bits.update(dt);
    rings.update(dt);
    ducks.update(dt);
    // hats: their little motions, and the minute running out
    const ms = performance.now();
    for (const [key, w] of worn) {
      if (ms > w.until) {
        unwear(key);
        if (key === "you") {
          float(world.player.pos.x, world.player.pos.y + 2.4, world.player.pos.z, "Hat's gone!", "info");
          if (store().wearDuck && store().duckHat) setDuckHat(true); // back to the Duck Hat
        }
        continue;
      }
      w.hat.traverse((o) => {
        if (o.userData.spin) o.rotation.y += dt * o.userData.spin;
        if (o.userData.flop) o.rotation.z = reduced ? 0 : Math.sin(t * 9) * 0.35;
        if (o.userData.bob) o.position.y = reduced ? 0 : Math.abs(Math.sin(t * 4)) * 0.06;
        if (o.userData.hover) o.position.y = reduced ? 0.05 : 0.08 + Math.sin(t * 3) * 0.05;
      });
    }
    if (S.moonUntil && ms > S.moonUntil) {
      S.moonUntil = 0;
      TUNE.gravity = S.gravity;
      toast("Gravity's back", { kind: "good", ms: 1800 });
    }
    for (const [key, s] of shrunk) if (ms > s.until) (s.root.scale.setScalar(1), shrunk.delete(key));
  }
  cull();
  raf = requestAnimationFrame(frame);

  // --- the Menu's Quirk Hunt card, and the finds on the minimap ------------------------------------------------------
  function openPanel() {
    syncHunt().catch(() => {});
    return import("./quirk-panel.js").then((m) => m.openQuirks(api));
  }
  function registerHunt() {
    const n = huntN();
    Menu.register("quirks", { open: openPanel, label: "Quirk Hunt", sub: n === HUNT_KINDS.length ? "🏅 Quirk Hunter: all found" : `${n} of ${HUNT_KINDS.length} quirks found` });
  }
  registerHunt();
  syncHunt().catch(() => {});
  const offMap = world.minimap?.layers?.add({
    labels(g, v) {
      const got = hunt();
      g.font = v.font;
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (const inst of instances) {
        if (!inst.q.hunt || !got[inst.q.kind]) continue;
        const at = inst.q.kind === "duck" ? inst.spot?.() ?? inst.q : inst.q;
        const x = v.x(at.x), y = v.y(at.z);
        if (x < -20 || y < -20 || x > v.S + 20 || y > v.S + 20) continue;
        g.fillText(KINDS[inst.q.kind].icon, x, y);
      }
    },
  });
  if (offMap) offs.push(offMap);

  const api = {
    plan,
    print: planPrint(plan),
    instances,
    byId,
    get list() {
      return instances.map((i) => ({ id: i.q.id, kind: i.q.kind, region: i.q.region, x: i.q.x, z: i.q.z, visible: i.root.visible }));
    },
    store,
    /** The Quirk Hunt: { found: { kind: day }, n, total } (quirk-hunt.js), and its sync with the server. */
    get hunt() {
      return { found: { ...hunt() }, n: huntN(), total: HUNT_KINDS.length, clash: plan.huntClash, sync: syncHunt };
    },
    seenN: huntN,
    kinds: KIND_ORDER,
    visit,
    setDuckHat,
    wearMine,
    hatNames: HAT_NAMES,
    duckSpot: () => byId.get("duck.town.0")?.spot?.() ?? null,
    nearPlace,
    openPanel,
    /** Tests and the console: plans again from the same ground and says why spots were turned down (planQuirks' why). */
    why() {
      const why = {};
      planQuirks(world.layout, planned?.avoid ?? [], why, HUNT_PLAN);
      return why;
    },
    /** Tests and the console: what planFor kept clear ([{ x, z, r, tall?, soft?, slabs? }]). */
    get avoid() {
      return planned?.avoid ?? [];
    },
    /** Tests and the console: run a quirk's prompt (its i-th) as if you'd pressed E beside it. */
    poke(id, i = 0) {
      const fn = byId.get(id)?.acts?.[i];
      if (!fn) return false;
      fn();
      return true;
    },
    dispose() {
      cancelAnimationFrame(raf);
      for (const inst of instances) {
        try {
          inst.dispose?.();
        } catch {}
        for (const off of inst.offs) off();
      }
      for (const off of offs) off();
      for (const key of [...worn.keys()]) unwear(key);
      for (const s of shrunk.values()) s.root.scale.setScalar(1);
      TUNE.gravity = S.gravity;
      world.scene.remove(group);
      attached = null;
    },
  };
  attached = { world, api };
  window.metaQuirks = api;
  return api;
}

/** Clears the flowers and grass tufts from under each quirk (and the zipline towers, the cat's naps, the duck's spots). */
function mow(world, plan) {
  const spots = [];
  for (const q of plan.quirks) {
    spots.push({ x: q.x, z: q.z, r: (SIZE[q.kind] ?? 1.5) + 0.4, bushes: true });
    if (q.b) spots.push({ x: q.b.x, z: q.b.z, r: 1.4 });
    if (q.kind === "selfie") spots.push({ ...lw(q, 0, 3.6), r: 1.4 });
    if (q.kind === "gong") spots.push({ ...lw(q, 0, 2.2), r: 1.2 });
    for (const n of q.naps ?? []) spots.push({ x: n.x, z: n.z, r: 1 });
  }
  for (const d of plan.duckSpots) spots.push({ x: d.x, z: d.z, r: 1.2 });
  const m4 = new THREE.Matrix4(), v = new THREE.Vector3(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
  world.scene.traverse((o) => {
    const bush = o.isInstancedMesh && /^bush-/.test(o.name);
    if (!o.isInstancedMesh || !(MOW.test(o.name) || bush)) return;
    let hit = false;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m4);
      v.setFromMatrixPosition(m4);
      for (const s of spots)
        if ((!bush || s.bushes) && (s.x - v.x) ** 2 + (s.z - v.z) ** 2 < (s.r + (bush ? 1 : 0)) ** 2) {
          o.setMatrixAt(i, zero);
          hit = true;
          break;
        }
    }
    if (hit) o.instanceMatrix.needsUpdate = true;
  });
}

// --- confetti and rain: one instanced mesh of little cards, nothing allocated while it plays ----------------------
function createBits(group, world) {
  const N = 420;
  const geo = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, toneMapped: false });
  mat.name = "quirkBits";
  const im = new THREE.InstancedMesh(geo, mat, N);
  im.name = "quirk-bits";
  im.frustumCulled = false;
  im.visible = false;
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < N; i++) {
    im.setMatrixAt(i, zero);
    im.setColorAt(i, new THREE.Color(1, 1, 1));
  }
  group.add(im);
  const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), rot = new Float32Array(N * 3), spin = new Float32Array(N * 3);
  const life = new Float32Array(N), max = new Float32Array(N), sx = new Float32Array(N), sy = new Float32Array(N), grav = new Float32Array(N), drag = new Float32Array(N);
  let next = 0, live = 0, rainAcc = 0;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  const CONF = ["#c6f000", "#ff2bd6", "#00e5ff", "#ffb340", "#ffffff", "#ff7bd5", "#9fe0ff"];
  function spawn(x, y, z, vx, vy, vz, color, w, h, l, g, dr, tumble) {
    const i = next;
    next = (next + 1) % N;
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;
    vel[i * 3] = vx;
    vel[i * 3 + 1] = vy;
    vel[i * 3 + 2] = vz;
    rot[i * 3] = Math.random() * 6;
    rot[i * 3 + 1] = Math.random() * 6;
    rot[i * 3 + 2] = Math.random() * 6;
    spin[i * 3] = tumble ? (Math.random() - 0.5) * 14 : 0;
    spin[i * 3 + 1] = tumble ? (Math.random() - 0.5) * 14 : 0;
    spin[i * 3 + 2] = tumble ? (Math.random() - 0.5) * 14 : 0;
    if (!tumble) (rot[i * 3] = 0), (rot[i * 3 + 2] = 0);
    sx[i] = w;
    sy[i] = h;
    life[i] = max[i] = l;
    grav[i] = g;
    drag[i] = dr;
    im.setColorAt(i, c.set(color).multiplyScalar(1.35));
    live = N;
    im.visible = true;
  }
  const near = (x, z) => Math.hypot(world.camera.position.x - x, world.camera.position.z - z) < 80;
  return {
    /** A spray of confetti from (x, y, z) along (dx, dy, dz) (unit-ish), n pieces at about `speed` m/s. */
    confetti(x, y, z, dx, dy, dz, n = 80, speed = 12) {
      if (!near(x, z)) return;
      if (reducedMotion()) n = Math.ceil(n / 3);
      for (let k = 0; k < n; k++) {
        const sp = speed * (0.45 + Math.random() * 0.75);
        spawn(x, y, z, dx * sp + (Math.random() - 0.5) * 5, dy * sp + Math.random() * 4, dz * sp + (Math.random() - 0.5) * 5, CONF[k % CONF.length], 0.16, 0.24, 2.6 + Math.random() * 1.6, 5.5, 1.6, true);
      }
    },
    /** A round burst of confetti. */
    burst(x, y, z, n = 40, speed = 6) {
      if (!near(x, z)) return;
      if (reducedMotion()) n = Math.ceil(n / 3);
      for (let k = 0; k < n; k++) {
        const a = Math.random() * Math.PI * 2, u = Math.random();
        spawn(x, y, z, Math.cos(a) * speed * (0.4 + u), 3 + Math.random() * speed, Math.sin(a) * speed * (0.4 + u), CONF[k % CONF.length], 0.15, 0.22, 2 + Math.random(), 6, 1.4, true);
      }
    },
    /** Rain (or, happy, confetti drizzle) under a cloud: n drops this frame (fractions add up). */
    rain(x, y, z, r, n, happy = false) {
      rainAcc += reducedMotion() ? n / 3 : n;
      while (rainAcc >= 1) {
        rainAcc -= 1;
        const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r;
        if (happy) spawn(x + Math.cos(a) * d, y, z + Math.sin(a) * d, 0, -1.5, 0, CONF[Math.floor(Math.random() * CONF.length)], 0.14, 0.2, 2.2, 2.5, 0.8, true);
        else spawn(x + Math.cos(a) * d, y, z + Math.sin(a) * d, 0, -9, 0, "#7fb8ff", 0.03, 0.42, 0.55, 6, 0, false);
      }
    },
    update(dt) {
      if (!live) return;
      let any = 0, top = 0;
      for (let i = 0; i < N; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt;
        if (life[i] <= 0) {
          im.setMatrixAt(i, zero);
          continue;
        }
        any++;
        top = i;
        const k = Math.max(0, 1 - drag[i] * dt);
        vel[i * 3] *= k;
        vel[i * 3 + 1] = vel[i * 3 + 1] * k - grav[i] * dt;
        vel[i * 3 + 2] *= k;
        // paper flutters: it never falls faster than ~2.4 m/s once it has slowed
        if (drag[i] > 0 && vel[i * 3 + 1] < -2.4) vel[i * 3 + 1] = -2.4;
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        if (pos[i * 3 + 1] < 0.03) (pos[i * 3 + 1] = 0.03), (vel[i * 3] *= 0.5), (vel[i * 3 + 2] *= 0.5), (vel[i * 3 + 1] = 0), (spin[i * 3] *= 0.9);
        rot[i * 3] += spin[i * 3] * dt;
        rot[i * 3 + 1] += spin[i * 3 + 1] * dt;
        rot[i * 3 + 2] += spin[i * 3 + 2] * dt;
        const fade = Math.min(1, life[i] / 0.5);
        e.set(rot[i * 3], rot[i * 3 + 1], rot[i * 3 + 2]);
        q.setFromEuler(e);
        m4.compose(p.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]), q, s.set(sx[i] * fade, sy[i] * fade, 1));
        im.setMatrixAt(i, m4);
      }
      void top;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      if (!any) (live = 0), (im.visible = false);
    },
  };
}

// --- rings that spread (a gong's shockwave, a shroom's boing) ----------------------------------------------------------
function createRings(group, camera) {
  const list = [];
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    m.material.name = "Neon_quirkRing";
    m.visible = false;
    m.renderOrder = 4;
    group.add(m);
    list.push({ m, t: 0, dur: 1, r0: 1, r1: 3, up: false });
  }
  return {
    ring(x, y, z, color, r0 = 0.5, r1 = 4, dur = 0.6, upright = false) {
      if (Math.hypot(camera.position.x - x, camera.position.z - z) > 90) return;
      const r = list.find((o) => o.t <= 0) ?? list.reduce((a, b) => (a.t < b.t ? a : b));
      r.m.position.set(x, y + 0.05, z);
      r.m.material.color.set(color).multiplyScalar(2.2);
      r.up = upright;
      if (upright) r.m.lookAt(camera.position);
      else r.m.rotation.set(-Math.PI / 2, 0, 0);
      r.t = r.dur = dur;
      r.r0 = r0;
      r.r1 = r1;
      r.m.visible = true;
    },
    update(dt) {
      for (const r of list) {
        if (r.t <= 0) continue;
        r.t -= dt;
        const k = 1 - Math.max(0, r.t) / r.dur;
        const s = r.r0 + (r.r1 - r.r0) * (1 - (1 - k) ** 3);
        r.m.scale.set(s, s, s);
        r.m.material.opacity = 1 - k;
        if (r.t <= 0) r.m.visible = false;
      }
    },
  };
}

// --- rubber ducklings that fly, bounce, squeak and shrink away ------------------------------------------------------------
function createDucks(group, world) {
  const pool = [];
  for (let i = 0; i < 12; i++) {
    const o = duckling(0.38);
    o.visible = false;
    group.add(o);
    pool.push({ o, p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, bounced: 0, spin: 0 });
  }
  let next = 0;
  return {
    launch(x, y, z, vx, vy, vz) {
      const d = pool[next];
      next = (next + 1) % pool.length;
      d.p.set(x, y, z);
      d.v.set(vx, vy, vz);
      d.life = 4.5;
      d.bounced = 0;
      d.spin = (Math.random() - 0.5) * 10;
      d.o.visible = true;
      d.o.position.copy(d.p);
      d.o.scale.setScalar(0.38);
    },
    update(dt) {
      for (const d of pool) {
        if (d.life <= 0) continue;
        d.life -= dt;
        d.v.y -= 16 * dt;
        d.p.addScaledVector(d.v, dt);
        const g = world.colliders.ground(d.p.x, d.p.z, d.p.y + 0.3, 0.5);
        if (g > -Infinity && d.p.y < g) {
          d.p.y = g;
          if (d.v.y < -2) {
            d.v.y *= -0.45;
            d.v.x *= 0.6;
            d.v.z *= 0.6;
            if (d.bounced++ < 2) qplay("squeak", { v: Math.max(0, 1 - Math.hypot(world.camera.position.x - d.p.x, world.camera.position.z - d.p.z) / HEAR) * 0.7 });
          } else (d.v.set(0, 0, 0), (d.spin *= 0.9));
        }
        if (d.p.y < -30) d.life = 0;
        d.o.position.copy(d.p);
        d.o.rotation.y += d.spin * dt;
        d.o.scale.setScalar(0.38 * Math.min(1, d.life / 0.5));
        if (d.life <= 0) d.o.visible = false;
      }
    },
  };
}
