// The world socket (UNIVERSE.md §6): one WebSocket to /api/rh/world on the
// current chain, carrying who is where on your list (all of Sendy Universe).
//
//   hello once, then `mv` at most 15 times a second and only while you move (one
//   more when you stop, so the others see you stand still); `region` before the
//   next mv after every teleport, and when you come to another part of the world
//   (a border between two districts walked over holds no move up: `soft`); snap to the server's `p` on
//   err "clamped"; an app-level ping every 10 s (the latency, and a dead link
//   noticed); reconnect with backoff; close code 4001 means you opened the world
//   in another window, so this one waits for a press before it comes back.
//
//   const link = createLink({ meta, onMessage, onState });
//   link.start(); link.send({ t: "chat", text }); link.tick(now);
import { NET } from "../../chain.js";
import { P } from "../../state.js";
import { isPlaying } from "../../engine/rejoin.js";
import { round2 } from "../../helpers.js";
import { partUnder, serverRegion } from "../region.js";
import { isBorder } from "../worlds.js";

const MV_GAP = 1000 / 15; // ms between moves (15 a second)
const PING_EVERY = 10_000;
const DEAD_AFTER = 15_000; // a ping unanswered for this long: the link is gone
const RACING = { ping: 3000, dead: 6000 }; // (…and in the middle of a race, a lap or a jump: it's back sooner)
const REGION_GAP = 2100; // the server lets a region change through once per 2 s (bursts of 3)
const JOINING = 8000; // ms: how long a friend's copy may take to answer (social/index.js warpToFriend)

/** The animation code the server relays: 0 idle, 1 walk, 2 run, 3 jump, 4 fall, 6 fly, 7 float, 8 nitro on foot, 9 nitro flying, 10 treading water, 11 swimming, 12 under water, 13 skiing, 14 in the air on skis, 15 a ski crash, 16 on a chairlift, 17 riding a jet ski (23 in the air on one, 24–29 a trick on one) (5, an emote, is the server's). */
export function animOf(player) {
  if (player.state.ski) return player.state.ski; // 13–16 (ski/index.js)
  if (player.state.ride) return player.state.ride; // on a Send Jet Ski: 17, 23 in the air, 24 + n a trick (jetski.js)
  if (player.state.swim) return 9 + player.state.swim; // 10 treading water, 11 swimming at the surface, 12 under (swim.js)
  if (player.state.fight) return player.state.fight; // 70–79 a fight's move, the guard, down (combat/index.js; combat/core.js FIGHT_ANIM)
  if (player.state.use) return player.state.use; // 105–106 using what's in a hand (itemuse.js; held.js USE_ANIM)
  if (player.state.nitroT > 0) return player.flying ? 9 : 8;
  if (player.flying) return 6;
  if (player.floating) return 7; // floating down on his flame, or perched on a roof
  if (!player.grounded) return player.vel.y > 0.5 ? 3 : 4;
  const s = player.state.speed;
  return s > 6 ? 2 : s > 0.4 ? 1 : 0;
}

