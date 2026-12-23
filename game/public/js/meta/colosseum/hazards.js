// The open pit's hazards (the old pit's, js/meta/land/realm-arena.js before the Send Colosseum): one about every minute,
// the same for every page from the clock alone (/realm/world3d/arena.js eventAt: a falling fireball, quicksand, a
// rolling boulder, stone spikes, a drop crate whose prize buffs whoever touches it first), laid out on this sand (the
// old pit's circle stretched to the ellipse; the boulder rolls wall to wall). Each page hurts only its own fighter;
// what it cost goes to the room as an `ouch` like any blow. A party's fight has none (colosseum.mjs refuses its frames).
import { ARENA_CENTER, ARENA_RADIUS, BUFFS, HAZARDS, TELL_MS, buffAt, eventsNear } from "/realm/world3d/arena.js";
import { CENTER, SAND } from "./rules.js";
import { clamp } from "../../helpers.js";
import { createPerils } from "./perils.js";

const [OX, OZ] = ARENA_CENTER, OR = ARENA_RADIUS - 1.5; // (eventAt's spots fall inside this circle)

/** An event of the old pit's clock, placed on the Colosseum's sand (and the boulder's lane, wall to wall). */
export function placeEvent(e) {
  const x = CENTER.x + ((e.x - OX) / OR) * (SAND.a - 3), z = CENTER.z + ((e.z - OZ) / OR) * (SAND.b - 3);
  const out = { ...e, x, z };
  if (e.kind === "boulder") {
    // where the line through (x, z) along the lane meets the sand's edge, either way
    const dx = Math.sin(e.angle), dz = Math.cos(e.angle), A = (SAND.a - 1.2) ** 2, B = (SAND.b - 1.2) ** 2, px = x - CENTER.x, pz = z - CENTER.z;
    const a = dx * dx / A + dz * dz / B, b = 2 * (px * dx / A + pz * dz / B), c = px * px / A + pz * pz / B - 1, r = Math.sqrt(Math.max(0, b * b - 4 * a * c));
    out.lane = [(-b - r) / (2 * a), (-b + r) / (2 * a)];
  }
  return out;
}

/**
 * @param o.on        () → whether the pit's hazards run (the open pit, not a party's room)
 * @param o.canHurt   () → whether this page's fighter can be hurt now (on the sand, standing)
 * @param o.hurt      (power, what, at) → a hazard's blow on this page's fighter
 * @param o.fx        what they're drawn with (perils.js): { low, night, light, puffs, scuff, boom }
 */
