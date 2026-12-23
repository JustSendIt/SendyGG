/**
 * The Kingdom Realm: the server half (contracts/realm/REALM.md; the 3D client is game/public/realm/).
 *
 *   GET  /api/rh/meta/realm               who you are; your on-chain hero, loadout, stats, gear and plot; your save; loot
 *   GET  /api/rh/meta/realm/plots         the farm plots: who leases each (on-chain) and the farm on it
 *   POST /api/rh/meta/realm/save {save}   your off-chain save (area, spot, xp, coins, bag, your plot's farm)
 *   POST /api/rh/meta/realm/kill {monster, area}   a kill's drop: the server's, within each material's day
 *   POST /api/rh/meta/realm/spend {use}   materials sold or used in an off-chain potion leave your loot
 *   POST /api/rh/meta/realm/fossil {found}   a dig's fossils (three at most, one dig per two minutes)
 *   POST /api/rh/meta/realm/claim         the operator grants your loot on-chain (realmGrant), within today's caps, to
 *                                         your first wallet (a Send ID with none: its realm vault)
 *   WebSocket /api/rh/realm?room=<room>   the realm's rooms (an area, the arena, a clubhouse, the Sendlands' `citadel`):
 *                                         presence, chat, fights. A room may have a hook (`hook(room, …)`: citadel.mjs
 *                                         sees that room's frames, may drop one, and sends its own with `toRoom`; the
 *                                         Colosseum's `arena` is this file's own: its PvP hits are checked here)
 *
 * What is whose (REALM.md "On-chain and off-chain"): the hero, what it wears, gear copies, materials on the ledger
 * and the plots' leases are the diamond's. Walking, fighting, HP, XP, coins, the bag, crops and blocks are this
 * file's, kept per Send ID in meta.db. Materials are the one bridge: a kill or a dig here adds to the Send ID's loot
 * (at most a material's daily cap a UTC day, at most five days of it waiting), and only the operator's realmGrant
 * puts loot on the ledger, where the diamond caps it again per Send ID per day. A cheating page can at worst earn
 * its own capped share of monster drops; it can never mint gear or SEND.
 *
 * A guest (no Send ID) plays from the browser: nothing here is saved for it, it earns no loot and, in a room,
 * receives everyone but sends nothing.
 */
import { randomBytes } from "node:crypto";
import { LIMIT, MIN, fail, ipTag, noteRefusal, readBody, sendJson, utcDay } from "../sendrh/util.mjs";
import { cleanChat } from "./text.mjs";
import { onSand } from "../public/js/meta/colosseum/rules.js";
import { realmMonsters } from "../public/realm/areas/foes.js";

const REALM_SCHEMA = `
CREATE TABLE IF NOT EXISTS realm_saves (account INTEGER PRIMARY KEY, save TEXT NOT NULL, at INTEGER NOT NULL);
-- materials earned in play and not yet granted on-chain
CREATE TABLE IF NOT EXISTS realm_loot (account INTEGER NOT NULL, material TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (account, material));
-- what a Send ID earned of each material per UTC day (the day's cap)
CREATE TABLE IF NOT EXISTS realm_earned (account INTEGER NOT NULL, day TEXT NOT NULL, material TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (account, day, material));
-- the farm on each plot, kept for the Send ID that leased it when it was saved
CREATE TABLE IF NOT EXISTS realm_farms (plot INTEGER PRIMARY KEY, account INTEGER NOT NULL, farm TEXT NOT NULL, at INTEGER NOT NULL);
`;

export const REALM_LIMITS = {
  saveBytes: 64 * 1024,
  farmBytes: 32 * 1024,
  bagKeys: 200,
  bagMax: 99_999,
  fieldMax: 100_000_000,
  lootDays: 5, // loot waits for at most five days of a material's cap
  digEveryMs: 2 * MIN,
  fossilsPerDig: 3,
  roomCap: 100,
  connections: 1000,
  // of those, at most this many for guests (pages with no Send ID: they watch, and never send): 70 of a room's 100
  // places and 700 of the 1,000 sockets are always a Send ID's to take. When the guests' share is full, a new guest
  // takes the place of the guest who has watched longest (a minute at least); when a room or the realm is full, a
  // Send ID takes a guest's place. One Send ID holds at most perAccountRoom sockets in a room (its oldest closes)
  guestsPerRoom: 30,
  guestConnections: 300,
  guestHoldMs: 60_000,
  perAccountRoom: 4,
  frameBytes: 4096,
  framesPerSec: 20,
  chatEveryMs: 1500,
  chatBurst: 3,
};
const SEAT_EVENTS = new Set(["join", "move", "hit", "ouch", "ko"]);
export const REALM_EVENTS = new Set(["join", "move", "chat", "hit", "ouch", "ko", "tomato", "smash", "claim", "farm"]);
const FOSSILS = ["amber", "fern", "egg", "shell", "bones", "tooth"];
const KEY = /^[a-z0-9_]{1,32}$/;
// the realm's own rooms only (world3d/main.js MP_ROOM: the open world, the pit, an area, a plot's clubhouse; a Send
// Colosseum party's fight, colosseum.mjs, which only that party may open): no made-up room where two strangers could
// talk out of everyone's sight
const ROOM = /^(world|arena|stands|fields|woods|docks|city|workshop|clubhouse|cave|cave_b1|cave_b2|citadel|clubhouse-[1-9][0-9]?|colosseum-[A-Z]{6})$/; // (a party's code: public/js/partycode.js CODE_LEN)
/**
 * The rooms of the Kingdom Realm and the Sendlands (`citadel`): the Send account's alone on the public game (the owner,
 * 2026-12-15: "make the Kingdom Realm only visible to the Send account ... only have sendlands playable by Send account
 * also"). The Send Colosseum's rooms (arena, stands, a party's colosseum-CODE) are a game of their own and stay open.
 */
