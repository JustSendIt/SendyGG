/**
 * The Sendlands: the server half (game/public/realm/citadel/SPEC.md "B. Server"). The land's shape is geo.js, every
 * number the catalogue's (game/public/meta/citadel-catalogue.json); this file only checks and keeps.
 *
 *   GET  /api/rh/meta/citadel             you, your save, XP and levels, talents, pack, quests, what you hold on-chain
 *                                         (15 s), your graves, the rules and the world
 *   POST /api/rh/meta/citadel/save        {save}: position, hp, mana, prefs, waypoints (8 KB at most)
 *   POST /api/rh/meta/citadel/act         {act, …}: the one Proof of Play door (ACTS below)
 *   POST /api/rh/meta/citadel/bank        {items?}: at the Vault, a bank job (the `job` act's): the box carried by hand
 *                                         from the counter to the box wall (rooms.js JOBS) sends the pack on-chain
 *                                         through the operator's citadelBank, within each type's re-bank allowance
 *                                         and day cap (the rest stays packed)
 *   POST /api/rh/meta/citadel/withdrawn   {tx}: a citadelDeposit's CitadelDeposited events, once per tx, to wait at the
 *                                         Vault's counter till a run through the Vault carries them out to the pack
 *   POST /api/rh/meta/citadel/talent      {skill, talent}      POST …/respec {skill} (at that skill's guild)
 *   GET  /api/rh/meta/citadel/legends     the Hall of Legends: top 50 by trial time, total level, quest points, Vault
 *                                         worth (60 s)
 *   GET  /api/rh/meta/citadel/world       the whole world state
 *   room `citadel` of the realm socket    your own `move` frames are where the server thinks you are; a `hit` frame
 *                                         passes only between two heroes on the rim, near each other, under the
 *                                         attacker's max hit; the server's `world` frames carry what changed
 *
 * What is whose: XP, levels, talents, quests, the pack, graves and the world (Noise, beacons, structures, plots,
 * depleted nodes, bosses) are this file's, kept in meta.db per Send ID. Items are the diamond's once banked: only
 * the operator's citadelBank mints them, within on-chain caps per Send ID per day, so a cheating page can at worst
 * earn its own capped share. XP and finished quests follow to the chain in the background (citadelRecordXp,
 * citadelQuest: one transaction per Send ID per 30 s), where barter's level gate reads them.
 *
 * Every act needs a fresh position (a `move` frame in the last 5 s) within the act's reach, except `learn`, `quest`
 * and `bartered`, which have no place. A guest (no Send ID) reads and earns nothing.
 *
 * A building's work is done by hand (rooms.js): its sheet only prepares a job (`job`: what to bank, which recipe, which
 * Exchange order), and the hero's own `work` acts at the job's stations, in order and in time, commit it on the last.
 * The Forge's recipes and the Tavern's dishes are made that way only; a lesson is learned by a fresh drill at its
 * guild's workshop (or its quiz); the trial's run is timed from its gate to its bell, through its arches in turn; a
 * haggle at a Barter Row stall (`haggle` begins it: the server's seed and clock; its `work` brings the taps, which the
 * server replays) wins change back on a barter there mined after it (`bartered`). Jobs and haggles outlast a restart
 * (citadel_work).
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { decodeBytes32String } from "ethers";
import { DAY, HOUR, MIN, fail, ipTag, isHex32, lc, readBody, sendJson, utcDay } from "../sendrh/util.mjs";
import { walletsOf } from "../sendrh/glue.mjs";
import { ANCHORS, LAND, LAYOUT, LEVELS, REGIONS, SITES, SITE_BY_ID, blockedAt, fromLayout1, isLayout1, isPvp, isSafe, nearAnchor, regionAt, waterAt } from "../public/realm/citadel/geo.js";
import { PET } from "../public/js/meta/pets/rules.js";
import { HAGGLE, JOBS, JOB_MS, JOB_WAIT_MS, LESSON_AT, ROOM_BY_ID, SERVED, STATION_BY_ID, TRIAL, WORK_AFTER_MS, WORK_PAD, atAnchor, haggleScore, stationMatches } from "../public/realm/citadel/rooms.js";

const SCHEMA = `
-- a hero's XP per skill, talents, what of it the chain has, quest-earned extras (talent points, titles, waystones)
CREATE TABLE IF NOT EXISTS citadel_heroes (account INTEGER PRIMARY KEY, data TEXT NOT NULL, total INTEGER NOT NULL, points INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS citadel_heroes_total ON citadel_heroes(total DESC);
CREATE INDEX IF NOT EXISTS citadel_heroes_points ON citadel_heroes(points DESC);
CREATE TABLE IF NOT EXISTS citadel_saves (account INTEGER PRIMARY KEY, save TEXT NOT NULL, at INTEGER NOT NULL);
-- the pack: what a hero carries, at risk outside the walls
CREATE TABLE IF NOT EXISTS citadel_pack (account INTEGER NOT NULL, item TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (account, item));
CREATE TABLE IF NOT EXISTS citadel_quests (account INTEGER NOT NULL, quest TEXT NOT NULL, state TEXT NOT NULL, done INTEGER NOT NULL, PRIMARY KEY (account, quest));
-- a fallen hero's pack where they fell: the owner's, then anyone's, then gone
CREATE TABLE IF NOT EXISTS citadel_graves (id TEXT PRIMARY KEY, account INTEGER NOT NULL, name TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, items TEXT NOT NULL, killer INTEGER, at INTEGER NOT NULL, public_at INTEGER NOT NULL, until INTEGER NOT NULL);
-- the world's lasting state (beacons, Noise, structures, plots, bosses), one JSON value per key
CREATE TABLE IF NOT EXISTS citadel_world (k TEXT PRIMARY KEY, v TEXT NOT NULL);
-- a bank call on its way: the items left the pack, the chain has not said yet
CREATE TABLE IF NOT EXISTS citadel_bank (batch TEXT PRIMARY KEY, account INTEGER NOT NULL, items TEXT NOT NULL, hash TEXT, at INTEGER NOT NULL);
-- a citadelDeposit credited to a hero (or a citadelBarter's change paid), once per transaction
CREATE TABLE IF NOT EXISTS citadel_deposits (tx TEXT PRIMARY KEY, account INTEGER NOT NULL, at INTEGER NOT NULL);
-- finished quests waiting for citadelQuest
CREATE TABLE IF NOT EXISTS citadel_chainq (id INTEGER PRIMARY KEY, account INTEGER NOT NULL, quest INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
-- a withdrawal credited (its tx claimed in citadel_deposits), waiting at the Vault's counter to be carried out by hand
CREATE TABLE IF NOT EXISTS citadel_counter (tx TEXT PRIMARY KEY, account INTEGER NOT NULL, items TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS citadel_counter_account ON citadel_counter(account);
-- a hero's best run of the Hall of Legends' trial, gate to bell, as the server timed it
CREATE TABLE IF NOT EXISTS citadel_trials (account INTEGER PRIMARY KEY, ms INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS citadel_trials_ms ON citadel_trials(ms ASC);
-- a hero's work in hand, kept over a restart: the job its sheet put on order, its haggle at a Barter Row stall (JSON)
CREATE TABLE IF NOT EXISTS citadel_work (account INTEGER PRIMARY KEY, job TEXT, haggle TEXT);
`;

export const CITADEL_LIMITS = {
  bodyBytes: 16 * 1024,
  saveBytes: 8 * 1024,
  staleMs: 5000, // a position older than this is no position
  actsPerSec: 6,
  actBurst: 12,
  nodeReach: 3,
  killReach: 40,
  siteReach: 3,
  npcReach: 4, // a camp's or a merchant's
  beaconReach: 4,
  beaconHold: 36, // m: where the wave may be won from (realm/citadel/world.js WAVE_HOLD, 32, and a little slack)
  reachStep: 4, // a quest's "reach the site"
  pvpReach: 4,
  moveSpeed: 40, // metres a second: the fastest a hero goes (flying on nitro, 30), and a little over (the Universe's cap)
  moveSlack: 8, // metres of give for rounding and lag (frames bunched at full flight speed): unused allowance carries over up to this, so it can't be added every frame
  trailReach: 14, // m: back on a spot the hero stood on lately (a fall, the land's rescue) is no jump
  moveGapMs: 1500, // a long quiet counts as this long: no walking further than this in one frame
  jumpEveryMs: 60_000, // a position from nowhere (a new socket, a server restart) at most once a minute…
  jumpHoldMs: 3000, // …and no act from it for three seconds
  pvpHitMs: 180, // a hero's hits on heroes at most this often
  pvpBurst: 2.5, // a victim takes at most this many of the attacker's max hits a second
  killAbove: 35, // a kill counts only up to this many levels over your best combat skill (a boss: bossAbove)
  bossAbove: 25,
  lairReach: 60, // a boss falls by its lair (a camp's ground is 14 m round, its boss roams a little past it)
  dieReach: 8, // where you say you fell, from where the server last saw you
  meditateEveryMs: 20_000,
  hitLogMs: 10_000,
  heldMs: 15_000,
  kindsMs: 15_000,
  killPack: 6, // kills of one kind that may land together (a pack), before the respawn pace holds
  legendsMs: 60_000,
  legendsWorth: 200, // Vault worth is read for at most this many heroes (the highest levels)
  syncEveryMs: 30_000, // one chain transaction per Send ID per 30 s
  worldEveryMs: 500,
  lightMaxMs: 10 * MIN,
  signMs: DAY,
  plotAbandonMs: DAY, // a ripe crop nobody harvests for a day frees its plot
  craftMax: 25,
  noiseStart: 20,
  bossFallNoise: 75, // a world boss slain takes its region's Noise down to this
  beaconKills: 3,
  waypoints: 32,
};
const LIM = CITADEL_LIMITS;
/** The acts with no place: everything else needs a fresh position. */
const NO_PLACE = new Set(["learn", "quest", "bartered"]);
/** The rooms whose stations do a job (a `work` there answers the job on order, or job: null when there's none). */
const JOB_ROOMS = new Set(Object.values(JOBS).map((J) => J.room));
const BUILDS = ["campfire", "shrine", "bridge", "waystone", "sign", "water"];
const NOISY = REGIONS.filter((r) => r.ring).map((r) => r.id);

