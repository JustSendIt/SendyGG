// The Send Colosseum's install in land mode (world.js runs it once the sky is up): the stadium (stadium.js), your
// fighter (the Kingdom Realm's combat on the Universe's engine: js/meta/combat/, your realm hero's on-chain stats and
// weapons), the players around you (the realm socket: the open pit's room `arena`, or your party's `colosseum-<code>`),
// the parties (lobby.js, game/meta/colosseum.mjs) and the fight's glue:
// - PvP only on the sand: your blows on another fighter down there go out as `hit` frames; theirs come in through the
//   combat layer's own door (parry, dodge, guard and posture all apply) and you tell the room what each cost you
//   (`ouch`); at 0 HP a knockout (`ko`, the kill feed). In the open pit you wake at the west gate; in a party's fight
//   you lie in the sand until the next round lifts you on your trapdoor.
// - A party's rounds: on the trapdoors for the count (held there, a column of light), then the gong; a fighter can't
//   leave the sand mid-fight (the gates hold you in); the round's and the match's result over the stadium.
// - The stands: you can't touch the sand or be touched; a swing (a click, J, ⚔) lobs a tomato where you aim.
import * as THREE from "three";
import { NET } from "../../net.js";
import { bus } from "../bus.js";
import { VP } from "../../vr/prefs.js";
import { SEE, lightChip } from "../../vr/see.js";
import { toast } from "../../ui.js";
import { handOff } from "../../nav.js";
import { Menu } from "../menu.js";
import { Chip } from "../sounds.js";
import "../sports/sound.js"; // (the crowd's voices: spRoar, spApplause, spHorn, spGasp)
import { installCombat, islandSpace } from "../combat/index.js";
import { pieceUrl } from "../combat/weapons.js";
import { hit as fightSound } from "../combat/sounds.js";
import { createPresence } from "../land/presence.js";
import { createRealmState } from "../land/realm-state.js";
import { arrivalOf } from "../land/colosseum.js";
import { breath, inSteps } from "../../engine/breath.js";
import { stadiumSteps } from "./stadium.js";
import { groundSteps } from "./grounds.js";
import { createLight } from "./light.js";
import { createPuffs } from "../../engine/puffs.js";
import { createLobby } from "./lobby.js";
import { createHazards } from "./hazards.js";
import { P as SAVE, gainXP, save, today } from "../../state.js";
import { CENTER, FIGHT_XP, MODES, OUTER, PODIUM, SAND, TEAMS, inSand, onSand, seat } from "./rules.js";
import { E } from "./shape.js";
import { TOMATO_COOLDOWN_MS, TOMATO_GRAVITY, tomatoArc } from "/realm/world3d/arena.js";
import { celebrate } from "../../engine/celebrate.js";
import { firstTime } from "../../engine/broadcast.js";
import { escCode as esc } from "../../helpers.js";

const css = (href) => !document.querySelector(`link[href="${href}"]`) && document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href }));