export const OWNER_ROOM = /^(world|fields|woods|docks|city|workshop|clubhouse|clubhouse-[1-9][0-9]?|cave|cave_b1|cave_b2|citadel)$/;
export const LANDS_CLOSED = "Coming soon: this land isn't open yet.";
const PARTY_ROOM = "colosseum-";
const CLASSES = ["knight", "mage", "ranger", "rogue"];
const HAIR = ["short", "long", "bald"];

const int = (v, max) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : 0;
};
const num = (v) => Number(v ?? 0);
const jsonBytes = (v) => Buffer.byteLength(JSON.stringify(v ?? null));

/** A token bucket: `burst` at once, one more every `everyMs`. */
function bucket(burst, everyMs, t) {
  return { n: burst, burst, everyMs, at: t };
}
function take(b, t) {
  b.n = Math.min(b.burst, b.n + (t - b.at) / b.everyMs);
  b.at = t;
  if (b.n < 1) return false;
  b.n -= 1;
  return true;
}

/**
 * What each socket event may carry: exactly the fields the realm's pages send (realm/world3d/main.js myState and its
 * fights; js/meta/land/presence.js, combat.js; js/meta/colosseum/install.js, hazards.js), each held to its kind and
 * range. Anything else a frame holds is dropped. Who sent it (`id`, `name`, a blow's `by`, a move's `room`) and who a
 * knock-out is credited to (`by`, `byName`) are never the page's word: onFrame sets them.
 */
