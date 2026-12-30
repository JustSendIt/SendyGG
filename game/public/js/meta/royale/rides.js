// Send Royale's rides (the owner, 2026-12-15: "Add in all of our vehicles for users to ride around on in the Battle
// Royal also and allow users to shoot while riding"): the Universe's own Send Mountain Bikes, Motocross bikes, ATVs,
// Snowmobiles and Jet Skis (their own modules, as a World Kit world has them: kit/install.js) and the Send Driftline
// (car.js), parked where the island's seed put them (map.rides). The server says who rides what (meta/royale-match.mjs):
// - E on one asks it (sent as you get on, before your next move); the first to ask has it, and a refusal puts you off;
// - one someone else rides is taken off your screen (theirs draws them on it: entities.js, from their anim), and one
//   let go is parked where the server says (its spot moved there: a module's "home" is that spot, kept live);
// - one parked is solid to you on foot;
// - you shoot from any of them (the crosshair's views work as on foot; game.js), but loot, chests and heals wait;
// - each is worth a shield while you ride it, and burns once that's spent: nobody rides it again (rules.js VEHICLE; the
//   fire and the blast: wrecks.js).
//
//   const rides = createRides({ meta, map, send, me, can, ui, lean })   lean: shooting out of a car (leanout.js);  send(msg): to the match;  me(): your pid;  can(): you may get
//     on one now (not out of the match);  ui.flash(text): a tip;  ui.wreck(veh, mine): one just caught fire (mine: you rode it);
//     ui.gone(id): it's blown up
//   rides.update(dt, t, reduced)   every frame, before your move goes (it tells the server what you got on or off)
//   rides.sync(list)   the hello's [[id, by, x, y, z, yaw, shield, boomAt, gone]];  rides.veh(msg)   the server's { t: "veh", id,
//     by, p, r, s: its shield, b: when it blows up, k: who broke it, x: it's gone }
//   rides.getOff()   (out, the match over);  rides.on   the id you ride, or null;  rides.kind   what it is
//   rides.shield   what's left of its shield (0 … 100);  rides.dispose()
import { CENTER } from "./map.js";
import { HULL, VEHICLE } from "./rules.js";
import { breath } from "../../engine/breath.js";

/** The rides by kind: where each module lives and what makes them. */
const MODS = {
  bike: ["../bike/index.js", "createBikes"],
  moto: ["../moto/index.js", "createMotos"],
  atv: ["../atv/index.js", "createAtvs"],
  sled: ["../sled/index.js", "createSleds"],
  jetski: ["../jetski.js", "createJetskis"],
  car: ["./car.js", "createCars"],
};
/** The mountains as the rides ask of them, on the island: summer everywhere, no plazas, no trails, no ski runs. */
const ISLAND_M = { center: [CENTER, CENTER], areas: [], inPlaza: () => false, summerAt: () => true, bikeHillAt: () => false, trailAt: () => ({ trail: null, groomed: 0 }), onMountains: () => false, sandAt: () => 0, quad: null };
const YOU = 0.34; // m: your own radius
export const OUT = 12; // m/s: how fast one puts you out of it
const GONE = -20000; // (a ride someone else is on: parked here, out of sight and reach)

/** Someone at p on foot, put out of the ride they'd be standing in (its hull h: { x, y, z, yaw }): the shortest way out,
 *  `most` meters of it at once, and never where shut(x, z) says a wall is. → whether they were in it */
export function roundHull(p, h, kind, most, shut = null) {
  const [w, l, tall] = HULL[kind], W = w + YOU, L = l + YOU, dx = p.x - h.x, dz = p.z - h.z;
  if (Math.abs(dx) > 3 || Math.abs(dz) > 3 || p.y > h.y + tall || p.y < h.y - 1.5) return false;
  const c = Math.cos(h.yaw), s = Math.sin(h.yaw), x = dx * c - dz * s, z = dx * s + dz * c; // (in its own frame: z along it)
  if (Math.abs(x) >= W || Math.abs(z) >= L) return false;
  const ox = (W - Math.abs(x)) * (x < 0 ? -1 : 1), oz = (L - Math.abs(z)) * (z < 0 ? -1 : 1), side = Math.abs(ox) <= Math.abs(oz), k = Math.max(-most, Math.min(most, side ? ox : oz));
  const X = p.x + k * (side ? c : s), Z = p.z + k * (side ? -s : c);
  if (!shut?.(X, Z)) (p.x = X), (p.z = Z);
  return true;
}

