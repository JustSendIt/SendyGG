/**
 * Sendy's Universe: the HTTP routes under /api/rh/meta/ (UNIVERSE.md §6).
 *
 *   GET  /me                      shards, stars, Glitchdex, colours, last position, the level (a Send ID's)
 *   GET  /xp, /xp/board           your Sendy Universe XP and level (xp.mjs: counted here, never going down), today's scores
 *                                 and their caps; /xp/board adds the top twenty by Universe XP
 *   POST /block {blockId}         a Send Block: shards rolled here, once per UTC day per block
 *   POST /shard {shardId}         a placed shard, once ever (like /block: where the world socket saw you, itemspots.mjs)
 *   POST /encounter {region}      a signed encounter (species, level, max HP, expiry)
 *   POST /catch {encounter, hp}   the catch, rolled here from the species' rarity and the HP left
 *   POST /colors {primary, secondary, accent}   your colours (#rrggbb), shown to your instance at once
 *   GET  /rings                   the sky race's board, all-time and today (rings.mjs)
 *   GET  /ski, POST /ski {gear}   the ski resort's boards and your gear (ski.mjs)
 *   GET  /sports                 Send Sports: each sport's board and your ratings; ?code= a party's sport (sports.mjs)
 *   GET  /golf, POST /golf {op}   Send Golf: the course and the leaderboard; rounds, shots, the caddy, groups (golf.mjs)
 *   GET  /circuit                 the Send Sky Circuit's fastest laps and your bests (circuit.mjs)
 *   GET  /peak                    the Send Spire's lowest safe BASE pulls and yours (peak.mjs)
 *   POST /skystar {starId}        a star of space, once ever (rings.mjs: the world socket must have seen you near it)
 *   GET  /quirkhunt, POST /quirkhunt {kind}   the Quirk Hunt: your finds; a first find, game XP (quirks.mjs)
 *   GET  /party                   AirDrop Parties (party.mjs)
 *   GET  /sendlings               which Sendlings modules this world has, the keeper's state, your card's Sendling (sendlings.mjs)
 *   POST /carry {found, shards, day, blocks, dex, dryRun?}   a guest's progress, taken once by a Send ID (carry.mjs)
 *   POST /friends {accounts}      which of these Send IDs are friends of yours in the world now (friends.mjs)
 *   /realm, /realm/...            the Kingdom Realm: your hero and save, the plots, kills, loot and its grant (realm.mjs)
 *   /citadel, /citadel/...        the Sendlands: your hero, pack and quests, acts, the Vault, talents, legends, the world (citadel.mjs)
 *   /presents, /presents/open     Sendy's Present Hunt: the days' presents that have appeared, yours, opening one (presents.mjs)
 *   /sunken, /sunken/open         the Sunken Treasure: the chests on the deep sea floor, yours, opening one (sunken.mjs)
 *   /support, /support/...        Support: everyone's feedback, the board at sendy.gg/support (support.mjs)
 *   POST /guide {q, prev?}        Sendy, the helper by the Support button: an answer about the game (guide.mjs)
 *   /wearables, /wearables/<id>.json   the gifts and yours; a wearable's ERC-1155 metadata (wearables.mjs)
 *
 * A guest may hit blocks, find shards and catch Glitchlings too: the roll is the server's, but
 * nothing is saved (`saved: false`): a guest's progress lives in the browser until a Send ID takes
 * it over (carry.mjs, checked against the world and capped).
 */