export function createHazards({ meta, combat, realm, ch, on, canHurt, hurt, fx = {} }) {
  const { scene, player, colliders } = meta;
  const P = player.pos, C = combat.combat, cx = () => combat.ctx;
  const HZ = { offset: 0 };
  const now = () => Date.now() + HZ.offset;
  // the server's clock (browsers drift), so every page sees the same hazard at the same moment
  (async () => {
    try {
      const t0 = Date.now();
      const r = await fetch("/colosseum", { method: "HEAD", cache: "no-store" });
      const d = Date.parse(r.headers.get("date") || "");
      if (Number.isFinite(d)) HZ.offset = d + (Date.now() - t0) / 2 - Date.now();
    } catch {}
  })();

  const perils = createPerils({ scene, ...fx });
  const views = new Map(), crates = [];
  let buff = null, buffTimer = 0;

  const make = (e) => Object.assign(perils.make(e), { fired: false, late: false, cols: [], prize: false, hitOnce: false, hp: e.kind === "crate" ? 3 : 0 });
  function commit(v) {
    const e = v.e, near = Math.hypot(P.x - e.x, P.z - e.z), live = !v.late && canHurt();
    v.commit(v.late);
    if (e.kind === "fireball") {
      if (!v.late) fx.boom?.(e.x, e.z);
      if (live && near < 3 && P.y < 1.2) hurt(Math.round(30 * (near < 1.5 ? 1 : 0.5)), "a falling fireball", e);
    } else if (e.kind === "spikes") {
      // solid (never closed round a fighter standing in it)
      for (const [dx, dz] of v.spots) if (Math.hypot(P.x - e.x - dx, P.z - e.z - dz) > 0.45 + 0.3) v.cols.push(colliders.circle({ x: e.x + dx, z: e.z + dz, r: 0.45, y1: 1.7, tag: "colosseum:spike" }));
      if (live && near < 2.5 && P.y < 1.2) hurt(18, "stone spikes", e);
    } else if (e.kind === "crate") {
      // three blows open it; till then it stands there
      v.target = { id: `crate${e.n}`, type: "crate", x: e.x, z: e.z, y: 0, vx: 0, vz: 0, vy: 0, dead: false, hit: () => smash(v, true) };
      crates.push(v.target);
      if (near > 1.1) v.cols.push(colliders.circle({ x: e.x, z: e.z, r: 0.66, y1: 1.05, tag: "colosseum:crate" }));
    }
  }
  function tick(v, t, dt) {
    const e = v.e;
    if (t < e.fireMs) return v.tell(clamp((t - e.tellMs) / TELL_MS, 0, 1), t, dt);
    if (!v.fired) return (v.fired = true), commit(v);
    const since = t - e.fireMs;
    if (e.kind === "boulder") {
      const [s0, s1] = e.lane, f = clamp(since / HAZARDS.boulder.life, 0, 1), dx = Math.sin(e.angle), dz = Math.cos(e.angle), s = s0 + f * (s1 - s0), wx = e.x + dx * s, wz = e.z + dz * s, d = Math.hypot(P.x - wx, P.z - wz);
      (v.rock.position.x = dx * s), (v.rock.position.z = dz * s);
      if (!v.late && !v.hitOnce && d < 1.5 && P.y < 1.4 && canHurt()) {
        v.hitOnce = true;
        hurt(14, "a rolling boulder", { x: wx, z: wz });
        C.shovePlayer((P.x - wx) / (d || 1), (P.z - wz) / (d || 1), 11);
      }
    } else if (e.kind === "crate" && v.prize && !v.claimedBy && Math.hypot(P.x - e.x, P.z - e.z) < 0.9 && P.y < 1.2 && canHurt()) claim(v, ch.id);
    v.live(since, t, dt, e.endMs - t);
  }
  const open = (v) => { for (const c of v.cols.splice(0)) colliders.remove(c); };
  function smash(v, mine) {
    if (!v.fired || v.prize || v.hp <= 0) return;
    v.hp -= 1;
    if (v.hp > 0 && mine) return v.knock();
    v.hp = 0;
    // the prize drops out: it grants nothing until somebody touches it
    const i = crates.indexOf(v.target);
    if (i >= 0) crates.splice(i, 1);
    const cfg = BUFFS[buffAt(v.e.n)];
    open(v), v.open(cfg.color), (v.prize = true);
    v.claimedBy = null;
    cx().floatText(v.e.x, 1.8, v.e.z, cfg.name, cfg.color);
    if (mine) ch.send({ event: "smash", payload: { n: v.e.n } });
  }
  // first touch wins; two pages that both claim settle on the lower id, so they agree
  function claim(v, id) {
    if (v.claimedBy && v.claimedBy <= id) return;
    const lost = v.claimedBy === ch.id && id !== ch.id;
    v.claimedBy = id;
    if (v.prize) v.taken();
    if (lost && buff?.from === v.e.n) endBuff(); // (somebody beat me to it after all)
    if (id !== ch.id) return;
    const cfg = BUFFS[buffAt(v.e.n)];
    buff = { from: v.e.n, cfg };
    const s = realm.statsNow();
    C.setStats({ ...s, [cfg.stat]: Math.round(s[cfg.stat] * cfg.mul) });
    clearTimeout(buffTimer);
    buffTimer = setTimeout(endBuff, cfg.ms);
    cx().floatText(P.x, 2.0, P.z, `${cfg.name}!`, cfg.color);
    ch.send({ event: "claim", payload: { n: v.e.n } });
  }
  function endBuff() {
    if (!buff) return;
    buff = null;
    clearTimeout(buffTimer);
    C.setStats(realm.statsNow());
  }
  ch.on("broadcast", { event: "smash" }, ({ payload: d }) => {
    const v = views.get(Number(d.n));
    if (v?.e.kind === "crate") smash(v, false);
  }).on("broadcast", { event: "claim" }, ({ payload: d }) => {
    const v = views.get(Number(d.n));
    if (v?.e.kind === "crate" && v.prize) claim(v, Number(d.id));
  });
  function drop(v) {
    v.dispose(), open(v);
    const i = crates.indexOf(v.target);
    if (i >= 0) crates.splice(i, 1);
  }

  return {
    /** The crate's three blows: a target for the fight while it stands. */
    targets: () => (on() ? crates : []),
    /** The quicksand under your feet drags your legs. */
    legs() {
      if (!on()) return 1;
      const t = now();
      for (const v of views.values()) if (v.e.kind === "quicksand" && v.fired && t < v.e.endMs && Math.hypot(P.x - v.e.x, P.z - v.e.z) < 3 && P.y < 0.6) return 0.35;
      return 1;
    },
    update(dt) {
      const t = now(), live = on() ? eventsNear(t) : [], want = new Set(live.map((e) => e.n));
      for (const [n, v] of views) if (!want.has(n)) drop(v), views.delete(n);
      if (!on()) endBuff();
      for (const e of live) {
        let v = views.get(e.n);
        if (!v) views.set(e.n, (v = make(placeEvent(e)))), (v.late = t >= e.fireMs);
        tick(v, t, dt);
      }
      perils.update(dt);
    },
    /** What's on the sand now (tests and the console). */
    get live() {
      return [...views.values()].map((v) => ({ kind: v.e.kind, x: v.e.x, z: v.e.z, fired: v.fired }));
    },
    get buff() {
      return buff?.cfg.name ?? null;
    },
    dispose() {
      clearTimeout(buffTimer);
      for (const v of views.values()) drop(v);
      views.clear();
      perils.dispose();
    },
  };
}
