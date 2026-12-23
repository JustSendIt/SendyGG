// The Sendlands' players (land mode): the realm socket's room `citadel` (game/meta/realm.mjs, game/meta/citadel.mjs,
// which keeps every hero's position for Proof of Play and checks the rim's PvP from them). Your hero sends move
// frames, x and z in tiles (a tile is a metre here, so they're the world's own), at most 4 a second while you move and
// one every 3 s while you don't; the others are drawn as their Sendlings through the Universe's own players
// (social/players.js on meta.entities: nameplates, bubbles, trails, their look), and chat is the Universe's chat dock
// (social/chat.js). The systems (realm/citadel/world.js) listen on the same channel for the server's `world` frames.
//
//   const pr = createPresence({ meta, layer, place: () => "The Sendlands", hp: () => [hp, max], room })
//                    (room: the realm socket's room, `citadel` here; a Kingdom Realm area brings its own: realm.mjs ROOM)
//   pr.channel       the realm.js channel shape: on("broadcast", { event }, fn), send({ event, payload })
//   pr.update(dt, t) every frame; pr.flush() sends where you are now (after a teleport)
//   pr.setRoom(room) another room on the same socket's place (the Send Colosseum: the open pit, a party's fight)
//   pr.chatLine(name, msg, sys)   a line in the chat dock
import { NET } from "../../net.js";
import { P } from "../../state.js";
import { isGuest, signInSendrh, signUp } from "../../engine/guest.js";
import { RH, rhSignedIn } from "../../sendrh/rh.js";
import { createChat } from "../social/chat.js";
import { animOf } from "../social/link.js";
import { createPlayers } from "../social/players.js";
import { createTrails } from "../social/trails.js";
import { wrapAngle as wrapA, round2 } from "../../helpers.js";

export const ROOM = "citadel";
const MOVE_GAP = 250; // ms: a move frame at most this often while you move
const KEEP_GAP = 3000; // ms: and one this often while you don't (so nobody thinks you left)
const GONE_MS = 15000; // a hero not heard from this long has gone

/**
 * The realm socket for a room, in the channel shape the Sendlands' systems use (realm/realm.js REALM.channel, here
 * without the rest of realm.js, which would rewrite this page's address and links): a guest receives but sends nothing.
 */