import { HttpError, MIN, fail, ipTag, readBody, sendJson } from "../sendrh/util.mjs";
import { makeEncounter, readEncounter, rollBlock, rollCatch } from "./items.mjs";
import { nextUtcMidnight } from "./progress.mjs";
import { normalizeHex } from "../public/js/hex.js";
import { carryRoute } from "./carry.mjs";
import { skyRoute } from "./rings.mjs";
import { quirkHuntRoute } from "./quirks.mjs";
import { skiRoute } from "./ski.mjs";
import { circuitRoute } from "./circuit.mjs";
import { peakRoute } from "./peak.mjs";
import { partyRoute } from "./party.mjs";
import { sendlingsRoute } from "./sendlings.mjs";
import { friendsRoute } from "./friends.mjs";
import { invitesRoute } from "./invites.mjs";
import { reportsRoute } from "./reports.mjs";
import { supportRoute } from "./support.mjs";
import { worldRequestRoute } from "./worldrequests.mjs";
import { guideRoute } from "./guide.mjs";
import { LANDS_CLOSED, realmRoute } from "./realm.mjs";
import { citadelRoute } from "./citadel.mjs";
import { presentsRoute } from "./presents.mjs";
import { sunkenRoute } from "./sunken.mjs";
import { wearablesRoute } from "./wearables.mjs";
import { emotesRoute } from "./emotes.mjs";
import { mygameRoute } from "./mygame.mjs";
import { sportsRoute } from "./sports.mjs";
import { colosseumRoute } from "./colosseum.mjs";
import { golfRoute } from "./golf.mjs";
import { kitRoute } from "./kitworlds.mjs";
import { racingRoute } from "./racing.mjs";
import { surfingRoute } from "./surfing.mjs";
import { climbingRoute } from "./climbing.mjs";
import { skiingRoute } from "./skiing.mjs";
import { REGIONS } from "./world.mjs";
import { islandOf } from "../public/js/meta/worlds.js";
import { SCORE_XP } from "./xp.mjs";

const ip = (req) => ipTag(req); // a day-keyed tag of the caller's address, never the address (sendrh/util.mjs)

/** The caller: { s, account } (account 0 for a guest or a banned account). */
export async function caller(m, req) {
  const s = m.sessions.current(req);
  if (!s || s.stale) return { s: null, account: 0 };
  const account = await m.sessions.accountFor(s);
  if (!account) return { s, account: 0 };
  const st = await m.facts.standing(account);
  return st.banned ? { s, account: 0, banned: true } : { s, account, readOnly: st.readOnly };
}
const needAccount = (who) => {
  if (!who.account) fail(401, "this needs a Send ID: get one at the ID Office (one transaction)", { needAccount: true });
};

