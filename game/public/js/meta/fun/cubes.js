// The Send Blocks' items (UNIVERSE.md §4 "Send Blocks"): bop a block from below and one of ten little characters pops
// out (cube-critters.js), lands, and runs circles round the block for three seconds, keeping away from you
// (cube-run.js). Nitro catches it while it runs; after that it's out of breath and a touch will do. Caught, it gives
// you its power for five minutes (cube-powers.js, cube-fx.js).
//
// One item of yours is out at a time (a new one sends the last home), and one power at a time: the newest wins, with
// its own full five minutes. The clock keeps going while you ride, play, climb, swim or fight, but the power rests: it
// moves and shows only on your own two feet (and in flight). It outlives a reload; it ends with its time or from its
// pill. It is only fun: no XP, no Send Power, nothing anyone owns. Everyone near you sees your item and your power (a
// Send ID's: guests are invisible), by one small message each (meta/quirks.mjs).
import * as THREE from "three";
import { NET } from "../../chain.js";
import { h, toast } from "../../ui.js";
import { critter } from "./cube-critters.js";
import { wearPower } from "./cube-fx.js";
import { NO_BODY, POWERS, POWER_S, bodyOf, clock, cubeKey, hear, pickPower, sayHas, sayOver, sayPop } from "./cube-powers.js";
import { RUN, createRunner, groundAround } from "./cube-run.js";
import { play } from "./sounds.js";

