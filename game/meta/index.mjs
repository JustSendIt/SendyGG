/**
 * Sendy's Universe: the server half (UNIVERSE.md §6, §7), wired into game/server.mjs beside
 * SendRH (game/sendrh/):
 *
 *   WebSocket  GET /api/rh/world?net=local|testnet    the shared world (world.mjs)
 *              GET /api/rh/realm?room=…&net=…          the Kingdom Realm's rooms (realm.mjs), the Sendlands' `citadel` too
 *              GET /api/rh/sports, /api/rh/colosseum    Send Sports' and the Send Colosseum's parties (sports.mjs, colosseum.mjs)
 *              GET /api/rh/racing                      Send Racing's parties (racing.mjs)
 *              GET /api/rh/skiing                      Send Skiing's parties (skiing.mjs)
 *              GET /api/rh/surfing                     Send Surfing's parties (surfing.mjs)
 *              GET /api/rh/climbing                    Send Climbing's parties (climbing.mjs)
 *              GET /api/rh/royale                      Send Royale's lobbies, parties and matches (royale.mjs)
 *              GET /api/rh/skate                       Sendy Skate's park and island rooms, parties and sessions (skate.mjs)
 *              GET /api/rh/tournaments                 Send Tournaments: 3, 5 or 10 of those games, one table (tournaments.mjs)
 *   HTTP       /api/rh/meta/...                        the world's own progress (routes.mjs)
 *              POST /api/rh/meta/weather                the player's local weather (weather.mjs: every chain's, no half needed)
 *              /api/rh/npc...                          the NPCs (npc/routes.mjs, npc/brain.mjs)
 *   keepers    AirDrop Parties' drops (party.mjs) and the Sendlings group's settles and looks (sendlings.mjs), which
 *              hears the SendRH half's log walker (n.listen) and runs from server start (start(net)), not from the
 *              first visitor
 *
 * Each chain gets its own half, built on that chain's SendRH half (rh.net(net): its sessions, its
 * chain, its store's folder and its save's keyring): its own meta.db beside rh.db (the NPCs' notes and
 * lessons encrypted under the keyring, which also holds the encounter secret), its own world, its
 * own NPC memories. What the chains share is built once per server start: the NPCs' knowledge
 * (npc/corpus.mjs, rebuilt from the repository), their personas and the Anthropic client.
 *
 * A reset of the practice chain closes its SendRH half; the next request here sees a new one and
 * builds a fresh meta half on it (the old world's sockets are told to reconnect).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { GENERIC_ERROR, HttpError, hideErrors, rateLimiter, sendJson } from "../sendrh/util.mjs";
import { createFacts } from "./facts.mjs";
import { createFriends } from "./friends.mjs";
import { loadWorldItems } from "./items.mjs";
import { buildCorpus } from "./npc/corpus.mjs";
import { createMemory } from "./npc/memory.mjs";
import { createNpcBrain, createNpcShared } from "./npc/brain.mjs";
import { npcRoute } from "./npc/routes.mjs";
import { buildKitKnowledge, createKitBrain } from "./kitbrain.mjs";
import { createProgress } from "./progress.mjs";
import { metaRoute } from "./routes.mjs";
import { createCloudBounce } from "./clouds.mjs";
import { createLaunchPads } from "./pads.mjs";
import { createParties, plazaOf } from "./party.mjs";
import { createSendlings } from "./sendlings.mjs";
import { createRealm } from "./realm.mjs";
import { createCitadel } from "./citadel.mjs";
import { createPresents } from "./presents.mjs";
import { createSunken } from "./sunken.mjs";
import { createWearables } from "./wearables.mjs";
import { createEmotes } from "./emotes.mjs";
import { createRingRace, loadSky } from "./rings.mjs";
import { createQuirkHunt } from "./quirks.mjs";
import { createSki } from "./ski.mjs";
import { createSports } from "./sports.mjs";
import { createStakes } from "./stakes.mjs";
import { createCodeMisses } from "./codemiss.mjs";
import { createGolf } from "./golf.mjs";
import { createColosseum } from "./colosseum.mjs";
import { createPets } from "./pets.mjs";
import { createRacing } from "./racing.mjs";
import { createSurfing } from "./surfing.mjs";
import { createClimbing } from "./climbing.mjs";
import { createTournaments } from "./tournaments.mjs";
import { createSkiing } from "./skiing.mjs";
import { createRoyale } from "./royale.mjs";
import { createSkate } from "./skate.mjs";
import { createInvites, partyPeek } from "./invites.mjs";
import { createCircuit } from "./circuit.mjs";
import { createPeak } from "./peak.mjs";
import { createMoonFlags } from "./moonflags.mjs";
import { createFireworks } from "./fireworks.mjs";
import { createWeather } from "./weather.mjs";
import { createUniverseXp, savedLevels, savedPasses, savedSteps } from "./xp.mjs";
import { codexFns } from "./steps.mjs";
import { metaKeys, openStore } from "./store.mjs";
import { createReports } from "./reports.mjs";
import { createWorldRequests } from "./worldrequests.mjs";
import { createSupport, openSupportDb } from "./support.mjs";
import { buildGuide, createGuide } from "./guide.mjs";
import { createItemSpots } from "./itemspots.mjs";
import { LIMITS as WORLD_LIMITS, createWorld } from "./world.mjs";
import { setHuntTwins } from "../public/js/meta/fun/quirk-hunt.js";
import { spiralRegions, worldOfRegion } from "../public/js/meta/worlds.js";
import { createKitWorlds, loadShowcases } from "./kitworlds.mjs";
import { pongGuard } from "./frames.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const isMetaPath = (p) => p.startsWith("/api/rh/meta/") || p === "/api/rh/npc" || p.startsWith("/api/rh/npc/");

/** The games with a socket of their own (so a match never takes you out of the world or back): /api/rh/<name>, the half's own server of that name. */
export const GAME_SOCKETS = new Set(["sports", "colosseum", "racing", "skiing", "surfing", "climbing", "royale", "skate", "tournaments"].map((x) => `/api/rh/${x}`));
/**
 * @param o.rh             game/sendrh's createRh() (its `net(name)` accessor)
 * @param o.root           the project folder
 * @param o.supportDir     () => the folder the Support board's file lives in (support.mjs); none: in memory (tests)
 * @param o.clientFactory  () => an Anthropic client (tests pass a stub); default: the SDK's own credentials
 */