/** Handles /api/rh/meta/...; answers false for any other path. `m` is one net's meta half (index.mjs). */
export async function metaRoute(m, req, res, url) {
  const p = url.pathname;
  if (!p.startsWith("/api/rh/meta/")) return false;
  const ok = (body) => sendJson(res, 200, body);
  const t = m.clock();
  const who = await caller(m, req);
  const key = who.account ? `a${who.account}` : `ip${ip(req)}`;
  const body = () => readBody(req, 8 * 1024);
  const progress = m.progress;
  // the Kingdom Realm's play and the Sendlands are the Send account's alone on the public game (the owner, 2026-12-15).
  // GET /realm itself stays everyone's: it's a hero's summary the Send Colosseum reads (and it earns nothing)
  if (m.ownerLandsLocked && /^\/api\/rh\/meta\/(realm\/|citadel(\/|$))/.test(p) && !(who.account && (await m.facts.isOwnerSession(who.s, who.account).catch(() => false)))) {
    fail(403, LANDS_CLOSED, { closed: true });
  }
  // the sky race's board and the stars of space (rings.mjs): GET /rings, POST /skystar
  const sky = await skyRoute(m, req, res, url, who);
  if (sky !== false) return sky;
  // the Quirk Hunt (quirks.mjs): GET /quirkhunt, POST /quirkhunt {kind}
  if ((await quirkHuntRoute(m, req, res, url, who)) !== false) return true;
  // the ski resort (ski.mjs): GET /ski (the boards, your gear), POST /ski {gear}
  const sk = await skiRoute(m, req, res, url, who);
  if (sk !== false) return sk;
  // is a game of yours still on? (mygame.mjs): POST /mygame, the pages' "Rejoin" bar
  if (await mygameRoute(m, req, res, url, who)) return true;
  // Send Sports (sports.mjs): GET /sports, each sport's board and your ratings, or which sport a party code is
  const sp = await sportsRoute(m, req, res, url, who);
  if (sp !== false) return sp;
  // the Send Colosseum (colosseum.mjs): GET /colosseum, its board and your record
  const co = await colosseumRoute(m, req, res, url, who);
  if (co !== false) return co;
  // Send Golf (golf.mjs): GET /golf the course and the board, POST /golf a round's start, shots, state, caddy, groups
  if (await racingRoute(m, req, res, url, who)) return true;
  if (await skiingRoute(m, req, res, url, who)) return true;
  if (await surfingRoute(m, req, res, url, who)) return true;
  if (await climbingRoute(m, req, res, url, who)) return true;
  if ((await kitRoute(m, req, res, url, who)) !== false) return true;
  const gf = await golfRoute(m, req, res, url, who);
  if (gf !== false) return gf;
  // the Send Sky Circuit (circuit.mjs): GET /circuit (the fastest-lap boards, your bests)
  const cir = await circuitRoute(m, req, res, url, who);
  if (cir !== false) return cir;
  // the Send Spire (peak.mjs): GET /peak (the lowest safe BASE pulls, yours)
  const pk = await peakRoute(m, req, res, url, who);
  if (pk !== false) return pk;
  // AirDrop Parties (party.mjs): GET /party, the open parties and your in-game wallet
  const party = await partyRoute(m, req, res, url, who);
  if (party !== false) return party;
  // the Sendlings group (sendlings.mjs): GET /sendlings
  const sl = await sendlingsRoute(m, req, res, url, who);
  if (sl !== false) return sl;
  // a guest's progress, carried over to their Send ID once (carry.mjs): POST /carry
  if ((await carryRoute(m, req, res, url, who)) !== false) return true;
  // the Kingdom Realm (realm.mjs): GET /realm, /realm/plots, POST /realm/save|kill|spend|fossil|claim
  if ((await realmRoute(m, req, res, url, who)) !== false) return true;
  // the Sendlands (citadel.mjs): GET /citadel, /citadel/world, /citadel/legends, POST /citadel/save|act|bank|withdrawn|talent|respec
  if ((await citadelRoute(m, req, res, url, who)) !== false) return true;
  // Sendy's Present Hunt (presents.mjs): GET /presents, POST /presents/open
  if ((await presentsRoute(m, req, res, url, who)) !== false) return true;
  // the Sunken Treasure (sunken.mjs): GET /sunken, POST /sunken/open
  if ((await sunkenRoute(m, req, res, url, who)) !== false) return true;
  // Wearables (wearables.mjs): GET /wearables (the gifts, yours), GET /wearables/<id>.json (ERC-1155 metadata)
  if ((await wearablesRoute(m, req, res, url, who)) !== false) return true;
  // Emotes as items (emotes.mjs): POST /emotes/give (the earned Sendy emotes, given once each)
  if ((await emotesRoute(m, req, res, url, who)) !== false) return true;
  // players' reports (reports.mjs): GET /reports (the owner's and moderators' list), POST /reports/<id> (close one)
  if ((await reportsRoute(m, req, res, url, who)) !== false) return true;
  // Support (support.mjs): GET /support (the board, everyone's), POST /support (a comment), /support/<id>/vote|reply|status|delete
  if ((await supportRoute(m, req, res, url, who)) !== false) return true;
  // "Want your own world?" (worldrequests.mjs): POST /worldrequest; nothing ever gives one back
  if ((await worldRequestRoute(m, req, res, url, who)) !== false) return true;
  // Sendy, the helper on every page (guide.mjs): POST /guide {q, prev?}
  if ((await guideRoute(m, req, res, url, who)) !== false) return true;
  // party invites (invites.mjs): GET /invites, /invites/people, POST /invites, /invites/answer, /invites/mode
  if ((await invitesRoute(m, req, res, url, who)) !== false) return true;
  // friends in the world (friends.mjs): POST /friends
  const fr = await friendsRoute(m, req, res, url, who);
  if (fr !== false) return fr;

  // where the world last saw you (world.mjs saves it as you go and when you leave): a reload, on this device or another,
  // starts there (public/js/meta/world.js settleSaved)
  const lastOf = (pos) => (pos ? { region: pos.region, p: [pos.x, pos.y, pos.z], ry: pos.ry, at: pos.at } : null);
  if (req.method === "GET" && p === "/api/rh/meta/last") {
    needAccount(who);
    return ok({ last: lastOf(progress.position(who.account)) });
  }
  // Sendy Universe's one level (xp.mjs): yours, counted by this server from the chain's rewards and the scores kept here
  if (req.method === "GET" && (p === "/api/rh/meta/xp" || p === "/api/rh/meta/xp/board")) {
    if (!m.limit(`metaxp:${key}`, 120, MIN)) fail(429, "slow down");
    const board = p.endsWith("/board");
    const named = async (rows) => Promise.all(rows.map(async (r) => ({ ...r, name: await m.facts.name(r.account).catch(() => `Send ID #${r.account}`) })));
    let mine = who.account && m.xp ? await m.xp.ensure(who.account).catch(() => m.xp.of(who.account)) : null;
    // `credited`: XP given at once for what came before (xp.mjs part (c)), which a page must not celebrate. A page from
    // before it doesn't ask for it (`?v=2`): it is told its level without that, and shows the whole of it once reloaded.
    const credited = mine ? m.xp.credited(who.account) : 0;
    if (credited && url.searchParams.get("v") !== "2") mine = m.xp.withoutCredit(who.account);
    return ok({
      live: Boolean(m.xp),
      ...(mine ? { me: { account: who.account, xp: mine.xp, level: mine.level, title: mine.title, at: mine.at, next: mine.next, floor: mine.floor, chain: mine.chain, scores: mine.scores, extra: mine.extra, credited, pass: m.xp.pass?.(who.account) ?? null, season: m.xp.seasonOf?.(who.account) ?? null, today: m.xp.today(who.account) } } : {}),
      ...(board && m.xp ? { board: await named(m.xp.board(20)) } : {}),
      scores: Object.fromEntries(Object.entries(SCORE_XP).map(([k, v]) => [k, { xp: v.xp, cap: v.cap }])),
    });
  }
  if (req.method === "GET" && p === "/api/rh/meta/me") {
    needAccount(who);
    const a = who.account;
    const pos = progress.position(a);
    const [name, lv] = await Promise.all([m.facts.name(a), m.xp ? m.xp.ensure(a).catch(() => m.xp.of(a)) : null]);
    const stars = progress.stars(a);
    return ok({
      account: a,
      name,
      lv: lv ? { xp: lv.xp, level: lv.level, title: lv.title, at: lv.at, next: lv.next } : null,
      shards: progress.shards(a),
      stars: stars.length,
      starList: stars,
      found: progress.found(a),
      blocksToday: progress.blocksToday(a),
      blocksBackAt: nextUtcMidnight(t),
      glitchdex: progress.glitchdex(a),
      colors: progress.colors(a),
      last: lastOf(pos),
    });
  }
  if (req.method !== "POST") fail(405, "method not allowed");

  // a Starter Pass tier claimed: kept here for good, once the pass this server counts has reached it (xp.mjs pass)
  if (p === "/api/rh/meta/pass/claim") {
    needAccount(who);
    if (!m.limit(`metapass:${key}`, 60, MIN)) fail(429, "slow down");
    if (!m.xp?.claimPass) fail(503, "the Starter Pass isn't counted here yet");
    const { tier } = await body();
    const pass = m.xp.claimPass(who.account, tier);
    if (!pass) fail(409, "that tier isn't open yet");
    return ok({ pass });
  }

  // a step only the page sees (meta/steps.mjs): paid by the server's own table, once, under its caps (xp.mjs step)
  if (p === "/api/rh/meta/step") {
    needAccount(who);
    if (!m.limit(`metastep:${key}`, 120, MIN)) fail(429, "slow down");
    if (!m.xp?.step) fail(503, "steps aren't counted here yet");
    const { kind, id, day } = await body();
    const pageDay = typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null; // (the page's UTC day: a daily step's near 00:00)
    const r = m.xp.step(who.account, typeof kind === "string" ? kind : "", typeof id === "string" ? id : null, m.clock?.() ?? Date.now(), pageDay);
    const mine = m.xp.of(who.account);
    return ok({ ...r, me: mine ? { xp: mine.xp, level: mine.level, title: mine.title, next: mine.next, pass: m.xp.pass?.(who.account) ?? null } : null });
  }

  if (p === "/api/rh/meta/block") {
    if (!m.limit(`metablock:${key}`, 30, MIN)) fail(429, "slow down");
    const { blockId } = await body();
    const it = m.items.items.get(String(blockId ?? ""));
    if (!it || it.kind !== "sendBlock") fail(404, "no such Send Block");
    const shards = rollBlock();
    if (!who.account) return ok({ blockId: it.id, shards, saved: false, backAt: nextUtcMidnight(t) });
    // a Send ID's bop counts only where the world socket last saw it by that landmark (itemspots.mjs)
    if (m.itemSpots) await m.itemSpots.check(it, m.world?.whereIs(who.account) ?? null);
    const r = progress.hitBlock(who.account, it.id, shards);
    if (!r.ok) throw new HttpError(409, "this Send Block already gave you its shards today", { already: true, backAt: nextUtcMidnight(t) });
    return ok({ blockId: it.id, shards, total: progress.shards(who.account), saved: true, backAt: nextUtcMidnight(t) });
  }

  if (p === "/api/rh/meta/shard") {
    if (!m.limit(`metashard:${key}`, 60, MIN)) fail(429, "slow down");
    const { shardId } = await body();
    const it = m.items.items.get(String(shardId ?? ""));
    if (!it || it.kind !== "shard") fail(404, "no such shard");
    if (!who.account) return ok({ shardId: it.id, saved: false });
    // a Send ID's find counts only where the world socket last saw it by that landmark (itemspots.mjs)
    if (m.itemSpots) await m.itemSpots.check(it, m.world?.whereIs(who.account) ?? null);
    if (!progress.findShard(who.account, it.id)) throw new HttpError(409, "you already found this shard", { already: true });
    let star = null;
    const region = m.items.shardsByRegion.get(it.region) ?? [];
    const found = new Set(progress.found(who.account));
    if (region.every((id) => found.has(id)) && progress.star(who.account, `shards:${it.region}`)) star = `shards:${it.region}`;
    return ok({ shardId: it.id, total: progress.shards(who.account), saved: true, ...(star ? { star } : {}) });
  }

  if (p === "/api/rh/meta/encounter") {
    if (!m.limit(`metaenc:${key}`, 20, MIN)) fail(429, "the grass needs a moment to settle");
    const region = islandOf((await body()).region); // (a Crystal Palace district's Glitchlings are its island's: worlds.js)
    if (!REGIONS.includes(region)) fail(400, "unknown region");
    const e = makeEncounter({ secret: m.keys.encounter, world: m.items, region, who: who.account, net: m.net, now: t });
    if (!e) fail(404, "no Glitchlings live in that region");
    return ok(e);
  }

  if (p === "/api/rh/meta/catch") {
    if (!m.limit(`metacatch:${key}`, 30, MIN)) fail(429, "slow down");
    const b = await body();
    const r = readEncounter({ secret: m.keys.encounter, token: b.encounter, net: m.net, who: who.account, now: t });
    if (r.error) throw new HttpError(r.expired ? 410 : 400, r.error);
    const e = r.body;
    if (!Number.isInteger(b.hp) || b.hp < 0 || b.hp > e.hp) fail(400, `hp must be a whole number from 0 to ${e.hp}`);
    if (!progress.spendEncounter(e.n, e.exp)) fail(409, "that encounter is over");
    const g = m.items.species.get(e.sp);
    const roll = rollCatch({ rarity: g.rarity, hp: b.hp, maxHp: e.hp });
    const out = { species: g.id, name: g.name, type: g.type, level: e.lvl, caught: roll.caught, chance: Math.round(roll.chance * 100) / 100, ...(roll.fainted ? { fainted: true } : {}), saved: !!who.account && roll.caught };
    if (who.account && roll.caught) {
      progress.recordCatch(who.account, g.id, e.lvl);
      const have = new Set(progress.glitchdex(who.account).map((x) => x.species));
      const ofType = [...m.items.species.values()].filter((x) => x.type === g.type);
      if (ofType.every((x) => have.has(x.id)) && progress.star(who.account, `dex:${g.type}`)) out.star = `dex:${g.type}`;
    }
    return ok(out);
  }

  if (p === "/api/rh/meta/colors") {
    needAccount(who);
    if (!m.limit(`metacolors:${key}`, 20, MIN)) fail(429, "slow down");
    const b = await body();
    // (the picker's hex field takes #RGB too: whatever comes is read through normalizeHex, kept as #rrggbb)
    const c = { primary: normalizeHex(b.primary), secondary: normalizeHex(b.secondary), accent: normalizeHex(b.accent) };
    if (!Object.values(c).every(Boolean)) fail(400, "colors are hex: #RGB or #RRGGBB");
    progress.setColors(who.account, c);
    const colors = progress.colors(who.account);
    m.world.colorsChanged(who.account, colors);
    return ok({ colors });
  }

  fail(404, "no such meta route");
}
