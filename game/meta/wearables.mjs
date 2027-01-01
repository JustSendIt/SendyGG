/**
 * Wearables: the server half (contracts/sendlings/WEARABLES.md).
 *
 * Gifts: the first time a Send ID comes back to the world while a gift is open, the operator gives it the gift
 * (wearablesGive: one copy of the gift's wardrobe piece, to its first linked wallet, else its vault; once per Send ID,
 * the chain refuses a second). world.mjs calls `welcome(account)` as a signed-in player joins; whatever lands is told to
 * them on the world socket ({ t: "gift", gifts: [{ giftId, typeId, name }] }) and the client puts it in the wardrobe's
 * "new" tray (meta/sendlings/panel.js). An earned gift is never given that way: the Sendmas Wrap (gift 1, SENDMAS below)
 * is given only to a Send ID that opened all 25 presents of Sendy's Present Hunt.
 *
 * Map finds (game/meta/finds.json): thirteen gifts more, each given only to a Send ID found at its own spot (the world
 * socket's position, within the doc's reach; or anywhere in a region, the Holo Moon's), once.
 *
 *   GET /api/rh/meta/wearables              the gifts and whether your Send ID got each; your Sendmas Wrap count; the
 *                                           map finds (their hints, and which you found)
 *   POST /api/rh/meta/wearables/find {find} picks map find `find` up for your Send ID if you are at its spot now
 *   GET /api/rh/meta/wearables/<id>.json    ERC-1155 metadata for wearable <id> (64 hex digits, as the diamond's `uri`
 *                                           says, or decimal): name, description, image and attributes, from the
 *                                           catalogue and the wardrobe manifest; a Season Hall item from its season's
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { MIN, fail, ipTag, readBody, sendJson } from "../sendrh/util.mjs";

const num = (v) => Number(v ?? 0);

/**
 * The Sendmas Wrap is earned (the owner, 2026-12-12: "they should have to collect all 25, but can collect them whenever
 * leading up to Dec 25th"; 2026-12-25: until the end of the year): a Send ID gets gift 1 once it has opened all 25 presents of the 2026 hunt (presents.mjs). Any
 * present that has appeared can be opened on any later day until the hunt ends, so a player who joins late catches up.
 * The chain is the record (presentsOf's bit per day): nothing is kept here. It is given as the 25th present opens
 * (index.mjs: presents' onOpen); one that didn't land is tried again when the player comes back or opens their wardrobe.
 * (Until 2026-12-12 it took a day of play on each of the 25 days. Who got the wrap as a welcome gift on Dec 1 keeps it.)
 */
export const SENDMAS = { id: "sendmas", giftId: 1, typeId: 355, hunt: 1, days: 25 };
/**
 * The New Year Hunt's prize (the owner, 2026-12-31: "anyone who finds all of them gets a special wearable that is super
 * rare"): gift 15, the Legendary 2027 Firework Wings, once a Send ID has all 14 pieces of the 2027 hunt (its presents open
 * on any day until January ends). Given exactly as the Sendmas Wrap is.
 */
export const NEWYEAR = { id: "newyear", giftId: 15, typeId: 470, hunt: 2, days: 14 };
/** Each hunt's prize, by the hunt's number on the chain. */
export const PRIZES = [SENDMAS, NEWYEAR];
/**
 * A Send ID's count from its hunt `mask` (a bit per present opened) on hunt day `day` (0 before it, one past its last
 * after it): days[i] for day i + 1's present; count of `of` (25); today (today's is open); waiting (presents out now and
 * not opened yet); done (all of them); open (it can still be finished).
 */
export function sendmasProgress(mask, day, of = SENDMAS.days) {
  const days = Array.from({ length: of }, (_, i) => Boolean(mask & (1 << i)));
  const count = days.filter(Boolean).length;
  const live = day >= 1 && day <= of;
  const done = count === of;
  return { day, of, count, days, today: live && days[day - 1], waiting: live ? days.slice(0, day).filter((d) => !d).length : 0, done, open: live && !done };
}
const TIERS = ["common", "uncommon", "rare", "epic", "legendary", "cosmic"];
/** What a worn piece adds to the one skill it raises (contracts/sendlings/SENDLINGSTATS.md): by tier, a Season item by
 *  its rarity (LibSendlingStats.boostOfTier and boostOfShine). */