const TALL = 1.45; // × a character's own size: easy to see from a Sendling's camera
const REST = 6; // s a block rests once its item is caught or gone
const SEE = 70; // m: other players' items and powers are drawn this near
const MOST = 8; // other players' powers drawn at once
const FIGHT_S = 6; // s after a fight's move before a power comes back
const FOOT = (a) => !(a > 9) || a === 105 || a === 106; // an anim code (social/link.js animOf) on their own feet, or flying
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function attachCubes(world, { things, hud, layer, floatAt }) {
  const { player, colliders, layout, bus } = world, st = player.state;
  const KEY = `meta.cubePower.${NET.id}`;
  let out = null, mine = null, fought = -Infinity, told = 0, secs = "";
  const items = new Map(); // player id → their item running on this screen
  const worn = new Map(); // player id → { i, until, fx }
  const offs = [];

  // --- where an item may stand: on the island, out of the water, clear of every wall --------------------------------
  const at = new THREE.Vector3();
  const probeAt = (y0) => (x, z) => {
    const isle = layout.islandAt(x, z);
    if (!isle || layout.field(isle, x, z) > -1) return null;
    const y = colliders.ground(x, z, y0 + 0.5, 0.6);
    if (y === -Infinity || Math.abs(y - y0) > 1.2 || (player.hooks.surface?.(x, z) ?? -Infinity) > y + 0.02) return null;
    at.set(x, y, z);
    colliders.push(at, 0.4, y, y + 1);
    return Math.hypot(at.x - x, at.z - z) > 0.02 ? null : y;
  };
  /** The ground round block b, worked out once (its block never moves; the landmarks near it are in by the first bop). */
  function groundOf(b) {
    const y0 = colliders.ground(b.x, b.z, b.y - 1, 1.5);
    return groundAround(probeAt(y0 > -Infinity ? y0 : b.y - 2.35), b.x, b.z);
  }

  // --- an item: its character, its run, and a word over its head -----------------------------------------------------
  function release(b, i, chaser, own) {
    const G = groundOf(b), y0 = G.y ?? b.y - 2.35, p = chaser();
    const run = createRunner(G, { top: b.y - y0 + 0.2, you: p, dir: Math.random() < 0.5 ? -1 : 1 }), c = critter(i);
    c.root.visible = true;
    world.scene.add(c.root);
    const it = { b, i, run, c, chaser, own, y: y0, end: 0, tag: null, el: null, said: "" };
    if (own) {
      it.el = h("div.fun-cube-tag", { role: "status" });
      it.anchor = new THREE.Vector3(b.x, b.y, b.z);
      it.tag = world.labels.add({ anchor: it.anchor, el: it.el, far: 60, priority: 8 });
      it.tag.force = true;
    }
    return it;
  }
  function words(it) {
    const s = it.run.s, left = Math.ceil(RUN.dodge - s.ran), w = s.phase === "run" ? `⚡ Nitro catches it · ${Math.max(1, left)}` : s.phase === "tired" ? "Grab it!" : POWERS[it.i].who;
    if (w === it.said) return;
    it.said = w;
    it.el.textContent = w;
    it.el.classList.toggle("go", s.phase === "tired");
  }
  function drop(it) {
    it.tag?.remove();
    it.c.dispose();
    if (it.own) {
      it.b.restUntil = performance.now() + REST * 1000;
      if (out === it) out = null;
    }
  }
  const poof = (it, color = "#c6f000") => world.fx.sparks(it.c.root.position.x, it.c.root.position.y + 0.5, it.c.root.position.z, color, 22);
  /** → true while the item is still out. */
  function stepItem(it, dt, t, still) {
    const s = it.run.s, p = it.chaser();
    if (!p) return drop(it), false;
    const heard = it.run.step(dt, { x: p.x, z: p.z, up: p.y - it.y, nitro: it.own && player.nitro.active > 0 && !st.away });
    const g = colliders.ground(s.x, s.z, it.y + 0.8, 0.5);
    if (g > -Infinity) it.y += (g - it.y) * Math.min(1, dt * 14);
    it.c.root.position.set(s.x, it.y + s.h, s.z);
    it.c.root.rotation.y = s.yaw;
    const j = s.jump, grow = s.phase === "pop" ? Math.min(1, 0.35 + s.t / 0.3) : s.phase === "tired" ? Math.min(1, (RUN.stay - s.t) / 0.4) : 1;
    it.c.root.scale.setScalar(TALL * Math.max(0.05, grow));
    it.c.pose({ phase: s.phase, speed: s.speed ?? 0, h: s.h, look: wrap(Math.atan2(p.x - s.x, p.z - s.z) - s.yaw), jump: j && s.phase === "run" ? j.t / j.secs : null }, dt, t, still);
    if (it.own) {
      it.anchor.set(s.x, it.y + s.h + 1.7, s.z);
      words(it);
      if (heard === "land") world.fx.dust(s.x, it.y, s.z, 5);
      if (heard === "juke") play("juke");
      if (heard === "tired") play("puffed");
      if (heard === "caught") {
        poof(it);
        drop(it);
        give(it.i);
        return false;
      }
      if (heard === "gone") play("powerDown");
    }
    if (heard === "caught") s.phase = "tired"; // (another player's: theirs to say when it's caught)
    if (heard === "gone") return poof(it, "#9fe0ff"), drop(it), false;
    return true;
  }

  // --- the network: what others should see, and theirs ----------------------------------------------------------------
  const r2 = (v) => Math.round(v * 100) / 100;
  let block = things.blocks[0]; // (the last block bopped: the message is said in its name)
  function tell(k, x, z) {
    const L = window.metaSocial?.link;
    if (!L?.open || !L.you || L.you.guest || !block) return false;
    return L.send({ t: "quirk", q: cubeKey(block.id), k, at: [r2(x), r2(z)] });
  }
  const tellMine = () => mine && tell(sayHas(mine.i, (mine.until - Date.now()) / 1000), player.pos.x, player.pos.z);
  const entity = (id) => window.metaSocial?.players?.get(id)?.e ?? null;
  const nearMe = (p) => p && (p.x - player.pos.x) ** 2 + (p.z - player.pos.z) ** 2 < SEE * SEE;
  offs.push(
    bus.on("worldMsg", (m) => {
      if (m?.t !== "quirk" || typeof m.q !== "string" || !m.q.startsWith("cube.") || m.id == null || m.id === window.metaSocial?.players?.youId) return;
      const said = hear(m.k);
      if (!said) return;
      const e = entity(m.id), was = items.get(m.id);
      if (said.kind === "pop") {
        const b = things.blocks.find((x) => cubeKey(x.id) === m.q);
        if (was) drop(was), items.delete(m.id);
        if (!b || !e || items.size >= 4 || !nearMe(b) || Math.hypot((m.at?.[0] ?? 0) - b.x, (m.at?.[1] ?? 0) - b.z) > 4) return;
        b.bounce = 0.32;
        items.set(m.id, release(b, said.i, () => entity(m.id)?.root?.position ?? null, false));
        return;
      }
      if (was) poof(was), drop(was), items.delete(m.id);
      worn.get(m.id)?.fx?.dispose();
      if (said.kind === "over") worn.delete(m.id);
      else worn.set(m.id, { i: said.i, until: Date.now() + said.left * 1000, fx: null });
    }),
    // a player who arrives near you sees your power too
    bus.on("entityAdd", ({ kind }) => {
      if (kind !== "player" || !mine || performance.now() - told < 8000) return;
      told = performance.now();
      setTimeout(tellMine, 700);
    }),
    bus.on("boing", ({ v }) => (play("boing", { v }), world.avatar.squash(0.6))),
  );

  // --- your power ------------------------------------------------------------------------------------------------------
  const pillTime = h("span.fun-n"), pillName = h("span.fun-power-name"), pillIcon = h("span.fun-pill-icon", { "aria-hidden": "true" });
  const pill = h("button.fun-pill.fun-power", { type: "button", hidden: true, "data-tip": "Your power: tap for what it does", onclick: about }, pillIcon, pillName, pillTime);
  (layer.querySelector(":scope > .fun-hud") ?? layer).prepend(pill);
  function about() {
    if (!mine) return;
    const P = POWERS[mine.i];
    hud.say(`${P.name}: ${P.line}. Yours for five minutes, or until you catch another.`, { ms: 5000, actions: [["End it now", () => end(true), `Put ${P.name} away`]] });
  }
  const setBody = (B) => ((st.feather = B.feather), (st.glide = B.glide), (st.spring = B.spring));
  function hic() {
    play("hic");
    floatAt(player.pos.x, player.pos.y + 2.3, player.pos.z, "Hic!", "gold");
    if (!player.grounded || st.pound) return;
    player.vel.y = 5.4;
    st.grounded = false;
    st.jumps = 1;
    st.bouncing = true;
  }
  function put(i, until) {
    mine?.fx.dispose();
    const P = POWERS[i];
    mine = { i, until, body: bodyOf(i), fx: wearPower(world, { i, avatar: world.avatar, pos: player.pos, mine: true, seed: Date.now() % 9973, onHic: hic }) };
    pillIcon.textContent = P.icon;
    pillName.textContent = P.name;
    pill.dataset.tip = `${P.name}: ${P.line}. Tap to end it`;
    pill.hidden = false;
    secs = "";
    try {
      localStorage.setItem(KEY, JSON.stringify({ i, until }));
    } catch {}
    tellMine();
  }
  function give(i) {
    const P = POWERS[i], p = player.pos;
    S.gaveAt = performance.now();
    put(i, Date.now() + POWER_S * 1000);
    play("caught");
    world.fx.sparks(p.x, p.y + 1.4, p.z, "#c6f000", 26);
    world.fx.sparks(p.x, p.y + 1, p.z, "#ffb340", 14);
    toast(`${P.icon} ${P.name}! ${P.line}.`, { kind: "gold", ms: 3600 });
  }
  function end(byHand = false) {
    if (!mine) return;
    const P = POWERS[mine.i];
    mine.fx.dispose();
    mine = null;
    setBody(NO_BODY);
    pill.hidden = true;
    try {
      localStorage.removeItem(KEY);
    } catch {}
    tell(sayOver(), player.pos.x, player.pos.z);
    play("powerDown");
    if (!byHand) toast(`${P.name} is over. Bop another Send Block!`, { kind: "good", ms: 2600 });
  }
  try {
    // back after a reload, with what's left of it
    const was = JSON.parse(localStorage.getItem(KEY) || "null");
    if (was && POWERS[was.i] && was.until > Date.now() + 1000) put(was.i, Math.min(was.until, Date.now() + POWER_S * 1000));
  } catch {}

  /** Your head met block b: its item pops out. → false while the block rests. */
  function pop(b) {
    if (b.resting) return false;
    if (out) poof(out, "#9fe0ff"), drop(out);
        block = b;
    b.resting = true;
    b.restUntil = Infinity;
    out = release(b, S.force ?? pickPower(Math.random, mine?.i ?? -1), () => player.pos, true);
    play("popOut");
    world.fx.sparks(b.x, b.y - 0.1, b.z, "#c6f000", 16);
    tell(sayPop(out.i), b.x, b.z);
    return true;
  }
  const S = { force: null, gaveAt: -Infinity }; // (tests: the item to pop)

  function update(dt, t, still) {
    const now = performance.now();
    if (st.fight) fought = now;
    const quiet = Boolean(st.away) || st.frozen || now - fought < FIGHT_S * 1000;
    for (const b of things.blocks) if (b.resting && now > b.restUntil) b.resting = false;
    if (out) stepItem(out, dt, t, still);
    for (const [id, it] of items) if (!stepItem(it, dt, t, still)) items.delete(id);
    if (mine) {
      const left = (mine.until - Date.now()) / 1000;
      if (left <= 0) end();
      else {
        setBody(quiet ? NO_BODY : mine.body);
        mine.fx.update(dt, t, { quiet, still });
        const w = clock(left);
        if (w !== secs) (secs = w), (pillTime.textContent = w), pill.setAttribute("aria-label", `${POWERS[mine.i].name}, ${w} left: what it does, or end it`), pill.classList.toggle("low", left < 20);
        pill.classList.toggle("rest", quiet);
      }
    }
    let drawn = 0;
    for (const [id, w] of worn) {
      if (Date.now() > w.until) {
        w.fx?.dispose();
        worn.delete(id);
        continue;
      }
      const e = entity(id), pos = e?.root?.position, show = e?.avatar && nearMe(pos) && drawn < MOST;
      if (w.fx && (!show || w.avatar !== e.avatar)) w.fx.dispose(), (w.fx = null);
      if (!show) continue;
      drawn++;
      w.avatar = e.avatar;
      w.fx ??= wearPower(world, { i: w.i, avatar: e.avatar, pos, seed: Number(id) || 5 });
      w.fx.update(dt, t, { quiet: !FOOT(e.anim), still });
    }
  }

  return {
    pop,
    update,
    give,
    end,
    items,
    worn,
    test: S,
    groundOf,
    get out() {
      return out;
    },
    get gaveAt() {
      return S.gaveAt;
    },
    get mine() {
      return mine;
    },
    dispose() {
      for (const off of offs) off();
      if (out) drop(out);
      for (const it of items.values()) drop(it);
      for (const w of worn.values()) w.fx?.dispose();
      mine?.fx.dispose();
      setBody(NO_BODY);
      pill.remove();
    },
  };
}
