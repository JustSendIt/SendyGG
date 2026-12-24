// Sendy Skate's socket (/api/rh/skate: game/meta/skate.mjs): your moves to the room 12 times a second, your landed lines
// (the server checks each one again before it counts), your board's look; the room's skaters on their boards (the park
// draws them: on the island the world socket already does), their lines in the feed, a party by code and its timed
// session. It comes back by itself when it drops; solo skating needs nothing from it.
import { NET } from "../../chain.js";
import { cupHere, cupUrl, whenUp } from "../../party/cuppass.js";
import { lookOk } from "./deck.js";

const MV_GAP = 1000 / 12;
const TINTS = ["#9ee81f", "#00e5ff", "#ffb340", "#ff5a3c", "#7a5cff", "#2ad18f", "#ffd84a", "#ff8fc7"];

/**
 * o: { meta, rider, where: "park" | "island", draw (the room's skaters as figures on boards: the park's own), onRoom(view),
 * onNews(text), onEnd(result), onBoard(rows), onScore(ok) }. → { update(dt), flush(), banked(r), event(e), look(l),
 * openParty(), join(code), unparty(), go(secs), board(), room, you, dispose() }
 */
export function createSkateNet({ meta, rider, where = "park", draw = where === "park", onRoom = null, onNews = null, onEnd = null, onBoard = null, onScore = null }) {
  const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/rh/skate${NET.testnet ? "?net=testnet" : ""}`;
  const others = new Map(); // id → { id, name, look, e }
  const queue = [];
  let ws = null, closed = false, tries = 0, you = 0, room = null, lastMv = 0, warp = true, lineT0 = 0, wantCode = cupHere()?.party ?? partyInUrl();
  function partyInUrl() {
    try {
      const c = new URLSearchParams(location.search).get("party");
      return c && /^[a-z]{6}$/i.test(c) ? c.toUpperCase() : null;
    } catch {
      return null;
    }
  }
  const send = (obj) => {
    const s = JSON.stringify(obj);
    if (ws?.readyState === 1) ws.send(s);
    else if (queue.length < 20 && obj.t !== "mv") queue.push(s);
  };
  function open() {
    if (closed) return;
    try {
      ws = new WebSocket(cupUrl(url));
    } catch {
      return;
    }
    ws.onopen = () => {
      send({ t: "join", where, ...(wantCode ? { code: wantCode } : {}) });
      if (lookOk(rider.look)) send({ t: "look", look: rider.look });
      for (const m of queue.splice(0)) ws.send(m);
      warp = true;
    };
    ws.onmessage = (e) => {
      tries = 0;
      let m;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      try {
        onMsg(m);
      } catch (err) {
        console.error("skate:", err);
      }
    };
    ws.onclose = () => {
      for (const id of [...others.keys()]) gone(id);
      if (!closed) setTimeout(open, Math.min(8000, 500 * 2 ** tries++));
    };
  }

  /* ---------- the room's skaters ---------- */
  function figure(o) {
    if (!draw || o.e || !meta.entities) return;
    const c = o.look?.ink ?? TINTS[o.id % TINTS.length];
    o.e = meta.entities.add(`sk:${o.id}`, { kind: "player", p: o.p ?? [0, 0, 0], ry: o.ry ?? 0, colors: { primary: c, secondary: o.look?.base ?? "#1f1238", accent: o.look?.ink2 ?? "#14170f" } });
    o.e.setName?.(o.name, "");
  }
  function gone(id) {
    const o = others.get(id);
    if (!o) return;
    if (o.e) meta.entities?.remove(`sk:${id}`);
    others.delete(id);
  }
  function met(p) {
    if (p.id === you) return;
    const o = others.get(p.id) ?? { id: p.id };
    Object.assign(o, { name: p.name, look: p.look ?? o.look ?? null });
    others.set(p.id, o);
  }
  function onMsg(m) {
    switch (m.t) {
      case "hello":
        you = m.you;
        return;
      case "room":
        for (const id of [...others.keys()]) if (!m.members.some((p) => p.id === id)) gone(id);
        for (const p of m.members) met(p);
        room = m;
        if (m.code) wantCode = m.code;
        return void onRoom?.(m);
      case "party":
        if (m.code === null) wantCode = null;
        return;
      case "in":
        met(m.p);
        if (room) (room.members = [...room.members.filter((p) => p.id !== m.p.id), m.p]), onRoom?.(room);
        return;
      case "out":
        gone(m.id);
        if (room) (room.members = room.members.filter((p) => p.id !== m.id)), (room.host = m.host), onRoom?.(room);
        return;
      case "look": {
        const o = others.get(m.id);
        if (o) {
          o.look = m.look;
          if (o.e) meta.entities?.remove(`sk:${o.id}`), (o.e = null);
        }
        if (room) for (const p of room.members) if (p.id === m.id) p.look = m.look;
        return void (room && onRoom?.(room));
      }
      case "st":
        for (const [id, x, y, z, ry, a] of m.ps) {
          if (id === you) continue;
          const o = others.get(id);
          if (!o) continue;
          o.p = [x, y, z];
          o.ry = ry;
          figure(o);
          o.e?.push([x, y, z], ry, a);
        }
        return;
      case "line":
        return void onNews?.(`${m.name} landed ${m.total.toLocaleString("en-US")}: ${m.tricks}`);
      case "ok":
        return void onScore?.(m);
      case "go":
        if (room) room.session = { ends: Date.now() + m.secs * 1000, secs: m.secs };
        onRoom?.(room);
        return void onNews?.(`Session on: ${m.secs / 60 >= 1 ? `${m.secs / 60} min` : `${m.secs} s`}. Every line counts.`);
      case "end":
        if (room) room.session = null;
        onRoom?.(room);
        return void onEnd?.(m);
      case "board":
        return void onBoard?.(m.rows);
      case "say":
        return void onNews?.(m.text);
    }
  }

  whenUp(open);
  return {
    update() {
      if (ws?.readyState !== 1) return;
      const now = performance.now();
      if (now - lastMv < MV_GAP) return;
      lastMv = now;
      const p = meta.player.pos, s = meta.player.state;
      const a = s.ride || (s.speed > 6 ? 2 : s.speed > 0.4 ? 1 : 0);
      ws.send(JSON.stringify({ t: "mv", p: [p.x, p.y, p.z].map((v) => Math.round(v * 100) / 100), ry: Math.round(meta.player.yaw * 1000) / 1000, a, ...(warp ? { w: 1 } : {}) }));
      warp = false;
    },
    /** A drop-in or a respawn: the next move is a jump, not a ride. */
    flush() {
      warp = true;
      lastMv = 0;
    },
    /** A line banked (rider.js onBanked): the entries and how long it took, for the server to check. */
    banked(r) {
      const secs = lineT0 ? (performance.now() - lineT0) / 1000 + 1 : 30;
      lineT0 = 0;
      if (r?.entries?.length) send({ t: "line", entries: r.entries, secs: Math.round(secs * 10) / 10 });
    },
    /** The rider's events: the first trick of a line starts its clock. */
    event(e) {
      if (!lineT0 && (e.type === "trick" || e.type === "start" || e.type === "air")) lineT0 = performance.now();
      if (e.type === "bail") lineT0 = 0;
    },
    look(l) {
      if (lookOk(l)) send({ t: "look", look: l });
    },
    openParty: () => send({ t: "party" }),
    join: (code) => send({ t: "code", code }),
    unparty: () => send({ t: "unparty" }),
    go: (secs) => send({ t: "go", secs }),
    board: () => send({ t: "board" }),
    get room() { return room; },
    get you() { return you; },
    /** Another skater's board (others.js draws it): e, their entity (the park's own, or by name in the Universe), or null. */
    lookOf(e) {
      for (const o of others.values()) if (o.look && (`sk:${o.id}` === e.id || (e.who && e.who === o.name))) return o.look;
      return null;
    },
    get open() { return ws?.readyState === 1; },
    dispose() {
      closed = true;
      for (const id of [...others.keys()]) gone(id);
      try {
        ws?.close();
      } catch {}
    },
  };
}