export function channel(room) {
  const handlers = {};
  const ch = {
    id: null,
    name: null,
    guest: true,
    seat: false, // a guest who fights here (computer fighters, in the Send Colosseum): moves and blows go, never chat
    pass: "", // the seat's pass, for the socket's address
    ws: null,
    ready: null,
    tries: 0,
    live: false,
    on(_type, { event }, fn) {
      handlers[event] = fn;
      return ch;
    },
    send({ event, payload }) {
      if ((ch.guest && !(ch.seat && event !== "chat")) || ch.ws?.readyState !== 1) return false;
      const s = JSON.stringify({ e: event, p: payload });
      if (s.length > 4096) return false;
      ch.ws.send(s);
      return true;
    },
    subscribe(cb) {
      ch.ready = cb;
      open();
      return ch;
    },
    close() {
      const ws = ch.ws;
      ch.ws = null;
      ch.live = false;
      if (ws) (ws.onclose = null), ws.close(1000, "bye");
    },
    /** The socket again, in another room (the handlers stay). */
    switchTo(next, pass = "") {
      ch.close();
      room = next;
      ch.pass = pass;
      ch.seat = false;
      ch.tries = 0;
      if (ch.ready) open();
    },
  };
  function open() {
    const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/rh/realm?room=${encodeURIComponent(room)}${ch.pass ? `&seat=${encodeURIComponent(ch.pass)}` : ""}${NET.testnet ? "&net=testnet" : ""}`;
    let ws;
    try {
      ws = new WebSocket(url);
    } catch {
      return;
    }
    ch.ws = ws;
    ws.onmessage = (ev) => {
      let m;
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (!m || typeof m !== "object") return;
      if (m.e === "hello") {
        ch.id = m.id;
        ch.name = m.name;
        ch.guest = Boolean(m.guest);
        ch.seat = Boolean(m.seat);
        ch.tries = 0;
        ch.live = true;
        ch.ready?.("SUBSCRIBED");
        return;
      }
      const fn = handlers[m.e];
      if (!fn) return;
      const payload = m.p && typeof m.p === "object" ? m.p : {};
      if (payload.id === undefined && m.id !== undefined) payload.id = m.id;
      if (payload.name === undefined && m.name !== undefined) payload.name = m.name;
      try {
        fn({ payload });
      } catch (e) {
        console.warn("a Sendlands frame failed", e); // one bad frame never stops the rest
      }
    };
    ws.onclose = () => {
      if (ch.ws !== ws) return;
      ch.ws = null;
      ch.live = false;
      ch.ready?.("CLOSED");
      const was = room;
      setTimeout(() => room === was && !ch.ws && open(), Math.min(30000, 2000 * 2 ** ch.tries++));
    };
  }
  return ch;
}

export function createPresence({ meta, layer, place = () => "The Sendlands", hp = () => null, room: firstRoom = ROOM }) {
  let room = firstRoom;
  if (!document.querySelector('link[href="/css/meta-social.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-social.css" }));
  const { player } = meta;
  const trails = createTrails(meta.scene, { meta });
  const players = createPlayers({ meta, trails });
  const ch = channel(room);
  const heard = new Map(); // id → { at, look }
  const S = { last: 0, sent: null, lookKey: "", lookDirty: true };
  const commands = new Set(); // chat lines a land takes for itself (fn(text) → true)
  const acts = () => !ch.guest || ch.seat; // your moves and blows go out
  let extra = null; // more of your state in each move frame (a land's: hid, a smoke bomb's vanish)

  // --- who you are, for the chat's field and banner ---
  const signIn = () => import("../../sendrh/shell.js").then((m) => m.signIn()).catch((e) => chat.add("err", `Signing in didn't work: ${e.message ?? e}`));
  const who = () => ({
    connecting: !ch.live,
    guest: ch.live ? ch.guest : !(RH.account > 0 && rhSignedIn()),
    readOnly: false,
    moderator: false,
    account: 0,
    hasId: RH.account > 0,
    signedIn: rhSignedIn(),
    noAccount: isGuest(),
    signUp,
    sendrh: NET.sendrh,
    signInSendrh,
    signIn,
    toIdOffice: () => location.assign("/loc/idoffice"),
  });
  const chat = createChat({
    meta,
    layer,
    who,
    send: (m) => {
      if (m.t === "chat" && [...commands].some((fn) => fn(m.text))) return true; // (a land's own command: a clubhouse's /invite)
      if (m.t !== "chat" || !ch.send({ event: "chat", payload: { msg: m.text } })) return false;
      chat.add("you", m.text, ch.name ?? "You"); // (the room never echoes your own line)
      players.chat({ id: players.youId, text: m.text });
      return true;
    },
  });
  meta.chat = () => chat.toggleKey(); // T, as in the Universe (/ opens the field)
  const here = () => chat.setHere(ch.live ? players.size : null, place());

  // --- your look: your colours and Season items now, your Sendling when the Sendlings module reads it from the chain ---
  window.metaSocial = { players, chat, sendLook: () => (S.lookDirty = true) }; // (sendlings/index.js dresses you through it)
  const auraLook = () => (S.lookDirty = true); // (your aura off or on, L: the look goes again with it)
  addEventListener("meta:aura", auraLook);
  (async () => {
    let loadout = {};
    if (RH.account > 0 && P.world?.modules?.season) {
      try {
        const { view } = await import("../../game.js");
        const lo = await view("SeasonsViewFacet", "seasonLoadout", [BigInt(RH.account)]);
        loadout = { head: Number(lo.head ?? lo[0]), face: Number(lo.face ?? lo[1]), back: Number(lo.back ?? lo[2]), trail: Number(lo.trail ?? lo[3]) };
      } catch {}
    }
    await players.setMine({ loadout, colors: P.meta3d?.colors ?? null });
    S.lookDirty = true;
  })();
  // a look as it travels: the Sendling's worn ids are BigInts on the page (sendlings/data.js), which JSON can't carry,
  // so they go as strings (normalizeSendling reads either); one thrown frame would stop the whole land
  const wire = (v) => JSON.parse(JSON.stringify(v, (k, x) => (typeof x === "bigint" ? String(x) : x)));
  const myLook = () => {
    const m = players.me;
    return wire({ colors: m.colors ?? null, loadout: m.loadout ?? {}, sendling: m.sendling ?? null, ...(P.settings?.aura === false ? { aura: false } : {}) }); // (your aura off: L)
  };

  // --- frames ---
  function state(withLook) {
    const p = player.pos, h = hp();
    const st = { room, x: round2(p.x), z: round2(p.z), y: round2(Math.max(-40, p.y)), h: round2(wrapA(player.yaw)), a: animOf(player) };
    if (h) (st.hp = Math.round(h[0])), (st.mhp = Math.round(h[1]));
    if (extra) Object.assign(st, extra());
    if (withLook) {
      const look = myLook();
      st.look = JSON.stringify(look).length < 2400 ? look : { colors: look.colors, loadout: look.loadout, sendling: null }; // (a frame is 4 KB at most)
    }
    return st;
  }
  function sendMove(now, withLook = false) {
    let st = state(withLook);
    let ok = ch.send({ event: "move", payload: st });
    if (!ok && withLook) ok = ch.send({ event: "move", payload: (st = state(false)) }); // (a look too big for a frame: where you are still goes)
    if (ok) {
      S.sent = st;
      S.last = now;
      if (withLook) S.lookDirty = false;
    }
  }
  let layerT = 0; // till the next look at who's in which room
  function onState(d) {
    if (d.id == null || d.id === ch.id || (d.room && d.room !== room)) return;
    const x = Number(d.x), z = Number(d.z);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const y = Number(d.y) || 0, ry = Number(d.h) || 0, a = Number.isFinite(d.a) ? d.a : 0;
    let p = players.get(d.id);
    const look = d.look && typeof d.look === "object" ? d.look : null;
    if (!p) {
      p = players.join({ id: d.id, name: String(d.name || "Wanderer"), p: [x, y, z], ry, a, colors: look?.colors ?? null, loadout: look?.loadout ?? {}, sendling: look?.sendling ?? null, aura: look?.aura });
      if (!p) return;
      heard.set(d.id, { at: performance.now(), look: look ? JSON.stringify(look) : "" });
      p.npc = Boolean(d.npc); // (a computer fighter: colosseum-bots.mjs)
      if (!p.npc) chat.add("sys", `${p.name} is here`);
      here();
    } else {
      const h = heard.get(d.id);
      h.at = performance.now();
      if (look) {
        const k = JSON.stringify(look);
        if (k !== h.look) (h.look = k), players.look({ id: d.id, colors: look.colors, loadout: look.loadout, sendling: look.sendling ?? null, aura: look.aura !== false });
      }
      p.e.push([x, y, z], ry, a);
    }
    p.hp = d.hp;
    p.mhp = d.mhp;
    const hid = Boolean(d.hid); // (vanished in a smoke bomb: not drawn, not a target; only a land that sends it)
    if (hid !== Boolean(p.hid) && p.e?.root) p.e.root.visible = !hid;
    p.hid = hid;
  }
  function gone(id, words = true) {
    const p = players.get(id);
    if (!p) return;
    if (words && !p.npc) chat.add("sys", `${p.name} left`);
    players.leave(id);
    heard.delete(id);
    here();
  }

  ch.on("broadcast", { event: "join" }, ({ payload }) => {
    const known = players.get(payload.id);
    onState(payload);
    if (!known && ch.live) sendMove(performance.now(), true); // say hi back (with your look)
  })
    .on("broadcast", { event: "move" }, ({ payload }) => onState(payload))
    .on("broadcast", { event: "leave" }, ({ payload }) => gone(payload.id))
    .on("broadcast", { event: "chat" }, ({ payload }) => {
      const msg = String(payload.msg ?? "").slice(0, 200);
      if (!msg) return;
      chat.add("chat", msg, String(payload.name ?? "Someone"));
      players.chat({ id: payload.id, text: msg });
    });
  // (the systems add theirs: realm/citadel/world.js listens for `world`; the combat layer for `hit`, `ouch`, `ko`)
  const subs = [];
  const sub = (status) => {
    here();
    chat.setBanner(who());
    if (status !== "SUBSCRIBED") return;
    if (acts()) ch.send({ event: "join", payload: state(true) });
    S.lookDirty = false;
    S.last = performance.now();
    for (const fn of subs) fn(status);
  };
  if (!new URLSearchParams(location.search).has("nomp")) ch.subscribe(sub);
  chat.setBanner(who());
  // a tab in the background draws no frames: the keep-alive still goes, so nobody thinks you left
  const keep = setInterval(() => ch.live && acts() && performance.now() - S.last > KEEP_GAP && sendMove(performance.now(), true), KEEP_GAP);

  return {
    channel: ch,
    players,
    chat,
    /** A chat line the land takes for itself: fn(text) → true when it was one (it isn't sent). Returns off(). */
    command(fn) {
      commands.add(fn);
      return () => commands.delete(fn);
    },
    /** More of your state in every move frame: fn() → { … } (small). */
    setExtra(fn) {
      extra = fn;
    },
    /** Called when the socket says hello (or goes): (status) */
    onStatus: (fn) => subs.push(fn),
    chatLine(name, msg, sys) {
      if (sys || !name) chat.add("sys", String(msg));
      else chat.add("chat", String(msg), String(name));
    },
    /** Another room: everyone here is forgotten, the socket opens there (its hello sends your join). */
    setRoom(next, pass = "") {
      if (next === room) return;
      room = next;
      for (const id of [...heard.keys()]) gone(id, false);
      S.sent = null;
      ch.switchTo(next, pass);
    },
    get room() {
      return room;
    },
    /** Where you are now goes out at once (a teleport, a fall, a waystone). */
    flush: () => ch.live && sendMove(performance.now(), false),
    get open() {
      return Boolean(ch.live && acts());
    },
    update(dt, t) {
      const now = performance.now();
      if (ch.live && acts()) {
        const st = state(false), prev = S.sent;
        const moved = !prev || Math.hypot(st.x - prev.x, st.z - prev.z) > 0.15 || Math.abs(st.y - prev.y) > 0.15 || Math.abs(wrapA(st.h - prev.h)) > 0.17 || st.a !== prev.a || st.hid !== prev.hid;
        if ((moved && now - S.last > MOVE_GAP) || now - S.last > KEEP_GAP || (S.lookDirty && now - S.last > MOVE_GAP)) sendMove(now, S.lookDirty || now - S.last > KEEP_GAP);
      }
      for (const [id, h] of heard) if (now - h.at > GONE_MS) gone(id, false);
      if (!meta.flags.running) return;
      const reduced = document.documentElement.classList.contains("motion-off");
      players.update(dt, reduced);
      if (meta.landRooms && (layerT -= dt) <= 0) {
        // a room under a building and the street over it are two places: nobody (nor their plate) shows through a floor
        layerT = 0.25;
        const mine = meta.landRooms.inside();
        for (const id of heard.keys()) {
          const p = players.get(id), o = p?.e?.root;
          if (!o) continue;
          const show = !p.hid && meta.landRooms.layerOf(o.position.x, o.position.y, o.position.z) === mine;
          if (o.visible !== show) o.visible = show;
        }
      }
      const cv = meta.engine.canvas;
      trails.update(dt, t, meta.camera, cv.clientHeight / (2 * Math.tan((meta.camera.fov * Math.PI) / 360)), reduced);
    },
    dispose() {
      clearInterval(keep);
      removeEventListener("meta:aura", auraLook);
      ch.close();
      players.clear();
      if (window.metaSocial?.players === players) delete window.metaSocial;
    },
  };
}