const FRAME = {
  pos: 100_000, // metres either way, far past any land's edge
  hp: 1_000_000,
  dmg: 100_000,
  stamp: 2 ** 40, // (a swing's stamp: the page's own clock, in ms)
  lookBytes: 3000, // a hero's `char` or a Sendling's `look`, as JSON (a page sends 2,400 at most)
  koCreditMs: 30_000, // a knock-out names only someone whose blow on you went out this lately
};
const asNum = (v) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number(v) : NaN); // (null, true, "" are no number)
const fnum = (v, lo, hi) => {
  const n = asNum(v);
  return Number.isFinite(n) ? Math.round(Math.min(hi, Math.max(lo, n)) * 100) / 100 : undefined;
};
const fint = (v, hi) => {
  const n = asNum(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(0, Math.round(n))) : undefined;
};
const words = (v, n) => String(v ?? "").replace(/[^\p{L}\p{N} _.'’-]/gu, "").trim().slice(0, n);
/** Plain data (a look: numbers, yes/no, short strings, lists and objects of them), six deep and bounded; null past that. */
function plain(v, depth = 6) {
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string") return v.replace(/[\p{C}<>]/gu, "").slice(0, 96);
  if (typeof v !== "object" || depth <= 0) return null;
  if (Array.isArray(v)) return v.slice(0, 64).map((x) => plain(x, depth - 1));
  const out = {};
  for (const [k, x] of Object.entries(v).slice(0, 64)) if (/^[A-Za-z0-9_-]{1,32}$/.test(k) && k !== "__proto__") out[k] = plain(x, depth - 1);
  return out;
}
const look = (v) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out = plain(v);
  return jsonBytes(out) <= FRAME.lookBytes ? out : undefined;
};
const put = (out, k, v) => v !== undefined && (out[k] = v);
/** A hero's state (join, move): where it is and faces, its swing stamps, its health, its look. */
function cleanState(r) {
  const out = {};
  put(out, "x", fnum(r.x, -FRAME.pos, FRAME.pos));
  put(out, "z", fnum(r.z, -FRAME.pos, FRAME.pos));
  put(out, "y", fnum(r.y, -FRAME.pos, FRAME.pos));
  put(out, "h", fnum(r.h, -1000, 1000));
  put(out, "a", fint(r.a, 255));
  put(out, "atk", fint(r.atk, FRAME.stamp));
  put(out, "atkL", fint(r.atkL, FRAME.stamp));
  put(out, "hp", fnum(r.hp, 0, FRAME.hp));
  put(out, "mhp", fnum(r.mhp, 0, FRAME.hp));
  if (r.air !== undefined) out.air = Boolean(r.air);
  if (r.hid) out.hid = 1;
  put(out, "char", look(r.char));
  put(out, "look", look(r.look));
  return out;
}
const FRAME_FIELDS = {
  join: cleanState,
  move: cleanState,
  chat: (r) => ({ msg: String(r.msg ?? "") }), // (cleaned and budgeted in onFrame)
  hit(r) {
    const out = { magic: Boolean(r.magic) };
    put(out, "to", fint(r.to, Number.MAX_SAFE_INTEGER));
    put(out, "dmg", fnum(r.dmg, 0, FRAME.dmg));
    put(out, "x", fnum(r.x, -FRAME.pos, FRAME.pos));
    put(out, "z", fnum(r.z, -FRAME.pos, FRAME.pos));
    if (r.weapon !== undefined) out.weapon = words(r.weapon, 40);
    // an ice wand's chill (0.45 for 2.5 s): never a freeze, never for long
    if (r.slow !== undefined) out.slow = r.slow && typeof r.slow === "object" ? { ms: fint(r.slow.ms, 5000) ?? 0, mul: fnum(r.slow.mul, 0.3, 1) ?? 1 } : null;
    return out;
  },
  ouch(r) {
    const out = {};
    put(out, "dmg", fnum(r.dmg, 0, FRAME.dmg));
    put(out, "hp", fnum(r.hp, 0, FRAME.hp));
    put(out, "mhp", fnum(r.mhp, 0, FRAME.hp));
    if (r.pet) out.pet = true;
    if (r.res === "parry" || r.res === "block" || r.res === "dodge") out.res = r.res; // (how the blow was met)
    return out;
  },
  ko: (r) => ({ by: fint(r.by, Number.MAX_SAFE_INTEGER) ?? null, weapon: words(r.weapon, 40), magic: Boolean(r.magic) }),
  tomato(r) {
    const out = {};
    for (const k of ["fx", "fy", "fz", "tx", "ty", "tz"]) put(out, k, fnum(r[k], -FRAME.pos, FRAME.pos));
    return out;
  },
  smash: (r) => ({ n: fint(r.n, 9999) ?? 0 }),
  claim: (r) => ({ n: fint(r.n, 9999) ?? 0 }),
  // a plot's farm, as a save keeps it (cleanFarm) with its plot number: whose plot it is is the chain's word (`/plots`)
  farm: (r) => (r.farm && typeof r.farm === "object" && !Array.isArray(r.farm) ? { farm: { id: fint(r.farm.id, 99) ?? 0, ...cleanFarm(r.farm) } } : {}),
};
/** A frame's payload with only its event's fields (FRAME_FIELDS); `raw` is whatever the page sent. */
export const cleanFrame = (e, raw) => FRAME_FIELDS[e]?.(raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) ?? {};

/**
 * Where a hero's move frame may put it, by the speed a hero has (the Sendlands' rule, citadel.mjs moveOk): no further
 * than the fastest flight since its last frame (a long quiet counts as 1.5 s; lag's give carries over, never past 8 m).
 * Further is a jump (a respawn, a gate, or a page claiming a spot): it stands, and `jumped` says so, so its blows wait.
 */
export const PACE = { speed: 40, slack: 8, gapMs: 1500, holdMs: 2000 };
export function paced(was, x, z, t) {
  if (!was) return { slack: PACE.slack, jumped: true };
  const room = (PACE.speed * Math.min(PACE.gapMs, Math.max(0, t - was.at))) / 1000 + (was.slack ?? PACE.slack), d = Math.hypot(x - was.x, z - was.z);
  return d <= room ? { slack: Math.min(PACE.slack, room - d), jumped: false } : { slack: PACE.slack, jumped: true };
}

/**
 * A plot's farm as every visitor draws it, rebuilt from the fields the realm knows (anything else is dropped): crops by
 * "i,j" tile, buildings, the altar's boost, members' names, the packed blocks. The plot and the owner's name are the
 * server's own, set when the plots are read (`/plots`), never the page's.
 */
export function cleanFarm(f) {
  const tile = /^\d{1,2},\d{1,2}$/;
  const name = (x) => String(x ?? "").replace(/[^\p{L}\p{N}_ .@#-]/gu, "").slice(0, 24);
  const crops = {};
  if (f.crops && typeof f.crops === "object") {
    for (const [k, c] of Object.entries(f.crops).slice(0, 600)) if (tile.test(k) && c && KEY.test(String(c.k ?? ""))) crops[k] = { k: String(c.k), t: Math.max(0, Math.floor(Number(c.t) || 0)) };
  }
  const builds = Array.isArray(f.builds)
    ? f.builds.slice(0, 16).filter((b) => b && KEY.test(String(b.k ?? ""))).map((b) => ({ k: String(b.k), i: int(b.i, 99), j: int(b.j, 99), r: int(b.r, 3) }))
    : [];
  const boost = Array.isArray(f.boost) ? [0, 1].map((i) => Math.max(0, Math.floor(Number(f.boost[i]) || 0))) : [0, 0];
  const members = Array.isArray(f.members) ? f.members.slice(0, 20).map(name).filter(Boolean) : [];
  const blocks = typeof f.blocks === "string" && /^[A-Za-z0-9+/=_.,:;-]{0,24000}$/.test(f.blocks) ? f.blocks : "";
  return { crops, builds, boost, members, blocks, claimed: Math.max(0, Math.floor(Number(f.claimed) || 0)) };
}

/**
 * One chain's realm.
 * @param o.db        meta.db (store.mjs)
 * @param o.chain     the net's SendRH chain (view, send, has, deployed)
 * @param o.sessions  the net's SendRH sessions (the socket's player)
 * @param o.facts     facts.mjs (names and standing)
 * @param o.catalogue game/public/meta/realm-catalogue.json
 */
export function createRealm({ db, chain, sessions, facts, progress = null, chatDaily = 500, catalogue, pets = null, reports = null, clock = Date.now, log = () => {}, ownerLands = false }) {
  db.exec(REALM_SCHEMA);
  const q = {
    save: db.prepare("SELECT save FROM realm_saves WHERE account = ?"),
    putSave: db.prepare("INSERT INTO realm_saves (account, save, at) VALUES (?,?,?) ON CONFLICT(account) DO UPDATE SET save = excluded.save, at = excluded.at"),
    loot: db.prepare("SELECT material, n FROM realm_loot WHERE account = ? AND n > 0"),
    lootOf: db.prepare("SELECT n FROM realm_loot WHERE account = ? AND material = ?"),
    addLoot: db.prepare("INSERT INTO realm_loot (account, material, n) VALUES (?,?,?) ON CONFLICT(account, material) DO UPDATE SET n = n + excluded.n"),
    setLoot: db.prepare("UPDATE realm_loot SET n = ? WHERE account = ? AND material = ?"),
    earned: db.prepare("SELECT n FROM realm_earned WHERE account = ? AND day = ? AND material = ?"),
    addEarned: db.prepare("INSERT INTO realm_earned (account, day, material, n) VALUES (?,?,?,?) ON CONFLICT(account, day, material) DO UPDATE SET n = n + excluded.n"),
    oldEarned: db.prepare("DELETE FROM realm_earned WHERE day < ?"),
    farm: db.prepare("SELECT account, farm FROM realm_farms WHERE plot = ?"),
    putFarm: db.prepare("INSERT INTO realm_farms (plot, account, farm, at) VALUES (?,?,?,?) ON CONFLICT(plot) DO UPDATE SET account = excluded.account, farm = excluded.farm, at = excluded.at"),
  };
  const items = catalogue.items;
  const itemKey = (id) => items[Number(id) - 1]?.key ?? null;
  const materials = new Map(catalogue.materials.map((m, i) => [m.key, { ...m, id: i + 1 }]));
  const monsters = new Map(catalogue.monsters.map((m) => [m.key, m]));
  const lastKill = new Map(); // "account:monster" -> ms
  const lastDig = new Map(); // account -> ms
  const claiming = new Map(); // account -> Promise (one claim at a time per Send ID)
  let deployed = null; // { at, ok }

  async function ready() {
    const t = clock();
    if (deployed && t - deployed.at < MIN) return deployed.ok;
    let ok = false;
    try {
      ok = chain.has("realmHeroOf") && (await chain.deployed("realmHeroOf"));
    } catch {}
    deployed = { at: t, ok };
    return ok;
  }

  function lootOf(account) {
    const out = {};
    for (const r of q.loot.all(account)) out[r.material] = Number(r.n);
    return out;
  }

  /** Earns `n` of material `key` for `account`, within the day's cap and the stockpile; returns what was earned. */
  function earn(account, key, n) {
    const m = materials.get(key);
    if (!m) return 0;
    const day = utcDay(clock());
    const today = Number(q.earned.get(account, day, key)?.n ?? 0);
    const waiting = Number(q.lootOf.get(account, key)?.n ?? 0);
    const room = Math.min(m.dailyCap - today, m.dailyCap * REALM_LIMITS.lootDays - waiting);
    const got = Math.max(0, Math.min(n, room));
    if (got) {
      q.addEarned.run(account, day, key, got);
      q.addLoot.run(account, key, got);
    }
    return got;
  }

  /** The on-chain half of a Send ID, or null where the module isn't on this world's diamond. */
  async function onChain(account) {
    if (!(await ready())) return null;
    const hero = await chain.view("realmHeroOf", [account]);
    const out = { hero: null, loadout: Object.fromEntries(catalogue.slots.map((s) => [s, null])), stats: null, owned: {}, plot: null, held: {} };
    if (hero.joined) {
      out.hero = { cls: CLASSES[num(hero.cls)], skin: num(hero.skin), hs: HAIR[num(hero.hairStyle)], hc: num(hero.hairColor), name: String(hero.name) };
      const [w, st] = await Promise.all([chain.view("realmLoadoutOf", [account]), chain.view("realmStatsOf", [account])]);
      catalogue.slots.forEach((s, i) => (out.loadout[s] = num(w[i]) ? itemKey(w[i]) : null));
      out.stats = Object.fromEntries(catalogue.stats.map((k, i) => [k, num(st[i])]));
    }
    const [owned, held, plot] = await Promise.all([chain.view("realmOwnedOf", [account]), chain.view("realmMaterialsOf", [account]), chain.view("realmPlotOf", [account])]);
    owned.forEach((n, i) => num(n) && (out.owned[itemKey(i + 1)] = num(n)));
    held.forEach((n, i) => num(n) && (out.held[catalogue.materials[i].key] = num(n)));
    if (num(plot[0])) out.plot = { id: num(plot[0]), until: num(plot[1]) };
    return out;
  }

  /** The save as this server keeps it: bounded numbers and names, materials left out (they are the loot). */
  function cleanSave(v, plotLive) {
    if (!v || typeof v !== "object" || Array.isArray(v)) fail(400, "a save is an object");
    if (jsonBytes(v) > REALM_LIMITS.saveBytes) fail(413, "the save is too large");
    const f = v.field && typeof v.field === "object" ? v.field : {};
    const bag = {};
    if (v.bag && typeof v.bag === "object") {
      for (const [k, n] of Object.entries(v.bag).slice(0, REALM_LIMITS.bagKeys)) if (KEY.test(k) && !materials.has(k)) bag[k] = int(n, REALM_LIMITS.bagMax);
    }
    const farm = plotLive && v.farm && typeof v.farm === "object" && jsonBytes(v.farm) <= REALM_LIMITS.farmBytes ? cleanFarm(v.farm) : null;
    const prefs = v.prefs && typeof v.prefs === "object" && jsonBytes(v.prefs) <= 2048 ? v.prefs : {};
    const pos = (x) => (Number.isFinite(Number(x)) ? Math.max(-1000, Math.min(1000, Number(x))) : 0);
    return {
      v: 1,
      area: typeof v.area === "string" && KEY.test(v.area) ? v.area : "fields",
      x: pos(v.x),
      z: pos(v.z),
      field: { xp: int(f.xp, REALM_LIMITS.fieldMax), kills: int(f.kills, REALM_LIMITS.fieldMax), coins: int(f.coins, REALM_LIMITS.fieldMax) },
      bag,
      farm,
      prefs,
    };
  }

  /** Grants `account`'s loot on-chain, whatever today's caps allow; one claim at a time per Send ID. */
  async function claim(account) {
    const prev = claiming.get(account);
    if (prev) await prev.catch(() => {});
    const run = (async () => {
      if (!(await ready())) fail(503, "the Kingdom Realm comes to this world with its next fresh build");
      const loot = lootOf(account);
      const ids = [];
      const amounts = [];
      const keys = [];
      for (const [key, n] of Object.entries(loot)) {
        const m = materials.get(key);
        if (!m || !n) continue;
        const left = await chain.view("realmGrantedToday", [account, m.id]);
        const can = Math.min(n, num(left[1] ?? left.left));
        if (can > 0) ids.push(m.id), amounts.push(can), keys.push(key);
      }
      if (!ids.length) return { hash: null, granted: {}, loot };
      const batch = "0x" + randomBytes(32).toString("hex");
      const hash = await chain.send("realmGrant", [account, ids, amounts, batch]); // its first wallet, else its realm vault
      const granted = {};
      keys.forEach((key, i) => {
        q.setLoot.run(Math.max(0, (loot[key] ?? 0) - amounts[i]), account, key);
        granted[key] = amounts[i];
      });
      log(`realm: granted Send ID #${account} ${amounts.reduce((a, b) => a + b, 0)} materials (${hash})`);
      return { hash, granted, loot: lootOf(account) };
    })();
    claiming.set(account, run);
    try {
      return await run;
    } finally {
      if (claiming.get(account) === run) claiming.delete(account);
    }
  }

  // --- the rooms ------------------------------------------------------------------------------
  const rooms = new Map(); // room -> Set(conn)
  const hooks = new Map(); // room -> { join(conn), frame(conn, e, p) (false drops the frame), leave(conn) }
  let conns = 0;
  let nextId = 1;

  function broadcast(conn, msg) {
    const text = JSON.stringify(msg);
    for (const other of rooms.get(conn.room) ?? []) {
      if (other === conn || other.ws.readyState !== 1 || other.ws.bufferedAmount > 256 * 1024) continue;
      other.ws.send(text);
    }
  }

  const HID = { ms: 3000, everyMs: 5000 };
  function onFrame(conn, data, isBinary) {
    const t = clock();
    if (isBinary || data.length > REALM_LIMITS.frameBytes || !take(conn.frames, t)) return;
    if (conn.guest && !conn.seat) return; // a guest watches (one fighting computer fighters in a party of their own has a seat: colosseum.mjs)
    let m;
    try {
      m = JSON.parse(data.toString("utf8"));
    } catch {
      return;
    }
    if (conn.guest && !SEAT_EVENTS.has(m?.e)) return; // (that fight's frames, and nothing anyone could read)
    // { e: "report", p: { id, why } }: this player reports the one whose id in this room is `id` (reports.mjs); it
    // goes to nobody else
    if (m?.e === "report") {
      if (!take(conn.chat, t)) return;
      const id = Number(m.p?.id);
      const say = (o) => conn.ws.readyState === 1 && conn.ws.send(JSON.stringify(o));
      if (!reports) return void say({ e: "err", code: "report", msg: "Reports aren't open here yet." });
      let reported = 0;
      for (const c of rooms.get(conn.room) ?? []) if (c.id === id) reported = c.account;
      try {
        const r = reports.report({ reporter: conn.account, reported, why: m.p?.why });
        return void say({ e: "reported", id, merged: r.merged });
      } catch (e) {
        if (!e?.status) throw e;
        return void say({ e: "err", code: "report", msg: e.message });
      }
    }
    if (!m || typeof m !== "object" || !REALM_EVENTS.has(m.e)) return;
    const p = cleanFrame(m.e, m.p); // only its event's fields, each held to its kind (FRAME_FIELDS)
    if (m.e === "chat") {
      if (!take(conn.chat, t)) return;
      // the world's rules here too: a muted player stays quiet, and realm lines come out of the same daily budget
      if (progress && (progress.mutedUntil(conn.account) || !progress.chatBudget(conn.account, chatDaily))) return;
      const msg = cleanChat(String(p.msg ?? ""));
      if (!msg) return;
      p.msg = msg;
      reports?.heard(conn.account, msg); // (kept ten minutes in memory, in case the line is reported)
    }
    p.id = conn.id;
    p.name = conn.name;
    if (m.e === "join" || m.e === "move") p.room = conn.room;
    if (m.e === "hit") p.by = conn.id;
    if (m.e === "ko") {
      // who took you down is the server's word: someone whose blow on you went out lately, by the name they have here;
      // anyone or anything else is the arena's
      const by = p.by == null ? null : conn.hitBy?.get(p.by);
      const real = Boolean(by) && t - by.at <= FRAME.koCreditMs;
      p.by = real ? p.by : null;
      p.byName = real ? by.name : "The arena";
    }
    // a smoke bomb's vanish (hid: the others stop drawing you) lasts 2.5 s: a run of it is let through for 3 s, a new
    // one no sooner than 5 s after the last began, and never in the Sendlands' room (it has no smoke bombs)
    if (p.hid) {
      if (conn.room === "citadel") delete p.hid;
      else if (!conn.hidAt) {
        if (t - (conn.hidLast ?? -Infinity) >= HID.everyMs) conn.hidAt = conn.hidLast = t;
        else delete p.hid;
      } else if (t - conn.hidAt > HID.ms) delete p.hid;
    } else conn.hidAt = 0;
    const hook = hooks.get(conn.room);
    if (hook?.frame && hook.frame(conn, m.e, p) === false) return;
    if (m.e === "hit") {
      // a blow that goes out is remembered by the one it lands on (a knock-out may name its sender, above)
      for (const c of rooms.get(conn.room) ?? []) {
        if (c.id !== p.to || c === conn) continue;
        c.hitBy ??= new Map();
        c.hitBy.delete(conn.id);
        c.hitBy.set(conn.id, { name: conn.name, at: t });
        if (c.hitBy.size > 16) c.hitBy.delete(c.hitBy.keys().next().value);
      }
    }
    broadcast(conn, { e: m.e, p, id: conn.id, name: conn.name });
  }

  // --- who gets a place (REALM_LIMITS: the guests' share, a Send ID's right to a guest's place) -------------------
  const isGuest = (c) => c.guest && !c.claims; // (a page with a session counts with the Send IDs until it is read)
  const guestsIn = (set) => {
    let n = 0;
    for (const c of set) if (isGuest(c)) n++;
    return n;
  };
  const guestsAll = () => {
    let n = 0;
    for (const set of rooms.values()) n += guestsIn(set);
    return n;
  };
  /** Closes the guest who has watched longest (in `set`, or anywhere), `heldMs` at least; false when there is none. */
  function dropGuest(set, t, heldMs, why, not = null) {
    let out = null;
    for (const from of set ? [set] : rooms.values()) for (const c of from) if (isGuest(c) && c !== not && t - c.since >= heldMs && (!out || c.since < out.since)) out = c;
    if (!out) return false;
    out.ws.close(1013, why);
    out.drop();
    return true;
  }
  const GUEST_OUT = "this room is busy: your place went to someone new. Come back any time.";
  const ID_OUT = "this room is full: your place went to a signed-in player. Sign in with SendRH.com to keep one.";
  const GUESTS_FULL = "this room is full for guests just now: sign up free and a place is yours, or try again in a minute";
  /** Room for one more guest in `set` (dropping the longest watcher if a share is full); false: none to drop. */
  function roomForGuest(set, t, not = null) {
    const L = REALM_LIMITS;
    const others = (n) => n - (not ? 1 : 0);
    if (others(guestsIn(set)) >= L.guestsPerRoom && !dropGuest(set, t, L.guestHoldMs, GUEST_OUT, not)) return false;
    if (others(guestsAll()) >= L.guestConnections && !dropGuest(null, t, L.guestHoldMs, GUEST_OUT, not)) return false;
    return true;
  }

  async function connect(ws, req, url) {
    const room = String(url.searchParams.get("room") ?? "");
    if (!ROOM.test(room)) return void ws.close(4002, "which room?");
    const L = REALM_LIMITS;
    const t = clock();
    const set = rooms.get(room) ?? new Set();
    // a page with a live SendRH session is (most likely) a Send ID; one without is a guest for certain
    let s0 = null;
    try {
      s0 = sessions.current(req);
    } catch {}
    const claims = Boolean(s0 && !s0.stale);
    if (!claims && !roomForGuest(set, t)) return void (noteRefusal(LIMIT.realmGuests), ws.close(1013, GUESTS_FULL));
    // the realm or the room is full: a guest waits for a place a guest left; a Send ID takes a guest's place
    if (conns >= L.connections && !(claims ? dropGuest(null, t, 0, ID_OUT) : dropGuest(null, t, L.guestHoldMs, GUEST_OUT))) return void ws.close(1013, "the realm is full: try again in a minute");
    if (set.size >= L.roomCap && !(claims ? dropGuest(set, t, 0, ID_OUT) : dropGuest(set, t, L.guestHoldMs, GUEST_OUT))) return void ws.close(1013, "this room is full");
    const conn = { id: nextId++, ws, room, account: 0, name: "Guest", guest: true, claims, since: t, frames: bucket(REALM_LIMITS.framesPerSec, 1000 / REALM_LIMITS.framesPerSec, t), chat: bucket(REALM_LIMITS.chatBurst, REALM_LIMITS.chatEveryMs, t) };
    const pending = [];
    let ready_ = false;
    let closed = false;
    conns++;
    set.add(conn);
    rooms.set(room, set);
    const drop = () => {
      if (closed) return;
      closed = true;
      conns--;
      set.delete(conn);
      if (!set.size && rooms.get(room) === set) rooms.delete(room);
      hooks.get(room)?.leave?.(conn);
      if (!conn.guest || conn.seat) broadcast(conn, { e: "leave", id: conn.id, p: { id: conn.id } });
    };
    conn.drop = drop;
    ws.on("message", (data, isBinary) => (ready_ ? onFrame(conn, data, isBinary) : pending.length < 8 && pending.push([data, isBinary])));
    ws.on("close", drop);
    ws.on("error", drop);
    const ownerOnly = ownerLands && OWNER_ROOM.test(room);
    let ownerOk = false;
    try {
      const s = sessions.current(req);
      const account = s && !s.stale ? await sessions.accountFor(s) : 0;
      if (account && ownerOnly) ownerOk = await facts.isOwnerSession(s, account).catch(() => false);
      if (account) {
        const st = await facts.standing(account);
        if (!st.banned && !st.readOnly) {
          conn.account = account;
          conn.guest = false;
          conn.name = await facts.name(account);
        }
      }
    } catch (e) {
      log(`realm: who is this socket: ${e.message}`);
    }
    if (closed) return;
    if (ownerOnly && !ownerOk) return void (ws.close(4003, LANDS_CLOSED), drop());
    conn.claims = false;
    if (conn.guest) {
      // a session with no Send ID behind it (or one that may not play): a guest, so it needs a guest's place too
      if (claims && !roomForGuest(set, clock(), conn)) return void (noteRefusal(LIMIT.realmGuests), ws.close(1013, GUESTS_FULL), drop());
    } else {
      // one Send ID, a few windows: past perAccountRoom its oldest socket in this room closes
      const mine = [...set].filter((c) => c !== conn && c.account === conn.account);
      if (mine.length >= L.perAccountRoom) {
        const old = mine.reduce((a, b) => (b.since < a.since ? b : a));
        old.ws.close(4001, "you opened this room in more windows than it holds");
        old.drop();
      }
    }
    // a Colosseum party's room is the party's alone: no party with that code, or not in it, and the socket closes
    const party = room.startsWith(PARTY_ROOM);
    if (party && hooks.get(room)?.join?.(conn) !== true) return void ws.close(4003, "not in this party");
    if (party && conn.guest) conn.seat = hooks.get(room)?.seat?.(String(url.searchParams.get("seat") ?? "").slice(0, 40)) || 0;
    ws.send(JSON.stringify({ e: "hello", id: conn.id, name: conn.name, guest: conn.guest, ...(conn.seat ? { seat: true } : {}) }));
    if (!party) hooks.get(room)?.join?.(conn);
    ready_ = true;
    for (const [d, b] of pending) onFrame(conn, d, b);
  }

  // --- the Colosseum's open pit (room `arena`, the fighters' and the stands' both: the Send Colosseum's sand when no party
  // is fighting there, colosseum/rules.js onSand): a `hit` passes only between two fighters
  // down in the sand (where their last moves put them, in the last 5 s), within reach (a blow 5 tiles, a spell 20), no
  // harder than the attacker's on-chain stats could hit (a charged critical blow: capMult × the larger of ATK and MAG,
  // 10 at least), and no faster than a hero swings. The target still takes it through its own guard and defence.
  const PIT = { melee: 5, spell: 20, capMult: 8, gapMs: 150, freshMs: 5000 };
  // conn id -> { x, z, y, at, hid, slack, hold } (hid: vanished in smoke, so neither hits nor is hit; hold: no blow from
  // it until then, PACE.holdMs after a position no hero could have walked or flown to: a respawn, a gate, a made-up spot)
  const pitAt = new Map();
  const pitCap = new Map(); // account -> { at, max }
  const pitPending = new Set();
  const pitLast = new Map(); // account -> ms of its last hit that passed
  function pitCapOf(a) {
    const c = pitCap.get(a);
    if ((!c || clock() - c.at > MIN) && !pitPending.has(a)) {
      pitPending.add(a);
      const set = (st) => pitCap.set(a, { at: clock(), max: Math.ceil(Math.max(10, num(st?.atk), num(st?.mag)) * PIT.capMult) + 5 });
      onChain(a)
        .then((ch) => set(ch?.stats), () => set(null))
        .finally(() => pitPending.delete(a));
    }
    return c ? c.max : null;
  }
  const inPit = (q, t) => Boolean(q) && t - q.at <= PIT.freshMs && onSand(q.x, q.z, q.y);
  function pitHitOk(conn, p) {
    const t = clock();
    let target = null;
    for (const c of rooms.get("arena") ?? []) if (c.id === Number(p.to)) target = c;
    if (!target || target.guest || target.account === conn.account) return false;
    p.target = target;
    const pa = pitAt.get(conn.id), pb = pitAt.get(target.id);
    if (!inPit(pa, t) || !inPit(pb, t) || pa.hid || pb.hid || Math.hypot(pa.x - pb.x, pa.z - pb.z) > (p.magic ? PIT.spell : PIT.melee)) return false;
    if (t < pa.hold) return false; // it only just appeared there
    const dmg = Number(p.dmg), cap = pitCapOf(conn.account);
    if (!Number.isFinite(dmg) || dmg <= 0 || cap === null || dmg > cap) return false;
    if (t - (pitLast.get(conn.account) ?? -Infinity) < PIT.gapMs) return false;
    pitLast.set(conn.account, t);
    if (pitLast.size > 10_000) pitLast.clear();
    return true;
  }
  // a blow in the pit that passed: the one hit has a pet, so (once its cooldown) the pet hits back, the same for every pet
  // (pets.mjs); the room is told, the attacker's page takes it (never to 0)
  function pitPet(conn, target) {
    const dmg = pets?.pvp(target.account);
    if (dmg) toRoom("arena", { e: "pet", p: { owner: target.id, to: conn.id, dmg } });
  }
  function toRoom(room, msg) {
    const text = JSON.stringify(msg);
    for (const c of rooms.get(room) ?? []) if (c.ws.readyState === 1 && c.ws.bufferedAmount <= 256 * 1024) c.ws.send(text);
  }
  hooks.set("arena", {
    join(conn) {
      if (!conn.guest) pitCapOf(conn.account), pets?.warm(conn.account);
    },
    frame(conn, e, p) {
      if (e === "move" || e === "join") {
        const x = Number(p.x), z = Number(p.z), y = Number(p.y) || 0;
        if (Number.isFinite(x) && Number.isFinite(z)) {
          const t = clock(), was = pitAt.get(conn.id), step = paced(was, x, z, t);
          pitAt.set(conn.id, { x, z, y, at: t, hid: Boolean(p.hid), slack: step.slack, hold: step.jumped ? t + PACE.holdMs : was?.hold ?? 0 });
        }
        return true;
      }
      if (e === "hit") {
        if (!pitHitOk(conn, p)) return false;
        const target = p.target;
        delete p.target;
        queueMicrotask(() => pitPet(conn, target)); // (the pet answers after the blow goes out)
        return true;
      }
      return true;
    },
    leave(conn) {
      pitAt.delete(conn.id);
    },
  });

  return {
    ready,
    onChain,
    lootOf,
    earn,
    cleanSave,
    claim,
    connect,
    q,
    materials,
    monsters,
    lastKill,
    lastDig,
    pets,
    catalogue,
    stats: () => ({ connections: conns, rooms: Object.fromEntries([...rooms].map(([r, s]) => [r, s.size])) }),
    /**
     * A room's hook: `seat(pass)` whose fighter a guest's page moves there (a Colosseum party's: 0 nobody's), `join(conn)` once it is in (a Colosseum party's: before, and anything but true closes it),
     * `frame(conn, e, p)` before each frame passes on (false drops it), `leave(conn)`. A null hook removes it.
     */
    hook(room, h) {
      if (h) hooks.set(room, h);
      else hooks.delete(room);
    },
    /** The hardest blow a Send ID's on-chain stats allow (null until they're read: they're being read now). */
    hitCap: (account) => pitCapOf(account),
    /** A server frame to everyone in `room`. */
    toRoom,
    /** Closes every socket in `room` (a Colosseum party that ended: its room is nobody's now). */
    kick(room, why = "the party ended") {
      for (const c of [...(rooms.get(room) ?? [])]) c.ws.close(4003, why);
    },
    /** The connection with socket id `id` in `room`, or null. */
    connOf(room, id) {
      for (const c of rooms.get(room) ?? []) if (c.id === id) return c;
      return null;
    },
    /** Forgets earned-per-day rows older than a week (the day's cap only reads today's). */
    prune: () => q.oldEarned.run(utcDay(clock() - 7 * 86_400_000)),
  };
}

/** Handles /api/rh/meta/realm[...]; false for any other path. `m` is one net's meta half, `who` the caller. */
export async function realmRoute(m, req, res, url, who) {
  const p = url.pathname;
  if (p !== "/api/rh/meta/realm" && !p.startsWith("/api/rh/meta/realm/")) return false;
  const R = m.realm;
  if (!R) fail(503, "the Kingdom Realm isn't open on this chain yet");
  const ok = (body) => sendJson(res, 200, body);
  const t = m.clock();
  const key = who.account ? `a${who.account}` : `ip${ipTag(req)}`; // (a guest by their address: one guest never uses up another's)
  if (!m.limit(`realm:${key}`, 240, MIN)) fail(429, "slow down");
  const needAccount = () => {
    if (!who.account) fail(401, "this needs a Send ID: get one at the ID Office (one transaction)", { needAccount: true });
    if (who.readOnly) fail(403, "this Send ID is read-only for now");
  };

  if (req.method === "GET" && p === "/api/rh/meta/realm") {
    const module = await R.ready();
    if (!who.account) return ok({ account: 0, name: null, module, hero: null, loadout: null, stats: null, owned: {}, plot: null, save: null, loot: {}, held: {} });
    const [name, chainHalf] = await Promise.all([m.facts.name(who.account), R.onChain(who.account).catch(() => null)]);
    const row = R.q.save.get(who.account);
    return ok({ account: who.account, name, module, ...(chainHalf ?? { hero: null, loadout: null, stats: null, owned: {}, plot: null, held: {} }), save: row ? JSON.parse(row.save) : null, loot: R.lootOf(who.account) });
  }

  if (req.method === "GET" && p === "/api/rh/meta/realm/plots") {
    if (!(await R.ready())) return ok({ plots: [], down: true }); // (down: no lease has ended, the chain just didn't answer)
    const cfg = await m.rhNet.chain.view("realmConfig");
    const plots = [];
    for (let id = 1; id <= num(cfg[0]); id++) {
      const [holder, until, live] = await m.rhNet.chain.view("realmPlot", [id]);
      const row = R.q.farm.get(id);
      const account = live ? num(holder) : 0;
      const name = account ? await m.facts.name(account) : null;
      const farm = account && row && num(row.account) === account ? { ...JSON.parse(row.farm), id, owner: name } : null;
      plots.push({ id, account, name, until: account ? num(until) : 0, farm });
    }
    return ok({ plots });
  }

  if (req.method !== "POST") fail(405, "method not allowed");
  needAccount();
  const a = who.account;
  const body = await readBody(req, 72 * 1024);

  if (p === "/api/rh/meta/realm/save") {
    const ch = await R.onChain(a).catch(() => null);
    const plot = ch?.plot?.id ?? 0;
    const save = R.cleanSave(body.save, plot > 0);
    // a save with no farm key (the client hasn't seen the server's yet), or one the chain couldn't check: the farm
    // stays as the server has it, never a blank or an older copy over it
    const farmSent = ch && body.save && typeof body.save === "object" && Object.hasOwn(body.save, "farm");
    if (!farmSent) {
      const row = R.q.save.get(a);
      save.farm = (row && JSON.parse(row.save)?.farm) ?? null;
    }
    R.q.putSave.run(a, JSON.stringify(save), t);
    if (plot && farmSent && save.farm) R.q.putFarm.run(plot, a, JSON.stringify(save.farm), t);
    return ok({ ok: true, save });
  }

  if (p === "/api/rh/meta/realm/kill") {
    const mon = R.monsters.get(String(body.monster ?? ""));
    if (!mon) fail(400, "which monster?");
    const k = `${a}:${mon.key}`;
    const last = R.lastKill.get(k) ?? 0;
    if (t - last < mon.minGapMs) return ok({ drop: null, loot: R.lootOf(a), why: "too soon" });
    R.lastKill.set(k, t);
    if (R.lastKill.size > 50_000) R.lastKill.clear();
    const got = R.earn(a, mon.drop, 1);
    return ok({ drop: got ? mon.drop : null, loot: R.lootOf(a), ...(got ? {} : { why: "that's all of it you can gather today" }) });
  }

  // a monster hit you and your Sendling's pet goes for it: the server names the blow (pets.mjs: a pet worn, its
  // cooldown; a share of the monster's health in that area), or says why not. It earns nothing: drops come with kills.
  if (p === "/api/rh/meta/realm/pet") {
    const key = String(body.monster ?? "");
    const mon = R.monsters.has(key) ? realmMonsters(String(body.area ?? ""))[key] : null;
    if (!mon) fail(400, "which monster?");
    const r = R.pets ? await R.pets.pve(a, mon.hp) : { why: "no pets fight here" };
    return ok(r.dmg ? { pet: { dmg: r.dmg } } : { pet: { why: r.why, ...(r.wait ? { wait: Math.ceil(r.wait) } : {}) } });
  }

  if (p === "/api/rh/meta/realm/fossil") {
    if (t - (R.lastDig.get(a) ?? 0) < REALM_LIMITS.digEveryMs) fail(429, "the tunnel needs a moment before the next dig");
    R.lastDig.set(a, t);
    const found = Array.isArray(body.found) ? body.found.slice(0, REALM_LIMITS.fossilsPerDig) : [];
    for (const f of found) if (FOSSILS.includes(f)) R.earn(a, `fossil_${f}`, 1);
    return ok({ loot: R.lootOf(a) });
  }

  if (p === "/api/rh/meta/realm/spend") {
    const use = body.use && typeof body.use === "object" ? Object.entries(body.use) : [];
    if (!use.length || use.length > 8) fail(400, "spend what?");
    const loot = R.lootOf(a);
    for (const [mk, n] of use) {
      const want = int(n, 10_000);
      if (!R.materials.has(mk) || !want) fail(400, `can't spend ${mk}`);
      if ((loot[mk] ?? 0) < want) fail(409, `not enough ${R.materials.get(mk).name}`);
    }
    for (const [mk, n] of use) R.q.setLoot.run((loot[mk] ?? 0) - int(n, 10_000), a, mk);
    return ok({ loot: R.lootOf(a) });
  }

  if (p === "/api/rh/meta/realm/claim") {
    if (!m.limit(`realmclaim:${a}`, 6, 10 * MIN)) fail(429, "one bank trip at a time: try again in a few minutes");
    return ok(await R.claim(a));
  }

  fail(404, "not found");
}