const TIER_BOOST = [1, 2, 3, 5, 8, 13];
const SEASON_BOOST = { common: 1, uncommon: 2, rare: 3, epic: 5, legendary: 8 };
const skillAttrs = (skill, boost) => (skill ? [{ trait_type: "Skill", value: skill.charAt(0).toUpperCase() + skill.slice(1) }, { trait_type: "Skill boost", value: boost, display_type: "boost_number" }] : []);
const SLOT_NAMES = { body: "Body", face: "Face", eyes: "Eyes", head: "Head", handLeft: "Left hand", hand: "Either hand", handRight: "Right hand", back: "Back", trail: "Trail", pet: "Pet", wrap: "Vehicle wrap", feet: "Feet" };
const WARDROBE_BASE = (4n << 248n) | (1n << 200n);
const LOW = (1n << 200n) - 1n;

/**
 * @param o.chain   the net's SendRH chain (view, send, has, deployed)
 * @param o.pieces  wardrobe type id → { name, tier } (the catalogue)
 * @param o.presents presents.mjs createPresents (what a Send ID opened: the hunts' prizes), or null for none
 * @param o.finds   game/meta/finds.json (the map finds), or null for none
 * @param o.where   account → { region, p: [x, y, z] } where its world socket is now, or null
 */
// twins: { id: [x, y, z] } (public/meta/universe-twins.json `finds`): a find's spot in Sendy Universe (meta/worlds.js)
export function createWearables({ chain, pieces, presents = null, finds = null, twins = {}, where = () => null, clock = Date.now, log = () => {} }) {
  const FINDS = new Map((finds?.finds ?? []).map((f) => [f.id, f]));
  const findGift = new Set([...FINDS.values()].map((f) => f.giftId));
  const done = new Set(); // Send IDs that hold every open gift (this run's memory: the chain is the record)
  const busy = new Map(); // account -> Promise (one welcome at a time per Send ID)
  let deployed = null; // { at, ok }
  let tell = () => {}; // (account, msg) => void: world.mjs attaches its sockets
  async function ready() {
    const t = clock();
    if (deployed && t - deployed.at < MIN) return deployed.ok;
    let ok = false;
    try {
      ok = chain.has("wearablesGive") && (await chain.deployed("wearablesGiftOf"));
    } catch {}
    deployed = { at: t, ok };
    return ok;
  }
  /** Every gift: [{ giftId, typeId, name, start, end, open, got, earned }] for `account` (got false for none). */
  async function gifts(account = 0) {
    const n = num(await chain.view("wearablesGifts"));
    const now = Math.floor(clock() / 1000);
    const out = [];
    for (let giftId = 1; giftId <= n; giftId++) {
      const r = await chain.view("wearablesGiftOf", [giftId, account]);
      const g = r.gift ?? r[0], got = Boolean(r.got ?? r[1]);
      const typeId = num(g.typeId ?? g[0]), start = num(g.start ?? g[1]), end = num(g.end ?? g[2]);
      out.push({ giftId, typeId, name: pieces.get(typeId)?.name ?? `Piece #${typeId}`, start, end, open: now >= start && (!end || now < end), got, earned: PRIZES.some((p) => p.giftId === giftId) || findGift.has(giftId) });
    }
    return out;
  }
  /** Gives `account` every open gift it hasn't got yet, but an earned one; returns what landed ([] for nothing). */
  async function welcome(account) {
    if (!(account > 0)) return [];
    sendmas(account).catch((e) => log(`wearables: the hunt's prize for Send ID #${account}: ${e.message}`)); // (one that didn't land)
    if (done.has(account)) return [];
    const prev = busy.get(account);
    if (prev) return prev.then(() => []);
    const run = (async () => {
      if (!(await ready())) return [];
      const given = [];
      for (const g of await gifts(account)) {
        if (!g.open || g.got || g.earned) continue;
        try {
          const hash = await chain.send("wearablesGive", [account, g.giftId]);
          log(`wearables: Send ID #${account} got gift ${g.giftId}: ${g.name} (${hash})`);
          given.push({ giftId: g.giftId, typeId: g.typeId, name: g.name });
        } catch (e) {
          if (e?.refusal?.name === "WearablesAlreadyGiven") continue;
          log(`wearables: gift ${g.giftId} for Send ID #${account} didn't land: ${e?.refusal?.name ?? e?.message ?? e}`);
          return given; // (tried again the next time they come back)
        }
      }
      done.add(account);
      return given;
    })();
    busy.set(account, run);
    try {
      return await run;
    } finally {
      busy.delete(account);
    }
  }

  // --- the hunts' prizes (PRIZES: the Sendmas Wrap, the 2027 Firework Wings) ------------------------------------------
  const wrapped = new Map(); // `${giftId}:${account}` -> Promise of its prize landing (this run's memory: the chain refuses a second)
  const retryAt = new Map(); // the same key -> ms: one that didn't land is tried again after 10 minutes
  /** Gives `account` hunt `P`'s prize (all its presents are open), once. */
  function givePrize(P, account) {
    const key = `${P.giftId}:${account}`;
    if (wrapped.has(key) || (retryAt.get(key) ?? 0) > clock()) return wrapped.get(key) ?? Promise.resolve();
    const name = pieces.get(P.typeId)?.name ?? "prize";
    const run = (async () => {
      try {
        const hash = await chain.send("wearablesGive", [account, P.giftId]);
        log(`wearables: Send ID #${account} opened all ${P.days} presents and got the ${name} (${hash})`);
        tell(account, { t: "gift", gifts: [{ giftId: P.giftId, typeId: P.typeId, name }], [P.id]: true });
      } catch (e) {
        if (e?.refusal?.name === "WearablesAlreadyGiven") return;
        wrapped.delete(key);
        retryAt.set(key, clock() + 10 * MIN);
        log(`wearables: the ${name} for Send ID #${account} didn't land: ${e?.refusal?.name ?? e?.message ?? e}`);
      }
    })();
    wrapped.set(key, run);
    return run;
  }
  /**
   * `account`'s presents towards the running hunt's prize (sendmasProgress), which hunt it is (`id`), the prize's gift and
   * type, and when the hunt ends (ms); all of them in: it is given. null while no hunt with a prize runs.
   */
  async function sendmas(account = 0) {
    if (!presents || !(await ready()) || !(await presents.ready())) return null;
    const h = await presents.hunt();
    const P = PRIZES.find((x) => x.hunt === h.hunt);
    if (!P) return null;
    const p = sendmasProgress(account > 0 ? (await presents.mine(account)).mask : 0, presents.dayNow(h), P.days);
    if (p.done) givePrize(P, account);
    const next = p.day < P.days && !p.done ? (h.start + p.day * 86_400) * 1000 : null; // (when the next day's present appears)
    return { id: P.id, giftId: P.giftId, typeId: P.typeId, ...p, next, ends: presents.endsAt(h) * 1000 };
  }
  // --- map finds (finds.json) ---------------------------------------------------------------------------------------
  /** The map finds as a player sees them: each one's hint and spot (its marker's), and `got` for `account`'s. */
  async function findsOf(account = 0) {
    const got = new Map((await gifts(account)).map((g) => [g.giftId, g.got]));
    return [...FINDS.values()].map((f) => ({ id: f.id, typeId: f.typeId, name: pieces.get(f.typeId)?.name ?? `Piece #${f.typeId}`, where: f.where, hint: f.hint, ...(f.region ? { region: f.region } : { x: f.x, y: f.y ?? null, z: f.z, ...(twins[f.id] ? { u: twins[f.id] } : {}) }), ...(f.tree ? { tree: true } : {}), got: Boolean(got.get(f.giftId)) }));
  }
  /** Is `account` at find `f`'s spot now (its region's, for one found anywhere in a region)? */
  function atSpot(account, f) {
    const at = where(account);
    if (!at) return false;
    if (f.region) return at.region === f.region;
    const p = at.p ?? [];
    const near = (x, y, z) => Math.hypot(num(p[0]) - x, num(p[2]) - z) <= (finds.reach ?? 10) && (y === null || y === undefined || Math.abs(num(p[1]) - y) <= (finds.reachY ?? 10));
    const tw = twins[f.id];
    return near(f.x, f.y, f.z) || Boolean(tw && near(tw[0], f.y == null ? null : tw[1], tw[2])); // (either world's spot)
  }
  /** Picks find `id` up for `account` (the operator's wearablesGive): { typeId, name }; refuses away from its spot. */
  async function pickUp(account, id) {
    const f = FINDS.get(id);
    if (!f) fail(404, "no such find");
    if (!(await ready())) fail(503, "Wearables aren't on this chain yet");
    if (!atSpot(account, f)) fail(409, f.region ? `you find it at ${f.where}: go there first` : `it isn't here: ${f.hint}`, { away: true });
    const name = pieces.get(f.typeId)?.name ?? `Piece #${f.typeId}`;
    try {
      const hash = await chain.send("wearablesGive", [account, f.giftId]);
      log(`wearables: Send ID #${account} found ${name} at ${f.where} (${hash})`);
    } catch (e) {
      if (e?.refusal?.name === "WearablesAlreadyGiven") fail(409, `you found the ${name} already: it's in your wardrobe`, { already: true });
      throw e;
    }
    return { find: id, typeId: f.typeId, name };
  }
  return {
    ready,
    gifts,
    welcome,
    pieces,
    sendmas,
    finds: findsOf,
    pickUp,
    /** world.mjs: how a Send ID is told ({ t: "gift" } as the wrap lands). */
    attach(o) {
      tell = (account, msg) => {
        try {
          o.toAccount(account, msg);
        } catch {}
      };
    },
  };
}