export function createLink({ meta, onMessage, onState }) {
  const L = {
    ws: null,
    state: "idle", // idle | connecting | open | waiting (backoff) | replaced (4001) | full
    you: null, // welcome.you
    region: null, // the server's region for us
    instance: 0,
    tries: 0,
    timer: 0,
    lastMv: 0,
    lastSent: null, // [x, y, z, ry, a]
    moving: false,
    needRegion: null, // a region to tell the server…
    needFirst: false, // …before the next mv (a warp; another part of the world, where other rules go)
    needWith: null, // …and the friend whose instance to join there (the server checks you're friends)
    needTo: null, // …or "holomoon": a warp into space that lands in the club (the server checks it does)
    regionTimer: 0,
    joinAt: -Infinity, // when a friend's copy was asked for (until the welcome)
    whereAt: 0, // when we last looked that the server has us where we are
    heardAt: 0,
    pingAt: 0,
    rtt: null,
    closeInfo: null,
  };
  // the server's clock (welcome and pong carry its `now`, ms): the pong with the shortest round trip sets it best
  const T = { off: null, rtt: Infinity, at: 0 };

  const url = () => `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/rh/world?net=${NET.testnet ? "testnet" : "local"}`;
  const setState = (s, extra = {}) => {
    L.state = s;
    onState?.(s, extra);
  };
  const raw = (obj) => {
    if (L.ws?.readyState !== 1) return false;
    L.ws.send(JSON.stringify(obj));
    return true;
  };

  function connect() {
    clearTimeout(L.timer);
    if (L.ws) {
      const old = L.ws;
      L.ws = null;
      old.onclose = old.onmessage = old.onerror = null;
      try {
        old.close(1000, "reconnecting");
      } catch {}
    }
    setState("connecting");
    let ws;
    try {
      ws = new WebSocket(url());
    } catch {
      return later();
    }
    L.ws = ws;
    ws.onopen = () => {
      if (L.ws !== ws) return;
      const p = meta.player.pos;
      L.region = serverRegion(meta);
      L.joinAt = -Infinity;
      L.heardAt = performance.now();
      L.lastSent = null;
      L.needRegion = L.needTo = null;
      L.needFirst = false;
      tokens = 3;
      raw({ t: "hello", v: 1, region: L.region, p: [round2(p.x), round2(Math.max(-100, p.y)), round2(p.z)], ry: round2(meta.player.yaw), ...(P.settings?.aura === false ? { aura: false } : {}) }); // (your aura off: meta/aura.js)
    };
    ws.onmessage = (ev) => {
      if (L.ws !== ws) return;
      L.heardAt = performance.now();
      let m;
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (m.t === "welcome") {
        L.you = m.you;
        L.region = m.region;
        L.instance = m.instance;
        L.joinAt = -Infinity;
        L.tries = 0;
        if (Number.isFinite(m.now) && T.off === null) T.off = m.now - Date.now();
        setState("open", { welcome: m });
        flushRegion(); // a teleport while the socket was connecting (a reload back into the Holo Moon): its region goes now, or no move ever would
      } else if (m.t === "pong") {
        if (Number.isFinite(m.at)) L.rtt = Math.max(0, performance.now() - m.at);
        if (Number.isFinite(m.at) && Number.isFinite(m.now) && (L.rtt <= T.rtt * 1.5 || performance.now() - T.at > 120_000)) {
          T.off = m.now + L.rtt / 2 - Date.now();
          T.rtt = L.rtt;
          T.at = performance.now();
        }
      } else if (m.t === "err" && m.code === "clamped" && Array.isArray(m.p)) {
        if (!meta.clampHook?.(m.p)) meta.snapTo(m.p); // (a car at speed lets the server catch up instead: circuit/index.js)
        L.lastSent = [...m.p, meta.player.yaw, 0];
      }
      onMessage?.(m);
    };
    ws.onclose = (ev) => {
      if (L.ws !== ws) return;
      L.ws = null;
      L.you = null;
      L.closeInfo = { code: ev.code, reason: ev.reason };
      if (ev.code === 4001) return setState("replaced", L.closeInfo); // another window has the world now: wait for a press
      if (ev.code === 1013) return later(60_000, "full");
      later();
    };
    ws.onerror = () => {};
  }

  /** Try again after a backoff: 1, 2, 4 … 30 s, with a little jitter (a race or a lap waits for it: at once, then every 3 s at most). */
  function later(ms, state = "waiting") {
    clearTimeout(L.timer);
    const wait = ms ?? (isPlaying() ? Math.min(3000, 250 * 2 ** Math.min(4, L.tries)) : Math.min(30_000, 1000 * 2 ** Math.min(5, L.tries)) * (0.8 + Math.random() * 0.4));
    L.tries++;
    setState(state, { in: wait, close: L.closeInfo });
    L.timer = setTimeout(connect, wait);
  }

  /**
   * The region the server should have us in (beside friend `with`, when given): sent at once, or as soon as its rate allows,
   * and no move goes before it. `soft`: a border crossed in stride, which only says where we are: the moves go on meanwhile,
   * so somebody zigzagging down a road between two districts never stands still on the others' screens.
   */
  function region(r, { with: friend = null, to = null, soft = false } = {}) {
    if (!r) return;
    if (r === L.needRegion && L.needTo && !friend && !to) return; // a warp into the Holo Moon is on its way already
    L.needRegion = r;
    L.needWith = friend > 0 ? friend : null;
    L.needTo = to;
    if (!soft) L.needFirst = true;
    flushRegion();
  }
  // the server's own budget for region messages (3 at once, one more every 2 s), kept here so none is refused
  let tokens = 3, tokensAt = 0;
  function flushRegion() {
    clearTimeout(L.regionTimer);
    if (!L.needRegion || L.state !== "open") return;
    const now = performance.now();
    tokens = Math.min(3, tokens + (now - tokensAt) / REGION_GAP);
    tokensAt = now;
    if (tokens < 1) {
      L.regionTimer = setTimeout(flushRegion, (1 - tokens) * REGION_GAP + 30); // (after a warp the moves wait meanwhile: no clamp)
      return;
    }
    if (raw({ t: "region", region: L.needRegion, ...(L.needWith ? { with: L.needWith } : {}), ...(L.needTo ? { to: L.needTo } : {}) })) {
      tokens -= 1;
      if (L.needWith) L.joinAt = now;
      L.region = L.needRegion;
      L.needRegion = L.needWith = L.needTo = null;
      L.needFirst = false;
      L.lastSent = null; // the next move may land anywhere, and goes out at once
    }
  }

  /** Every frame: a move when you moved (15 a second at most), a ping now and then, a dead link noticed. */
  function tick(now) {
    if (L.state !== "open") return;
    // a ping now and then; one unanswered for 15 s (and nothing else heard) means the link is gone
    // (only the time this page was awake counts: after a stall, or a while behind another tab, its answer is still in the queue)
    const racing = isPlaying(), awake = Math.min(1000, Math.max(0, now - (L.tickAt ?? now)));
    L.tickAt = now;
    if (L.pingAt > L.heardAt) {
      L.silent = (L.silent ?? 0) + awake;
      if (L.silent > (racing ? RACING.dead : DEAD_AFTER)) {
        L.silent = 0;
        const ws = L.ws;
        L.ws = null;
        L.you = null;
        if (ws) {
          ws.onclose = ws.onmessage = ws.onerror = null;
          try {
            ws.close(4900, "no answer");
          } catch {}
        }
        later();
        return;
      }
    } else if (now - L.pingAt > (racing ? RACING.ping : PING_EVERY)) {
      L.pingAt = now;
      L.silent = 0;
      raw({ t: "ping", at: now });
    }
    // once a second: does the server have us where we are? (Out of the sea, or down off the Moon, back into the district we
    // were in before: nothing else says so.) Not with a region on its way, nor while a friend's copy is answering.
    if (now - L.whereAt > 1000) {
      L.whereAt = now;
      const r = L.needRegion || now - L.joinAt < JOINING ? null : partUnder(meta);
      if (r && r !== L.region) region(r, { soft: isBorder(L.region, r) });
    }
    // (a guest is unseen: its spot goes once a second, for its white dot on the others' minimaps alone: world.mjs mapTick)
    if (L.needFirst || now - L.lastMv < (L.you?.guest ? 1000 : MV_GAP)) return;
    const p = meta.player.pos;
    const a = animOf(meta.player);
    const s = [round2(p.x), round2(p.y), round2(p.z), Math.round(meta.player.yaw * 1000) / 1000, a];
    const last = L.lastSent;
    const moved = !last || Math.abs(s[0] - last[0]) > 0.02 || Math.abs(s[1] - last[1]) > 0.02 || Math.abs(s[2] - last[2]) > 0.02 || Math.abs(s[3] - last[3]) > 0.03 || s[4] !== last[4];
    if (!moved) return;
    L.lastMv = now;
    L.lastSent = s;
    // `at`: when you made it, on the server's clock (the others draw it then, not when its snapshot happened to arrive)
    raw(T.off === null ? { t: "mv", p: [s[0], s[1], s[2]], ry: s[3], a } : { t: "mv", p: [s[0], s[1], s[2]], ry: s[3], a, at: Math.round(Date.now() + T.off) });
  }

  return {
    start: connect,
    /** The server's clock now (ms since 1970): this device's, set by the server's once the socket has heard it. */
    serverNow: () => Date.now() + (T.off ?? 0),
    /** Has the server's clock been heard (welcome or pong)? */
    get clockSet() {
      return T.off !== null;
    },
    reconnect: () => {
      L.tries = 0;
      connect();
    },
    stop() {
      clearTimeout(L.timer);
      clearTimeout(L.regionTimer);
      const ws = L.ws;
      L.ws = null;
      if (ws) {
        ws.onclose = ws.onmessage = ws.onerror = null;
        ws.close(1000, "bye");
      }
      setState("idle");
    },
    send: raw,
    region,
    tick,
    get state() {
      return L.state;
    },
    get you() {
      return L.you;
    },
    get region_() {
      return L.region;
    },
    get instance() {
      return L.instance;
    },
    get rtt() {
      return L.rtt;
    },
    get open() {
      return L.state === "open";
    },
  };
}