export async function install({ meta, hud, layer, sky, lights, spec }) {
  const { scene, camera, player, controls } = meta;
  const P = player.pos;
  const step = (text, pct) => window.SendyLoading?.isOpen && window.SendyLoading.step(text, pct);
  const phone = lightChip();
  for (const href of ["/realm/citadel/ui.css", "/css/meta-realm.css", "/css/colosseum.css"]) css(href);

  // --- you, at your place already while it goes up ---
  const place = (x, y, z, ry) => (meta.snapTo([x, y + 0.6, z], ry), meta.cam.snap(player));
  const arr = arrivalOf(spec.word);
  place(arr.x, arr.y, arr.z, arr.ry);

  // --- the stadium ---
  step("Raising the Colosseum", 90);
  const light = createLight({ meta, lights, sky });
  const stadium = await inSteps(stadiumSteps({ scene, phone, tier: meta.engine?.tier ?? 3, light: light.light, night: light.night }));
  const grounds = await inSteps(groundSteps({ scene, phone, light: light.light, night: light.night, tier: meta.engine?.tier ?? 3 }));
  await breath();
  // the sand underfoot: every fighter's prints, and what a run, a landing or a fall throws up
  const puffs = createPuffs(scene, { n: phone ? 220 : 600, sparks: 60 }), sunC = new THREE.Color(light.light.key.color).multiplyScalar(light.night > 0.5 ? 0.35 : 1), feet = new Map();
  const dust = (x, z, n, k = 1) => { for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, v = (0.4 + Math.random()) * k; puffs.puff(x + Math.cos(a) * 0.15, 0.08, z + Math.sin(a) * 0.15, Math.cos(a) * v, 0.3 + Math.random() * 0.7 * k, Math.sin(a) * v, { life: 0.7 + Math.random() * 0.8, from: 0.14, to: 0.55 + 0.6 * k, color: "#cfa871", a: 0.34, drag: 2.6, g: 0.5 }); } };
  function tread(id, x, y, z) {
    let f = feet.get(id);
    if (!f) feet.set(id, (f = { x, y, z, side: 1, air: 0 }));
    const now = performance.now(), low = y < 0.12, dx = x - f.x, dz = z - f.z, d = Math.hypot(dx, dz);
    if (!low) return void ((f.air = Math.max(f.air, y)), (f.x = x), (f.z = z));
    if (f.air > 0.5 && inSand(x, z)) stadium.trail.scuff(x - CENTER.x, z - CENTER.z, 0.7), dust(x, z, phone ? 5 : 12, Math.min(1.6, 0.6 + f.air * 0.4));
    f.air = 0;
    if (d > 4) return void ((f.x = x), (f.z = z)); // (moved there, not walked)
    if (d < 0.62) return;
    if (inSand(x, z, 0.3)) stadium.trail.step(x - CENTER.x, z - CENTER.z, Math.atan2(dx, dz), (f.side = -f.side)), now - f.at < 130 && dust(x, z, phone ? 1 : 2, 0.55); // (a run's steps come quicker than a walk's)
    (f.x = x), (f.z = z), (f.at = now);
  }
  const fallen = (x, z) => inSand(x, z) && (stadium.trail.scuff(x - CENTER.x, z - CENTER.z, 1.5), dust(x, z, phone ? 10 : 26, 1.5));
  const gateSpot = () => ({ x: CENTER.x - SAND.a - 3, y: 0, z: CENTER.z, ry: Math.PI / 2 });
  let seatN = Math.floor(Math.random() * 40);
  const toStands = () => {
    const [x, y, z, ry] = seat(seatN++);
    revive(x, y, z, ry);
  };
  const toSand = () => {
    const a = Math.random() * Math.PI * 2, r = 0.3 + Math.random() * 0.4;
    const x = CENTER.x + Math.cos(a) * SAND.a * r, z = CENTER.z + Math.sin(a) * SAND.b * r;
    revive(x, 0, z, Math.atan2(CENTER.x - x, CENTER.z - z));
  };

  // --- the minimap: the plaza, the bowl, the sand ---
  const drawMap = (g, v) => {
    const el = (off, fill, stroke) => {
      g.beginPath();
      g.ellipse(v.x(CENTER.x), v.y(CENTER.z), (SAND.a + off) * v.ppm, (SAND.b + off) * v.ppm, 0, 0, Math.PI * 2);
      if (fill) (g.fillStyle = fill), g.fill();
      if (stroke) (g.strokeStyle = stroke), (g.lineWidth = 2), g.stroke();
    };
    g.fillStyle = "#cdbf9f";
    g.fillRect(v.x(0), v.y(0), 240 * v.ppm, 240 * v.ppm);
    el(OUTER.off, "#b8a47e", "#f4f6f0");
    el(13.6, "#d8c6a2");
    el(0.4, "#f3eee2", "#9ee81f");
    el(0, "#dcc08e");
    g.fillStyle = "#7d6c52";
    for (const s of [1, -1]) g.fillRect(v.x(CENTER.x + s * SAND.a + (s > 0 ? 0 : -OUTER.off)), v.y(CENTER.z - 2.6), OUTER.off * v.ppm, 5.2 * v.ppm);
  };
  const offMap = hud?.layers?.add({ ground: drawMap }) ?? (() => {});

  // --- who you are: the realm hero's on-chain stats and weapons, your Sendling's look ---
  const NETQ = NET.testnet ? "?net=testnet" : "";
  const ME = (await fetch(`/api/rh/meta/realm${NETQ}`, { credentials: "same-origin", headers: { accept: "application/json" } }).then((r) => (r.ok ? r.json() : null)).catch(() => null)) ?? { account: 0 };
  const realm = await createRealmState({ ME, spec: { ...spec, area: "arena" }, P });
  const SIGNED = Number(ME.account) > 0;

  // --- the players: the open pit's room, or your party's ---
  let combat = null;
  const presence = createPresence({ meta, layer, room: "arena", place: () => "The Send Colosseum", hp: () => (combat ? [combat.ctx.hp(), combat.ctx.stats().hp] : null) });
  const ch = presence.channel;

  // --- the fight: your Sendling with the hero's stats; PvP on the sand only ---
  const hooks = { targets: () => [] };
  const space = { ...islandSpace(meta), safe: () => false, pvp: (x, z) => inSand(x, z), forbidden: () => false, respawn: () => gateSpot() };
  combat = await installCombat({ meta, hud, layer, space, rules: {}, loadout: realm.loadout(), stats: realm.statsNow(), MONSTERS: {}, hooks, signed: SIGNED, me: ME });
  const C = combat.combat, cx = () => combat.ctx;
  const offEquip = realm.on((what) => {
    if (what === "equip") combat.wield(realm.loadout()), C.setStats(realm.statsNow());
  });
  const myName = ME.name || ch.name || "You";
  /** The controls, once per browser (engine/broadcast.js firstTime): any key or tap puts the card away. */
  const howToFight = (note, more = {}) =>
    SEE.on && VP.arms === "on" && VP.view === "eyes" ? firstTime("colosseum.own", {
      named: true, title: "⚔️ Fight with your own arms",
      rows: [["Swing", "Your blow lands where your weapon goes"], ["Chop", "Down from over your head: a heavy one"], ["Hold it across you", "A guard. Just before a blow: a parry"], ["Duck, step aside", "The blow misses"], ["Hold the trigger", "Then swing: your weapon's skill"], ...(combat.arms.cast ? [["Flick your wand", "Cast the way you look"]] : [])],
      note,
      ...more,
    }) : firstTime(phone && !SEE.on ? "colosseum.touch" : "colosseum.keys", {
      title: "⚔️ How to fight",
      rows: phone && !SEE.on
        ? [["⚔", "Swing: light, light, heavy (hold for your weapon's skill)"], ["🛡", "Guard (just before a blow: a parry)"], ["🌀", "Roll through a blow"], ["✨", "Cast"], ["🎯", "Lock on to a fighter"]]
        : [["Click / J", "Swing: light, light, heavy (hold for your weapon's skill)"], ["F", "Guard (just before a blow: a parry)"], ["Q", "Roll through a blow"], ["Right click / K", "Cast"], ["X", "Lock on to a fighter"]],
      note,
      ...more,
    });
  const FIGHT_NOTE = "Last one standing takes the round. An arm drawn back means a blow is coming: block it, roll, or parry.";
  function revive(x, y, z, ry) {
    if (combat.fainted) C.revive(x, z, y);
    place(x, y, z, ry);
    presence.flush();
  }

  // --- the card: where you are, the way out, the pit's numbers, the kill feed ---
  const card = document.createElement("div");
  card.className = "cit-hud realm-hud co-hud";
  card.innerHTML = `<div class="cit-band"><span class="where">The Send Colosseum</span></div><div class="cit-hud-btns"><button type="button" class="cit-hud-btn" data-go="party" data-tip="Fight your Frens: host or join by party code" aria-label="Fight with Frens"><span aria-hidden="true">⚔️</span><b>Party</b></button><button type="button" class="cit-hud-btn" data-go="move" data-tip="Go up to the stands to watch" aria-label="Go to the stands"><span aria-hidden="true">🪑</span><b>Stands</b></button><button type="button" class="cit-hud-btn home" data-go="world" data-tip="Back to Sendy Universe" aria-label="Back to Sendy Universe"><span aria-hidden="true">⟵</span><b>Universe</b></button></div><div class="realm-arena"><span class="realm-kd co-kd" data-tip="This visit: knockouts you gave and took">⚔ <b class="k">0</b> · 💀 <b class="d">0</b></span><span class="co-where"></span></div>`;
  const feed = document.createElement("div");
  feed.className = "realm-feed";
  feed.setAttribute("aria-live", "polite");
  card.append(feed);
  presence.chat.els.column.prepend(card);
  const moveBtn = card.querySelector('[data-go="move"]'), whereEl = card.querySelector(".co-where");
  let leaving = false;
  function goTo(path, state = {}) {
    if (leaving) return;
    leaving = true;
    handOff(path, state);
    setTimeout(() => (leaving = false), 4000);
    location.assign(path);
  }
  card.addEventListener("click", (e) => {
    const b = e.target.closest("[data-go]")?.dataset.go;
    if (b === "world") goTo("/world");
    else if (b === "party") lobby.open(true);
    else if (b === "move") (inStands() ? toSand() : toStands());
  });
  const tally = { kills: 0, deaths: 0 };
  const drawTally = () => ((card.querySelector(".k").textContent = tally.kills), (card.querySelector(".d").textContent = tally.deaths));
  function killFeed(by, magic, victim, mine) {
    const el = document.createElement("div");
    el.className = `kill${mine ? " mine" : ""}`;
    el.innerHTML = `<span>${esc(by)}</span> ${magic ? "🔥" : "⚔️"} <span>${esc(victim)}</span>`;
    feed.prepend(el);
    while (feed.children.length > 4) feed.lastChild.remove();
    setTimeout(() => el.classList.add("gone"), 6000);
    setTimeout(() => el.remove(), 6600);
  }
  // the big words over the stadium (a round, the count, the gong, a result)
  const banner = document.createElement("div");
  banner.className = "co-banner";
  banner.setAttribute("aria-live", "assertive");
  layer.append(banner);
  let bannerT = 0;
  function shout(html, cls = "", ms = 1600) {
    banner.innerHTML = html;
    banner.className = `co-banner on ${cls}`;
    clearTimeout(bannerT);
    bannerT = setTimeout(() => (banner.className = "co-banner"), ms);
  }
  const sound = (name, k = 0.6) => Chip.play(name, { at: { x: CENTER.x, y: 8, z: CENTER.z - SAND.b - 8 }, ref: 30, range: 200, k });

  // --- the party (lobby.js): its room on the realm socket, and the fight's rounds ---
  // a computer fighter's blow on its way (colosseum-bots.mjs `tell`): its weapon arm drawn back, a glint that says how big
  const tells = new Map(); // its id → { t, ms, kind, sung }
  const TELL_GLOW = { light: "#ffffff", light2: "#ffffff", heavy: "#ffb340", charge: "#ff6b3d" };
  function windUps(dt) {
    for (const [id, w] of tells) {
      w.t += dt * 1000;
      const p = presence.players.get(id), r = p?.e?.root?.position, done = w.t > w.ms + 90;
      p?.e?.avatar?.charging?.(done ? 0 : Math.min(1, w.t / w.ms));
      if (r && !w.sung && w.t > w.ms * 0.35 && (w.kind === "heavy" || w.kind === "charge")) {
        // a heavy one: a spark at the blade and its note, in time to parry or roll
        w.sung = true;
        cx().burst(r.x, (r.y || 0) + 1.7, r.z, TELL_GLOW[w.kind], w.kind === "charge" ? 14 : 8);
        fightSound("tell", 0.6, { x: r.x, y: 1.2, z: r.z });
      }
      if (done || !r) tells.delete(id);
    }
  }
  /** The computer fighters carry the arms the server gave them. */
  function armed() {
    for (const f of party.fight?.fighters ?? []) {
      const e = f.npc && f.w ? presence.players.get(f.conn)?.e : null;
      if (e?.avatar && e.arm !== f.w) (e.arm = f.w), (e.armed = true), e.avatar.hang("fight", "hand", pieceUrl(f.w));
    }
  }
  const party = { code: null, role: null, fight: null, me: null, byConn: new Map(), round: 0, stage: null };
  const inStands = () => P.y > PODIUM.h - 0.5 && !inSand(P.x, P.z);
  const fighting = () => party.role === "fighter" && party.fight && (party.fight.stage === "count" || party.fight.stage === "fight") && party.me?.alive;
  const lobby = createLobby({
    layer,
    on: {
      say: (text) => presence.chatLine("", text, true),
      // Fight now, the first time in this browser: the controls first, and the fight starts when they've been read
      first: (go) => howToFight(FIGHT_NOTE, { ok: "⚔️ Fight!", done: go }) || go(),
      room(room, role, you, was) {
        const code = room?.code ?? null;
        if (code !== party.code) {
          presence.setRoom(code ? `colosseum-${code}` : "arena", lobby.state.seat);
          tells.clear();
          party.fight = party.me = null;
          party.byConn.clear();
          stadium.lift(null);
        }
        const before = party.role;
        Object.assign(party, { code, role: role ?? null });
        if (room && role && role !== before) bus.emit("colosseumParty", { role }); // (the arena's quest loop: meta/loops.js)
        if (!room) {
          if (combat.fainted || player.state.frozen) revive(P.x, P.y, P.z, player.yaw);
          player.state.frozen = false;
          if (was) presence.chatLine("", "You left the party: the sand is the open pit again.", true);
        } else if (role === "watcher" && before !== "watcher") toStands();
        else if (role === "fighter" && before !== "fighter" && !inSand(P.x, P.z)) toSand();
        if (room && room.phase === "room" && (combat.fainted || player.state.frozen)) (player.state.frozen = false), revive(P.x, P.y, P.z, player.yaw);
        drawWhere();
      },
      fight: (f) => onFight(f),
      cut: () => fighting() && (player.state.frozen = true), // (this page's connection dropped: you stand still till it's back)
      over(res) {
        bus.emit("colosseumBout", { res }); // (the arena's quest loop: meta/loops.js)
        stadium.lift(null);
        stadium.cheer(1);
        sound("spRoar", 1);
        setTimeout(() => sound("spApplause", 1), 500);
        shout(`<b>🏆 ${esc(res.line)}</b>`, "big", 4200);
        fightXp(res);
        player.state.frozen = false;
        C.revive(P.x, P.z, P.y); // (everyone up and whole again for the ready room)
        party.fight = null;
        drawWhere();
      },
    },
  });
  function drawWhere() {
    const f = party.fight;
    whereEl.textContent = !party.code ? "Open pit" : f ? `Party ${party.code} · round ${f.round}` : `Party ${party.code} · ${party.role === "watcher" ? "watching" : "ready room"}`;
    moveBtn.querySelector("b").textContent = inStands() ? "Sand" : "Stands";
    moveBtn.setAttribute("aria-label", inStands() ? "Go down to the sand" : "Go to the stands");
    moveBtn.dataset.tip = inStands() ? "Go down onto the sand" : "Go up to the stands to watch";
    moveBtn.disabled = Boolean(fighting()) || (party.role === "watcher" && inStands());
    moveBtn.title = !moveBtn.disabled ? "" : fighting() ? "Not while you're fighting: the round keeps you on the sand" : "Watchers stay in the stands";
  }
  function onFight(f) {
    const prev = party.fight;
    party.fight = f;
    party.byConn.clear();
    for (const x of f.fighters) if (x.conn != null) party.byConn.set(x.conn, x);
    party.me = party.role === "fighter" ? f.fighters.find((x) => x.id === lobby.state.you) ?? null : null;
    const newRound = !prev || prev.round !== f.round;
    const staged = newRound || prev.stage !== f.stage;
    if (staged && f.stage === "count") {
      // the trapdoors: everyone standing on theirs, held until the gong
      stadium.lift(f.fighters.filter((x) => !x.gone && x.pad).map((x) => x.pad));
      shout(`<b>Round ${f.round}</b><small>${MODES[f.mode].icon} ${MODES[f.mode].name} · on the trapdoors</small>`, "big", 1800);
      sound("spGasp", 0.5);
      if (party.me?.pad) {
        const [x, z, ry] = party.me.pad;
        revive(x, 0, z, ry);
        player.state.frozen = true;
        // your first fight here: the controls, once, while everyone waits on the trapdoors (any key or tap puts it away)
        howToFight(FIGHT_NOTE);
      }
      for (const [i, s] of [3, 2, 1].entries()) setTimeout(() => party.fight?.stage === "count" && party.fight.round === f.round && shout(`<b class="count">${s}</b>`, "count", 900), 1000 + i * 1000);
    }
    if (staged && f.stage === "fight") {
      stadium.lift(null);
      player.state.frozen = false;
      shout(`<b>FIGHT!</b>`, "go", 1100);
      sound("spHorn", 0.9);
      stadium.cheer(0.8);
    }
    if (staged && f.stage === "break") {
      const w = f.roundWinner, name = w === "draw" ? "A draw" : w[0] === "t" ? `${TEAMS[Number(w.slice(1))].name} take` : `${f.fighters.find((x) => x.side === w)?.name ?? "Someone"} takes`;
      shout(`<b>${esc(name)}${w === "draw" ? "" : ` round ${f.round}`}</b>${f.winner ? "<small>…and the match!</small>" : ""}`, "big", 3000);
      // your side's round (the match itself is the results screen's cut scene): Sendy's small pop
      if (!f.winner && w !== "draw" && party.me?.side === w) celebrate({ kind: "point", title: `Round ${f.round} is yours!`, sub: MODES[f.mode].name });
      stadium.cheer(1);
      sound("spApplause", 0.9);
      player.state.frozen = false;
    }
    // it waits for a fighter whose page dropped (nobody moves), or it's on again
    if (fighting() && f.stage === "fight") player.state.frozen = Boolean(f.hold);
    // you, back on a new page: where you stood, with the health you had
    if (f.back && party.me?.alive && f.stage === "fight") {
      if (!prev) revive(f.back.x, 0, f.back.z, player.yaw);
      player.state.frozen = Boolean(f.hold);
      cx().setHp(party.me.hp);
    }
    // the server's own count put you down (blows you never owned up to), or you left the sand
    if (party.me && !party.me.alive && f.stage === "fight" && !combat.fainted) C.downed(true);
    drawWhere();
  }

  // --- the fighters: the other players down on the sand, as the fight's targets ---
  const proxies = new Map();
  const weapon = () => realm.nameOf(realm.loadout().rhand);
  function heroTarget(p) {
    const r = p.e.root.position;
    return {
      id: p.id,
      type: "hero",
      hero: true,
      name: p.name,
      get x() { return r.x; }, set x(v) {},
      get z() { return r.z; }, set z(v) {},
      get y() { return Math.max(0, r.y); }, set y(v) {},
      vx: 0, vz: 0, vy: 0,
      dead: false,
      // a blow goes to them as a hit frame: they take it through their own guard and defence
      hit(power, o = {}) {
        if (!ch.live || combat.fainted || !onSand(P.x, P.z, P.y)) return;
        ch.send({ event: "hit", payload: { to: p.id, by: ch.id, name: myName, dmg: Math.max(1, Math.round(power + Math.random() * 4)), x: +P.x.toFixed(2), z: +P.z.toFixed(2), weapon: o.magic ? "spell" : weapon(), magic: Boolean(o.magic) } });
      },
    };
  }
  const canFight = () => presence.open && !combat.fainted && onSand(P.x, P.z, P.y) && (!party.code || (party.role === "fighter" && party.fight?.stage === "fight" && !party.fight.hold && party.me?.alive));
  hooks.targets = () => {
    const out = [];
    if (!canFight()) return out;
    const teams = party.fight && MODES[party.fight.mode].teams;
    for (const p of presence.players.list) {
      const r = p.e?.root?.position;
      if (!r || p.hid || (p.hp != null && p.hp <= 0) || !onSand(r.x, r.z, r.y)) continue;
      if (party.code) {
        const them = party.byConn.get(p.id);
        if (!them || !them.alive || (teams && them.team === party.me.team)) continue;
      }
      let t = proxies.get(p.id);
      if (!t) proxies.set(p.id, (t = heroTarget(p)));
      out.push(t);
    }
    out.push(...hazards.targets()); // (the open pit's drop crate)
    return out;
  };
  let lastBy = null, koShown = false, hazardBy = null;
  const MET = { block: ["Blocked", "#cfefff"], parry: ["Parried!", "#cfefff"], dodge: ["Dodged", "#d8d2c0"], broken: ["Guard broken!", "#ffb340"] }; // how a blow of yours was met
  ch.on("broadcast", { event: "hit" }, ({ payload: d }) => {
    if (d.to !== ch.id || !canFight() || koShown) return;
    const before = cx().hp();
    const by = { x: Number(d.x) || 0, z: Number(d.z) || 0, dmg: Math.max(1, Math.min(200, Number(d.dmg) || 1)), name: String(d.name ?? "A fighter") };
    lastBy = { by: d.by, name: presence.players.get(d.by)?.name ?? by.name, weapon: String(d.weapon ?? "fists").slice(0, 40), magic: Boolean(d.magic) };
    hazardBy = null;
    const met = C.strike(by, { x: by.x, z: by.z, dmg: by.dmg, projectile: Boolean(d.magic), by: d.by });
    const dmg = Math.max(0, Math.round(before - cx().hp()));
    // (how you met it goes too: a computer fighter you parry reels, open for a riposte)
    ch.send({ event: "ouch", payload: { dmg, hp: Math.round(cx().hp()), mhp: cx().stats().hp, ...(met === "parry" || met === "block" || met === "dodge" ? { res: met } : {}) } });
  })
    .on("broadcast", { event: "tell" }, ({ payload: d }) => {
      if (presence.players.get(d.id)) tells.set(d.id, { t: 0, ms: Math.max(80, Math.min(1500, Number(d.ms) || 300)), kind: String(d.kind) });
    })
    .on("broadcast", { event: "ouch" }, ({ payload: d }) => {
      const p = presence.players.get(d.id);
      if (!p?.e?.root) return;
      p.hp = d.hp;
      p.mhp = d.mhp;
      const at = p.e.root.position, met = MET[d.res];
      if (met) cx().floatText(at.x, 2.75, at.z, met[0], met[1], "heavy");
      if (d.dmg > 0) cx().floatText(at.x, 2.4, at.z, `-${Math.round(d.dmg) || 0}`, "#ffffff"), d.res !== "block" && stadium.cheer(0.35);
    })
    // a pet's blow (the server sends it: a fighter hit one with a pet, so its pet hits back, the same for every pet):
    // its lunge drawn for everyone; at you, from your health (never the last point), owned up to as a pet's ouch
    .on("broadcast", { event: "pet" }, ({ payload: d }) => {
      const to = d.to === ch.id ? P : presence.players.get(d.to)?.e?.root?.position;
      const av = d.owner === ch.id ? meta.avatar : presence.players.get(d.owner)?.e?.avatar;
      if (!to) return;
      const hurt = () => {
        if (d.to !== ch.id || !canFight() || koShown) return;
        const got = C.petHurt(Number(d.dmg) || 0);
        if (got) ch.send({ event: "ouch", payload: { dmg: got, hp: Math.round(cx().hp()), mhp: cx().stats().hp, pet: true } });
      };
      if (!av?.pet?.attack((out) => out.set(to.x, (to.y || 0) + 0.9, to.z), hurt)) hurt();
    })
    .on("broadcast", { event: "ko" }, ({ payload: d }) => {
      const p = presence.players.get(d.id);
      if (p?.e?.root) fallen(p.e.root.position.x, p.e.root.position.z);
      if (p) (p.hp = 0), p.e?.root && cx().burst(p.e.root.position.x, 0.8, p.e.root.position.z, "#ff5a5a", 16);
      const mine = d.by === ch.id;
      if (mine) tally.kills++, drawTally(), cx().floatText(P.x, 2.2, P.z, `You took down ${p?.name ?? "a fighter"}!`, "#c8ff2e");
      if (mine) celebrate({ kind: "knockout", tier: "small", title: "Knockout!", sub: `You took down ${p?.name ?? "a fighter"}` }); // (Sendy's small pop: the fight goes on)
      // (the room's own names: never one a frame brought)
      killFeed(mine ? myName : presence.players.get(d.by)?.name ?? "The arena", Boolean(d.magic), p?.name ?? "a fighter", mine);
      stadium.cheer(1);
      sound("spRoar", 0.9);
    });

  // --- your knockout ---
  const ko = document.createElement("div");
  ko.className = "realm-ko";
  ko.hidden = true;
  ko.setAttribute("role", "alertdialog");
  ko.innerHTML = `<div class="card"><h2 class="display">Knocked out</h2><p class="by"></p><p class="st"></p><p class="cd"></p><div class="row"><button type="button" class="btn btn-primary btn-sm" data-ko="sand" data-tip="Go back onto the sand and fight on">⚔ Back on the sand</button><button type="button" class="btn btn-ghost btn-sm" data-ko="stands" data-tip="Go up to the stands to watch">🪑 The stands</button></div></div>`;
  layer.append(ko);
  let koTimer = 0;
  const wake = (where) => {
    clearTimeout(koTimer);
    ko.hidden = true;
    koShown = false;
    if (where === "sand") toSand();
    else if (where === "stands") toStands();
    else {
      const g = gateSpot();
      revive(g.x, g.y, g.z, g.ry);
    }
  };
  ko.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ko]")?.dataset.ko;
    if (b) wake(b);
  });
  hooks.faint = () => {
    if (koShown) return;
    const d = lastBy;
    tally.deaths++;
    drawTally();
    C.downed(true);
    ch.send({ event: "ko", payload: { name: myName, by: d?.by ?? null, byName: d?.name ?? "The arena", weapon: d?.weapon ?? "", magic: Boolean(d?.magic) } });
    killFeed(d?.name ?? "The arena", Boolean(d?.magic), myName, false);
    cx().burst(P.x, 0.8, P.z, "#ff5a5a", 16);
    lastBy = null;
    if (party.code) {
      // a party's fight: down in the sand until the next round's trapdoor
      shout(`<b>Knocked out</b><small>${d ? `by ${esc(d.name)}` : ""} · you're back up next round</small>`, "down", 2600);
      return;
    }
    koShown = true;
    ko.querySelector(".by").textContent = d ? `by ${d.name}'s ${d.weapon || "fists"}` : `by ${hazardBy || "the arena"}`;
    ko.querySelector(".st").textContent = `This visit: ${tally.kills} knockout${tally.kills === 1 ? "" : "s"} given · ${tally.deaths} taken`;
    ko.hidden = false;
    let left = 4;
    const tickKo = () => {
      ko.querySelector(".cd").textContent = `Waking at the west gate in ${left}…`;
      if (left-- <= 0) wake("gate");
      else koTimer = setTimeout(tickKo, 1000);
    };
    tickKo();
  };

  // --- the open pit's hazards (hazards.js): a fireball, quicksand, a boulder, spikes or a drop crate about every minute ---
  const hazards = createHazards({
    meta,
    combat,
    realm,
    ch,
    fx: { low: phone, night: light.night, light: light.light, puffs, scuff: stadium.trail.scuff, boom: (x, z) => Chip.play("blast", { at: { x, y: 0.5, z }, ref: 9, range: 120, k: 0.9 }) },
    on: () => !party.code,
    canHurt: () => !party.code && presence.open && !combat.fainted && !koShown && onSand(P.x, P.z, P.y),
    hurt(power, what, at) {
      lastBy = null;
      hazardBy = what;
      C.strike({ x: at.x, z: at.z, dmg: power }, { x: at.x, z: at.z, dmg: power, unblockable: true });
      ch.send({ event: "ouch", payload: { dmg: power, hp: Math.round(cx().hp()), mhp: cx().stats().hp } });
    },
  });
  player.hooks.legs = () => hazards.legs();

  // --- game XP for a party's fight, as the server scored it: the first FIGHT_XP.perDay matches a day ---
  function fightXp(res) {
    const mine = party.role === "fighter" && SIGNED ? res.table.find((r) => r.id === lobby.state.you) : null;
    if (!mine) return;
    const day = (SAVE.colosseum?.day === today() ? SAVE.colosseum : (SAVE.colosseum = { day: today(), n: 0 }));
    if (day.n >= FIGHT_XP.perDay) return presence.chatLine("", `Today's fight game XP is earned (${FIGHT_XP.perDay} matches): fight on for the board, more XP tomorrow.`, true);
    day.n++;
    const won = res.winner !== "draw" && mine.side === res.winner;
    gainXP(FIGHT_XP.played + (won ? FIGHT_XP.won : 0) + FIGHT_XP.ko * Math.min(5, mine.kos), null);
    save();
  }

  // --- the stands' tomatoes ---
  const tomatoes = [];
  const RAY = new THREE.Raycaster(), NDC = new THREE.Vector2();
  const pointer = { x: 0, y: 0, has: false };
  const cv = meta.engine.canvas;
  const onMove = (e) => {
    if (e.pointerType !== "mouse") return;
    const r = cv.getBoundingClientRect();
    pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    pointer.has = true;
  };
  cv.addEventListener("pointermove", onMove);
  function tomatoTarget() {
    const use = pointer.has && !document.pointerLockElement;
    if (SEE.gun) RAY.set(SEE.gun.o, SEE.gun.d); // (in VR it goes where your hand points)
    else RAY.setFromCamera(NDC.set(use ? pointer.x : 0, use ? pointer.y : 0), camera);
    const o = RAY.ray.origin, d = RAY.ray.direction;
    const t = d.y < -0.01 ? -o.y / d.y : 60;
    let x = o.x + d.x * t, z = o.z + d.z * t;
    const dx = (x - CENTER.x) / (SAND.a - 1), dz = (z - CENTER.z) / (SAND.b - 1), k = Math.hypot(dx, dz);
    if (k > 1) (x = CENTER.x + (x - CENTER.x) / k), (z = CENTER.z + (z - CENTER.z) / k); // (kept on the sand)
    return { x, y: 0, z };
  }
  const TOMATO = new THREE.SphereGeometry(1, 10, 8), RED = new THREE.MeshBasicMaterial({ color: "#d8372a" });
  function spawnTomato(from, to) {
    const m = new THREE.Mesh(TOMATO, RED);
    m.scale.setScalar(0.16);
    m.position.set(from.x, from.y, from.z);
    scene.add(m);
    const v = tomatoArc(from, to);
    tomatoes.push({ m, x: from.x, y: from.y, z: from.z, vx: v.vx, vy: v.vy, vz: v.vz, age: 0 });
  }
  let lastThrow = -1e9;
  function throwTomato() {
    const now = performance.now();
    if (now - lastThrow < TOMATO_COOLDOWN_MS) return;
    lastThrow = now;
    const from = { x: P.x, y: P.y + 1.1, z: P.z }, to = tomatoTarget();
    spawnTomato(from, to);
    ch.send({ event: "tomato", payload: { fx: +from.x.toFixed(2), fy: +from.y.toFixed(2), fz: +from.z.toFixed(2), tx: +to.x.toFixed(2), ty: 0, tz: +to.z.toFixed(2) } });
  }
  ch.on("broadcast", { event: "tomato" }, ({ payload: d }) => {
    const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : NaN);
    const from = { x: n(d.fx), y: n(d.fy), z: n(d.fz) }, to = { x: n(d.tx), y: 0, z: n(d.tz) };
    if ([from.x, from.y, from.z, to.x, to.z].some((v) => !Number.isFinite(v)) || !inSand(to.x, to.z, -1) || Math.hypot(from.x - CENTER.x, from.z - CENTER.z) > SAND.a + 20) return;
    spawnTomato(from, to);
  });
  function updateTomatoes(dt) {
    for (let i = tomatoes.length - 1; i >= 0; i--) {
      const t = tomatoes[i];
      t.age += dt;
      t.vy -= TOMATO_GRAVITY * dt;
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      t.z += t.vz * dt;
      t.m.position.set(t.x, t.y, t.z);
      if (t.y <= 0.05 || t.age > 4) {
        cx().burst(t.x, Math.max(0.05, t.y), t.z, "#d8372a", 10);
        cx().burst(t.x, Math.max(0.05, t.y), t.z, "#8ad84a", 3);
        scene.remove(t.m);
        tomatoes.splice(i, 1);
      }
    }
  }
  // in the stands a swing (a click, J, ⚔) is a throw
  function takeSwings() {
    const q = controls.state.fight?.queue;
    if (!q?.length || !inStands()) return;
    for (let i = q.length - 1; i >= 0; i--) {
      const e = q[i];
      if (!["swingDown", "swingUp", "swingCancel"].includes(e.act)) continue;
      q.splice(i, 1);
      if ((e.act === "swingDown" && e.src !== "mouse") || (e.act === "swingUp" && e.src === "mouse")) throwTomato();
    }
  }
  // a party's fighter stays on the sand while the round is on (the gates hold you in)
  function holdOnSand() {
    if (!fighting()) return;
    const dx = (P.x - CENTER.x) / (SAND.a - 0.6), dz = (P.z - CENTER.z) / (SAND.b - 0.6), k = Math.hypot(dx, dz);
    if (k > 1) (P.x = CENTER.x + (P.x - CENTER.x) / k), (P.z = CENTER.z + (P.z - CENTER.z) / k);
  }

  // --- the Menu's land section and the E actions at the gates ---
  Menu.setLand({
    id: "colosseum",
    name: "The Send Colosseum",
    icon: "🏟️",
    accent: "#ff9a52",
    entries: [
      { id: "party", icon: "⚔️", label: "Fight with Frens", sub: "Host or join by party code", open: () => lobby.open(true) },
      { id: "stands", icon: "🪑", label: "The stands", sub: "Watch from a seat", open: () => toStands() },
      { id: "realm", icon: "🏰", label: "Kingdom City", sub: "The Kingdom Realm's town", open: () => goTo("/kingdomcity", { from: "arena" }) },
      { id: "leave", icon: "⟵", label: "Sendy Universe", sub: "Leave the Colosseum", open: () => goTo("/world") },
    ],
    map: () => {
      const c = document.createElement("canvas");
      c.width = c.height = 720;
      c.className = "cit-fullmap";
      c.setAttribute("role", "img");
      c.setAttribute("aria-label", "Map of the Send Colosseum");
      const ppm = 720 / 240;
      drawMap(c.getContext("2d"), { ppm, x: (x) => x * ppm, y: (z) => z * ppm });
      return c;
    },
  });
  const offs = [];
  for (const s of [1, -1]) {
    const x = CENTER.x + s * (SAND.a + 6);
    offs.push(meta.interact.add({ id: `colosseum:stands:${s}`, at: { x, y: 0, z: CENTER.z }, radius: 2.4, verb: "Climb to", label: "the stands", priority: 1, onInteract: () => toStands() }));
  }
  presence.chatLine("", "Welcome to the Send Colosseum. The sand is the open pit: fight anyone down there, and mind the hazards (a fireball, quicksand, a boulder, spikes or a prize crate about every minute). ⚔️ Fight now starts a round in any mode: live players first, computer fighters if nobody's here. 👥 Frens hosts one by code (it counts on the board); 🪑 Stands to watch and throw tomatoes.", true);
  meta.colosseum = { stadium, light, grounds, lobby, party, presence, combat, tally, hazards, throwTomato, toSand, toStands, hooks }; // (tests and the console)

  // --- practice: nobody to fight? Three dummies stand on the open pit's sand, the middle one swinging back (combat/
  // index.js DUMMIES: no XP, nothing on the board, each page its own). A party's fight has the sand to itself: they
  // clear off for it, and are back when the sand is the open pit again. Your first steps on the sand: the controls.
  const DUMMY_AT = [["sparring", -11, 0], ["dummy", -13.5, -5.5], ["dummy_light", -13.5, 5.5]];
  let practiceT = 0, practiceUp = false, howAsked = false;
  function practice(dt) {
    if ((practiceT -= dt) > 0) return;
    practiceT = 0.5;
    const foes = combat.foes;
    if (party.code) {
      for (const m of [...foes.monsters]) if (m.cfg.dummy) foes.drop(m);
      practiceUp = false;
      return;
    }
    if (!practiceUp) {
      practiceUp = true;
      for (const [type, dx, dz] of DUMMY_AT) foes.spawn({ type, at: [CENTER.x + dx, CENTER.z + dz], face: -Math.PI / 2 });
    }
    if (!howAsked && onSand(P.x, P.z, P.y)) (howAsked = true), howToFight("Warm up on the dummies: the blue one swings back. Mind the sand: the arena fights back.");
  }
  return {
    afterPlayer(dt, t, reduced) {
      takeSwings();
      combat.update(dt, t, reduced);
      holdOnSand();
    },
    update(dt, t) {
      windUps(dt);
      armed();
      light.update(dt, P);
      stadium.update(dt, t, light.night, camera.position, meta.player.pos);
      grounds.update(dt, t, camera.position, stadium.sees.out);
      tread("me", P.x, P.y, P.z);
      for (const p of presence.players.list) { const r = p.e?.root?.position; if (r) tread(p.id, r.x, r.y, r.z); }
      puffs.update(t, sunC);
      presence.update(dt, t);
      updateTomatoes(dt);
      hazards.update(dt);
      practice(dt);
      if (Math.floor(t * 2) !== Math.floor((t - dt) * 2)) drawWhere();
    },
    escape: () => {
      if (!ko.hidden) return wake("gate"), true;
      return false;
    },
    dispose() {
      clearTimeout(koTimer);
      clearTimeout(bannerT);
      cv.removeEventListener("pointermove", onMove);
      for (const off of offs) off();
      for (const tm of tomatoes) scene.remove(tm.m);
      player.hooks.legs = null;
      hazards.dispose();
      offEquip();
      realm.flush();
      Menu.setLand(null);
      lobby.dispose();
      combat.dispose();
      presence.dispose();
      stadium.dispose();
      grounds.dispose();
      light.dispose();
      offMap();
      card.remove();
      ko.remove();
      banner.remove();
    },
  };
}