export function createMeta({ rh, root, log = (...a) => console.log(`[meta ${new Date().toISOString().slice(11, 19)}]`, ...a), clientFactory, clock = Date.now, autoTick = true, badgeOf = null, verifiedOf = null, power = null, supportDir = null, playgroundLocked = false }) {
  const t0 = Date.now();
  const npcsFile = path.join(HERE, "npcs.json");
  const items = loadWorldItems(path.join(root, "game", "public", "meta", "world-items.json"));
  const sky = loadSky(path.join(root, "game", "public", "meta", "sky.json")); // the moon, the airspace, the race's zones, the stars of space
  // Sendy Universe's twins of the Playground's spots (tools/universe-twins.mjs): presents, finds, pads, the plaza
  const twins = JSON.parse(readFileSync(path.join(root, "game", "public", "meta", "universe-twins.json"), "utf8"));
  setHuntTwins(twins); // (the Quirk Hunt: a find at either world's spot, public/js/meta/fun/quirk-hunt.js)
  // in Sendy Universe an NPC barks in the district of the place it stands by (the Launchpad's: the palace)
  const uniRegions = spiralRegions(JSON.parse(readFileSync(path.join(root, "game", "public", "meta", "universe3d.json"), "utf8")));
  const universeHome = (n) => (n.home.near === "launchpad" ? "palace" : uniRegions.regionOf(n.home.near));
  const plaza = [plazaOf(JSON.parse(readFileSync(path.join(root, "game", "public", "meta", "layout3d.json"), "utf8"))), twins.plaza].filter(Boolean); // where AirDrop Party drops fall when nobody has walked lately (one plaza a world)
  const npcs = JSON.parse(readFileSync(npcsFile, "utf8")).npcs;
  const realmCatalogue = JSON.parse(readFileSync(path.join(root, "game", "public", "meta", "realm-catalogue.json"), "utf8")); // the Kingdom Realm (realm.mjs)
  const citadelCatalogue = JSON.parse(readFileSync(path.join(root, "game", "public", "meta", "citadel-catalogue.json"), "utf8")); // the Sendlands (citadel.mjs)
  const presentsDoc = JSON.parse(readFileSync(path.join(HERE, "presents.json"), "utf8")); // Sendy's Present Hunt's spots (presents.mjs): never served whole
  const newYearDoc = JSON.parse(readFileSync(path.join(HERE, "newyear.json"), "utf8")); // the New Year Hunt's spots, the hunt after it
  const presentPieces = new Map(JSON.parse(readFileSync(path.join(root, "lib", "seeds", "wardrobe-catalogue.json"), "utf8")).fits.filter((t) => t.event).map((t) => [t.id, { name: t.name, tier: t.tier, ...(t.wreck ? { wreck: t.wreck } : {}) }]));
  const sunkenDoc = JSON.parse(readFileSync(path.join(HERE, "sunken.json"), "utf8")); // the Sunken Treasure's chests (sunken.mjs)
  const findsDoc = JSON.parse(readFileSync(path.join(HERE, "finds.json"), "utf8")); // the map finds' spots (wearables.mjs): never served whole
  const kitShowcases = loadShowcases(path.join(root, "game", "public", "meta", "kit")); // the World Kit's showcases (kitworlds.mjs)
  const corpus = buildCorpus({ root, npcs });
  log(`NPC knowledge rebuilt from ${corpus.stats.sources.length} sources in ${Date.now() - t0} ms: ${corpus.stats.chars} chars (about ${corpus.stats.estTokens} tokens), ${corpus.stats.chunks} chunks`);
  const shared = createNpcShared({ corpus, npcs, clientFactory, log, clock });
  const kitKnowledge = buildKitKnowledge(root); // the World Kit helper's own knowledge (kitbrain.mjs), never the NPCs' shared corpus
  const guideKnowledge = buildGuide({ root, npcs, corpus, kit: kitKnowledge }); // Sendy's helper by the Support button (guide.mjs): what players can be told
  // the Support board (support.mjs): one for the whole site, whichever chain its players are on; opened at its first
  // visit (never at the start: a server standing by for the save must not touch it)
  let board = null;
  const bellOf = (net) => halves.get(net)?.rhNet.bell ?? null;
  const support = () =>
    (board ??= createSupport({
      db: openSupportDb(supportDir?.() ?? null),
      ring: (net, account, n) => void bellOf(net)?.notify?.(account, { kind: "social", ...n }),
      unring: (net, account, src) => void bellOf(net)?.clearSrc?.(account, src),
      clock,
      log,
    }));
  // (autoPong off: each socket's pongs are paced by frames.mjs pongGuard, so a flood of pings can't queue a flood of pongs)
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false, autoPong: false });
  const accept = (req, socket, head, fn) => wss.handleUpgrade(req, socket, head, (ws) => fn(pongGuard(ws)));
  const halves = new Map(); // net -> meta half
  const weather = createWeather({ clock, log }); // each player's local weather (weather.mjs), one cache for every chain
  // (and in Sendy Universe a district's own launch pad, universe-twins.json `launch`: its NPCs mention it now and then)
  const padHints = Object.fromEntries(Object.values(twins.launch ?? {}).map((q) => [q.region, `${q.name} stands just out from the gateway: stand on it, 3… 2… 1… Send It! and you're off to space.`]));
  const hints = (region) => [...items.doc.items.filter((it) => it.region === region && it.hint).map((it) => it.hint), ...(padHints[region] ? [padHints[region]] : [])];

  function build(net, n) {
    const dir = path.dirname(n.db.file);
    const keys = n.keys ?? null; // the save's keyring (game/sendrh/keyring.mjs)
    const db = openStore(dir, keys);
    // Sendy Universe's one level (xp.mjs): the chain's rewards summed by a walker of its own, plus the scores kept here;
    // at the switch every Send ID is floored at the higher of its on-chain level and its save's old local level
    const saveDir = path.dirname(dir);
    const xp = createUniverseXp({
      db,
      chain: n.chain,
      clock,
      log,
      intervalMs: net === "testnet" ? 15_000 : 3000,
      saved: async () => {
        const w = await n.chain.ready().catch(() => null);
        return keys ? savedLevels({ saveDir, keys, accountOf: (wallet) => n.chain.view("rhAccountOf", [wallet]), saveId: net === "testnet" ? (w?.diamond ?? null) : null }) : new Map();
      },
      // the Starter Pass's switch: each Send ID's page XP and claimed tiers as its saves had them
      savedPass: async () => {
        const w = await n.chain.ready().catch(() => null);
        return keys ? savedPasses({ saveDir, keys, accountOf: (wallet) => n.chain.view("rhAccountOf", [wallet]), saveId: net === "testnet" ? (w?.diamond ?? null) : null }) : new Map();
      },
      // the page steps' switch (part (d)): what each Send ID's saves had done, kept and never paid
      savedStep: async (day, fns) => {
        const w = await n.chain.ready().catch(() => null);
        return keys ? savedSteps({ saveDir, keys, accountOf: (wallet) => n.chain.view("rhAccountOf", [wallet]), saveId: net === "testnet" ? (w?.diamond ?? null) : null, day, codexFns: fns, log }) : new Map();
      },
      // the contract functions a player can use, as the Codex names them (read from the build, when first asked)
      codex: () => codexFns(root),
    });
    const score = (account, kind, at) => {
      try {
        return xp.score(account, kind, at);
      } catch (e) {
        log(`universe xp: a ${kind} for #${account} wasn't counted: ${e.message}`);
        return 0;
      }
    };
    const progress = createProgress({ db, clock, score });
    const facts = createFacts({ chain: n.chain, sessions: n.sessions, artifactsDir: path.join(root, "artifacts"), clock });
    const memory = createMemory({ db, clock, ...(keys ? { keys } : {}) });
    let world;
    const brain = createNpcBrain({ shared, memory, facts, where: (a) => world?.whereIs(a), hints, citadel: () => citadel, levelOf: (a) => xp.of(a), sendPowerOf: (a) => (net === "local" && badgeOf ? badgeOf(a) : null), log, clock }); // (citadel: the Sendlands' quests for quest_status, made below)
    const race = createRingRace({ db, sky, clock, log, score }); // the sky race (rings.mjs): its ring_wins live in this store
    const party = createParties({ db, chain: n.chain, nameOf: (a) => facts.name(a), clock, log, plaza, usdPerEth: Number(process.env.PARTY_USD_PER_ETH) || 2700, score }); // AirDrop Parties (party.mjs): their catches live in this store
    const friends = createFriends({ chain: n.chain, clock }); // who follows whom both ways (friends.mjs): presence, waves, joining
    // the Sendlings group (sendlings.mjs): the keeper's settles and the players' Sendling looks, from the SendRH walker's logs
    const ski = createSki({ db, sky, clock, log, score }); // the ski resort (ski.mjs): gear, the Send Cup's runs and heats, tricks; its tables live in this store
    const codeMisses = createCodeMisses({ clock }); // wrong party codes, counted across every game's sockets and Send Golf's route (codemiss.mjs)
    // what any party plays for (stakes.mjs): Send Power (SendRH.com's, through the gate), practice $SEND and ETH (the diamond's pots)
    const stakes = createStakes({ db, chain: n.chain, stakesOn: net === "local", power: net === "local" ? power : null, clock, log });
    // one code space for every game's parties (partycode.js): whose a code is already, if anyone's but `me`'s. (a sports
    // code: its sport, whose page the joiner goes to)
    const holds = {
      golf: (c) => golf.cupHas(c) || golf.group(c).members.length > 0, colosseum: (c) => colosseum?.has(c), racing: (c) => racing?.has(c), skiing: (c) => skiing?.has(c), royale: (c) => royale?.has(c),
      skate: (c) => skate?.has(c), surfing: (c) => surfing?.has(c), climbing: (c) => climbing?.has(c), tournaments: (c) => tournaments?.has(c), sports: (c) => sports.find(c),
    };
    const takenBut = (me) => (c) => {
      for (const [game, has] of Object.entries(holds)) if (game !== me) { const at = has(c); if (at) return at === true ? game : at; }
      return false;
    };
    const cups = { begun: (key, ms) => tournaments?.begun(key, ms), fell: (key, seat, missed) => tournaments?.fell(key, seat, missed), over: (key, places) => tournaments?.over(key, places) }; // (a game Send Tournaments sent its players to is over: cupgame.mjs)
    const sports = createSports({ db, clock, log, stakes, misses: codeMisses, codeTaken: takenBut("sports"), cups, looksOf: (a) => sendlings.lookOf(a), score }); // Send Sports (sports.mjs): every sport's party rooms by code, their matches at 30 Hz, the ratings; its tables live in this store
    const golf = createGolf({ db, clock, log, score, stakes, caddies: npcs.filter((x) => !x.home.land).map((x) => ({ id: x.id, name: x.name })), codeTaken: takenBut("golf"), cups }); // Send Golf (golf.mjs): rounds, every shot played here, the leaderboard
    const circuit = createCircuit({ db, clock, log, score }); // the Send Sky Circuit (circuit.mjs): laps, races, the fastest-lap board; its table lives in this store
    const peak = createPeak({ db, sky, clock, log, score }); // the Send Spire (peak.mjs): BASE jumps from kept moves, the lowest-safe-pull board; its table lives in this store
    const moonFlags = createMoonFlags({ db, sky, clock }); // flags on the Send Moon (moonflags.mjs): first visits, one flag per Send ID; its tables live in this store
    const sendlings = createSendlings({ db, chain: n.chain, cursor: () => n.indexer?.cursor?.() ?? null, clock, log });
    const unlisten = n.listen ? n.listen(sendlings.onLog) : () => {};
    let colosseum = null, racing = null, skiing = null, royale = null, skate = null, surfing = null, climbing = null, tournaments = null;
    const pets = createPets({ lookOf: (a) => sendlings.lookOf(a), clock }); // pets in fights (pets.mjs): one judge, one cooldown per pet, for every place that fights
    // players' reports of other players (reports.mjs): the reported one's last chat lines with each, kept 30 days
    const reports = createReports({ db, clock, log, ...(keys ? { keys } : {}) });
    const worldRequests = createWorldRequests({ db, clock, log, ...(keys ? { keys } : {}) }); // "Want your own world?" (worldrequests.mjs): written here, read only on this machine
    const realm = createRealm({ db, chain: n.chain, sessions: n.sessions, facts, progress, chatDaily: WORLD_LIMITS.chatDaily, catalogue: realmCatalogue, pets, reports, clock, log, ownerLands: playgroundLocked }); // the Kingdom Realm (realm.mjs): saves, loot, rooms
    colosseum = createColosseum({ stakes, db, realm, pets, clock, log, score, misses: codeMisses, lookOf: (a) => sendlings.lookOf(a), codeTaken: takenBut("colosseum"), cups }); // (a sports code: its sport, whose page the joiner goes to) // the Send Colosseum (colosseum.mjs): its fights by party code; their blows ride the realm socket's room colosseum-<code>
    racing = createRacing({ stakes, db, clock, log, score, misses: codeMisses, looksOf: (a) => sendlings.lookOf(a), codeTaken: takenBut("racing"), cups }); // Send Racing (racing.mjs): its races by party code on the ten world courses; its board's table lives in this store
    skiing = createSkiing({ stakes, db, clock, log, score, misses: codeMisses, looksOf: (a) => sendlings.lookOf(a), codeTaken: takenBut("skiing"), cups }); // Send Skiing (skiing.mjs): its ski races by party code on the ten courses, on the resort's own ski physics; its board's table lives in this store
    royale = createRoyale({ db, clock, log, score, misses: codeMisses, looksOf: (a) => sendlings.lookOf(a), codeTaken: takenBut("royale"), cups }); // Send Royale (royale.mjs): its lobbies and parties; each match in a worker thread of its own; its results' table lives in this store
    skate = createSkate({ db, clock, log, score, misses: codeMisses, looksOf: (a) => sendlings.lookOf(a), codeTaken: takenBut("skate"), cups }); // Sendy Skate (skate.mjs): its open park and island rooms, its parties and their sessions; its best lines' table lives in this store
    surfing = createSurfing({ stakes, db, clock, log, score, misses: codeMisses, looksOf: (a) => sendlings.lookOf(a), codeTaken: takenBut("surfing"), cups }); // Send Surfing (surfing.mjs): its heats by party code at the ten spots; its boards' tables live in this store
    climbing = createClimbing({ stakes, db, clock, log, score, misses: codeMisses, looksOf: (a) => sendlings.lookOf(a), codeTaken: takenBut("climbing"), cups }); // Send Climbing (climbing.mjs): its races by party code up the ten walls; its board's table lives in this store
    // Send Tournaments (tournaments.mjs): 3, 5 or 10 games across every game server above, one table of points
    tournaments = createTournaments({ db, servers: [golf, sports, colosseum, racing, skiing, royale, skate, surfing, climbing], clock, log, misses: codeMisses, looksOf: (a) => sendlings.lookOf(a), codeTaken: takenBut("tournaments") });
    const citadel = createCitadel({ db, chain: n.chain, realm, pets, facts, catalogue: citadelCatalogue, clock, log }); // the Sendlands (citadel.mjs): its acts, pack, quests, world; room citadel of the realm socket
    const presents = createPresents({ chain: n.chain, where: (a) => world?.whereIs(a), doc: presentsDoc, more: [newYearDoc], pieces: presentPieces, twins: twins.presents, clock, log, onOpen: (a) => wearables.sendmas(a).catch((e) => log(`wearables: the hunt's prize for Send ID #${a}: ${e.message}`)) }); // the hunts (presents.mjs): Sendy's Present Hunt, then the New Year Hunt
    const sunken = createSunken({ chain: n.chain, where: (a) => world?.whereIs(a), doc: sunkenDoc, pieces: presentPieces, twins: twins.sunken ?? {}, clock, log }); // the Sunken Treasure (sunken.mjs)
    const quirkHunt = createQuirkHunt({ db, where: (a) => world?.whereIs(a), clock, score }); // the Quirk Hunt (quirks.mjs): its quirk_finds live in this store
    const emotes = createEmotes({ chain: n.chain, clock, log }); // Emotes as items (emotes.mjs): the operator gives the earned ones
    const wearables = createWearables({ chain: n.chain, pieces: presentPieces, presents, finds: findsDoc, twins: twins.finds, where: (a) => world?.whereIs(a), clock, log }); // Wearables (wearables.mjs): the gifts, the hunts' prizes for all their presents
    const fireworks = createFireworks({ clock }); // the New Year fireworks (fireworks.mjs): one shared start, and the midnights of New Year's Eve
    world = createWorld({ net, sessions: n.sessions, facts, progress, barks: (r) => brain.barks(r, worldOfRegion(r) === "universe" ? universeHome : undefined), clock, log, badgeOf: net === "local" ? badgeOf : null, race, sky, pads: createLaunchPads({ sky, twins: twins.pads, own: twins.launch }), clouds: createCloudBounce({ sky, clock }), party, friends, sendlings, ski, circuit, peak, moonFlags, fireworks, wearables, xp, playgroundLocked, reports });
    // the Sendy World Kit (kitworlds.mjs): every Send ID's own worlds, and community worlds (kitcommunity.mjs: the
    // SendRH communities read on this chain)
    const kitBrain = createKitBrain({ shared, memory, knowledge: kitKnowledge, log, clock }); // "Describe it" and Ask Sendy (kitbrain.mjs): the NPC brains' client and caps
    const guide = createGuide({ shared, memory, knowledge: guideKnowledge, log, clock }); // Sendy, the helper on every page (guide.mjs)
    const kit = createKitWorlds({ db, showcases: kitShowcases, clock, score, community: { info: (cid) => n.chain.view("rhCommunity", [cid]), member: (cid, a) => n.chain.view("rhCommunityMember", [cid, a]), of: (a) => n.chain.view("rhCommunitiesOf", [a]) } });
    const limit = rateLimiter(clock);
    // party invites (invites.mjs): into any party code, judged here, a line in the 🔔 while it stands
    const invites = createInvites({ db, peek: partyPeek({ golf, sports, racing, skiing, colosseum, royale, skate, surfing, climbing, tournaments }), bell: n.bell, friends, nameOf: (a) => facts.name(a), lookOf: (a) => sendlings.lookOf(a), byHandle: async (h) => (n.chain.has?.("rhAccountByHandle") ? Number(await n.chain.view("rhAccountByHandle", [h])) : 0), limit, clock });
    if (autoTick) world.start(), sendlings.start(), citadel.start(), sports.start(), golf.run(), stakes.start(), colosseum.start(), racing.start(), skiing.start(), royale.start(), skate.start(), surfing.start(), climbing.start(), tournaments.start(), xp.start(), invites.start(), reports.start(), worldRequests.start();
    const itemSpots = createItemSpots({ root, log }); // where shards and Send Blocks stand, for /shard and /block (itemspots.mjs)
    if (autoTick) setTimeout(() => itemSpots.warm(), 5000).unref?.(); // (its landmarks are worked out once, in a thread of their own, after the start)
    const verified = verifiedOf ? (req, account) => verifiedOf({ net, account, req }) : null; // a verified SendRH.com member? (gate/sendrh-connect.mjs), for making worlds (kitworlds.mjs)
    return { ownerLandsLocked: playgroundLocked, verified, itemSpots, reports, worldRequests, codeMisses, support, guide, kit, kitBrain, net, rhNet: n, db, keys: metaKeys(dir, keys), xp, progress, facts, memory, brain, world, items, sky, race, party, friends, sendlings, ski, sports, golf, stakes, colosseum, racing, skiing, royale, skate, surfing, climbing, tournaments, circuit, peak, realm, citadel, presents, presentsDoc, sunken, wearables, emotes, quirkHunt, invites, root, unlisten, sessions: n.sessions, limit, talking: new Set(), clock, log };
  }
  function close(m) {
    m.xp?.stop();
    m.reports?.stop();
    m.worldRequests?.stop();
    m.sendlings?.stop();
    m.citadel?.stop();
    m.sports?.stop();
    m.golf?.halt?.();
    m.stakes?.stop();
    m.colosseum?.stop();
    m.racing?.stop();
    m.skiing?.stop();
    m.royale?.stop();
    m.skate?.stop();
    m.surfing?.stop();
    m.climbing?.stop();
    m.tournaments?.stop();
    m.unlisten?.();
    m.world.stop();
    try {
      m.db.close();
    } catch {}
  }
  /** This chain's meta half, (re)built on its current SendRH half. */
  function half(net) {
    const n = rh.net(net);
    const have = halves.get(net);
    if (have && have.rhNet === n) return have;
    if (have) close(have);
    const m = build(net, n);
    halves.set(net, m);
    return m;
  }

  /** The Send account's places (the Playground, the Kingdom Realm, the Sendlands): everyone's on this machine's own
   *  game; on the public game, the diamond's owner's (@send's) session alone. */
  async function ownerOnlyOpenFor(req, net = "local") {
    if (!playgroundLocked) return true;
    try {
      const m = half(net);
      const s = m.sessions.current(req);
      if (!s || s.stale) return false;
      const account = await m.sessions.accountFor(s);
      return Boolean(account) && (await m.facts.isOwnerSession(s, account));
    } catch {
      return false;
    }
  }
  return {
    shared,
    corpus,
    half,
    weather,
    /** Whether the Playground is this request's to play (the owner, 2026-12-07: "make the playground world only playable
     *  for the Send account, and don't show it to any other users"): everyone's on this machine's own game; on the public
     *  game, the diamond's owner's (@send's) session alone. */
    async playgroundOpenFor(req, net = "local") {
      return ownerOnlyOpenFor(req, net);
    },
    /** Whether the Kingdom Realm and the Sendlands are this request's to play: the same rule as the Playground's (the
     *  owner, 2026-12-15: "make the Kingdom Realm only visible to the Send account. Hide it from all other users. And
     *  only have sendlands playable by Send account also"). */
    async ownerLandsOpenFor(req, net = "local") {
      return ownerOnlyOpenFor(req, net);
    },
    /** /api/rh/meta/... and /api/rh/npc...; answers false for any other path. */
    async handle(req, res, url, net) {
      if (!isMetaPath(url.pathname)) return false;
      try {
        if (await weather.route(req, res, url)) return true;
        const m = half(net);
        const done = (await metaRoute(m, req, res, url)) || (await npcRoute(m, req, res, url));
        if (done === false && !res.headersSent) sendJson(res, 404, { error: "no such route" });
      } catch (e) {
        if (res.headersSent) return true;
        if (e instanceof HttpError) sendJson(res, e.status, { error: e.message, ...(e.extra ?? {}) });
        else {
          log(`${req.method} ${url.pathname}: ${e.message}`);
          sendJson(res, typeof e.code === "number" && e.code < 0 ? 502 : 500, { error: hideErrors(req) ? GENERIC_ERROR : e.message });
        }
      }
      return true;
    },
    /** An upgrade to the world socket or a realm room (server.mjs checked Host and Origin, and the path). */
    upgrade(req, socket, head, net) {
      let m;
      try {
        m = half(net);
      } catch (e) {
        socket.end(`HTTP/1.1 ${e.status ?? 503} Unavailable\r\nconnection: close\r\n\r\n`);
        return;
      }
      const url = new URL(req.url, "http://realm.invalid");
      // Send Sports' pages (sports.mjs): a socket of their own, so a match never takes you out of the world or back
      const game = GAME_SOCKETS.has(url.pathname) ? url.pathname.slice("/api/rh/".length) : null;
      if (game) {
        const identify = async (r) => {
          const s = m.sessions.current(r), account = s && !s.stale ? await m.sessions.accountFor(s) : 0;
          if (!account) return null;
          const st = await m.facts.standing(account);
          if (st.banned || (game === "colosseum" && st.readOnly)) return null; // (the Colosseum's fighters are the realm socket's: a read-only Send ID only watches)
          return { account, name: await m.facts.name(account) };
        };
        req.sendCup = m.tournaments?.pass(url.searchParams.get("cup")) ?? null; // (sent here by a tournament: tournaments.mjs)
        accept(req, socket, head, (ws) => {
          m[game].connect(ws, req, identify).catch((e) => {
            log(`${game} (${net}): connect failed: ${e.message}`);
            ws.close(1011, "the stadium hiccuped");
          });
        });
        return;
      }
      if (url.pathname === "/api/rh/realm") {
        accept(req, socket, head, (ws) => {
          m.realm.connect(ws, req, url).catch((e) => {
            log(`realm (${net}): connect failed: ${e.message}`);
            ws.close(1011, "the realm hiccuped");
          });
        });
        return;
      }
      accept(req, socket, head, (ws) => {
        m.world.connect(ws, req).catch((e) => {
          log(`world (${net}): connect failed: ${e.message}`);
          ws.close(1011, "the world hiccuped");
        });
      });
    },
    /**
     * The practice queue's hooks (server.mjs serialized() and sendTransaction): before a step, the Sendlings keeper
     * settles every roll that is due (sendlings.mjs beforeMove); after a move is mined, it learns that move's rolls from
     * its receipt (noteReceipt). Only a half already built (never built here: the queue runs while the world forges).
     */
    async beforeMove(net, ctx) {
      const m = halves.get(net);
      return m ? m.sendlings.beforeMove(ctx) : 0;
    },
    async afterMove(net, receipt) {
      const m = halves.get(net);
      if (m) await m.sendlings.noteReceipt(receipt);
    },
    /** Builds a chain's half now (server start, after a reset), so its keepers run before anyone visits. */
    start(net) {
      try {
        half(net);
      } catch (e) {
        log(`meta (${net}): not started yet: ${e.message}`);
      }
    },
    /** Closes one chain's half (before its save folder moves); the next request builds a new one. */
    async close(net) {
      const m = halves.get(net);
      halves.delete(net);
      if (m) close(m);
    },
    async stopAll() {
      for (const m of halves.values()) close(m);
      halves.clear();
      board?.close();
      board = null;
      wss.close();
    },
  };
}