const int = (v, max) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : 0;
};
const num = (v) => Number(v ?? 0);
const fin = (v) => (v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const round2 = (v) => Math.round(v * 100) / 100;
const jsonBytes = (v) => Buffer.byteLength(JSON.stringify(v ?? null));
const near = (p, x, y, r) => Math.hypot(p.x - x, p.y - y) <= r;
const refuse = (message, status = 409, extra) => fail(status, message, { ok: false, ...extra });

/* ---------- the numbers everyone shares (SPEC.md "Shared sources") ---------- */
export const tierLevel = (t) => (t === 1 ? 1 : (t - 1) * 10);
/** The highest tier `level` reaches. */
export const tierFor = (level) => Math.max(1, Math.min(10, level >= 10 ? Math.floor(level / 10) + 1 : 1));
/** The highest L with xp[L] <= xp. */
export function levelOf(table, xp) {
  let lo = 1;
  let hi = 99;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (table[mid] <= xp) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** A token bucket: `burst` at once, `perSec` more a second. */
function takeToken(b, t, perSec, burst) {
  b.n = Math.min(burst, b.n + ((t - b.at) / 1000) * perSec);
  b.at = t;
  if (b.n < 1) return false;
  b.n -= 1;
  return true;
}

/**
 * One chain's Sendlands.
 * @param o.db        meta.db (store.mjs)
 * @param o.chain     the net's SendRH chain (view, send, receipt, eventsOf, diamond, has, deployed)
 * @param o.realm     realm.mjs's realm (its socket's `citadel` room, the hero's on-chain stats)
 * @param o.facts     facts.mjs (names)
 * @param o.catalogue game/public/meta/citadel-catalogue.json
 */
/** Layout 2 (2026-12-02): the land grew from 320 m to 8.8 km (geo.js). Every position the store keeps (saves and their
 *  waypoints, graves, built structures) that is still a first-land one (geo.js isLayout1) moves by geo.js fromLayout1,
 *  and citadel_world.layout records the layout. Runs when the store opens, after the save lock is held (server.mjs
 *  holdSave). Returns whether anything moved. */
export function migrateLayout(db, log = () => {}) {
  // row by row, on every boot: only positions still in the first land's square move (geo.js isLayout1), so it can run
  // again safely and catches any written by an older server after the first move (an old tab's save, a rollback)
  const mv = (x, y) => (isLayout1(Number(x) || 0, Number(y) || 0) ? fromLayout1(Number(x) || 0, Number(y) || 0) : null);
  let saves = 0, graves = 0, built = 0;
  db.exec("BEGIN");
  try {
    const putSave = db.prepare("UPDATE citadel_saves SET save = ? WHERE account = ?");
    for (const r of db.prepare("SELECT account, save FROM citadel_saves").all()) {
      let s;
      try { s = JSON.parse(r.save); } catch { continue; }
      if (!s || typeof s !== "object") continue;
      let moved = false;
      const at = mv(s.x, s.y);
      if (at) ([s.x, s.y] = at), (moved = true);
      if (Array.isArray(s.waypoints)) s.waypoints = s.waypoints.map((p) => { const w = mv(p?.x, p?.y); if (!w) return p; moved = true; return { ...p, x: w[0], y: w[1] }; });
      if (moved) putSave.run(JSON.stringify(s), r.account), saves++;
    }
    const putGrave = db.prepare("UPDATE citadel_graves SET x = ?, y = ? WHERE id = ?");
    for (const g of db.prepare("SELECT id, x, y FROM citadel_graves").all()) { const at = mv(g.x, g.y); if (at) putGrave.run(...at, g.id), graves++; }
    const st = db.prepare("SELECT v FROM citadel_world WHERE k = 'structures'").get();
    if (st) {
      let list = [];
      try { list = JSON.parse(st.v); } catch {}
      if (Array.isArray(list)) {
        // a built shrine or bridge stands on its site (its new spot); anything else moves as a position does
        list = list.map((o) => { const site = o?.site && SITE_BY_ID.get(o.site), at = mv(o?.x, o?.y); if (!at) return o; built++; return site ? { ...o, x: site.x, y: site.y } : { ...o, x: at[0], y: at[1] }; });
        if (built) db.prepare("UPDATE citadel_world SET v = ? WHERE k = 'structures'").run(JSON.stringify(list));
      }
    }
    db.prepare("INSERT INTO citadel_world (k, v) VALUES ('layout', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(JSON.stringify(LAYOUT));
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  if (saves || graves || built) log(`citadel: moved ${saves} saves, ${graves} graves and ${built} structures to layout ${LAYOUT} (the 8.8 km land)`);
  return Boolean(saves || graves || built);
}

export function createCitadel({ db, chain, realm = null, pets = null, facts = null, catalogue = null, clock = Date.now, log = () => {}, random = Math.random, trustMoves = process.env.CITADEL_TRUST_MOVES === "1" }) {
  const C = catalogue ?? JSON.parse(readFileSync(new URL("../public/meta/citadel-catalogue.json", import.meta.url), "utf8"));
  db.exec(SCHEMA);
  migrateLayout(db, log);
  const q = {
    hero: db.prepare("SELECT data, points FROM citadel_heroes WHERE account = ?"),
    putHero: db.prepare("INSERT INTO citadel_heroes (account, data, total, points, at) VALUES (?,?,?,?,?) ON CONFLICT(account) DO UPDATE SET data = excluded.data, total = excluded.total, points = excluded.points, at = excluded.at"),
    heroes: db.prepare("SELECT account, data FROM citadel_heroes"),
    topTotal: db.prepare("SELECT account, total FROM citadel_heroes ORDER BY total DESC, at ASC LIMIT ?"),
    topPoints: db.prepare("SELECT account, points FROM citadel_heroes WHERE points > 0 ORDER BY points DESC, at ASC LIMIT ?"),
    save: db.prepare("SELECT save FROM citadel_saves WHERE account = ?"),
    putSave: db.prepare("INSERT INTO citadel_saves (account, save, at) VALUES (?,?,?) ON CONFLICT(account) DO UPDATE SET save = excluded.save, at = excluded.at"),
    pack: db.prepare("SELECT item, n FROM citadel_pack WHERE account = ? AND n > 0"),
    setPack: db.prepare("INSERT INTO citadel_pack (account, item, n) VALUES (?,?,?) ON CONFLICT(account, item) DO UPDATE SET n = excluded.n"),
    dropPack: db.prepare("DELETE FROM citadel_pack WHERE account = ? AND item = ?"),
    clearPack: db.prepare("DELETE FROM citadel_pack WHERE account = ?"),
    quests: db.prepare("SELECT quest, state FROM citadel_quests WHERE account = ?"),
    active: db.prepare("SELECT quest, state FROM citadel_quests WHERE account = ? AND done = 0"),
    quest: db.prepare("SELECT state FROM citadel_quests WHERE account = ? AND quest = ?"),
    putQuest: db.prepare("INSERT INTO citadel_quests (account, quest, state, done) VALUES (?,?,?,?) ON CONFLICT(account, quest) DO UPDATE SET state = excluded.state, done = excluded.done"),
    graves: db.prepare("SELECT * FROM citadel_graves WHERE until > ?"),
    grave: db.prepare("SELECT * FROM citadel_graves WHERE id = ?"),
    putGrave: db.prepare("INSERT INTO citadel_graves (id, account, name, x, y, items, killer, at, public_at, until) VALUES (?,?,?,?,?,?,?,?,?,?)"),
    graveItems: db.prepare("UPDATE citadel_graves SET items = ? WHERE id = ?"),
    dropGrave: db.prepare("DELETE FROM citadel_graves WHERE id = ?"),
    oldGraves: db.prepare("DELETE FROM citadel_graves WHERE until <= ?"),
    world: db.prepare("SELECT k, v FROM citadel_world"),
    putWorld: db.prepare("INSERT INTO citadel_world (k, v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v = excluded.v"),
    bankRow: db.prepare("SELECT * FROM citadel_bank WHERE batch = ?"),
    banksOf: db.prepare("SELECT items FROM citadel_bank WHERE account = ?"),
    allBanks: db.prepare("SELECT batch FROM citadel_bank"),
    putBank: db.prepare("INSERT INTO citadel_bank (batch, account, items, hash, at) VALUES (?,?,?,?,?)"),
    bankHash: db.prepare("UPDATE citadel_bank SET hash = ? WHERE batch = ?"),
    dropBank: db.prepare("DELETE FROM citadel_bank WHERE batch = ?"),
    claimTx: db.prepare("INSERT OR IGNORE INTO citadel_deposits (tx, account, at) VALUES (?,?,?)"),
    txClaimed: db.prepare("SELECT account FROM citadel_deposits WHERE tx = ?"),
    unclaimTx: db.prepare("DELETE FROM citadel_deposits WHERE tx = ?"),
    queueQuest: db.prepare("INSERT INTO citadel_chainq (account, quest, at) VALUES (?,?,?)"),
    nextQuest: db.prepare("SELECT id, quest, tries FROM citadel_chainq WHERE account = ? ORDER BY id LIMIT 1"),
    queued: db.prepare("SELECT DISTINCT account FROM citadel_chainq"),
    tryQuest: db.prepare("UPDATE citadel_chainq SET tries = tries + 1 WHERE id = ?"),
    dropQuest: db.prepare("DELETE FROM citadel_chainq WHERE id = ?"),
    waiting: db.prepare("SELECT items FROM citadel_counter WHERE account = ?"),
    putWaiting: db.prepare("INSERT INTO citadel_counter (tx, account, items, at) VALUES (?,?,?,?)"),
    dropWaiting: db.prepare("DELETE FROM citadel_counter WHERE account = ?"),
    trial: db.prepare("SELECT ms FROM citadel_trials WHERE account = ?"),
    putTrial: db.prepare("INSERT INTO citadel_trials (account, ms, at) VALUES (?,?,?) ON CONFLICT(account) DO UPDATE SET ms = excluded.ms, at = excluded.at WHERE excluded.ms < citadel_trials.ms"),
    topTrial: db.prepare("SELECT account, ms FROM citadel_trials ORDER BY ms ASC, at ASC LIMIT ?"),
    allWork: db.prepare("SELECT account, job, haggle FROM citadel_work"),
    putWork: db.prepare("INSERT INTO citadel_work (account, job, haggle) VALUES (?,?,?) ON CONFLICT(account) DO UPDATE SET job = excluded.job, haggle = excluded.haggle"),
    dropWork: db.prepare("DELETE FROM citadel_work WHERE account = ?"),
  };

  /* ---------- the catalogue, indexed ---------- */
  const XP = C.xp;
  const RULES = C.rules;
  const SKILLS = C.skills;
  const SKILL = new Map(SKILLS.map((s) => [s.id, s]));
  const ITEM = new Map(C.items.map((i) => [i.key, i]));
  const ITEM_ID = new Map(C.items.map((i) => [i.id, i]));
  const ALL_IDS = C.items.map((i) => i.id);
  const RECIPE = new Map(C.recipes.flatMap((r) => [[r.key, r], [String(r.id), r]]));
  const MONSTER = new Map(C.monsters.map((m) => [m.key, m]));
  const BOSS_OF = new Map(C.monsters.filter((m) => m.boss).map((m) => [m.region, m]));
  const QUEST = new Map(C.quests.flatMap((qq) => [[qq.key, qq], [String(qq.id), qq]]));
  const TALENT = new Map(); // "skill.id" -> { skill, talent, branch, rank, cost }
  for (const s of SKILLS) s.talents.forEach((b, bi) => b.talents.forEach((tl) => TALENT.set(`${s.id}.${tl.id}`, { skill: s.id, talent: tl, branch: bi, rank: tl.rank, cost: tl.cost })));
  const NODE_IDS = new Set(SITES.nodes.map((s) => s.id));
  const POST_IDS = new Set(SITES.posts.map((s) => s.id));
  const SHRINE_IDS = new Set(SITES.shrines.map((s) => s.id));
  const CAMP_IDS = new Set([...SITES.camps, ...SITES.merchants].map((s) => s.id));
  const regionTier = (region) => tierFor((LEVELS[region] ?? [1])[0]);
  const costOf = (spec, tier) => (Array.isArray(spec) ? spec : [[`bridging_${tier}`, 6], [`hashing_${tier}`, 2]]); // the bridge's cost is a function of its tier (citadel-catalogue.mjs)

  /* ---------- the chain's half: is a function cut in, the held cache, the XP (points) kinds ---------- */
  const deployedAt = new Map(); // fn -> { at, ok }
  async function ready(fn) {
    const t = clock();
    const hit = deployedAt.get(fn);
    if (hit && t - hit.at < MIN) return hit.ok;
    let ok = false;
    try {
      ok = chain.has(fn) && (await chain.deployed(fn));
    } catch {}
    deployedAt.set(fn, { at: t, ok });
    return ok;
  }
  const heldCache = new Map(); // account -> { at, held }
  /** What `account` holds on-chain of every citadel item (its vault and every linked wallet), cached 15 s. */
  async function heldOf(a, fresh = false) {
    const t = clock();
    const hit = heldCache.get(a);
    if (!fresh && hit && t - hit.at < LIM.heldMs) return hit.held;
    const held = {};
    if (await ready("citadelHeldOf")) {
      const list = await chain.view("citadelHeldOf", [a, ALL_IDS]);
      [...list].forEach((n, i) => num(n) > 0 && (held[C.items[i].key] = num(n)));
    }
    heldCache.set(a, { at: t, held });
    if (heldCache.size > 5000) heldCache.delete(heldCache.keys().next().value);
    return held;
  }
  const kindsCache = new Map(); // account -> { at, kinds: Map(kind -> today's count) }
  /** The account's XP awards (the chain's points) today per game kind (rhGameKinds), or null where that view isn't cut in. */
  async function gameKinds(a) {
    const t = clock();
    const hit = kindsCache.get(a);
    if (hit && t - hit.at < LIM.kindsMs) return hit.kinds;
    if (!(await ready("rhGameKinds"))) return null;
    const kinds = new Map();
    for (const k of await chain.view("rhGameKinds", [a])) {
      try {
        kinds.set(decodeBytes32String(k.kind ?? k[0]), num(k.count ?? k[3]));
      } catch {}
    }
    kindsCache.set(a, { at: t, kinds });
    return kinds;
  }
  const typeCache = new Map(); // id -> { at, cap }
  /** A type's day cap: the chain's (the owner may change it), else the catalogue's. */
  async function capOf(item) {
    const t = clock();
    const hit = typeCache.get(item.id);
    if (hit && t - hit.at < 10 * MIN) return hit.cap;
    let cap = item.dailyCap;
    try {
      if (await ready("citadelType")) {
        const ty = await chain.view("citadelType", [item.id]);
        cap = num(ty.dailyCap ?? ty[13] ?? cap);
      }
    } catch {}
    typeCache.set(item.id, { at: t, cap });
    return cap;
  }

  /* ---------- one at a time per Send ID ---------- */
  const locks = new Map();
  function serial(a, fn) {
    const run = (locks.get(a) ?? Promise.resolve()).then(fn);
    const tail = run.catch(() => {});
    locks.set(a, tail);
    tail.then(() => locks.get(a) === tail && locks.delete(a));
    return run;
  }
  const bg = new Set(); // background work (bank receipts, chain sync): idle() waits for it
  const track = (p) => {
    const w = p.catch((e) => log(`citadel: ${e.message}`)).finally(() => bg.delete(w));
    bg.add(w);
    return w;
  };

  /* ---------- heroes ---------- */
  function hero(a) {
    const base = { xp: {}, talents: {}, synced: { xp: {}, day: "", sent: {} }, bonus: 0, titles: [], waystones: [], owed: {}, points: 0 };
    const r = q.hero.get(a);
    return r ? { ...base, ...JSON.parse(r.data), points: num(r.points) } : base;
  }
  const levelsOf = (h) => Object.fromEntries(SKILLS.map((s) => [s.id, levelOf(XP, h.xp[s.id] ?? 0)]));
  const levelIn = (h, skill) => levelOf(XP, h.xp[skill] ?? 0);
  const totalOf = (h) => Object.values(levelsOf(h)).reduce((x, y) => x + y, 0);
  function putHero(a, h) {
    const { xp, talents, synced, bonus, titles, waystones, owed } = h;
    q.putHero.run(a, JSON.stringify({ xp, talents, synced, bonus, titles, waystones, owed }), totalOf(h), h.points, clock());
  }
  /** The sum of talent effect `key` taken in `skill` (all skills when skill is null). */
  function effect(h, skill, key) {
    let v = 0;
    for (const [s, ids] of Object.entries(h.talents)) {
      if (skill && s !== skill) continue;
      for (const id of ids) v += num(TALENT.get(`${s}.${id}`)?.talent.effect[key]);
    }
    return v;
  }
  function talentPoints(h) {
    const L = levelsOf(h);
    const per = {};
    let over = 0;
    for (const s of SKILLS) {
      const have = Math.floor(L[s.id] / RULES.talentEvery);
      const spent = (h.talents[s.id] ?? []).reduce((x, id) => x + (TALENT.get(`${s.id}.${id}`)?.cost ?? 0), 0);
      per[s.id] = { have, spent };
      over += Math.max(0, spent - have);
    }
    return { ...per, bonus: { have: h.bonus, used: over } };
  }

  /* ---------- the pack ---------- */
  function packOf(a) {
    const out = {};
    for (const r of q.pack.all(a)) out[r.item] = num(r.n);
    return out;
  }
  const slotsOf = (pack) => Object.values(pack).filter((n) => n > 0).length;
  /** Puts up to `n` of `key` in the pack (`force`: past the slots and the stack, for what must never be lost). */
  function addPack(a, pack, key, n, force = false) {
    if (!ITEM.has(key) || n <= 0) return 0;
    const have = pack[key] ?? 0;
    const room = force ? n : have ? RULES.pack.stack - have : slotsOf(pack) < RULES.pack.slots ? RULES.pack.stack : 0;
    const got = Math.max(0, Math.min(n, room));
    if (got) {
      pack[key] = have + got;
      q.setPack.run(a, key, pack[key]);
    }
    return got;
  }
  const fits = (pack, adds) => {
    const p = { ...pack };
    for (const [key, n] of adds) {
      const have = p[key] ?? 0;
      if (have + n > RULES.pack.stack || (!have && slotsOf(p) >= RULES.pack.slots)) return false;
      p[key] = have + n;
    }
    return true;
  };
  const hasAll = (pack, list) => {
    const need = {};
    for (const [key, n] of list) need[key] = (need[key] ?? 0) + n;
    return Object.entries(need).every(([key, n]) => (pack[key] ?? 0) >= n);
  };
  function takePack(a, pack, list) {
    if (!hasAll(pack, list)) return false;
    for (const [key, n] of list) {
      pack[key] -= n;
      if (pack[key] > 0) q.setPack.run(a, key, pack[key]);
      else delete pack[key], q.dropPack.run(a, key);
    }
    return true;
  }
  const named = (list) => list.map(([key, n]) => `${n} ${ITEM.get(key)?.name ?? key}`).join(", ");

  /* ---------- positions (the hero's own move frames in room citadel) ---------- */
  const pos = new Map(); // account -> { x, y, at, conn }
  function fresh(a) {
    const p = pos.get(a);
    return p && clock() - p.at <= LIM.staleMs && !(p.hold > clock()) ? p : null;
  }
  function place(a, x, y, conn = 0, hold = 0) {
    const [w, hgt] = LAND.size;
    pos.set(a, { x: Math.max(0, Math.min(w, x)), y: Math.max(0, Math.min(hgt, y)), at: clock(), conn, hold });
  }
  const lastJump = new Map(); // account -> ms of its last position from nowhere
  const slack = new Map(); // account -> metres of give left over (moveSlack at most)
  const trail = new Map(); // account -> [[x, y], …] spots it stood on lately, 12 m or more apart
  function remember(a, x, y) {
    let tr = trail.get(a);
    if (!tr) trail.set(a, (tr = []));
    const last = tr[tr.length - 1];
    if (last && Math.hypot(x - last[0], y - last[1]) < 12) return;
    tr.push([x, y]);
    if (tr.length > 64) tr.shift();
  }
  /** A move frame's position, if a hero could have got there: no faster than the fastest flight since the last one
   *  (a long quiet counts as moveGapMs; lag's give carries over but never builds past moveSlack), or back on a spot it
   *  stood on lately (a fall or the land's rescue takes you to the last safe ground), never onto the land's edge. A
   *  hero the server has no position for (a new socket, a restart) is taken where it says at most once a minute, and
   *  acts from there only after a hold. */
  function moveOk(a, x, y) {
    if (blockedAt(x, y) === "edge") return false;
    if (trustMoves) return true;
    const t = clock(), p = pos.get(a);
    if (p) {
      const dt = Math.min(LIM.moveGapMs, Math.max(0, t - p.at)) / 1000, room = LIM.moveSpeed * dt + (slack.get(a) ?? LIM.moveSlack), d = Math.hypot(x - p.x, y - p.y);
      if (d <= room) return slack.set(a, Math.min(LIM.moveSlack, room - d)), remember(a, x, y), true;
    }
    if (trail.get(a)?.some(([u, v]) => Math.hypot(x - u, y - v) <= LIM.trailReach)) return slack.set(a, LIM.moveSlack), remember(a, x, y), true;
    if (p && t - p.at < LIM.moveGapMs) return false; // moving, and too far too fast: a teleport
    if (t - (lastJump.get(a) ?? -Infinity) < LIM.jumpEveryMs) return false;
    lastJump.set(a, t);
    slack.set(a, LIM.moveSlack);
    remember(a, x, y);
    return "jump";
  }

  /* ---------- the world ---------- */
  const W = { nodes: {}, beacons: {}, noise: {}, structures: [], plots: {}, bosses: {}, tick: 0 };
  for (const r of q.world.all()) {
    try {
      W[r.k] = JSON.parse(r.v);
    } catch {}
  }
  for (const r of NOISY) if (typeof W.noise[r] !== "number") W.noise[r] = LIM.noiseStart;
  let dirty = {};
  let version = 0;
  let lastFlush = 0;
  let flushTimer = null;
  const keep = (key) => q.putWorld.run(key, JSON.stringify(W[key]));
  /** Marks a world change for the next `world` frame (maps by id, lists whole) and keeps it. */
  function touch(key, id, value) {
    version++;
    if (key === "structures" || key === "graves") dirty[key] = true;
    else (dirty[key] ??= {})[id] = value;
    if (key !== "nodes" && key !== "graves") keep(key);
  }
  const liveStructures = (t = clock()) => W.structures.filter((s) => s.until > t);
  const structuresView = () => liveStructures().map(({ id, kind, x, y, by, name, until, phrase, site }) => ({ id, kind, x, y, by, name, until, ...(phrase ? { phrase } : {}), ...(site ? { site } : {}) }));
  const plotView = (p) => (p ? { account: p.account, name: p.name, crop: p.crop, plantedAt: p.plantedAt, waters: p.waters, ripeAt: p.plantedAt + p.growMs * (1 - 0.1 * p.waters) } : null);
  const ripeAt = (p) => p.plantedAt + p.growMs * (1 - 0.1 * p.waters);
  const mayLoot = (g, a, t) => a && t < g.until && (g.account === a || g.killer === a || t >= g.public_at);
  function graveView(g, viewer, t) {
    const items = JSON.parse(g.items);
    const v = { id: g.id, x: g.x, y: g.y, owner: g.account, ownerName: g.name, until: g.until, publicAt: g.public_at, n: Object.values(items).reduce((x, y) => x + y, 0) };
    if (g.killer) v.killer = g.killer;
    if (mayLoot(g, viewer, t)) v.items = items; // contents only to whoever may loot
    return v;
  }
  const gravesView = (viewer = 0, t = clock()) => q.graves.all(t).map((g) => graveView(g, viewer, t));
  function worldView(viewer = 0) {
    const t = clock();
    return {
      nodes: Object.fromEntries(Object.entries(W.nodes).filter(([, u]) => u > t)),
      beacons: Object.fromEntries(Object.entries(W.beacons).filter(([, b]) => b.until > t)),
      noise: Object.fromEntries(Object.entries(W.noise).map(([r, v]) => [r, round2(v)])),
      structures: structuresView(),
      plots: Object.fromEntries(Object.entries(W.plots).map(([id, p]) => [id, plotView(p)])),
      graves: gravesView(viewer, t),
      bosses: W.bosses,
    };
  }
  /** Sends what changed to room citadel: at most every 500 ms (later changes wait for the next frame). */
  function flushWorld(force = false) {
    if (!Object.keys(dirty).length) return null;
    const t = clock();
    const wait = LIM.worldEveryMs - (t - lastFlush);
    if (!force && lastFlush && wait > 0) {
      if (!flushTimer) {
        flushTimer = setTimeout(() => ((flushTimer = null), flushWorld(true)), wait);
        flushTimer.unref?.();
      }
      return null;
    }
    const p = {};
    for (const [k, v] of Object.entries(dirty)) p[k] = k === "structures" ? structuresView() : k === "graves" ? gravesView(0, t) : v;
    dirty = {};
    lastFlush = t;
    realm?.toRoom?.("citadel", { e: "world", p });
    return p;
  }
  function setNoise(region, v) {
    const n = Math.max(0, Math.min(100, v));
    if (n === W.noise[region]) return;
    W.noise[region] = n;
    touch("noise", region, round2(n));
  }
  /** The minute's tick: Noise rises, bosses walk at 100, and what has run out goes. */
  function tick() {
    const t = clock();
    const dt = W.tick ? Math.max(0, t - W.tick) : 0;
    W.tick = t;
    keep("tick");
    const rise = (RULES.noise.risePerHour * dt) / HOUR;
    for (const r of NOISY) {
      if (rise) setNoise(r, W.noise[r] + rise);
      const b = W.bosses[r];
      if (W.noise[r] >= RULES.noise.boss && BOSS_OF.has(r) && !b?.alive && !(b?.until > t)) {
        W.bosses[r] = { alive: true, until: 0, boss: BOSS_OF.get(r).key };
        touch("bosses", r, W.bosses[r]);
        log(`citadel: ${BOSS_OF.get(r).name} walks the ${r}`);
      }
    }
    for (const [id, b] of Object.entries(W.beacons)) if (b.until <= t) delete W.beacons[id], touch("beacons", id, null);
    if (W.structures.some((s) => s.until <= t)) (W.structures = liveStructures(t)), touch("structures");
    for (const [id, p] of Object.entries(W.plots)) if (t - ripeAt(p) > LIM.plotAbandonMs) delete W.plots[id], touch("plots", id, null);
    for (const [id, u] of Object.entries(W.nodes)) if (u <= t) delete W.nodes[id];
    if (q.oldGraves.run(t).changes) touch("graves");
    for (const [k, v] of hits) if (!v.some((x) => t - x.at < LIM.hitLogMs)) hits.delete(k);
    for (const [k, w] of worked) if (t - (w.last?.at ?? 0) > WORK_AFTER_MS) worked.delete(k);
    for (const [k, j] of jobs) if (t - j.at > JOB_WAIT_MS && !(j.run.length && t - j.run[0] <= JOB_MS)) jobs.delete(k), keepWork(k);
    for (const [k, h] of haggles) if (t - (h.at ?? h.begun) > HAGGLE.ms + HAGGLE.skewMs) haggles.delete(k), keepWork(k);
    flushWorld();
  }

  /* ---------- quests ---------- */
  const today = () => utcDay(clock());
  /** A quest's state for `a`, or null (a daily from an earlier UTC day counts as never started). */
  function stateOf(a, Q, raw) {
    const r = raw ?? q.quest.get(a, Q.key)?.state;
    if (!r) return null;
    const s = JSON.parse(r);
    return Q.kind === "daily" && s.day !== today() ? null : s;
  }
  const questView = (s) => ({ step: s.step, counts: s.counts, done: s.done, at: s.at, ...(s.day ? { day: s.day } : {}) });
  function questsOf(a) {
    const out = {};
    for (const r of q.quests.all(a)) {
      const Q = QUEST.get(r.quest);
      const s = Q && stateOf(a, Q, r.state);
      if (s) out[Q.key] = questView(s);
    }
    return out;
  }
  const putQuest = (a, Q, s) => q.putQuest.run(a, Q.key, JSON.stringify(s), s.done ? 1 : 0);
  const chainKindOf = (step) => (step.type === "barter" ? "game.citadel.barter" : step.kind); // Barter Row's trades are the chain's: its XP award says one happened
  function stepMatches(s, ev) {
    if (s.type !== ev.type) return false;
    if (s.type === "talk") return s.npc === ev.npc || (ANCHORS[ev.npc] && (ANCHORS[ev.npc].npc === s.npc || ANCHORS[ev.npc].name === s.npc));
    if (s.type === "learn") return s.lesson === ev.lesson;
    if (s.type === "meditate") return !s.site || s.site === ev.site;
    if (s.type === "gather") return s.skill === ev.skill && ev.tier >= (s.tier ?? 1);
    if (s.type === "kill") return (s.monster === "*" || s.monster === ev.monster) && (!s.noisy || ev.noise >= s.noisy);
    if (s.type === "build") return s.kind === ev.kind;
    if (s.type === "light") return !s.region || s.region === ev.region;
    if (s.type === "craft") return s.item === ev.item;
    if (s.type === "work") return stationMatches(s.station, ev);
    return s.type === "bank";
  }
  /** Moves a quest on past every step already met (a `reach` here and now), then pays it if it is done. */
  function settleQuest(c, Q, s) {
    for (;;) {
      const step = Q.steps[s.step];
      if (!step) break;
      if (s.counts[s.step] >= step.n) {
        s.step++;
        continue;
      }
      if (step.type === "reach" && c.where) {
        const site = SITE_BY_ID.get(step.site) ?? (ANCHORS[step.site] && { x: ANCHORS[step.site].at[0], y: ANCHORS[step.site].at[1] });
        if (site && near(c.where, site.x, site.y, LIM.reachStep)) {
          s.counts[s.step] = step.n;
          continue;
        }
      }
      break;
    }
    if (s.step >= Q.steps.length && !s.done) complete(c, Q, s);
    putQuest(c.a, Q, s);
    c.out.quest[Q.key] = { ...questView(s), ...(s.done ? { rewards: Q.rewards } : {}) };
  }
  /** Every active quest of the hero's, moved on by this act's events and by where it stands. */
  function advance(c) {
    for (const r of q.active.all(c.a)) {
      const Q = QUEST.get(r.quest);
      const s = Q && stateOf(c.a, Q, r.state);
      if (!s || s.done) continue;
      const before = JSON.stringify(s);
      for (const ev of c.events) {
        const step = Q.steps[s.step];
        if (!step || !stepMatches(step, ev)) continue;
        if (step.distinct) { // n different stations of the kind (three guilds' drills, not one drill three times)
          const seen = ((s.seen ??= {})[s.step] ??= []);
          if (seen.includes(ev.station)) continue;
          seen.push(ev.station);
        }
        s.counts[s.step] = Math.min(step.n, s.counts[s.step] + (ev.n ?? 1));
      }
      const step = Q.steps[s.step];
      if (JSON.stringify(s) !== before || (step && (step.type === "reach" || s.counts[s.step] >= step.n))) settleQuest(c, Q, s);
    }
  }
  /** `chain` and `barter` steps: the account's XP (the chain's points) of that kind earned since the quest began (rhGameKinds:
   *  today's count per kind, against the count when the quest started; any of it on a later day). */
  async function chainSteps(c) {
    const waiting = [];
    for (const r of q.active.all(c.a)) {
      const Q = QUEST.get(r.quest);
      const s = Q && stateOf(c.a, Q, r.state);
      const step = s && Q.steps[s.step];
      if (step && (step.type === "chain" || step.type === "barter")) waiting.push([Q, s, step]);
    }
    if (!waiting.length) return;
    const kinds = await gameKinds(c.a).catch(() => null);
    if (!kinds) return;
    const day = today();
    for (const [Q, s, step] of waiting) {
      const kind = chainKindOf(step);
      const cur = kinds.get(kind) ?? 0;
      const snap = (s.chain ??= {})[kind];
      if (!snap || snap.count === null) {
        s.chain[kind] = { day, count: cur }; // the view wasn't there when the quest began: count from now
        putQuest(c.a, Q, s);
        continue;
      }
      const earned = snap.day === day ? cur - snap.count : cur;
      if (earned <= s.counts[s.step]) continue;
      s.counts[s.step] = Math.min(step.n, earned);
      settleQuest(c, Q, s);
    }
  }
  function complete(c, Q, s) {
    s.done = true;
    s.doneAt = clock();
    const R = Q.rewards ?? {};
    for (const [skill, n] of Object.entries(R.xp ?? {})) grant(c, skill, n, false);
    for (const [key, n] of R.items ?? []) {
      const got = addPack(c.a, c.pack, key, n);
      if (got) c.out.items[key] = (c.out.items[key] ?? 0) + got;
      if (got < n) c.h.owed[key] = (c.h.owed[key] ?? 0) + n - got; // waits for room in the pack
    }
    if (R.points) c.h.points = Math.min(RULES.questPointsMax, c.h.points + R.points);
    if (R.talent) c.h.bonus += R.talent;
    if (R.title && !c.h.titles.includes(R.title)) c.h.titles.push(R.title);
    q.queueQuest.run(c.a, Q.id, clock());
    syncDue.add(c.a);
  }
  /** Quest rewards that didn't fit the pack, as soon as there is room. */
  function payOwed(c) {
    for (const [key, n] of Object.entries(c.h.owed)) {
      const got = addPack(c.a, c.pack, key, n);
      if (got) c.out.items[key] = (c.out.items[key] ?? 0) + got;
      if (got >= n) delete c.h.owed[key];
      else c.h.owed[key] = n - got;
    }
  }

  /* ---------- XP ---------- */
  const hourly = new Map(); // "account:skill" -> { h, n }
  /** XP for `skill`: Inner Light's bonus, the hour's cap (`capped`; quest rewards aren't), into the act's answer. */
  function grant(c, skill, n, capped = true) {
    if (!SKILL.has(skill)) return 0;
    let v = Math.floor(n * (1 + effect(c.h, "spirit", "xpAllPct") / 100));
    if (capped) {
      const k = `${c.a}:${skill}`;
      const hr = Math.floor(clock() / HOUR);
      const b = hourly.get(k)?.h === hr ? hourly.get(k) : { h: hr, n: 0 };
      v = Math.max(0, Math.min(v, RULES.xpPerHourCap - b.n));
      b.n += v;
      hourly.set(k, b);
      if (hourly.size > 50_000) hourly.clear();
    }
    if (v <= 0) return 0;
    c.h.xp[skill] = (c.h.xp[skill] ?? 0) + v;
    c.out.xp[skill] = (c.out.xp[skill] ?? 0) + v;
    syncDue.add(c.a);
    return v;
  }
  const hourLeft = (a, skill) => {
    const b = hourly.get(`${a}:${skill}`);
    return RULES.xpPerHourCap - (b?.h === Math.floor(clock() / HOUR) ? b.n : 0);
  };
  /** Another hero standing within 8 tiles (Pool Miner's shared work). */
  const company = (a, p) => [...pos].some(([b, o]) => b !== a && clock() - o.at <= LIM.staleMs && near(o, p.x, p.y, 8));

  /* ---------- the acts ---------- */
  const lastGather = new Map(); // "account:skill" -> ms
  const lastKill = new Map(); // "account:monster" -> ms
  const lastMeditate = new Map(); // account -> ms
  const regionKills = new Map(); // "account:region" -> [ms]
  const lighting = new Map(); // account -> { beacon, region, at }
  /** account -> { last: the station worked last ({ id, kind, room, at }), at: Map(station id -> ms), taught: Map(station
   *  id -> the ms of the drill a lesson was learned from) } (the `work` act) */
  const worked = new Map();
  /** account -> the job its sheet prepared: { job, at, run: [ms of each of its stations done, in order], …its own } */
  const jobs = new Map();
  /** account -> its haggle at a Barter Row stall: { stall, shop, seed, begun, quality, at } (begun: the play's start,
   *  the seed given then; quality and at once it's settled: change back on a barter there made after it) */
  const haggles = new Map();
  // (both kept in citadel_work over a restart)
  for (const r of q.allWork.all()) {
    try {
      const j = r.job && JSON.parse(r.job), h = r.haggle && JSON.parse(r.haggle);
      if (j && JOBS[j.job] && Array.isArray(j.run)) jobs.set(num(r.account), j);
      if (h && h.stall) haggles.set(num(r.account), h);
    } catch {}
  }
  function keepWork(a) {
    const j = jobs.get(a) ?? null, h = haggles.get(a) ?? null;
    if (j || h) q.putWork.run(a, j && JSON.stringify(j), h && JSON.stringify(h));
    else q.dropWork.run(a);
  }
  const hits = new Map(); // victim account -> [{ by, conn, at }]
  const nameOf = async (a) => (facts ? await facts.name(a).catch(() => `#${a}`) : `#${a}`);

  /** A gathering spot: a node of SITES.nodes, a trading post (Trading's), a shrine (Spirit's). */
  function nodeOf(id) {
    const s = SITE_BY_ID.get(String(id ?? ""));
    if (!s) return null;
    if (NODE_IDS.has(s.id)) return s;
    if (POST_IDS.has(s.id)) return { ...s, skill: "trading" };
    if (SHRINE_IDS.has(s.id)) return { ...s, skill: "spirit", tier: regionTier(s.region) };
    return null;
  }
  /** Where an NPC stands: an anchor whose npc or name it is, or a camp or merchant by id. */
  function npcSpots(npc) {
    const out = [];
    for (const [id, A] of Object.entries(ANCHORS)) {
      if (A.npc !== npc && A.name !== npc && id !== npc) continue;
      out.push({ x: A.at[0], y: A.at[1], r: A.r + 1.5 });
      const inside = SERVED.get(id); // (keepers serve from inside their buildings: rooms.js)
      if (inside) out.push({ x: inside[0], y: inside[1], r: LIM.npcReach });
    }
    const s = SITE_BY_ID.get(npc);
    if (s && CAMP_IDS.has(s.id)) out.push({ x: s.x, y: s.y, r: LIM.npcReach });
    return out;
  }
  const builtShrine = (site, t) => W.structures.find((s) => s.kind === "shrine" && s.site === site && s.until > t);
  /** A shrine you stand at: a shrine site (built or not) or the Sage's Garden. */
  function shrineHere(p, t) {
    if (nearAnchor("garden", p.x, p.y)) return { id: "citadel-shrine", region: "citadel", tier: 1 };
    const s = SITES.shrines.find((x) => near(p, x.x, x.y, LIM.siteReach));
    return s ? { ...s, tier: regionTier(s.region), built: builtShrine(s.id, t) } : null;
  }
  /** A cook-fire out in the land: a lit campfire, or a camp's fire for a hero with Camp Cook (no hearth to work by hand). */
  const wildFire = (c, p = c.here) => liveStructures().some((s) => s.kind === "campfire" && near(p, s.x, s.y, LIM.siteReach)) || (effect(c.h, "forging", "campCraft") > 0 && SITES.camps.some((s) => near(p, s.x, s.y, LIM.npcReach)));
  function stationHere(c, station) {
    const p = c.here;
    if (station === "forge") return atAnchor("forge", p.x, p.y);
    if (station === "campfire") return atAnchor("tavern", p.x, p.y) || wildFire(c);
    if (station === "shrine") return !!shrineHere(p, clock());
    return false;
  }
  const inPlot = (p, plot, pad = 2) => p.x >= plot.x - pad && p.x <= plot.x + plot.w + pad && p.y >= plot.y - pad && p.y <= plot.y + plot.h + pad;
  const levelGate = (c, skill, level, what) => {
    if (levelIn(c.h, skill) < level) refuse(`${what} needs ${SKILL.get(skill)?.name ?? skill} ${level}`);
  };

  /** `n` of recipe R made from the pack, where its station stands (the `craft` act's, and a forge or cook job's last
   *  station's): the level, the inputs, room in the pack for what comes out. */
  function makeNow(c, R, n) {
    if (!stationHere(c, R.station)) refuse(`this is made at a ${R.station}`);
    levelGate(c, R.skill, R.level, "this recipe");
    const inputs = R.inputs.map(([key, k]) => [key, k * n]);
    if (!hasAll(c.pack, inputs)) refuse(`you need ${named(inputs)} in your pack`);
    let made = R.out[1] * n;
    for (let i = 0; i < n; i++) if (random() * 100 < effect(c.h, R.skill, "doublePct")) made += R.out[1];
    const after = { ...c.pack };
    for (const [key, k] of inputs) after[key] -= k;
    for (const key of Object.keys(after)) if (after[key] <= 0) delete after[key];
    if (!fits(after, [[R.out[0], made]])) refuse("your pack is full: bank at the Vault first");
    takePack(c.a, c.pack, inputs);
    c.out.items[R.out[0]] = addPack(c.a, c.pack, R.out[0], made);
    for (const [key, k] of inputs) c.out.items[key] = (c.out.items[key] ?? 0) - k;
    grant(c, R.skill, R.xp * n * (1 + effect(c.h, R.skill, "craftXpPct") / 100));
    c.events.push({ type: "craft", item: R.out[0], n: made });
    return { recipe: R.key, item: R.out[0], made };
  }

  /* ---------- jobs: a sheet's choice, done by hand at its room's stations (rooms.js JOBS) ---------- */
  const JOB_STATION = { forge: "forge", cook: "campfire" }; // (a recipe job's station)
  const digits = (v) => (/^\d{1,40}$/.test(String(v ?? "")) ? String(v) : null); // (a uint as the chain takes it: wei, ids)
  const jobView = (j) => (j ? { job: j.job, room: JOBS[j.job].room, steps: JOBS[j.job].steps, step: j.run.length, at: j.at, ...(j.items ? { items: j.items } : {}), ...(j.recipe ? { recipe: j.recipe, n: j.n } : {}), ...(j.order ? { order: j.order } : {}) } : null);
  /** What waits at the Vault's counter for `a` (withdrawals not yet carried out): { key: n }. */
  function waitingOf(a) {
    const out = {};
    for (const r of q.waiting.all(a)) for (const [key, n] of Object.entries(JSON.parse(r.items))) out[key] = (out[key] ?? 0) + n;
    return out;
  }
  /** A run through the Vault ends at the box wall: whatever waits at the counter goes into the pack (never lost). */
  function carryOut(c) {
    const got = waitingOf(c.a);
    if (!Object.keys(got).length) return null;
    db.exec("BEGIN");
    try {
      for (const [key, n] of Object.entries(got)) addPack(c.a, c.pack, key, n, true);
      q.dropWaiting.run(c.a);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      c.pack = packOf(c.a);
      throw e;
    }
    for (const [key, n] of Object.entries(got)) c.out.items[key] = (c.out.items[key] ?? 0) + n;
    c.out.carried = got;
    return got;
  }
  /** What each job does on its last station (its own checks again: the pack or the Vault may have changed since). */
  const COMMIT = {
    bank: (c, j) => bankNow(c.a, c.pack, j.items), // (what waits at the counter comes out at the box wall too: `work`)
    withdraw: async (c) => ({ carried: carryOut(c) ?? {} }),
    forge: async (c, j) => makeNow(c, RECIPE.get(j.recipe), j.n),
    cook: async (c, j) => makeNow(c, RECIPE.get(j.recipe), j.n),
    exchange: async (c, j) => ({ order: j.order }), // (the order is the hero's own wallet's to send, now: the client sends it)
  };
  /** A station worked: the hero's job moves on if it's the job's next station (or its first again: begun again), and
   *  is committed on its last, if the run was quick enough. Another room's or another loop's station leaves it be. */
  async function stepJob(c, st, t) {
    const j = jobs.get(c.a), J = j && JOBS[j.job];
    if (!J || st.room !== J.room) return;
    const i = j.run.length;
    if (i && st.kind === J.steps[i - 1]) return; // (the same station again: the anvil's strokes)
    if (st.kind === J.steps[0]) j.run = [t];
    else if (st.kind === J.steps[i]) j.run.push(t);
    else return;
    c.out.job = jobView(j);
    if (j.run.length < J.steps.length) return void keepWork(c.a);
    jobs.delete(c.a);
    keepWork(c.a);
    if (t - j.run[0] > JOB_MS) return void (c.out.job = { ...jobView(j), error: "too slow: the job went cold, begin it again" });
    try {
      c.out.job = { ...jobView(j), done: true, ...(await COMMIT[j.job](c, j)) };
    } catch (e) {
      c.out.job = { ...jobView(j), error: e.message };
    }
  }
  /** The trial's run, gate to bell, as the server timed it (`work`'s own clock): the hero's best goes on the board. */
  function trialRun(c, ms) {
    const was = q.trial.get(c.a)?.ms ?? null;
    ms = Math.round(ms);
    q.putTrial.run(c.a, ms, clock());
    c.out.trial = { ms, best: Math.min(ms, was ?? Infinity), record: was === null || ms < was };
    if (c.out.trial.record) legendsCache = null; // (a new best shows on the board at once)
  }
  /** A haggle's end at its stall: the play begun there (the `haggle` act gave its seed) replayed from the hero's tap
   *  times (rooms.js haggleScore: the server's own scoring, held to 0..1 in HAGGLE.step steps); taps that couldn't have
   *  happened by now (past the time since it began), or a scale never stopped level three times, settle nothing. What
   *  it scores is what a barter there, made after it and within HAGGLE.ms, wins back (`bartered`). Checked before the
   *  work counts: it refuses. */
  function haggleCheck(c, st, t) {
    const H = haggles.get(c.a);
    if (!H || H.stall !== st.stall || H.at || t - H.begun > HAGGLE.beginMs) refuse("haggle from the start: the scale is set when you begin", 409);
    const taps = Array.isArray(c.body.taps) ? c.body.taps.slice(0, 40) : [];
    const S = haggleScore(H.seed, taps);
    if (S.secs * 1000 > t - H.begun + 500) refuse("those taps are quicker than the haggle", 409);
    if (S.hits < 3) refuse("the scale wasn't level: haggle again", 409);
    return round2(Math.round(S.quality / HAGGLE.step) * HAGGLE.step);
  }
  function haggled(c, st, t, quality) {
    const H = haggles.get(c.a);
    Object.assign(H, { quality, at: t });
    keepWork(c.a);
    c.out.haggle = { stall: st.stall, shop: H.shop, quality, until: t + HAGGLE.ms };
  }

  const STATION_KIND_NAME = new Map([...STATION_BY_ID.values()].map((st) => [st.kind, st.name.replace(/^The /, "the ")]));
  const ACTS = {
    async gather(c) {
      const node = nodeOf(c.body.node);
      if (!node) refuse("no such node", 400);
      const tool = await bestTool(c, node.skill);
      const t = clock();
      const S = SKILL.get(node.skill);
      if (!near(c.here, node.x, node.y, LIM.nodeReach)) refuse("that node is out of reach");
      if (num(W.nodes[node.id]) > t) refuse("that node is spent: it regrows soon", 409, { until: W.nodes[node.id] });
      levelGate(c, node.skill, tierLevel(node.tier), `a tier ${node.tier} node`);
      const gap = S.actionSecs[node.tier - 1] * 1000 * (1 + effect(c.h, node.skill, "actionPct") / 100);
      const k = `${c.a}:${node.skill}`;
      if (t - (lastGather.get(k) ?? -Infinity) < gap) refuse("too fast: finish the last one first", 429);
      if (hourLeft(c.a, node.skill) <= 0) refuse(`that's all the ${S.name} you can train this hour`, 429);
      const quality = Math.max(0, Math.min(1, fin(c.body.quality) ?? 0));
      let n = 1;
      if (random() * 100 < effect(c.h, node.skill, "doublePct") + num(tool?.bonusBps) / 100) n = 2;
      const up = random() * 100 < effect(c.h, node.skill, "tierUpPct");
      const key = `${node.skill}_${Math.min(10, node.tier + (up ? 1 : 0))}`;
      if (!fits(c.pack, [[key, n]])) refuse("your pack is full: bank at the Vault first");
      lastGather.set(k, t);
      if (lastGather.size > 50_000) lastGather.clear();
      const xp = S.actionXp[node.tier - 1] * (0.5 + 0.5 * quality) * (1 + (company(c.a, c.here) ? effect(c.h, node.skill, "groupXpPct") : 0) / 100);
      grant(c, node.skill, xp);
      c.out.items[key] = addPack(c.a, c.pack, key, n);
      W.nodes[node.id] = t + (30 + 15 * node.tier) * 1000 * (1 + effect(c.h, node.skill, "nodeRegrowPct") / 100);
      touch("nodes", node.id, W.nodes[node.id]);
      c.events.push({ type: "gather", skill: node.skill, tier: node.tier, n });
    },

    async kill(c) {
      const mon = MONSTER.get(String(c.body.monster ?? ""));
      if (!mon) refuse("which monster?", 400);
      const x = fin(c.body.x);
      const y = fin(c.body.y);
      if (x === null || y === null) refuse("where did it fall?", 400);
      if (regionAt(x, y) !== mon.region) refuse(`no ${mon.name} lives there`);
      if (!near(c.here, x, y, LIM.killReach)) refuse("that fight was too far from you");
      const L = levelsOf(c.h), best = Math.max(L.attack, L.magic, L.defence, L.vitality);
      if (mon.level > best + (mon.boss ? LIM.bossAbove : LIM.killAbove)) refuse(`${mon.name} is far beyond you yet: that didn't count`);
      if (mon.boss) {
        // a lair boss lives by its region's farthest camp (realm/citadel/monsters.js lairOf)
        const lair = SITES.camps.filter((s) => s.region === mon.region).sort((p, q2) => Math.hypot(q2.x - LAND.center[0], q2.y - LAND.center[1]) - Math.hypot(p.x - LAND.center[0], p.y - LAND.center[1]))[0];
        if (!lair || !near(c.here, lair.x, lair.y, LIM.lairReach)) refuse(`${mon.name} doesn't walk here`);
      }
      const t = clock();
      // a pack of one kind falls together, so each kind is a bucket: up to a pack's worth at once (a boss: one), then
      // one more each third of its respawn (a boss: each respawn)
      const k = `${c.a}:${mon.key}`;
      const gap = (mon.boss ? mon.respawnSecs : mon.respawnSecs / 3) * 1000, burst = mon.boss ? 1 : LIM.killPack;
      const b = lastKill.get(k) ?? { n: burst, at: t };
      b.n = Math.min(burst, b.n + (t - b.at) / gap);
      b.at = t;
      if (b.n < 1) refuse(`another ${mon.name} hasn't risen yet`, 429);
      b.n -= 1;
      lastKill.set(k, b);
      if (lastKill.size > 50_000) lastKill.clear();
      // the XP: the monster's, for the share of its HP you dealt, split by the mix (Vitality a third of the rest)
      const d = c.body.dmg && typeof c.body.dmg === "object" ? c.body.dmg : {};
      const melee = Math.min(1e7, Math.max(0, fin(d.melee) ?? 0));
      const magic = Math.min(1e7, Math.max(0, fin(d.magic) ?? 0));
      const blocked = Math.min(1e7, Math.max(0, fin(d.blocked) ?? 0));
      const all = melee + magic + blocked;
      const total = mon.xp * Math.min(1, (melee + magic) / mon.hp);
      if (all > 0 && total > 0) {
        const combat = total * 0.75;
        const split = { attack: Math.floor((combat * melee) / all), magic: Math.floor((combat * magic) / all), defence: Math.floor((combat * blocked) / all) };
        split.vitality = Math.floor((split.attack + split.magic + split.defence) / 3);
        for (const [skill, v] of Object.entries(split)) if (v > 0) grant(c, skill, v);
      }
      // the drop: cores of its tier, then the extras rolled; what doesn't fit the pack is left behind
      const drop = [[`core_${mon.drop.core}`, mon.drop.coreN]];
      for (const [key, p] of mon.drop.extra ?? []) if (random() < p) drop.push([key, 1]);
      for (const [key, n] of drop) {
        const got = addPack(c.a, c.pack, key, n);
        if (got) c.out.items[key] = (c.out.items[key] ?? 0) + got;
        if (got < n) (c.out.lost ??= {})[key] = n - got;
      }
      const r = mon.region;
      const noise = W.noise[r]; // a "noisy" quest counts the Noise the Glitch fell in
      setNoise(r, W.noise[r] - RULES.noise.perKill * (1 + effect(c.h, "warding", "noisePct") / 100));
      if (mon.boss && W.bosses[r]?.alive) {
        W.bosses[r] = { alive: false, until: t + mon.respawnSecs * 1000, boss: mon.key };
        touch("bosses", r, W.bosses[r]);
        setNoise(r, Math.min(W.noise[r], LIM.bossFallNoise));
      }
      const rk = `${c.a}:${r}`;
      regionKills.set(rk, [...(regionKills.get(rk) ?? []).slice(-19), t]);
      c.events.push({ type: "kill", monster: mon.key, region: r, noise, n: 1 });
    },

    // pet {monster, x, y}: a monster hit you and your Sendling's pet goes for it (pets.mjs: a pet worn, its cooldown).
    // The answer is the pet's blow (out.pet.dmg, a small share of the monster's health; the page never lets it take the
    // last point: pets/rules.js petBlow), or out.pet.why. It earns nothing itself: XP and drops come only with a kill.
    async pet(c) {
      const mon = MONSTER.get(String(c.body.monster ?? ""));
      if (!mon) refuse("which monster?", 400);
      const x = fin(c.body.x);
      const y = fin(c.body.y);
      if (x === null || y === null) refuse("where is it?", 400);
      if (regionAt(x, y) !== mon.region) refuse(`no ${mon.name} lives there`);
      if (!near(c.here, x, y, PET.reach)) refuse("that monster is too far from you");
      const r = pets ? await pets.pve(c.a, mon.hp) : { why: "no pets fight here" };
      c.out.pet = r.dmg ? { dmg: r.dmg } : { why: r.why, ...(r.wait ? { wait: Math.ceil(r.wait) } : {}) };
    },

    // craft {recipe, n}: at a shrine, a lit campfire or a camp's fire, from the pack. The Forge's recipes and the
    // Tavern's dishes are made by hand instead: the `job` act on their sheet, then the job's stations (rooms.js JOBS)
    async craft(c) {
      const R = RECIPE.get(String(c.body.recipe ?? ""));
      if (!R) refuse("which recipe?", 400);
      if (R.station === "forge" && atAnchor("forge", c.here.x, c.here.y)) refuse("at the Forge it's made by hand: pick the recipe at the bench, then work the bellows, the anvil, the quench and the rack", 409, { job: "forge" });
      if (R.station === "campfire" && atAnchor("tavern", c.here.x, c.here.y) && !wildFire(c)) refuse("at the Tavern it's cooked by hand: pick the dish with the keeper, then take the orders and cook at the hearth", 409, { job: "cook" });
      makeNow(c, R, Math.max(1, int(c.body.n ?? 1, LIM.craftMax)));
    },

    async use(c) {
      const it = ITEM.get(String(c.body.item ?? ""));
      if (!it || it.kind !== "supply") refuse("that isn't something to use", 400);
      if (!takePack(c.a, c.pack, [[it.key, 1]])) refuse(`no ${it.name} in your pack`);
      c.out.items[it.key] = -1;
      c.out.heal = { hp: Math.round(it.stats.hp * (1 + effect(c.h, "vitality", "foodPct") / 100)), mana: it.stats.mag };
    },

    // work {station, taps?}: a station's work in a room (rooms.js), done in 3D on the client; the server judges where
    // you stand, the station's pace, and the order a loop's stations go in (a box from the counter before the dial; the
    // trial's arches in turn, its bell no sooner than the whole run can be done). The hero's job moves on with it (and
    // is done on its last station; in a job's room with none on order it answers job: null), the trial's bell records
    // the run's time, a stall's haggle (begun by the `haggle` act) is scored from its taps, and the Vault's box wall
    // hands over what waits at the counter
    async work(c) {
      const st = STATION_BY_ID.get(String(c.body.station ?? ""));
      if (!st) refuse("nothing like that to work here", 400);
      if (!near(c.here, st.x, st.y, st.r + WORK_PAD)) refuse(`${st.name} is too far away`);
      const t = clock(), w = worked.get(c.a) ?? { last: null, at: new Map() };
      if (t - (w.at.get(st.id) ?? -Infinity) < st.secs * 1000) refuse("steady: one at a time", 429);
      let since = null;
      if (st.after) {
        const L = w.last;
        since = L ? (t - L.at) / 1000 : Infinity;
        if (!L || L.room !== st.room || !st.after.split("|").includes(L.kind) || since * 1000 > WORK_AFTER_MS) refuse(`${st.verb}: not yet (${STATION_KIND_NAME.get(st.after.split("|")[0]) ?? "the step before"} first)`, 409);
        if (st.minSecs && since < st.minSecs) refuse("too quick: nobody runs it that fast", 409);
        if (st.within && since > st.within) refuse("too slow: the trial is over, begin it again", 409);
      }
      // the trial's whole run, gate to bell (its arches each in order, above), as the server's own clock times it
      const run = st.id === TRIAL.end ? (t - (w.at.get(TRIAL.start) ?? -Infinity)) / 1000 : null;
      if (run !== null && run < TRIAL.minSecs) refuse("too quick: nobody runs it that fast", 409);
      if (run !== null && run > TRIAL.within) refuse("too slow: the trial is over, begin it again", 409);
      const quality = st.kind === "barter:haggle" ? haggleCheck(c, st, t) : null;
      w.last = { id: st.id, kind: st.kind, room: st.room, at: t };
      w.at.set(st.id, t);
      worked.set(c.a, w);
      c.out.worked = st.id;
      c.events.push({ type: "work", station: st.id, kind: st.kind });
      if (run !== null) trialRun(c, run * 1000);
      if (quality !== null) haggled(c, st, t, quality);
      await stepJob(c, st, t);
      if (st.kind === "vault:shelf" && !c.out.carried) carryOut(c); // (a run with no job, or a bank's: what waits comes out too)
      if (c.out.job === undefined && !jobs.has(c.a) && JOB_ROOMS.has(st.room)) c.out.job = null; // (none on order: a page that thinks so, after a restart, learns)
    },

    // job {job, …}: a building's sheet prepares its work, to be done by hand at its stations (rooms.js JOBS; `work`
    // commits it on the last one). bank {items?: {key: n}} (else everything); withdraw (what waits at the counter);
    // forge and cook {recipe, n}; exchange {order: {do: 'list', item, n, price} | {do: 'buy', lot, price} |
    // {do: 'cancel', lot}} (prices in wei). One job a hero; job: null drops it
    async job(c) {
      if (c.body.job == null) return void (jobs.delete(c.a), keepWork(c.a), (c.out.job = null));
      const kind = String(c.body.job), J = Object.hasOwn(JOBS, kind) ? JOBS[kind] : null;
      if (!J) refuse("no such job", 400);
      if (!atAnchor(ROOM_BY_ID.get(J.room).anchor, c.here.x, c.here.y)) refuse(`${kind === "exchange" ? "trade" : kind} ${J.where}`);
      const j = { job: kind, at: clock(), run: [] };
      if (kind === "bank") {
        if (!(await ready("citadelBank"))) refuse("the Vault opens soon: your pack stays with you", 503);
        const want = c.body.items && typeof c.body.items === "object" && !Array.isArray(c.body.items) ? c.body.items : null;
        if (want) {
          j.items = {};
          for (const [key, v] of Object.entries(want)) if (ITEM.has(key) && int(v, RULES.pack.stack) > 0) j.items[key] = int(v, RULES.pack.stack);
          if (!Object.keys(j.items).length) refuse("bank what?", 400);
        }
        const what = j.items ? Object.entries(j.items).filter(([key]) => (c.pack[key] ?? 0) > 0) : Object.entries(c.pack);
        if (!what.length) refuse("nothing in your pack to bank");
      } else if (kind === "withdraw") {
        if (!Object.keys(waitingOf(c.a)).length) refuse("nothing waits at the counter: withdraw on the Vault's sheet first");
      } else if (kind === "forge" || kind === "cook") {
        const R = RECIPE.get(String(c.body.recipe ?? ""));
        if (!R || R.station !== JOB_STATION[kind]) refuse(kind === "forge" ? "forge what?" : "cook what?", 400);
        const n = Math.max(1, int(c.body.n ?? 1, LIM.craftMax));
        levelGate(c, R.skill, R.level, "this recipe");
        const inputs = R.inputs.map(([key, k]) => [key, k * n]);
        if (!hasAll(c.pack, inputs)) refuse(`you need ${named(inputs)} in your pack`);
        Object.assign(j, { recipe: R.key, n });
      } else if (kind === "exchange") {
        const o = c.body.order && typeof c.body.order === "object" ? c.body.order : {}, what = String(o.do ?? "");
        if (what === "list") {
          const it = ITEM.get(String(o.item ?? "")), n = int(o.n, 1e6), price = digits(o.price);
          if (!it || it.bound) refuse("list what?", 400);
          if (n < 1 || !price || BigInt(price) <= 0n) refuse("a lot needs an amount and a price above zero", 400);
          const held = (await heldOf(c.a, true).catch(() => ({})))[it.key] ?? 0;
          if (held < n) refuse(`your Vault holds ${held} ${it.name}`);
          j.order = { do: "list", item: it.key, id: it.id, n, price };
        } else if (what === "buy" || what === "cancel") {
          const lot = digits(o.lot), price = digits(o.price);
          if (!lot || (what === "buy" && !price)) refuse("which lot?", 400);
          j.order = { do: what, lot, ...(what === "buy" ? { price } : {}) };
        } else refuse("which order?", 400);
      }
      jobs.set(c.a, j);
      keepWork(c.a);
      c.out.job = jobView(j);
    },

    // haggle {station}: a haggle begins at a Barter Row stall's scale: its seed (where the play's marks sit), and the
    // server's clock from now; its `work` there brings the taps, which the server replays (haggleCheck)
    async haggle(c) {
      const st = STATION_BY_ID.get(String(c.body.station ?? ""));
      if (!st || st.kind !== "barter:haggle") refuse("haggle at a stall's scale", 400);
      if (!near(c.here, st.x, st.y, st.r + WORK_PAD)) refuse(`${st.name} is too far away`);
      const seed = Math.round(random() * 1000) / 1000;
      haggles.set(c.a, { stall: st.stall, shop: C.shops.findIndex((s) => s.key === st.stall) + 1, seed, begun: clock(), quality: null, at: null });
      keepWork(c.a);
      c.out.begun = { station: st.id, seed };
    },

    // bartered {tx}: after a citadelBarter (the client's, by the relay or its wallet), its CitadelBartered event from
    // the diamond for this Send ID (read before the act takes the hero's turn: barterRead), once per tx: a barter at the
    // stall of the hero's settled haggle, mined after it and within HAGGLE.ms (the block's own time), wins back the
    // haggle's quality of what was given over the price, as change into the pack (never under the price: no value is
    // made). Only that claims the tx; any other barter is told so and left be
    async bartered(c) {
      const { hash, deal, ts } = c.pre;
      if (q.txClaimed.get(hash)) refuse("that trade is settled already");
      const H = haggles.get(c.a), unit = ITEM.get(HAGGLE.change).value, over = Math.max(0, deal.given - deal.taken);
      const haggle = H && H.at && H.shop === deal.shop && ts >= H.at - HAGGLE.skewMs && ts <= H.at + HAGGLE.ms + HAGGLE.skewMs ? H : null;
      const n = haggle ? Math.min(HAGGLE.maxChange, Math.floor((over * haggle.quality) / unit)) : 0;
      if (haggle) {
        if (!q.claimTx.run(hash, c.a, clock()).changes) refuse("that trade is settled already");
        haggles.delete(c.a); // (one haggle, one barter)
        keepWork(c.a);
        if (n) c.out.items[HAGGLE.change] = addPack(c.a, c.pack, HAGGLE.change, n, true); // (change is never lost)
      }
      c.out.barter = { shop: deal.shop, price: deal.taken, given: deal.given, haggled: haggle ? haggle.quality : null, change: n ? { [HAGGLE.change]: n } : {}, paid: deal.given - n * unit };
    },

    // learn {lesson, drill: true}: learned by doing, a drill finished at that skill's workshop (rooms.js LESSON_AT) in
    // the last WORK_AFTER_MS, one lesson a drill; or {lesson, answers}: its quiz, every answer right
    async learn(c) {
      const id = String(c.body.lesson ?? "");
      const [skill, nth] = id.split(".");
      const L = C.lessons[skill]?.[Number(nth) - 1];
      if (!L) refuse("no such lesson", 400);
      if (c.body.drill) {
        const sid = LESSON_AT[skill], w = worked.get(c.a), done = sid && w?.at.get(sid);
        if (!done || clock() - done > WORK_AFTER_MS || (w.taught?.get(sid) ?? -1) >= done) refuse(`learn it by doing: ${STATION_BY_ID.get(sid)?.verb.toLowerCase() ?? "run the drill"} at ${ROOM_BY_ID.get(STATION_BY_ID.get(sid)?.room)?.name ?? "the guild"} first`, 409, { drill: sid ?? null });
        (w.taught ??= new Map()).set(sid, done);
      } else {
        const answers = Array.isArray(c.body.answers) ? c.body.answers : [];
        const wrong = L.quiz.map((qz, i) => (Number(answers[i]) === qz[2] ? -1 : i)).filter((i) => i >= 0);
        if (wrong.length) refuse("not quite: read it again", 409, { wrong });
      }
      c.out.learned = id;
      c.events.push({ type: "learn", lesson: id });
    },

    async talk(c) {
      const npc = String(c.body.npc ?? "");
      const spots = npcSpots(npc);
      if (!spots.length) refuse("nobody by that name", 400);
      if (!spots.some((s) => near(c.here, s.x, s.y, s.r))) refuse(`${npc} is too far away to hear you`);
      c.out.npc = npc;
      c.events.push({ type: "talk", npc });
    },

    // reach {site}: the client's nudge when it stands at a running quest's spot; where it stands is the server's own
    // (its move frames), and advance() moves the step from that, so this act only has to happen
    async reach() {},

    async meditate(c) {
      const t = clock();
      const id = String(c.body.site ?? "");
      let spot = null;
      if (id === "garden" || id === "citadel-shrine") spot = nearAnchor("garden", c.here.x, c.here.y) ? { id: "citadel-shrine", tier: 1, x: c.here.x, y: c.here.y } : null;
      else {
        const s = SITE_BY_ID.get(id);
        if (s && SHRINE_IDS.has(id)) spot = { ...s, tier: regionTier(s.region) };
        else if (s && NODE_IDS.has(id) && s.skill === "spirit") spot = s;
        if (!s || !spot) refuse("there is no shrine or spirit node there", 400);
        if (!near(c.here, s.x, s.y, LIM.siteReach)) spot = null;
      }
      if (!spot) refuse("come closer to the shrine");
      if (t - (lastMeditate.get(c.a) ?? -Infinity) < LIM.meditateEveryMs) refuse("breathe a little longer first", 429);
      lastMeditate.set(c.a, t);
      const quality = Math.max(0, Math.min(1, fin(c.body.quality) ?? 0));
      const xp = SKILL.get("spirit").actionXp[spot.tier - 1] * (0.5 + 0.5 * quality);
      grant(c, "spirit", xp);
      // whoever built this shrine gets a share (Shrine Builder doubles it, Open Hand adds half)
      const built = builtShrine(spot.id, t);
      if (built && built.by !== c.a) c.builder = { account: built.by, xp: xp * 0.25 };
      c.events.push({ type: "meditate", site: spot.id });
    },

    async build(c) {
      const kind = String(c.body.kind ?? "");
      if (!BUILDS.includes(kind)) refuse("build what?", 400);
      const name = await nameOf(c.a);
      const t = clock();
      const p = c.here;
      const site = c.body.site != null ? SITE_BY_ID.get(String(c.body.site)) : null;
      const pay = (list) => {
        if (!takePack(c.a, c.pack, list)) refuse(`that takes ${named(list)} from your pack`);
        for (const [key, n] of list) c.out.items[key] = (c.out.items[key] ?? 0) - n;
      };
      const outside = () => {
        if (isSafe(p.x, p.y)) refuse("not inside the walls");
        if (waterAt(p.x, p.y) || blockedAt(p.x, p.y)) refuse("not on this ground");
      };
      const put = (s) => {
        W.structures = [...liveStructures(t).filter((x) => x.id !== s.id), s];
        touch("structures");
      };
      if (kind === "campfire") {
        outside();
        pay(RULES.campfire.cost);
        put({ id: `campfire-${c.a}`, kind, x: p.x, y: p.y, by: c.a, name, until: t + RULES.campfire.secs * 1000 });
        grant(c, "spirit", 16);
      } else if (kind === "sign") {
        outside();
        const phrase = String(c.body.phrase ?? "");
        if (!RULES.sign.phrases.includes(phrase)) refuse("a sign says one of the land's phrases", 400);
        put({ id: `sign-${c.a}`, kind, x: p.x, y: p.y, by: c.a, name, until: t + LIM.signMs, phrase });
        grant(c, "spirit", 2);
      } else if (kind === "shrine") {
        const s = site ?? SITES.shrines.find((x) => near(p, x.x, x.y, LIM.siteReach));
        if (!s || !SHRINE_IDS.has(s.id) || isSafe(s.x, s.y)) refuse("shrines rise only at shrine sites outside the walls");
        if (!near(p, s.x, s.y, LIM.siteReach)) refuse("come closer to the shrine site");
        if (builtShrine(s.id, t)) refuse("a shrine already stands here");
        pay(RULES.shrine.cost);
        put({ id: `shrine:${s.id}`, kind, site: s.id, x: s.x, y: s.y, by: c.a, name, until: t + RULES.shrine.secs * 1000 });
        grant(c, "spirit", 120);
      } else if (kind === "bridge") {
        const s = site ?? SITES.bridges.find((x) => near(p, x.x, x.y, LIM.siteReach));
        if (!s || !SITES.bridges.includes(s)) refuse("bridges go at bridge sites");
        if (!near(p, s.x, s.y, LIM.siteReach)) refuse("come closer to the bridge site");
        if (liveStructures(t).some((x) => x.id === `bridge:${s.id}`)) refuse("a bridge already stands here");
        levelGate(c, "bridging", tierLevel(s.tier), `a tier ${s.tier} bridge`);
        const off = 1 + effect(c.h, "bridging", "bridgeCostPct") / 100;
        pay(costOf(RULES.bridge.cost, s.tier).map(([key, n]) => [key, Math.max(1, Math.ceil(n * off))]));
        put({ id: `bridge:${s.id}`, kind, site: s.id, x: s.x, y: s.y, by: c.a, name, until: t + RULES.bridge.secs * 1000 * (1 + effect(c.h, "bridging", "bridgeHoldPct") / 100) });
        grant(c, "bridging", SKILL.get("bridging").actionXp[s.tier - 1] * 5);
      } else if (kind === "waystone") {
        const s = site ?? SITES.waystones.find((x) => near(p, x.x, x.y, LIM.siteReach));
        if (!s || !SITES.waystones.includes(s) || s.id === "citadel-waystone") refuse("waystones are lit at waystone sites");
        if (!near(p, s.x, s.y, LIM.siteReach)) refuse("come closer to the waystone");
        if (c.h.waystones.includes(s.id)) refuse("you have lit this waystone already");
        pay(RULES.waystone.cost.map(([key, n]) => [key, Math.max(1, Math.ceil(n * (1 + effect(c.h, "bridging", "waystoneCostPct") / 100)))]));
        c.h.waystones.push(s.id);
        c.out.waystones = c.h.waystones;
        grant(c, "bridging", 20);
      } else if (kind === "water") {
        const plot = site && SITES.plots.includes(site) ? site : null;
        if (!plot) refuse("water a crop at one of the Meadows' plots", 400);
        if (!inPlot(p, plot)) refuse("come closer to the plot");
        const crop = W.plots[plot.id];
        if (!crop) refuse("nothing grows there yet");
        if (crop.account === c.a) refuse("water someone else's crop: yours grows on its own");
        if (crop.by.includes(c.a) || crop.waters >= 3) refuse("this crop has had its water");
        crop.waters++;
        crop.by.push(c.a);
        touch("plots", plot.id, plotView(crop));
        grant(c, "spirit", 12 * (1 + effect(c.h, "spirit", "giveXpPct") / 100));
        grant(c, "farming", 6 * (1 + effect(c.h, "farming", "waterOthersXpPct") / 100));
      }
      c.events.push({ type: "build", kind });
    },

    async light(c) {
      const b = SITES.beacons.find((x) => x.id === String(c.body.beacon ?? ""));
      if (!b) refuse("no such beacon", 400);
      if (!near(c.here, b.x, b.y, c.body.done ? LIM.beaconHold : LIM.beaconReach)) refuse("come closer to the beacon");
      const t = clock();
      if (!c.body.done) {
        lighting.set(c.a, { beacon: b.id, region: b.region, at: t });
        c.out.wave = { beacon: b.id, secs: RULES.beacon.waveSecs, kills: LIM.beaconKills };
        return;
      }
      const L = lighting.get(c.a);
      if (!L || L.beacon !== b.id || t - L.at > LIM.lightMaxMs) refuse("light the beacon first, then hold it");
      if (t - L.at < RULES.beacon.waveSecs * 1000) refuse("hold the beacon through the wave");
      const kills = (regionKills.get(`${c.a}:${b.region}`) ?? []).filter((k) => k >= L.at).length;
      if (kills < LIM.beaconKills) refuse(`the wave isn't beaten: ${kills} of ${LIM.beaconKills} down`);
      lighting.delete(c.a);
      W.beacons[b.id] = { account: c.a, name: await nameOf(c.a), until: t + RULES.beacon.holdSecs * 1000 * (1 + effect(c.h, "validating", "beaconHoldPct") / 100) };
      touch("beacons", b.id, W.beacons[b.id]);
      c.out.beacon = { id: b.id, ...W.beacons[b.id] };
      c.events.push({ type: "light", region: b.region });
    },

    async purify(c) {
      const region = String(c.body.region ?? "");
      if (!NOISY.includes(region)) refuse("which region?", 400);
      const s = shrineHere(c.here, clock());
      if (!s || s.region !== region) refuse("purify at a shrine in that region");
      const tier = regionTier(region);
      const cost = [[`spirit_${tier}`, 1]];
      if (!takePack(c.a, c.pack, cost)) refuse(`that takes ${named(cost)}`);
      c.out.items[cost[0][0]] = -1;
      setNoise(region, W.noise[region] - RULES.noise.perPurify * (1 + effect(c.h, "warding", "noisePct") / 100));
      grant(c, "spirit", SKILL.get("spirit").actionXp[tier - 1]);
    },

    async die(c) {
      const x = fin(c.body.x);
      const y = fin(c.body.y);
      if (x === null || y === null) refuse("where did you fall?", 400);
      if (!near(c.here, x, y, LIM.dieReach)) refuse("that isn't where you were");
      const t = clock();
      lighting.delete(c.a);
      const items = Object.fromEntries(Object.entries(c.pack).filter(([k, n]) => n > 0 && !ITEM.get(k)?.bound)); // a bound item stays with you
      if (isSafe(x, y) || !Object.keys(items).length) return void (c.out.grave = null); // nothing falls inside the walls
      let killer = null;
      if (c.body.by != null && isPvp(x, y)) {
        const by = Number(c.body.by);
        const hit = (hits.get(c.a) ?? []).filter((h) => t - h.at <= LIM.hitLogMs).find((h) => h.conn === by || h.by === by);
        if (hit) killer = hit.by;
      }
      const id = randomBytes(8).toString("hex");
      const keep = Object.entries(c.pack).filter(([k]) => !(k in items));
      const name = await nameOf(c.a);
      const own = RULES.grave.ownerSecs * 1000;
      q.putGrave.run(id, c.a, name, x, y, JSON.stringify(items), killer, t, t + own, t + own + RULES.grave.publicSecs * 1000);
      q.clearPack.run(c.a);
      for (const k of Object.keys(c.pack)) delete c.pack[k];
      for (const [k, n] of keep) addPack(c.a, c.pack, k, n, true);
      touch("graves");
      c.out.grave = graveView(q.grave.get(id), c.a, t);
      const home = ANCHORS.shrine.at;
      place(c.a, home[0], home[1] + 1, pos.get(c.a)?.conn ?? 0); // you wake at the Shrine of Return: walk on from there
    },

    async loot(c) {
      const g = q.grave.get(String(c.body.grave ?? ""));
      const t = clock();
      if (!g || g.until <= t) refuse("that grave is gone");
      if (!near(c.here, g.x, g.y, LIM.siteReach)) refuse("come closer to the grave");
      if (!mayLoot(g, c.a, t)) refuse("not yet: it is still its owner's", 409, { publicAt: g.public_at });
      const items = JSON.parse(g.items);
      for (const [key, n] of Object.entries(items)) {
        const got = addPack(c.a, c.pack, key, n);
        if (got) c.out.items[key] = (c.out.items[key] ?? 0) + got;
        if (got >= n) delete items[key];
        else items[key] = n - got; // the overflow stays in the grave
      }
      if (Object.keys(items).length) q.graveItems.run(JSON.stringify(items), g.id);
      else q.dropGrave.run(g.id);
      touch("graves");
      c.out.left = items;
    },

    async plant(c) {
      const plot = SITES.plots.find((x) => x.id === String(c.body.plot ?? ""));
      if (!plot) refuse("no such plot", 400);
      if (!inPlot(c.here, plot)) refuse("come closer to the plot");
      const t = clock();
      if (W.plots[plot.id]) refuse("something grows here already");
      if (Object.values(W.plots).some((x) => x && x.account === c.a)) refuse("you tend a plot already: harvest it first");
      let tier = 1;
      if (c.body.item != null) {
        const it = ITEM.get(String(c.body.item));
        if (!it || !/^farming_\d+$/.test(it.key)) refuse("plant a Yield Bloom", 400);
        tier = it.tier;
        levelGate(c, "farming", tierLevel(tier), `a tier ${tier} crop`);
        if (!takePack(c.a, c.pack, [[it.key, 1]])) refuse(`no ${it.name} in your pack`);
        c.out.items[it.key] = -1;
      }
      W.plots[plot.id] = { account: c.a, name: await nameOf(c.a), crop: `farming_${tier}`, tier, plantedAt: t, waters: 0, by: [], growMs: 30 * tier * MIN * (1 + effect(c.h, "farming", "growPct") / 100) };
      touch("plots", plot.id, plotView(W.plots[plot.id]));
      c.out.plot = plotView(W.plots[plot.id]);
    },

    async harvest(c) {
      const plot = SITES.plots.find((x) => x.id === String(c.body.plot ?? ""));
      if (!plot) refuse("no such plot", 400);
      if (!inPlot(c.here, plot)) refuse("come closer to the plot");
      const crop = W.plots[plot.id];
      const t = clock();
      if (!crop || crop.account !== c.a) refuse("that crop isn't yours");
      if (t < ripeAt(crop)) refuse("not ripe yet", 409, { ripeAt: ripeAt(crop) });
      const n = Math.floor((3 + Math.floor(random() * 3)) * (1 + effect(c.h, "farming", "yieldPct") / 100));
      if (!fits(c.pack, [[crop.crop, n]])) refuse("your pack is full: bank at the Vault first");
      c.out.items[crop.crop] = addPack(c.a, c.pack, crop.crop, n);
      grant(c, "farming", SKILL.get("farming").actionXp[crop.tier - 1] * 3);
      if (effect(c.h, "farming", "replant") > 0) Object.assign(crop, { plantedAt: t, waters: 0, by: [] });
      else delete W.plots[plot.id];
      touch("plots", plot.id, plotView(W.plots[plot.id]));
      c.events.push({ type: "gather", skill: "farming", tier: crop.tier, n });
    },

    async travel(c) {
      const to = SITES.waystones.find((x) => x.id === String(c.body.waystone ?? ""));
      if (!to) refuse("no such waystone", 400);
      const lit = (id) => id === "citadel-waystone" || c.h.waystones.includes(id);
      const from = SITES.waystones.find((x) => near(c.here, x.x, x.y, LIM.siteReach));
      if (!from || !lit(from.id)) refuse("stand at a waystone you have lit");
      if (!lit(to.id)) refuse("you haven't lit that waystone yet");
      if (from.id === to.id) refuse("you are there already");
      const cost = RULES.waystone.cost.map(([key, n]) => [key, Math.max(1, Math.ceil(n * (1 + effect(c.h, "bridging", "waystoneCostPct") / 100)))]);
      if (!takePack(c.a, c.pack, cost)) refuse(`travel takes ${named(cost)}`);
      for (const [key, n] of cost) c.out.items[key] = -n;
      place(c.a, to.x, to.y, pos.get(c.a)?.conn ?? 0);
      c.where = pos.get(c.a);
      c.out.to = { id: to.id, x: to.x, y: to.y };
    },

    async quest(c) {
      const Q = QUEST.get(String(c.body.quest ?? ""));
      if (!Q) refuse("no such quest", 400);
      if (!c.body.start) refuse("start: true starts a quest", 400);
      const s = stateOf(c.a, Q);
      if (s && !s.done) refuse("you are on this quest already");
      if (s?.done) refuse(Q.kind === "daily" ? "done for today: it comes back at midnight (UTC)" : "you have done this quest");
      const L = levelsOf(c.h);
      if (Math.max(...Object.values(L)) < Q.level) refuse(`this quest needs a hero of level ${Q.level}`);
      for (const k of Q.after ?? []) {
        const A = QUEST.get(k);
        if (!A || !stateOf(c.a, A)?.done) refuse(`finish ${A?.name ?? k} first`);
      }
      // the XP counts the chain steps start from
      const chainKinds = [...new Set(Q.steps.filter((st) => st.type === "chain" || st.type === "barter").map(chainKindOf))];
      const kinds = chainKinds.length ? await gameKinds(c.a).catch(() => null) : null;
      const day = today();
      const state = { step: 0, counts: Q.steps.map(() => 0), done: false, at: clock(), ...(Q.kind === "daily" ? { day } : {}), chain: Object.fromEntries(chainKinds.map((k) => [k, { day, count: kinds ? (kinds.get(k) ?? 0) : null }])) };
      putQuest(c.a, Q, state);
      c.out.quest[Q.key] = questView(state);
    },
  };

  /** The best tool `account` holds on-chain for `skill` at its level (worn equals banked). */
  async function bestTool(c, skill) {
    const held = await heldOf(c.a).catch(() => ({}));
    let best = null;
    for (const key of Object.keys(held)) {
      const it = ITEM.get(key);
      if (it?.kind === "tool" && it.skill === skill && it.level <= levelIn(c.h, skill) && (!best || it.bonusBps > best.bonusBps)) best = it;
    }
    return best;
  }

  /** The act's bookkeeping after its own checks: quests, owed rewards, the hero, the world frame. */
  async function finish(c, before) {
    payOwed(c);
    advance(c);
    await chainSteps(c);
    putHero(c.a, c.h);
    const L = levelsOf(c.h);
    c.out.levels = L;
    const up = Object.fromEntries(Object.entries(L).filter(([k, v]) => v > before[k]));
    if (Object.keys(up).length) c.out.up = up;
    c.out.pack = packOf(c.a);
    c.out.world = { changed: version !== c.version };
    if (c.out.world.changed) flushWorld();
  }
  const ctx = (a, body = {}) => ({ a, h: hero(a), pack: packOf(a), body, events: [], where: fresh(a), here: fresh(a), version, out: { ok: true, xp: {}, items: {}, quest: {}, world: { changed: false } } });

  /** `bartered`'s chain reads, outside the hero's turn (a receipt may take a while to come): the tx, its barter for this
   *  Send ID from the diamond, and its block's time (ms). */
  async function barterRead(a, body) {
    if (!isHex32(body.tx)) refuse("which transaction?", 400);
    const hash = lc(body.tx);
    if (q.txClaimed.get(hash)) refuse("that trade is settled already");
    const r = await chain.receipt(hash, { timeoutMs: 20_000 });
    if (Number(r?.status) !== 1) refuse("that trade failed: nothing changed hands");
    const diamond = lc(await chain.diamond());
    let deal = null;
    for (const { log: l, ev } of chain.eventsOf(r)) {
      if (ev.name !== "CitadelBartered" || lc(l.address) !== diamond || num(ev.args.account ?? ev.list[0]) !== a) continue;
      deal = { shop: num(ev.args.shop ?? ev.list[1]), given: num(ev.args.given ?? ev.list[7]), taken: num(ev.args.taken ?? ev.list[8]) };
    }
    if (!deal) refuse("no trade of yours in that transaction", 400);
    const secs = await chain.blockTime(num(r.blockNumber)).catch(() => null);
    if (!Number.isFinite(secs)) refuse("the chain can't say when that trade was made: ask again in a moment", 503);
    return { hash, deal, ts: secs * 1000 };
  }
  /** Reads an act needs before it takes the hero's turn (serial): their answer is the act's `c.pre`. */
  const PRE = { bartered: barterRead };

  const buckets = new Map(); // account -> token bucket (acts)
  /** May `account` act now (6 a second, 12 at once)? */
  function allow(a) {
    const t = clock();
    const b = buckets.get(a) ?? { n: LIM.actBurst, at: t };
    buckets.set(a, b);
    if (buckets.size > 20_000) buckets.clear();
    return takeToken(b, t, LIM.actsPerSec, LIM.actBurst);
  }

  /** POST /act: the one Proof of Play door. */
  function act(a, body) {
    const kind = String(body?.act ?? "");
    const fn = Object.hasOwn(ACTS, kind) ? ACTS[kind] : null;
    if (!fn) refuse("which act?", 400);
    const pre = Object.hasOwn(PRE, kind) ? PRE[kind](a, body ?? {}) : null;
    return Promise.resolve(pre).then((p) => serial(a, async () => {
      const c = ctx(a, body);
      c.pre = p;
      if (!NO_PLACE.has(kind) && !c.here) refuse("the server hasn't seen you move in the last few seconds: take a step and try again", 409, { stale: true });
      const before = levelsOf(c.h);
      await fn(c);
      await finish(c, before);
      return c;
    })).then((c) => {
      if (c.builder) track(serial(c.builder.account, () => giveBuilder(c.builder))); // outside this hero's lock: two builders never wait on each other
      return c.out;
    });
  }
  /** A shrine's builder's share of a meditation there. */
  async function giveBuilder({ account, xp }) {
    const c = ctx(account);
    const before = levelsOf(c.h);
    grant(c, "spirit", xp * (1 + effect(c.h, "spirit", "shrineXpPct") / 100) * (1 + effect(c.h, "spirit", "giveXpPct") / 100));
    putHero(account, c.h);
    return before;
  }

  /* ---------- the read ---------- */
  async function view(a) {
    const t = clock();
    const vault = await ready("citadelBank");
    const rules = { ...RULES, server: LIM };
    if (!a) return { me: { account: 0, guest: true }, module: { vault }, save: null, xp: {}, levels: levelsOf(hero(0)), talents: {}, talentPoints: null, pack: {}, quests: {}, held: {}, graves: [], banking: {}, rules, world: worldView(0) };
    const name = await nameOf(a);
    return serial(a, async () => {
      const c = ctx(a);
      const before = levelsOf(c.h);
      await finish(c, before);
      const held = await heldOf(a).catch(() => ({}));
      const wallets = await walletsOf(chain, a).catch(() => []); // the Exchange signs from one of these
      const row = q.save.get(a);
      return {
        me: { account: a, name, wallets, guest: false, points: c.h.points, titles: c.h.titles, waystones: ["citadel-waystone", ...c.h.waystones], owed: c.h.owed },
        module: { vault },
        save: row ? JSON.parse(row.save) : null,
        xp: Object.fromEntries(SKILLS.map((s) => [s.id, c.h.xp[s.id] ?? 0])),
        levels: c.out.levels,
        talents: c.h.talents,
        talentPoints: talentPoints(c.h),
        pack: c.out.pack,
        quests: questsOf(a),
        held,
        graves: q.graves.all(t).filter((g) => g.account === a).map((g) => graveView(g, a, t)),
        banking: bankingOf(a),
        job: jobView(jobs.get(a)), // what its sheet prepared, waiting to be done by hand
        counter: waitingOf(a), // withdrawals waiting at the Vault's counter
        trial: q.trial.get(a)?.ms ?? null, // its best run of the trial (ms)
        rules,
        world: worldView(a),
      };
    });
  }

  /* ---------- saves ---------- */
  function cleanSave(v) {
    if (!v || typeof v !== "object" || Array.isArray(v)) refuse("a save is an object", 400);
    if (jsonBytes(v) > LIM.saveBytes) refuse("the save is too large", 413);
    const [w, hgt] = LAND.size;
    const clamp = (x, hi) => Math.max(0, Math.min(hi, fin(x) ?? 0));
    // an old tab (before a deploy's refresh) still saves first-land positions: they move as the boot move does
    const mv = (p) => (p && isLayout1(fin(p.x) ?? 0, fin(p.y) ?? 0) ? (([x, y]) => ({ ...p, x, y }))(fromLayout1(fin(p.x) ?? 0, fin(p.y) ?? 0)) : p);
    v = mv(v);
    const prefs = v.prefs && typeof v.prefs === "object" && !Array.isArray(v.prefs) && jsonBytes(v.prefs) <= 2048 ? v.prefs : {};
    const waypoints = Array.isArray(v.waypoints)
      ? v.waypoints.slice(0, LIM.waypoints).filter((p) => p && typeof p === "object").map(mv).map((p) => ({ x: clamp(p.x, w), y: clamp(p.y, hgt), name: String(p.name ?? "").replace(/[^\p{L}\p{N} '.,!?-]/gu, "").slice(0, 24) }))
      : [];
    return { v: 1, x: clamp(v.x, w), y: clamp(v.y, hgt), hp: int(v.hp, 1e6), mana: int(v.mana, 1e6), prefs, waypoints };
  }
  function save(a, v) {
    const s = cleanSave(v);
    q.putSave.run(a, JSON.stringify(s), clock());
    return { ok: true, save: s };
  }

  /* ---------- talents ---------- */
  function talent(a, skill, id) {
    return serial(a, async () => {
      const T = TALENT.get(`${skill}.${id}`);
      if (!T) refuse("no such talent", 400);
      const h = hero(a);
      const mine = h.talents[skill] ?? [];
      if (mine.includes(T.talent.id)) refuse("you have that talent");
      if (T.rank > 1) {
        const below = SKILL.get(skill).talents[T.branch].talents.find((x) => x.rank === T.rank - 1);
        if (!mine.includes(below.id)) refuse(`take ${below.name} first`);
      }
      h.talents[skill] = [...mine, T.talent.id];
      const pts = talentPoints(h);
      if (pts.bonus.used > pts.bonus.have) refuse(`${T.talent.name} costs ${T.cost} talent point${T.cost > 1 ? "s" : ""}: ${SKILL.get(skill).name} gives one every ${RULES.talentEvery} levels`);
      putHero(a, h);
      maxHits.delete(a);
      return { ok: true, talents: h.talents, talentPoints: pts };
    });
  }
  function respec(a, skill) {
    return serial(a, async () => {
      const S = SKILL.get(String(skill ?? ""));
      if (!S) refuse("which skill?", 400);
      const p = fresh(a);
      if (!p) refuse("the server hasn't seen you move in the last few seconds: take a step and try again", 409, { stale: true });
      const guild = ANCHORS[`tutor_${S.id}`];
      if (!guild || !atAnchor(`tutor_${S.id}`, p.x, p.y)) refuse(`a respec is done at ${guild?.name ?? "the guild"}`);
      const h = hero(a);
      if (!(h.talents[S.id] ?? []).length) refuse("there is nothing to unlearn");
      const pack = packOf(a);
      if (!takePack(a, pack, RULES.respecCost)) refuse(`a respec costs ${named(RULES.respecCost)} from your pack`);
      h.talents[S.id] = [];
      putHero(a, h);
      maxHits.delete(a);
      return { ok: true, talents: h.talents, talentPoints: talentPoints(h), pack };
    });
  }

  /* ---------- the Vault: banking and withdrawing ---------- */
  function bankingOf(a) {
    const out = {};
    for (const r of q.banksOf.all(a)) for (const [key, n] of Object.entries(JSON.parse(r.items))) out[key] = (out[key] ?? 0) + n;
    return out;
  }
  /** POST /bank: at the Vault, a bank job (the `job` act's) for `items` ({ key: n }), else everything in the pack. The
   *  banking itself waits for the box to be carried to the box wall (bankNow, from `work`). */
  async function bank(a, items) {
    const out = await act(a, { act: "job", job: "bank", ...(items && typeof items === "object" ? { items } : {}) });
    return { ...out, hash: null, banked: {}, refused: {}, banking: bankingOf(a) };
  }
  /** At the Vault's box wall (a bank job's last station): every item of `only` ({ key: n }, else the whole pack) that
   *  today's on-chain caps allow goes to citadelBank; the rest stays. */
  async function bankNow(a, pack, only = null) {
    if (!(await ready("citadelBank"))) refuse("the Vault opens soon: your pack stays with you", 503);
    const ids = [];
    const amounts = [];
    const banked = {};
    const refused = {};
    for (const [key, have] of Object.entries(pack)) {
      const it = ITEM.get(key);
      const n = only ? Math.min(have, only[key] ?? 0) : have;
      if (!it || n <= 0) continue;
      const [done, allowance, cap] = await Promise.all([chain.view("citadelBankedToday", [a, it.id]), chain.view("citadelAllowance", [a, it.id]), capOf(it)]);
      const used = num(done?.length !== undefined ? done[0] : done);
      const left = done?.length > 1 ? num(done[1]) : Math.max(0, cap - used);
      const can = Math.min(n, num(allowance) + left);
      if (can < n) refused[key] = n - can;
      if (can > 0) ids.push(it.id), amounts.push(can), (banked[key] = can);
    }
    if (!ids.length) return { hash: null, banked, refused, banking: bankingOf(a) };
    const batch = "0x" + randomBytes(32).toString("hex");
    // off the pack and into the batch first: a crash between here and the chain leaves a row the start-up settles
    takePack(a, pack, Object.entries(banked));
    q.putBank.run(batch, a, JSON.stringify(banked), null, clock());
    let hash;
    try {
      hash = await chain.send("citadelBank", [a, ids, amounts, batch]); // to its first wallet, else its citadel vault
    } catch (e) {
      if (await chain.view("citadelBatchUsed", [batch]).catch(() => false)) track(settleBank(batch)); // it landed after all
      else {
        q.dropBank.run(batch);
        for (const [key, n] of Object.entries(banked)) addPack(a, pack, key, n, true);
      }
      throw e;
    }
    q.bankHash.run(hash, batch);
    log(`citadel: banking Send ID #${a} ${amounts.reduce((x, y) => x + y, 0)} items (${hash})`);
    track(settleBank(batch));
    return { hash, banked, refused, banking: bankingOf(a) };
  }
  /** A bank call's end: mined, the items are on-chain (the row goes); reverted, they come back to the pack. */
  async function settleBank(batch) {
    const row = q.bankRow.get(batch);
    if (!row) return;
    let ok = null;
    if (row.hash) {
      try {
        const r = await chain.receipt(row.hash);
        ok = Number(r?.status) === 1;
      } catch {}
    }
    if (ok === null) {
      try {
        if (await ready("citadelBatchUsed")) ok = Boolean(await chain.view("citadelBatchUsed", [batch])) || (row.hash ? null : false);
      } catch {}
    }
    if (ok === null) return; // the chain hasn't said: the next start-up asks again
    await serial(row.account, async () => {
      if (!q.bankRow.get(batch)) return;
      q.dropBank.run(batch);
      heldCache.delete(row.account);
      const c = ctx(row.account);
      if (ok) c.events.push({ type: "bank", n: 1 });
      else for (const [key, n] of Object.entries(JSON.parse(row.items))) addPack(row.account, c.pack, key, n, true);
      advance(c);
      putHero(row.account, c.h);
    });
  }
  /** After a client's citadelDeposit: its CitadelDeposited events for this Send ID, from the diamond, to the Vault's
   *  counter (carryOut: the pack, once carried out by hand). */
  function withdrawn(a, tx) {
    if (!isHex32(tx)) refuse("which transaction?", 400);
    const hash = lc(tx);
    return serial(a, async () => {
      if (!(await ready("citadelDeposit"))) refuse("the Vault opens soon", 503);
      if (q.txClaimed.get(hash)) refuse("that withdrawal is at your counter already");
      const r = await chain.receipt(hash, { timeoutMs: 20_000 }); // not mined yet: the client asks again later
      if (Number(r?.status) !== 1) refuse("that transaction failed: nothing left the Vault");
      const diamond = lc(await chain.diamond());
      const got = {};
      for (const { log: l, ev } of chain.eventsOf(r)) {
        if (ev.name !== "CitadelDeposited" || lc(l.address) !== diamond) continue;
        if (num(ev.args.account ?? ev.list[0]) !== a) continue;
        const ids = [...(ev.args.ids ?? ev.list[1])];
        const amounts = [...(ev.args.amounts ?? ev.list[2])];
        ids.forEach((id, i) => {
          const it = ITEM_ID.get(num(id));
          if (it) got[it.key] = (got[it.key] ?? 0) + num(amounts[i]);
        });
      }
      if (!Object.keys(got).length) refuse("no withdrawal of yours in that transaction", 400);
      // claimed only now, and only by the hero whose deposit it was: nobody can spend someone else's hash first; it
      // waits at the Vault's counter (burned on-chain already: never lost here) for a run through the Vault to carry it
      // out to the pack (`work` at the box wall)
      db.exec("BEGIN");
      try {
        if (!q.claimTx.run(hash, a, clock()).changes) refuse("that withdrawal is at your counter already");
        q.putWaiting.run(hash, a, JSON.stringify(got), clock());
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      heldCache.delete(a);
      return { ok: true, items: got, waiting: waitingOf(a), pack: packOf(a) };
    });
  }

  /* ---------- XP and quests to the chain, in the background ---------- */
  const syncDue = new Set();
  const lastTx = new Map(); // account -> ms
  const syncing = new Set();
  for (const r of q.queued.all()) syncDue.add(num(r.account));
  for (const r of q.heroes.all()) {
    const d = JSON.parse(r.data);
    if (Object.entries(d.xp ?? {}).some(([s, v]) => v > (d.synced?.xp?.[s] ?? 0))) syncDue.add(num(r.account));
  }
  /** One transaction for `account` if it is due (a finished quest first, then its unrecorded XP). */
  async function syncOne(a) {
    const t = clock();
    if (syncing.has(a) || t - (lastTx.get(a) ?? -Infinity) < LIM.syncEveryMs) return false;
    syncing.add(a);
    try {
      const next = q.nextQuest.get(a);
      if (next) {
        if (!(await ready("citadelQuest"))) return false;
        lastTx.set(a, t);
        try {
          await chain.send("citadelQuest", [a, next.quest]);
          q.dropQuest.run(next.id);
        } catch (e) {
          // a refusal (a repeat) never changes; a hiccup gets five tries
          if ((e.status >= 400 && e.status < 500) || next.tries >= 4) q.dropQuest.run(next.id);
          else q.tryQuest.run(next.id);
          log(`citadel: citadelQuest for #${a} (${next.quest}): ${e.message}`);
        }
        return true;
      }
      if (!(await ready("citadelRecordXp"))) return false;
      const h = hero(a);
      const day = utcDay(t);
      const apply = (pend) => serial(a, async () => {
        const h2 = hero(a);
        h2.synced = { xp: { ...h2.synced.xp }, day: pend.day, sent: h2.synced.day === pend.day ? { ...h2.synced.sent } : {} };
        pend.skills.forEach((i, k) => {
          const s2 = SKILLS[i].id;
          h2.synced.xp[s2] = (h2.synced.xp[s2] ?? 0) + pend.amounts[k];
          h2.synced.sent[s2] = (h2.synced.sent[s2] ?? 0) + pend.amounts[k];
        });
        delete h2.pendingXp;
        putHero(a, h2);
      });
      if (h.pendingXp) {
        const pend = h.pendingXp;
        const used = await chain.view("citadelBatchUsed", [pend.batch]).catch(() => null);
        if (used === null) return false;
        if (used) return (await apply(pend), true);
        lastTx.set(a, t);
        try {
          const hash = await chain.send("citadelRecordXp", [a, pend.skills, pend.amounts, pend.batch]);
          const r = await chain.receipt(hash).catch(() => null);
          if (Number(r?.status) === 1) await apply(pend);
        } catch (e) {
          if (e.status >= 400 && e.status < 500) await serial(a, async () => { const h2 = hero(a); delete h2.pendingXp; putHero(a, h2); }); // refused for good
          log(`citadel: citadelRecordXp for #${a}: ${e.message}`);
        }
        return true;
      }
      const sent = h.synced.day === day ? h.synced.sent : {};
      const skills = [];
      const amounts = [];
      for (const S of SKILLS) {
        const owe = (h.xp[S.id] ?? 0) - (h.synced.xp[S.id] ?? 0);
        const can = Math.min(owe, RULES.xpPerDayCap - (sent[S.id] ?? 0));
        if (can > 0) skills.push(S.index), amounts.push(can);
      }
      if (!skills.length) {
        syncDue.delete(a);
        return false;
      }
      lastTx.set(a, t);
      const pend = { batch: "0x" + randomBytes(32).toString("hex"), skills, amounts, day };
      await serial(a, async () => { const h2 = hero(a); h2.pendingXp = pend; putHero(a, h2); }); // kept before it goes
      const hash = await chain.send("citadelRecordXp", [a, skills, amounts, pend.batch]);
      const r = await chain.receipt(hash).catch(() => null);
      if (Number(r?.status) === 1) await apply(pend);
      return true;
    } finally {
      syncing.delete(a);
    }
  }
  /** Every account that owes the chain something, a few at a time. */
  async function sync() {
    const due = [...syncDue].slice(0, 20);
    for (const a of due) await syncOne(a).catch((e) => log(`citadel: sync #${a}: ${e.message}`));
  }

  /* ---------- the Hall of Legends: the trial's best runs (fastest first), total level, quest points, Vault worth ---------- */
  let legendsCache = null;
  async function legends() {
    const t = clock();
    if (legendsCache && t - legendsCache.at < LIM.legendsMs) return legendsCache.body;
    const names = new Map();
    const nm = async (a) => (names.has(a) ? names.get(a) : (names.set(a, await nameOf(a)), names.get(a)));
    const row = async (a, v) => ({ account: a, name: await nm(a), value: v });
    const level = await Promise.all(q.topTotal.all(50).map((r) => row(num(r.account), num(r.total))));
    const points = await Promise.all(q.topPoints.all(50).map((r) => row(num(r.account), num(r.points))));
    let worth = [];
    if (await ready("citadelHeldOf")) {
      const list = [];
      for (const r of q.topTotal.all(LIM.legendsWorth)) {
        const held = await heldOf(num(r.account)).catch(() => ({}));
        const v = Object.entries(held).reduce((x, [key, n]) => x + n * (ITEM.get(key)?.value ?? 0), 0);
        if (v > 0) list.push([num(r.account), v]);
      }
      list.sort((x, y) => y[1] - x[1]);
      worth = await Promise.all(list.slice(0, 50).map(([a, v]) => row(a, v)));
    }
    const trial = await Promise.all(q.topTrial.all(50).map((r) => row(num(r.account), num(r.ms))));
    const body = { at: t, trial, level, points, quests: points, worth }; // (the client reads quests; points kept for older pages)
    legendsCache = { at: t, body };
    return body;
  }

  /* ---------- room citadel: positions, the rim's PvP check, the world frames ---------- */
  const maxHits = new Map(); // account -> { at, max }
  const refreshing = new Set();
  /** The hardest a hero can hit: its on-chain realm stats, the citadel gear it holds and may wear, its levels, a crit. */
  async function maxHitOf(a) {
    const h = hero(a);
    const L = levelsOf(h);
    const [ch, held] = await Promise.all([realm?.onChain ? realm.onChain(a).catch(() => null) : null, heldOf(a).catch(() => ({}))]);
    const st = ch?.stats ?? {};
    const best = {}; // slot -> { atk, mag }
    for (const key of Object.keys(held)) {
      const it = ITEM.get(key);
      if (!it || !it.slot || it.level > (L[it.skill] ?? 1)) continue;
      const b = (best[it.slot] ??= { atk: 0, mag: 0 });
      b.atk = Math.max(b.atk, it.stats.atk);
      b.mag = Math.max(b.mag, it.stats.mag);
    }
    const gear = Object.values(best).reduce((x, b) => ({ atk: x.atk + b.atk, mag: x.mag + b.mag }), { atk: 0, mag: 0 });
    const per = RULES.combat.perLevel;
    const atk = num(st.atk) + gear.atk + L.attack * per.atk;
    const mag = (num(st.mag) + gear.mag + L.magic * per.mag) * (1 + effect(h, "magic", "magPct") / 100);
    const power = Math.max(atk, mag);
    return Math.ceil(power * 1.1 * RULES.combat.critMult * (1 + effect(h, "attack", "ripostePct") / 100)) + 5; // + the swing's own roll
  }
  function refreshMaxHit(a) {
    if (!a || refreshing.has(a)) return;
    refreshing.add(a);
    track(
      maxHitOf(a)
        .then((max) => maxHits.set(a, { at: clock(), max }))
        .finally(() => refreshing.delete(a)),
    );
  }
  /** A `hit` frame passes only between two heroes on the rim, within 4 tiles, at most the attacker's max hit. */
  const lastHit = new Map(); // attacker account -> ms of its last hero hit
  function hitOk(conn, p) {
    const t = clock();
    const a = conn.account;
    const target = realm?.connOf?.("citadel", Number(p.to));
    const b = target && !target.guest ? target.account : 0;
    if (!a || !b || a === b) return false;
    const pa = fresh(a);
    const pb = fresh(b);
    if (!pa || !pb || !isPvp(pa.x, pa.y) || !isPvp(pb.x, pb.y) || Math.hypot(pa.x - pb.x, pa.y - pb.y) > LIM.pvpReach) return false;
    const dmg = fin(p.dmg);
    const cap = maxHits.get(a);
    if (!cap || t - cap.at > MIN) refreshMaxHit(a);
    if (dmg === null || dmg < 0 || !cap || dmg > cap.max) return false;
    if (t - (lastHit.get(a) ?? -Infinity) < LIM.pvpHitMs) return false; // no faster than a hero swings, however many sockets
    const recent = (hits.get(b) ?? []).filter((x) => x.by === a && t - x.at <= 1000).reduce((s2, x) => s2 + (x.dmg ?? 0), 0);
    if (recent + dmg > cap.max * LIM.pvpBurst) return false;
    lastHit.set(a, t);
    const log_ = (hits.get(b) ?? []).filter((x) => t - x.at <= LIM.hitLogMs);
    log_.push({ by: a, conn: conn.id, at: t, dmg });
    hits.set(b, log_.slice(-20));
    return true;
  }
  const lastReach = new Map(); // account -> ms (a reach step is looked at once a second from moves)
  function onMove(conn, p) {
    const x = fin(p.x);
    const y = fin(p.z ?? p.y);
    if (x === null || y === null || !conn.account) return;
    const ok = moveOk(conn.account, x, y);
    if (!ok) return; // not where a hero could be: the last good position stands
    const was = pos.get(conn.account);
    place(conn.account, x, y, conn.id, ok === "jump" ? clock() + LIM.jumpHoldMs : was?.hold ?? 0);
    const t = clock();
    if (t - (lastReach.get(conn.account) ?? 0) < 1000) return;
    lastReach.set(conn.account, t);
    const a = conn.account;
    if (!q.active.all(a).some((r) => QUEST.get(r.quest)?.steps[JSON.parse(r.state).step]?.type === "reach")) return;
    track(
      serial(a, async () => {
        const c = ctx(a);
        advance(c);
        putHero(a, c.h);
      }),
    );
  }
  realm?.hook?.("citadel", {
    join(conn) {
      if (!conn.guest) refreshMaxHit(conn.account), pets?.warm(conn.account);
    },
    frame(conn, e, p) {
      if (e === "move") onMove(conn, p);
      if (e === "hit") return hitOk(conn, p) && (queueMicrotask(() => petBack(conn, p)), true); // (the pet answers after the blow goes out)
      return true;
    },
  });
  /**
   * A blow on the rim that passed: the one hit has a pet, so (once its cooldown) the pet hits back at the attacker, the
   * same for every pet (pets/rules.js). Everyone in the room is told (the pet's lunge drawn by all); the attacker's page
   * takes it through its own health, never to 0.
   */
  function petBack(conn, p) {
    const target = realm?.connOf?.("citadel", Number(p.to));
    const dmg = target && !target.guest ? pets?.pvp(target.account) : 0;
    if (dmg) realm.toRoom("citadel", { e: "pet", p: { owner: target.id, to: conn.id, dmg } });
  }

  /* ---------- start, stop ---------- */
  let tickTimer = null;
  let syncTimer = null;
  return {
    ready,
    view,
    act,
    allow,
    save,
    talent,
    respec,
    bank,
    withdrawn,
    legends,
    worldView,
    flushWorld,
    tick,
    sync,
    syncOne,
    heldOf,
    maxHitOf,
    place,
    where: (a) => pos.get(a) ?? null, // tests: where the server sees a hero
    fresh,
    packOf,
    hero,
    putHero,
    addPack: (a, key, n) => addPack(a, packOf(a), key, n),
    W,
    q,
    catalogue: C,
    /** Waits for every bank receipt, chain sync and max-hit read in flight. */
    async idle() {
      while (bg.size) await Promise.all([...bg]);
    },
    start() {
      tick();
      for (const r of q.allBanks.all()) track(settleBank(r.batch));
      tickTimer = setInterval(tick, MIN);
      syncTimer = setInterval(() => track(sync()), 5000);
      tickTimer.unref?.();
      syncTimer.unref?.();
    },
    stop() {
      clearInterval(tickTimer);
      clearInterval(syncTimer);
      clearTimeout(flushTimer);
      flushTimer = null;
    },
  };
}

/** Handles /api/rh/meta/citadel[...]; false for any other path. `m` is one net's meta half, `who` the caller. */
export async function citadelRoute(m, req, res, url, who) {
  const p = url.pathname;
  if (p !== "/api/rh/meta/citadel" && !p.startsWith("/api/rh/meta/citadel/")) return false;
  const K = m.citadel;
  if (!K) fail(503, "the Sendlands aren't open on this chain yet");
  const ok = (body) => sendJson(res, 200, body);
  const key = who.account ? `a${who.account}` : ipTag(req);
  if (!m.limit(`citadel:${key}`, 240, MIN)) fail(429, "slow down");

  if (req.method === "GET") {
    if (p === "/api/rh/meta/citadel") return ok(await K.view(who.account));
    if (p === "/api/rh/meta/citadel/world") return ok(K.worldView(who.account));
    if (p === "/api/rh/meta/citadel/legends") return ok(await K.legends());
    fail(404, "not found");
  }
  if (req.method !== "POST") fail(405, "method not allowed");
  if (!who.account) fail(401, "this needs a Send ID: get one at the ID Office (one transaction)", { needAccount: true, ok: false });
  if (who.readOnly) fail(403, "this Send ID is read-only for now", { ok: false });
  const a = who.account;
  if (!K.allow(a)) fail(429, "slow down", { ok: false });
  const body = await readBody(req, CITADEL_LIMITS.bodyBytes);
  if (p === "/api/rh/meta/citadel/save") return ok(K.save(a, body.save));
  if (p === "/api/rh/meta/citadel/act") return ok(await K.act(a, body));
  if (p === "/api/rh/meta/citadel/bank") return ok(await K.bank(a, body.items));
  if (p === "/api/rh/meta/citadel/withdrawn") return ok(await K.withdrawn(a, body.tx));
  if (p === "/api/rh/meta/citadel/talent") return ok(await K.talent(a, String(body.skill ?? ""), String(body.talent ?? "")));
  if (p === "/api/rh/meta/citadel/respec") return ok(await K.respec(a, body.skill));
  fail(404, "not found");
}