export function createRides({ meta, map, send, me, can = () => true, ui = null, lean = null }) {
  const SEA = map.SEA_Y;
  const groundAt = (x, z) => map.heightAt(x, z);
  /** A building's wall or a post where a ride would go (the server's own solids: blockedPath, blocked). */
  const wallAt = (x, z) => {
    const y = map.heightAt(x, z) + 1;
    return map.solidAt(x, y, z, 0.3) || map.postAt(x, y, z, 0.3) ? "wall" : false;
  };
  // the open sea as a jet ski asks of it: flat, never near a rock (the island's ground says where land is)
  const OCEAN = { surfaceAt: () => SEA, fieldMin: () => 99, splash() {}, ripple() {}, swim: null };
  const taken = new Map(); // id → the pid riding it (not you)
  const shields = new Map(), broken = new Set(); // id → its shield, when it isn't whole; the ones that ride no more
  const groups = []; // { kind, list (its spots, live), mod }
  const where = new Map(); // id → { g, i }
  const waiting = []; // what the server said before a kind had loaded
  let on = null, dead = false, before = null; // (before: the kind that's being built. One after the other, each in a step of its own)

  for (const [kind, [path, make]] of Object.entries(MODS)) {
    const list = map.rides.filter((r) => r.kind === kind).map((r) => ({ id: r.id, x: r.x, y: r.y, z: r.z, yaw: r.yaw }));
    if (!list.length) continue;
    const free = (i) => can() && !taken.has(list[i]?.id) && !broken.has(list[i]?.id); // (and you in a state to ride: not out of the match)
    before = Promise.all([import(path), before?.catch(() => {})]).then(async ([M]) => {
      await breath();
      if (dead) return;
      const mod =
        kind === "jetski"
          ? M[make]({ scene: meta.scene, layout: { groundAt, land: true }, player: meta.player, avatar: meta.avatar, bus: meta.bus, interact: meta.interact, ocean: OCEAN, bumps: meta.bumps, stream: meta.stream, spots: list, course: false, free, waterY: SEA })
          : kind === "car"
            ? await M[make]({ meta, map, spots: list, free, groundAt, wallAt, ui, lean })
            : M[make]({ meta, M: ISLAND_M, R: { treeAt: wallAt }, groundAt, ui, spots: list, free, waterY: SEA, edge: false });
      if (dead) return void mod.dispose?.();
      const g = { kind, list, mod };
      groups.push(g);
      list.forEach((r, i) => where.set(r.id, { g, i }));
      for (const m of waiting.splice(0)) veh(m);
    });
  }

  /** Puts ride `i` of `g` where the server has it parked (its spot too: where it goes "home"), stopped. */
  function park(g, i, x, y, z, yaw) {
    Object.assign(g.list[i], { x, y, z, yaw });
    const h = g.mod.hullAt(i);
    if (h) Object.assign(h, { x, y, z, yaw, vx: 0, vy: 0, vz: 0, r: 0, air: false, ...("gy" in h ? { gy: y } : {}) });
  }
  /** The server's word on a ride: who's on it, where it is. */
  function veh(m) {
    const at = where.get(m.id);
    if (!at) return void (map.rides.some((r) => r.id === m.id) && waiting.push(m));
    const { g, i } = at, mine = me();
    if (m.s != null) shields.set(m.id, m.s);
    if (m.x || m.b) {
      const yours = on === m.id, news = !broken.has(m.id);
      broken.add(m.id);
      taken.delete(m.id);
      if (yours) (on = null), g.mod.getOff();
      if (m.x) park(g, i, GONE - i * 8, 0, GONE, 0), ui?.gone?.(m.id);
      else park(g, i, m.p[0], m.p[1], m.p[2], m.r ?? g.list[i].yaw), news && ui?.wreck?.(m, yours);
      return;
    }
    if (m.by && m.by !== mine) {
      taken.set(m.id, m.by);
      if (on === m.id) (on = null), g.mod.getOff(); // (it went to someone else first)
      park(g, i, GONE - i * 8, 0, GONE, 0);
      return;
    }
    taken.delete(m.id);
    if (m.by === mine) return void (on !== m.id && send({ t: "ride" })); // (the server has you on it, and you aren't: off)
    if (on === m.id) (on = null), g.mod.getOff(); // (the server didn't give it to you: too far, or you weren't on the ground)
    if (m.p) park(g, i, m.p[0], m.p[1], m.p[2], m.r ?? g.list[i].yaw);
  }
  /** On foot, round every parked ride. */
  function walkRound(dt) {
    for (const g of groups) for (let i = 0; i < g.list.length; i++) { const h = g.mod.hullAt(i); if (h) roundHull(meta.player.pos, h, g.kind, OUT * dt); }
  }
  return {
    get on() {
      return on;
    },
    get kind() {
      return on ? where.get(on)?.g.kind ?? null : null;
    },
    get shield() {
      return on ? shields.get(on) ?? VEHICLE.shield : 0;
    },
    /** What kind of vehicle that is. */
    kindOf: (id) => where.get(id)?.g.kind ?? null,
    /** The server's word on the one you're on (your own snapshot's). */
    hurt(sh) {
      if (on && sh != null) shields.set(on, sh);
    },
    update(dt, t, reduced) {
      let now = null;
      for (const g of groups) {
        g.mod.update(dt, t, reduced);
        const i = g.mod.rideIndex();
        if (i >= 0 && g.list[i]) now = g.list[i].id;
      }
      if (!now) walkRound(dt);
      if (now !== on) (on = now), send(now ? { t: "ride", v: now } : { t: "ride" }); // (off one and on another: the one you're on now)
    },
    sync(list = []) {
      for (const [id, by, x, y, z, yaw, s, b, gone] of list) veh({ id, by, p: [x, y, z], r: yaw, s, ...(b ? { b } : {}), ...(gone ? { x: 1 } : {}) });
    },
    veh,
    getOff() {
      for (const g of groups) if (g.mod.rideIndex() >= 0) g.mod.getOff();
      if (on) (on = null), send({ t: "ride" });
    },
    dispose() {
      dead = true;
      for (const g of groups) g.mod.dispose?.();
      groups.length = 0;
    },
  };
}