// --- ERC-1155 metadata ------------------------------------------------------------------------------------------------
let catalogue = null;
/** The wardrobe catalogue and manifest, and the season catalogues, read once. */
function load(root) {
  if (catalogue) return catalogue;
  const read = (...p) => JSON.parse(readFileSync(path.join(root, ...p), "utf8"));
  const fits = new Map(read("lib", "seeds", "wardrobe-catalogue.json").fits.map((t) => [t.id, t]));
  const skills = read("lib", "seeds", "wardrobe-skills.json"); // the skill each type raises (lib/seeds/sendlingStats.ts sets it on chain)
  const man = read("game", "public", "models", "wardrobe", "manifest.json").items ?? {};
  const seasons = new Map();
  try {
    for (const k of Object.keys(read("game", "public", "meta", "seasons", "index.json").seasons ?? {})) seasons.set(Number(k), read("game", "public", "meta", "seasons", `${k}.json`));
  } catch {}
  return (catalogue = { fits, man, seasons, skills });
}

/** ERC-1155 metadata JSON for ledger id `id` (a BigInt), or null when it is no wearable the catalogues know. */
export function wearableMeta(root, id, origin = "") {
  const { fits, man, seasons, skills } = load(root);
  const abs = (p) => (p ? `${origin}/${String(p).replace(/^\//, "")}` : undefined);
  if ((id & ~LOW) === WARDROBE_BASE) {
    const typeId = Number(id & LOW), t = fits.get(typeId), m = man[String(typeId)];
    if (!t) return null;
    const wrap = t.slot === "wrap";
    return {
      name: t.name,
      description: wrap
        ? `${t.name}: a Vehicle wrap for your Sendling in Sendy Universe. Put it in the Vehicle wrap slot and every vehicle your Sendling rides wears it.`
        : `${t.name}: a ${TIERS[t.tier] ?? "common"} wardrobe piece for your Sendling in Sendy Universe.`,
      image: abs(m?.icon),
      external_url: origin ? `${origin}/world` : undefined,
      attributes: [
        { trait_type: "Slot", value: SLOT_NAMES[t.slot] ?? t.slot },
        { trait_type: "Tier", value: TIERS[t.tier] ?? String(t.tier) },
        { trait_type: "Max supply", value: t.maxSupply, display_type: "number" },
        ...["Energy", "Grit", "Moxie", "Brains"].map((k, i) => ({ trait_type: k, value: t.mods?.[i] ?? 0, display_type: "number" })),
        ...skillAttrs(skills.types[String(typeId)] ?? skills.bySlot[t.slot], TIER_BOOST[t.tier] ?? 1),
        ...(t.element ? [{ trait_type: "Element", value: t.element[0].toUpperCase() + t.element.slice(1) }] : []),
        ...(t.event ? [{ trait_type: "From", value: t.id === SENDMAS.typeId ? "Sendmas: opened all 25 presents, Dec 1–25" : ({ christmas: "Sendy's Present Hunt", newyear: "The New Year Hunt, January 2027", "newyear-all": "The New Year Hunt: found all 14 pieces, January 2027", sunken: "Sunken Treasure", gift: "A gift", element: "An element set: every Sendling's holder gets its element's" }[t.event] ?? t.event) }] : []),
      ],
    };
  }
  if (id >> 248n === 9n) {
    const itemId = Number(id & ((1n << 248n) - 1n)), season = itemId >>> 16, week = (itemId >>> 8) & 0xff;
    const e = seasons.get(season)?.items?.[String(itemId)];
    if (!e) return null;
    return {
      name: e.name,
      description: `${e.name}: a Season ${season} item from Season Hall in Sendy Universe (week ${week}).`,
      image: abs(e.icon),
      external_url: origin ? `${origin}/season` : undefined,
      attributes: [
        { trait_type: "Season", value: season, display_type: "number" },
        { trait_type: "Week", value: week, display_type: "number" },
        { trait_type: "Rarity", value: e.rarity ?? "common" },
        ...skillAttrs({ head: "magic", face: "warding", eyes: "warding", back: "bridging", trail: "spirit" }[e.slot] ?? "spirit", SEASON_BOOST[e.rarity ?? "common"] ?? 1),
      ],
    };
  }
  return null;
}

/** Handles /api/rh/meta/wearables[/<id>.json]; false for any other path. `m` is one net's meta half, `who` the caller. */
export async function wearablesRoute(m, req, res, url, who) {
  const id = /^\/api\/rh\/meta\/wearables\/(0x)?([0-9a-fA-F]{64}|[0-9]{1,78})\.json$/.exec(url.pathname);
  if (id) {
    // ERC-1155 metadata (no Send ID needed): the same for every net
    if (req.method !== "GET" && req.method !== "HEAD") fail(405, "method not allowed");
    const meta = wearableMeta(m.root, id[2].length === 64 || id[1] ? BigInt(`0x${id[2]}`) : BigInt(id[2]), process.env.PUBLIC_ORIGIN ?? `http://${req.headers.host}`);
    if (!meta) fail(404, "no such wearable");
    res.setHeader("cache-control", "public, max-age=3600");
    sendJson(res, 200, meta);
    return true;
  }
  if (url.pathname === "/api/rh/meta/wearables/find") {
    const W = m.wearables;
    if (!W) fail(503, "Wearables aren't on this chain yet");
    if (req.method !== "POST") fail(405, "method not allowed");
    if (!(who.account > 0)) fail(401, "sign in: map finds go to a Send ID");
    if (!m.limit(`wearables:find:a${who.account}`, 30, MIN)) fail(429, "slow down");
    const body = await readBody(req, 1024);
    sendJson(res, 200, await W.pickUp(who.account, String(body?.find ?? "")));
    return true;
  }
  if (url.pathname !== "/api/rh/meta/wearables") return false;
  const W = m.wearables;
  if (!W) fail(503, "Wearables aren't on this chain yet");
  if (req.method !== "GET") fail(405, "method not allowed");
  if (!m.limit(`wearables:${who.account ? `a${who.account}` : `ip${ipTag(req)}`}`, 60, MIN)) fail(429, "slow down");
  if (!(await W.ready())) return sendJson(res, 200, { module: false, gifts: [] }), true;
  const gifts = await W.gifts(who.account || 0);
  const wrap = await W.sendmas(who.account || 0);
  const sendmas = wrap && { ...wrap, got: Boolean(gifts.find((g) => g.giftId === wrap.giftId)?.got) };
  sendJson(res, 200, { module: true, gifts, sendmas, finds: await W.finds(who.account || 0) });
  return true;
}
