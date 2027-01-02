/**
 * Sendy's Universe: the shared world (UNIVERSE.md §2, §6), for one chain.
 *
 * Who: a socket's session cookie (rh_<net>, Path=/api/rh) resolves to a Send ID through the
 * net's SendRH sessions. A Send ID is visible, chats and emotes. One that is read-only on-chain
 * is visible but can't chat; a banned one (permanently read-only) and a socket with no Send ID
 * are guests: they receive the world but are invisible, and everything they send but hello,
 * region and ping is ignored.
 *
 * Where: everyone in Sendy Universe is on one list, its districts, the beach, the mountains, the stadiums, the Sky
 * Circuit and space (worlds.js shardOf; each of the Playground's islands has its own), in instances of 60 visible
 * players; when one is full the next opens. Everyone in your instance is sent to you, wherever they are; movers go out
 * 10 times a second. A player's region (their district, `space` above y 250, `ski`, …) says where on it they are: a
 * border crossed or a warp within the list changes it and nothing else, nobody leaves and nobody joins, and the others
 * hear `where`. Heats and races are told to those in the mountains or on the circuit, an NPC's bark to its own region.
 * Space is flown into, or warped into at the Holo Moon (a `region` with `to: "holomoon"`, whose landing the server
 * checks is in the club at its own clock: sky.inClub). The sky race
 * (rings.mjs, `race`) hears every move the world keeps and sends its ring to every socket. Once a second
 * every socket gets the world map (`map`): where every visible player in every region is, to the metre, for the
 * minimap (hud3d.js), one shared string with the same backpressure skip as a snapshot.
 *
 * Checks: frames are JSON text of at most 4 KB; moves at most 15 a second, at a speed the
 * server clamps (a warp is allowed only after a `region` message, or at hello), with an
 * animation code from ANIMS (anything else reads as idle); chat at most
 * 200 characters, one per 1.5 s with bursts of 5 and a daily budget, links stripped and keys
 * or recovery phrases hidden (text.mjs). Moderators (rhIsModerator on any wallet of the
 * account) may `/mute <Send ID> <minutes>` and `/unmute <Send ID>`. Chat text is never written
 * to disk or to the log.
 *
 * Friends (friends.mjs: Send IDs that follow each other) see each other's presence, wave across the
 * world (`wave`: one every 4 s, bursts of 3, the same friend once per 20 s) and may ask to join each
 * other's instance (`region` with `with`). Any other `region` on the list you're on keeps your instance
 * (a warp beside someone in it never drops you in another).
 *
 * Slow clients: a snapshot is skipped for a socket with more than 64 KB still unsent (it is
 * stale by the next one anyway); a socket with more than 1 MB unsent is dropped.
 *
 * The socket is anything with ws's shape: send(text), bufferedAmount, readyState, ping(),
 * close(code, reason), terminate(), on("message" | "pong" | "close" | "error").
 */
import { cleanChat, CHAT_MAX } from "./text.mjs";
import { HEX_COLOR } from "./progress.mjs";
import { seaAnim, swimReach } from "./sea.mjs";
import { QUIRK_LIMITS, checkQuirk, createBallKeeper } from "./quirks.mjs";
import { SKI_REGION } from "./ski.mjs";
import { SPORTS_REGION } from "./sports.mjs";
import { RING } from "../public/js/meta/terrain.js";
import { inBoundsAt } from "../public/js/meta/edge.js";
import { CIRCUIT_REGION } from "./circuit.mjs";
import { ALL_WORLD_REGIONS, ISLANDS, shardOf } from "../public/js/meta/worlds.js";
import { ALL_EMOTES } from "../public/js/meta/social/emote-list.js";
import { FRAMES } from "./frames.mjs";
import { backAt, leapt, settled, stepped } from "./travel.mjs";
import { REPORT_WHYS } from "./reports.mjs";
import { LIMIT, noteRefusal } from "../sendrh/util.mjs";

export const REGIONS = ["forge", "kingdom", "valley", "frontier", "town", "sendlings"];
/** Space (sky.json `space`: above y 250) is a region of its own, wherever its flyers took off from. */
export const SKY_REGION = "space";
/** So are the mountains round the world (ski.mjs, public/js/meta/ski/resort.js): the Sendy Ski Resort, every range and Sendy Beach. */
export { SKI_REGION };
/** And Send Sports' eight stadium islands (sports.mjs, public/js/meta/sports/stadiums.js): the crowds at the games. */
export { SPORTS_REGION };
/** And the Send Sky Circuit (circuit.mjs, public/js/meta/circuit/track.js): its deck, the garage's apron, the cars on them. */
export { CIRCUIT_REGION };
// (and the islands of both worlds, public/js/meta/worlds.js: the Playground's are REGIONS, Sendy Universe's districts the rest)
const WORLD_REGIONS = [...new Set([...REGIONS, ...ALL_WORLD_REGIONS]), SKY_REGION, SKI_REGION, SPORTS_REGION, CIRCUIT_REGION];
export const EMOTES = ALL_EMOTES; // (the world's six and the Sendy emotes: any of them may be live, public/js/meta/social/emote-picks.js)
/** The `a` of a move, by code (UNIVERSE.md §6): 6 is rocket flight, 7 floating down on his flame, 8 and 9 nitro (on foot, flying). */
export const ANIMS = ["idle", "walk", "run", "jump", "fall", "emote", "fly", "float", "nitro", "nitroFly", "tread", "swim", "dive", "ski", "skiAir", "skiCrash", "lift", "ride", "board", "boardAir", "boardCrash", "boardLift", "gondola", "jetAir", "jetRoll", "jetFlip", "jetHeli", "jetCork", "jetSuperman", "jetNoHands", "jetNitro", "sled", "sledAir", "sledNitro", "sledRoll", "sledFlip", "sledHeli", "sledCork", "sledSuperman", "sledNoHands", "bike", "bikeAir", "bikeCrash", "bikeNoHander", "bikeSuperman", "bikeCanCan", "bikeBarspin", "bikeTailwhip", "bikeXup", "bikeFlip", "moto", "motoAir", "motoCrash", "motoNoHander", "motoSuperman", "motoCanCan", "motoWhip", "motoTailwhip", "motoNacNac", "motoFlip", "motoNitro", "skiNitro", "skiNitroAir", "boardNitro", "boardNitroAir", "bikeNitro", "car", "carNitro", "carAir", "carDrift", "swing", "swing2", "heavy", "spin", "aerial", "cast", "guard", "roll", "hurt", "down", "climb", "climbAir", "freefall", "track", "canopy", "baseCrash", "surf", "surfPaddle", "surfAir", "surfBarrel", "surfSpin", "surfFloater", "surfWipeout", "atv", "atvAir", "atvCrash", "atvNoHander", "atvSuperman", "atvCanCan", "atvWhip", "atvHeelClicker", "atvNacNac", "atvFlip", "atvNitro", "surfNitro", "use", "useL", "skate", "skateAir", "skateGrind", "skateManual", "skateBail", "skateFlip", "skateGrab", "skateBars", "skateBack", "skateFront", "skateNitro", "bmx", "bmxAir", "bmxGrind", "bmxManual", "bmxBail", "bmxFlip", "bmxGrab", "bmxBars", "bmxBack", "bmxFront", "bmxNitro", "bmxNoHands", "bmxCanCan", "scooter", "scooterAir", "scooterGrind", "scooterManual", "scooterBail", "scooterFlip", "scooterGrab", "scooterBars", "scooterBack", "scooterFront", "scooterNitro", "scooterNoHands", "scooterCanCan"]; // 10–12 swimming (sea.mjs), 13–16 skiing (ski.mjs), 17 on a jet ski (jetski.js), 18–21 snowboarding, 22 in a Sky Gondola, 23 a jet ski in the air, 24–29 its tricks (jetski/physics.js TRICKS), 30 its nitro; 31–39 the same on a snowmobile (sled/index.js: ride, air, nitro, tricks); 40–49 on a mountain bike (bike/index.js: ride, air, crash, BMX tricks 43–48, flipping); 50–59 on a motorbike (moto/index.js: ride, air, crash, its tricks 53–58, flipping), 60 its nitro; 61–64 nitro on skis and on a snowboard, on the snow and in the air (ski/index.js); 65 a mountain bike's nitro; 66–69 driving a car on the Send Sky Circuit (circuit/cars.js CAR_ANIM: driving, on nitro, in the air, sliding); 70–79 a fight (js/meta/combat/core.js FIGHT_ANIM: the combo's two light swings and its heavy, a charged spin, an aerial cut, a cast, the guard up, a roll, hurt, down); 80–85 the Send Spire (peak/site.js PEAK_ANIM: climbing, a dyno or a fall off the wall, freefall, tracking, the pull and the canopy, a crash); 86–92 surfing (surf/index.js SURF_ANIM: riding, paddling, in the air, in the barrel, spinning, a floater, a wipeout; 104 its nitro); 93–103 on an ATV (atv/index.js: ride, air, crash, its tricks 96–101, flipping, nitro); 105–106 using what's in the right or the left hand (js/meta/held.js USE_ANIM: its move, avatar.js use()); 107–117 on a skateboard, 118–130 on a BMX and 131–143 on a scooter in Sendy Skate (skate/anim.js SKATE_ANIM: rolling, in the air, grinding, a manual, a bail, a flip trick, a grab, a shove-it or a barspin, a backflip, a frontflip, nitro; the BMX's and scooter's no-hander and can-can)
const num = (name, d) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : d;
};
export const LIMITS = {
  instance: num("META_INSTANCE_CAP", 60), // visible players per instance
  // as many as may come at all (guestConnections): a busy hour never puts a guest in a copy of the Universe without the players
  guestsPerInstance: num("META_GUESTS_PER_INSTANCE", num("META_MAX_GUEST_CONNECTIONS", 600)),
  connections: num("META_MAX_CONNECTIONS", 2000),
  // of those, at most this many for guests (pages with no SendRH session): the other 1,400 are always a Send ID's to
  // take. When the guests' share is full, a new guest takes the place of the guest that has stood still longest (a
  // minute at least: a guest who is looking around is never dropped for another); when every socket is taken, a Send
  // ID takes a guest's place
  guestConnections: num("META_MAX_GUEST_CONNECTIONS", 600),
  guestStillMs: 60_000,
  frameBytes: 4096,
  // every frame, before it is read: the page sends 15 moves a second at most and a ping every 10 s, so 60 a second is
  // three times that and more; the burst holds a minute of a stalled link's backlog. Over it: a bad frame (frames.mjs)
  framesPerSec: FRAMES.world.perSec,
  frameBurst: FRAMES.world.burst,
  mvPerSec: 15,
  chatEveryMs: 1500,
  chatBurst: 5,
  chatDaily: num("META_CHAT_DAILY", 500),
  emoteEveryMs: 1000,
  emoteBurst: 3,
  regionEveryMs: 2000,
  regionBurst: 3,
  maxSpeed: num("META_MAX_SPEED", 40), // m/s across (nitro in flight is 30, the blast-off 20, the run 8.8; this leaves room for lag)
  maxRise: num("META_MAX_RISE", 30), // m/s up (a jump, a bounce, a climb in flight at 8)
  maxFall: num("META_MAX_FALL", 80), // m/s down
  slack: 2.5, // metres any one move may add
  mvBank: 0.25, // s: the time a move didn't need, carried to the next (moves the network bunched aren't clamped)
  bound: 4000, // |x|, |z| in metres
  maxY: num("META_MAX_Y", 1600), // m up: the flight ceiling is y 1400 (sky.json, player.js), space and the moon below it
  helloMs: 10_000,
  snapBuffer: 64 * 1024,
  mapMax: 300, // players on the world map (`map`, once a second)
  dropBuffer: 1024 * 1024,
  badFrames: 30,
  muteMaxMin: 7 * 24 * 60,
};

/** A token bucket: `burst` at once, one more every `everyMs`. */
function bucket(burst, everyMs, now) {
  let tokens = burst;
  let at = now;
  return (t) => {
    tokens = Math.min(burst, tokens + (t - at) / everyMs);
    at = t;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}
const round = (v, d) => Math.round(v * d) / d;
const finite3 = (p) => Array.isArray(p) && p.length === 3 && p.every((v) => typeof v === "number" && Number.isFinite(v));
const wrapAngle = (r) => Math.atan2(Math.sin(r), Math.cos(r));

/**
 * @param o.net       "local" | "testnet"
 * @param o.sessions  the net's SendRH sessions (current, accountFor)
 * @param o.facts     facts.mjs (standing, name, loadouts, isModerator, isOwnerSession)
 * @param o.playgroundLocked  the public game: the Playground's islands are the diamond's owner's (@send's) alone
 * @param o.progress  progress.mjs (positions, colours, mutes, chat budgets)
 * @param o.barks     (region) => [{ npc, text }] candidates for a public bark (no model call)
 * @param o.race      rings.mjs createRingRace (the sky race), or null
 * @param o.sky       rings.mjs loadSky() (where a warp into the Holo Moon may land), or null
 * @param o.pads      pads.mjs createLaunchPads (a launch from a pad may climb fast), or null
 * @param o.clouds    clouds.mjs createCloudBounce (a bounce off a cloud may climb fast), or null
 * @param o.party     party.mjs createParties (AirDrop Parties: drops that fall and are caught), or null
 * @param o.friends   friends.mjs createFriends (who follows whom, both ways), or null: no waves, no joining
 * @param o.sendlings sendlings.mjs createSendlings (each player's active Sendling on its card), or null
 * @param o.ski       ski.mjs createSki (the ski resort: gear on the card, slalom runs and heats, tricks), or null
 * @param o.sports    sports.mjs createSports (Send Sports: the fields, lobbies, queues, bookings, matches, picks), or null
 * @param o.circuit   circuit.mjs createCircuit (the Send Sky Circuit: the car on the card, laps, races), or null
 * @param o.peak      peak.mjs createPeak (the Send Spire: BASE jumps read from kept moves for its board), or null
 * @param o.fireworks fireworks.mjs createFireworks (the New Year fireworks' one shared start), or null
 * @param o.moonFlags moonflags.mjs createMoonFlags (flags on the Send Moon: first visits from kept moves, plants), or null
 * @param o.wearables wearables.mjs createWearables (a Send ID's welcome-back gifts as it joins, the Sendmas Wrap), or null
 * @param o.xp        xp.mjs createUniverseXp: each Send ID's one level on its card (`lv`: { level, title }), or null
 * @param o.badgeOf   (account) => the "✓ sendrh.com #N" badge with the member's Send Power from SendRH.com (gate/sendrh-connect.mjs), or null
 */
export function createWorld({ net, sessions, facts, progress, barks = () => [], clock = Date.now, log = () => {}, limits = {}, random = Math.random, badgeOf = null, race = null, sky = null, pads = null, clouds = null, party = null, friends = null, sendlings = null, ski = null, sports = null, circuit = null, peak = null, moonFlags = null, fireworks = null, wearables = null, xp = null, playgroundLocked = false, reports = null }) {
  const L = { ...LIMITS, ...limits };
  const shards = new Map(WORLD_REGIONS.map((r) => [shardOf(r), []])); // shard -> [instance]: all of Sendy Universe is one (worlds.js shardOf)
  const byAccount = new Map(); // account -> player (one live socket per Send ID)
  const wasHere = new Map(); // socket id -> Send ID, for the last 20,000 signed-in sockets (onReport)
  const ignores = new Map(); // account -> the Send IDs whose chat it doesn't want (/ignore; this run's memory only, never on disk)
  const all = new Set();
  // where each Send ID last stood when its socket went, and whether it had really travelled there (travel.mjs): a page
  // that comes back to that spot (a reload, a deploy's refresh) is as settled as it was. This run's memory only; after
  // a restart the saved position (progress.mjs) stands in for it, once
  const lastSpot = new Map();
  const spotOf = (account) => {
    if (lastSpot.has(account)) return lastSpot.get(account);
    try {
      const r = progress.position(account);
      return r ? { region: r.region, p: [r.x, r.y, r.z], settled: true } : null;
    } catch {
      return null;
    }
  };
  let nextId = 1;
  let nextInstance = 1;
  const balls = createBallKeeper({ clock }); // the beach balls' last word, per instance (quirks.mjs)

  // --- sending -------------------------------------------------------------------------------
  function sendRaw(pl, text) {
    const ws = pl.ws;
    if (ws.readyState !== 1) return false;
    if (ws.bufferedAmount > L.dropBuffer) {
      ws.terminate();
      return false;
    }
    ws.send(text);
    return true;
  }
  const send = (pl, obj) => sendRaw(pl, JSON.stringify(obj));
  const err = (pl, code, msg, extra) => send(pl, { t: "err", code, msg, ...extra });
  /** To everyone in an instance; `region`: to those in that part of it alone. */
  function toInstance(inst, obj, { except, region } = {}) {
    const text = JSON.stringify(obj);
    for (const pl of inst.players.values()) if (pl !== except && (!region || pl.region === region)) sendRaw(pl, text);
  }
  const toRegion = (region) => (inst, obj, o) => toInstance(inst, obj, { ...o, region });
  // the sky race (rings.mjs): its ring goes to every socket in the world, whatever the region, guests too
  race?.attach({
    all(obj) {
      const text = JSON.stringify(obj);
      for (const pl of all) if (pl.hello && !pl.closed) sendRaw(pl, text);
    },
    one: (pl, obj) => send(pl, obj),
    where: () => [...all].filter((pl) => pl.hello && !pl.guest && !pl.closed).map((pl) => pl.p),
  });
  // flags on the Send Moon (moonflags.mjs): a plant goes to every socket in the world, guests too
  moonFlags?.attach({
    all(obj) {
      const text = JSON.stringify(obj);
      for (const pl of all) if (pl.hello && !pl.closed) sendRaw(pl, text);
    },
    one: (pl, obj) => send(pl, obj),
    err: (pl, code, msg) => err(pl, code, msg),
  });
  // the New Year fireworks (fireworks.mjs): a show someone starts is told to every socket, guests too
  fireworks?.attach({
    all(obj) {
      const text = JSON.stringify(obj);
      for (const pl of all) if (pl.hello && !pl.closed) sendRaw(pl, text);
    },
    one: (pl, obj) => send(pl, obj),
  });
  // AirDrop Parties (party.mjs): every drop goes to every socket, guests too; a catch is told to its Send ID
  party?.attach({
    all(obj) {
      const text = JSON.stringify(obj);
      for (const pl of all) if (pl.hello && !pl.closed) sendRaw(pl, text);
    },
    toAccount(account, obj) {
      const pl = byAccount.get(account);
      if (pl && !pl.closed) send(pl, obj);
    },
  });

  // Wearables (wearables.mjs): a Send ID hears its Sendmas Wrap land, as its 25th present opens
  wearables?.attach?.({
    toAccount(account, obj) {
      const pl = byAccount.get(account);
      if (pl && !pl.closed) send(pl, obj);
    },
  });

  // the ski resort (ski.mjs): heats and runs go to those of an instance in the mountains, or one skier
  ski?.attach({ toInstance: toRegion(SKI_REGION), one: (pl, obj) => send(pl, obj), open: openFor("skiHeat"), shut });
  // the Send Sky Circuit (circuit.mjs): races and laps go to those of an instance on it, or one driver; a car chosen shows
  // to everyone at once; the grid lets a racer's next move land in their box
  circuit?.attach({ toInstance: toRegion(CIRCUIT_REGION), one: (pl, obj) => send(pl, obj), look: (pl) => pl.instance && toInstance(pl.instance, lookMsg(pl)), leap: (pl) => ((pl.warp = true), (pl.border = false)), open: openFor("circuitRace"), shut });

  // Send Sports (sports.mjs): a field's news to its crowd and players, snapshots as one string to many, promos to all
  sports?.attach({
    one: (pl, obj) => !pl.closed && send(pl, obj),
    raw: (pl, text) => !pl.closed && sendRaw(pl, text),
    all(obj) {
      const text = JSON.stringify(obj);
      for (const pl of all) if (pl.hello && !pl.closed) sendRaw(pl, text);
    },
    toAccount(account, obj) {
      const pl = byAccount.get(account);
      if (pl && !pl.closed) send(pl, obj);
    },
    online: () => [...all].filter((pl) => pl.hello && !pl.closed),
  });

  // the Sendlings (sendlings.mjs): a Send ID's or a Sendling's events re-read the looks of the players they touch
  sendlings?.attach(({ accounts, ids }) => {
    const touched = [...all].filter((pl) => !pl.guest && !pl.closed && (accounts.has(pl.account) || (pl.sendling && ids.has(pl.sendling.id))));
    if (touched.length) refreshLooks(touched).catch(() => {});
  });

  // --- who is who ------------------------------------------------------------------------------
  const visible = (pl) => !pl.guest;
  /**
   * What others see of a player. `sendling`: its active Sendling's look, or null (UNIVERSE.md §6, meta/README.md). `lv`: its
   * Sendy Universe level ({ level, title }: xp.mjs, counted here); `badge`: signed in with SendRH.com, with the member's
   * Send Power from there (the only Send Power the game shows). Both are the server's: a page never says what they are.
   * `region`: the part of the world they're in (`where` says when it changes).
   */
  const card = (pl) => ({ id: pl.id, account: pl.account, name: pl.name, loadout: pl.loadout, colors: pl.colors, lv: pl.lv ?? null, sendling: pl.sendling ?? null, ski: pl.skiGear ?? null, car: pl.car ?? null, region: pl.region, p: pl.p, ry: pl.ry, a: pl.a, ...(pl.badge ? { badge: pl.badge } : {}), ...(pl.aura === false ? { aura: false } : {}) });
  const lookMsg = (pl) => ({ t: "look", id: pl.id, loadout: pl.loadout, colors: pl.colors, lv: pl.lv ?? null, badge: pl.badge ?? null, sendling: pl.sendling ?? null, ski: pl.skiGear ?? null, car: pl.car ?? null });

  // --- instances -------------------------------------------------------------------------------
  const count = (inst) => [...inst.players.values()].filter(visible).length;
  const hasRoom = (inst, pl) => (pl.guest ? inst.players.size - count(inst) < L.guestsPerInstance : count(inst) < L.instance);
  /** An instance for `pl` in `region`: `prefer` (a friend's) when it's on that list and has room, else the first with room. */
  function pick(region, pl, prefer = null) {
    const list = shards.get(shardOf(region));
    if (prefer && list.includes(prefer) && hasRoom(prefer, pl)) return prefer;
    return list.find((i) => hasRoom(i, pl)) ?? newInstance(region);
  }
  function newInstance(region) {
    const inst = { n: nextInstance++, shard: shardOf(region), players: new Map(), barks: new Map() }; // (barks: region -> when its NPCs speak next, and their last line)
    shards.get(inst.shard).push(inst);
    return inst;
  }
  /** The instance a heat or a race (`key` on it) goes on in after a restart: the first with none, so its racers are back among everyone. */
  function openFor(key) {
    return (region) => shards.get(shardOf(region)).find((i) => !i[key]) ?? newInstance(region);
  }
  /** The instance a Send ID's race goes on in, in `region` (their page dropped out of it, or the server restarted): theirs, full or not. */
  const heldIn = (pl, region) => (region === SKI_REGION ? ski?.heldIn(pl) : region === CIRCUIT_REGION ? circuit?.heldIn(pl) : null) ?? null;
  /** Each of the world's games that's kept over a restart; one that fails never takes the others with it. */
  function each(fn) {
    for (const g of [circuit, ski, peak]) {
      try {
        if (g) fn(g);
      } catch (e) {
        log(`world: ${e?.stack ?? e}`);
      }
    }
  }
  /** Nobody in it, and no race: an instance past its list's first one closes. */
  function shut(inst) {
    const list = shards.get(inst.shard);
    if (!inst.players.size && !inst.circuitRace && !inst.skiHeat && list.length > 1 && list.includes(inst)) list.splice(list.indexOf(inst), 1);
  }
  /** What a page is told of its instance: who it is, where, and everyone else there. */
  function welcome(pl) {
    const inst = pl.instance;
    const others = [...inst.players.values()].filter((o) => o !== pl && visible(o)).map(card);
    send(pl, {
      t: "welcome",
      you: { id: pl.id, account: pl.account, name: pl.name, loadout: pl.loadout, colors: pl.colors, lv: pl.lv ?? null, ...(pl.badge ? { badge: pl.badge } : {}), sendling: pl.sendling ?? null, ski: pl.skiGear ?? null, car: pl.car ?? null, guest: pl.guest, readOnly: pl.readOnly, moderator: pl.moderator },
      sendlings: sendlings ? !!sendlings.ready : false,
      region: pl.region,
      instance: inst.n,
      players: others,
      now: Math.round(clock()), // the server's clock (ms): shared timing (the Holo Moon's beat) sets itself by it
    });
  }
  /** Just come to the mountains or onto the circuit: the heat at the start hut, or the race on the track, if one is on. */
  function greet(pl) {
    if (ski && pl.region === SKI_REGION) for (const msg of ski.hello(pl)) send(pl, msg);
    if (circuit && pl.region === CIRCUIT_REGION) for (const msg of circuit.hello(pl)) send(pl, msg);
  }
  function enter(pl, region, prefer = null) {
    const inst = (pl.guest ? null : heldIn(pl, region)) ?? pick(region, pl, prefer);
    pl.region = region;
    pl.instance = inst;
    inst.players.set(pl.id, pl);
    if (pl.account) {
      // (whose socket id was whose, a while after they leave: a report names a socket id)
      wasHere.set(pl.id, pl.account);
      if (wasHere.size > 20_000) wasHere.delete(wasHere.keys().next().value);
    }
    welcome(pl);
    if (visible(pl)) toInstance(inst, { t: "join", ...card(pl) }, { except: pl });
    peak?.hello(pl); // the BASE jump their last page dropped out of, if one was on
    greet(pl);
  }
  /** On to another part of the list you're on, or a warp within one: nobody leaves and nobody joins, the others hear where you are. */
  function cross(pl, region) {
    const was = pl.region, inst = pl.instance;
    // (out of the mountains or off the circuit, or warped within them: that's the end of a run, a lap, a place in a race)
    if (was === SKI_REGION) ski?.left(pl, inst, false, region === was);
    if (was === CIRCUIT_REGION) circuit?.left(pl, inst, false);
    pl.region = region;
    if (region !== was && visible(pl)) toInstance(inst, { t: "where", id: pl.id, region }, { except: pl });
    greet(pl);
  }
  function leaveInstance(pl) {
    const inst = pl.instance;
    if (!inst) return;
    ski?.left(pl, inst, pl.closed); // (a page that dropped in the middle of a race keeps its place a minute: keep.mjs)
    circuit?.left(pl, inst, pl.closed);
    inst.players.delete(pl.id);
    pl.instance = null;
    if (visible(pl)) toInstance(inst, { t: "leave", id: pl.id });
    shut(inst);
  }
  /**
   * An instance past its list's first whose people all fit into an earlier one joins it: nobody stays behind in a nearly
   * empty world once a full hour is over (moving about never changes your instance: onRegion). Never with a race or a heat on.
   */
  function gather() {
    for (const list of shards.values())
      for (const from of list.slice(1).reverse()) {
        if (from.circuitRace || from.skiHeat) continue;
        const n = count(from), guests = from.players.size - n;
        const to = list.slice(0, list.indexOf(from)).find((i) => count(i) + n <= L.instance && i.players.size - count(i) + guests <= L.guestsPerInstance);
        if (!to) continue;
        list.splice(list.indexOf(from), 1);
        const there = [...to.players.values()], came = [...from.players.values()];
        from.players.clear();
        for (const pl of came) (pl.instance = to), to.players.set(pl.id, pl);
        for (const pl of came) {
          welcome(pl);
          greet(pl);
          if (visible(pl)) for (const o of there) send(o, { t: "join", ...card(pl) });
        }
      }
  }

  // --- connect ---------------------------------------------------------------------------------
  /** A new socket: who it is, then its frames. Answers the player. */
  /** The guest that has stood still longest (at least `stillMs`), or null: the one a newcomer may take the place of. */
  function stillestGuest(t, stillMs = 0) {
    let best = null;
    for (const q of all) if (q.guest && !q.claims && !q.closed && t - q.activeAt >= stillMs && (!best || q.activeAt < best.activeAt)) best = q;
    return best;
  }
  const guestCount = () => {
    let n = 0;
    for (const q of all) if (q.guest && !q.claims && !q.closed) n++;
    return n;
  };
  /** Makes room among the guests for one more (drops the stillest, a minute still at least); false when there is none to drop. */
  function roomForGuest(t) {
    if (guestCount() < L.guestConnections && all.size < L.connections) return true;
    const out = stillestGuest(t, L.guestStillMs);
    if (!out) return false;
    out.ws.close(1013, "the world is busy: your place went to someone moving. Come back any time.");
    drop(out);
    return true;
  }
  const GUESTS_FULL = "the world is full for guests just now: sign up free and a place is yours, or try again in a minute";

  async function connect(ws, req) {
    const t = clock();
    // a page with a live SendRH session is (most likely) a Send ID; one without is a guest for certain
    let s0 = null;
    try {
      s0 = sessions.current(req);
    } catch {}
    const claims = Boolean(s0 && !s0.stale);
    if (!claims && !roomForGuest(t)) {
      noteRefusal(LIMIT.worldGuests);
      ws.close(1013, GUESTS_FULL);
      return null;
    }
    if (all.size >= L.connections) {
      // every socket is taken: a Send ID takes a guest's place (the stillest); with no guest left, the world is full
      const out = stillestGuest(t);
      if (!out) {
        ws.close(1013, "the world is full: try again in a minute");
        return null;
      }
      out.ws.close(1013, "the world is full: your place went to a signed-in player. Sign in with SendRH.com to keep one.");
      drop(out);
    }
    const pl = { id: nextId++, ws, account: 0, name: "Guest", guest: true, readOnly: false, moderator: false, region: null, instance: null, p: [0, 0, 0], ry: 0, a: 0, moved: false, warp: true, lastMvAt: t, savedAt: t, dirty: false, alive: true, bad: 0, hello: false, loadout: {}, colors: null, lv: null, sendling: null, session: null, closed: false };
    pl.claims = claims; // (counted with the Send IDs until its session is read; a session with no Send ID is a guest after all)
    pl.activeAt = t; // its last move (a guest's too): the guest that has stood still longest is the one dropped for another
    pl.buckets = { frame: bucket(L.frameBurst, 1000 / L.framesPerSec, t), mv: bucket(L.mvPerSec, 1000 / L.mvPerSec, t), chat: bucket(L.chatBurst, L.chatEveryMs, t), emote: bucket(L.emoteBurst, L.emoteEveryMs, t), region: bucket(L.regionBurst, L.regionEveryMs, t), look: bucket(1, 5000, t) };
    all.add(pl);
    const pending = [];
    let ready = false;
    ws.on("message", (data, isBinary) => (ready ? onFrame(pl, data, isBinary) : pending.length < 64 && pending.push([data, isBinary])));
    ws.on("pong", () => (pl.alive = true));
    ws.on("close", () => drop(pl));
    ws.on("error", () => drop(pl));
    pl.helloTimer = setTimeout(() => !pl.hello && ws.close(4000, "say hello first"), L.helloMs);
    pl.helloTimer.unref?.();
    try {
      const s = sessions.current(req);
      const account = s && !s.stale ? await sessions.accountFor(s) : 0;
      if (account) {
        const st = await facts.standing(account);
        if (!st.banned) {
          const [name, lv, loadouts, moderator, sendling, owner] = await Promise.all([
            facts.name(account),
            xp ? xp.ensure(account).then(() => xp.plate(account)).catch(() => xp.plate(account)) : null,
            facts.loadouts([account]),
            facts.isModerator(s, account),
            sendlings ? sendlings.lookOf(account).catch(() => null) : null,
            playgroundLocked && facts.isOwnerSession ? facts.isOwnerSession(s, account).catch(() => false) : false,
          ]);
          if (pl.closed) return pl; // it left while we were reading the chain
          pl.account = account;
          pl.guest = false;
          pl.readOnly = st.readOnly || !st.known;
          pl.session = s;
          pl.name = name;
          pl.lv = lv ?? null;
          pl.loadout = loadouts.get(account) ?? {};
          pl.moderator = !!moderator;
          pl.owner = !!owner; // (the diamond's owner, @send: the Playground's one player on the public game)
          pl.sendling = sendling ?? null;
          pl.colors = progress.colors(account);
          pl.skiGear = ski ? ski.gearOf(account) : null;
          pl.badge = badgeOf ? await Promise.resolve().then(() => badgeOf(account)).catch(() => null) : null; // "✓ sendrh.com #N" (gate/sendrh-connect.mjs)
          const old = byAccount.get(account);
          if (old && old !== pl) old.ws.close(4001, "you joined the world from another window"), drop(old); // (at once: a dead line takes half a minute to say it closed, and a race's place is this page's now)
          byAccount.set(account, pl);
          // the first time a Send ID comes back while a gift is open, it gets it (wearables.mjs): told on this socket
          if (wearables && !pl.readOnly) wearables.welcome(account).then((gifts) => gifts.length && !pl.closed && send(pl, { t: "gift", gifts })).catch((e) => log(`world (${net}): gifts for #${account}: ${e.message}`));
        }
      }
    } catch (e) {
      log(`world (${net}): who is this socket: ${e.message}`);
    }
    if (pl.closed) return pl;
    if (pl.guest && pl.claims) {
      // a session with no Send ID behind it (or a banned one): a guest, so it needs a guest's place like any other
      pl.claims = false;
      const mine = guestCount() - 1; // (itself is counted now)
      if (mine >= L.guestConnections) {
        const out = stillestGuest(t, L.guestStillMs);
        if (out && out !== pl) out.ws.close(1013, "the world is busy: your place went to someone moving. Come back any time."), drop(out);
        else {
          noteRefusal(LIMIT.worldGuests);
          ws.close(1013, GUESTS_FULL);
          drop(pl);
          return pl;
        }
      }
    } else pl.claims = false;
    ready = true;
    for (const [d, b] of pending) onFrame(pl, d, b);
    return pl;
  }

  function drop(pl) {
    if (pl.closed) return;
    pl.closed = true;
    clearTimeout(pl.helloTimer);
    clearTimeout(pl.auraLater);
    leaveInstance(pl);
    peak?.left(pl);
    sports?.drop(pl);
    all.delete(pl);
    if (pl.account && byAccount.get(pl.account) === pl) byAccount.delete(pl.account);
    if (pl.account && pl.hello && pl.region && pl.left) save(pl);
    if (pl.account && pl.hello && pl.region) {
      if (lastSpot.size > 50_000) lastSpot.clear();
      lastSpot.set(pl.account, { region: pl.region, p: pl.p, settled: settled(pl, clock()) });
    }
  }
  // (a position is kept once its socket has moved off where it said hello: a page just loaded, waiting at the pad to put
  // you back where you were (public/js/meta/world.js settleSaved), never writes the pad over that spot)
  function save(pl) {
    try {
      progress.savePosition(pl.account, pl.region, pl.p, pl.ry);
    } catch {}
    pl.savedAt = clock();
    pl.dirty = false;
  }

  // --- frames ----------------------------------------------------------------------------------
  function bad(pl, why) {
    if (++pl.bad >= L.badFrames) return pl.ws.close(1008, "too many bad frames");
    err(pl, "bad", why);
  }
  function onFrame(pl, data, isBinary) {
    if (pl.closed) return;
    pl.alive = true;
    // a flood is cut off before anything is read: frames over the bucket are dropped and counted with the bad ones
    if (!pl.buckets.frame(clock())) return void (++pl.bad >= L.badFrames && pl.ws.close(1008, "too many frames"));
    if (isBinary) return bad(pl, "send JSON text frames");
    const text = typeof data === "string" ? data : Buffer.from(data).toString("utf8");
    if (text.length > L.frameBytes) return bad(pl, "frame too large");
    let m;
    try {
      m = JSON.parse(text);
    } catch {
      return bad(pl, "not JSON");
    }
    if (!m || typeof m !== "object" || typeof m.t !== "string") return bad(pl, "a frame needs a type");
    if (!pl.hello && m.t !== "hello" && m.t !== "ping") return bad(pl, "say hello first");
    // a region change waiting on the chain (joining a friend): what comes next waits for it, in order
    if (pl.held) return void (pl.held.length < 64 ? pl.held.push(m) : null);
    try {
      return handle(pl, m);
    } catch (e) {
      log(`world: ${m.t}: ${e?.stack ?? e}`); // (one page's message never stops everyone's game)
    }
  }
  function handle(pl, m) {
    switch (m.t) {
      case "hello":
        return onHello(pl, m);
      case "mv":
        return onMove(pl, m);
      case "chat":
        return onChat(pl, m);
      case "report":
        return onReport(pl, m);
      case "emote":
        return onEmote(pl, m);
      case "aura":
        return onAura(pl, m);
      case "region":
        return onRegion(pl, m);
      case "look":
        return onLook(pl);
      case "quirk":
        return onQuirk(pl, m);
      case "wave":
        return onWave(pl, m);
      case "ski":
        return ski ? ski.onMsg(pl, m) : undefined;
      case "sport":
        return sports ? sports.onMsg(pl, m) : undefined;
      case "circuit":
        return circuit ? circuit.onMsg(pl, m) : undefined;
      case "moonFlag":
        return moonFlags ? moonFlags.onMsg(pl, m) : undefined;
      case "fireworks": // (ask: what's on; else Play, from anyone, guests too: one show at a time)
        pl.buckets.show ??= bucket(4, 3000, clock());
        if (!fireworks || !pl.hello || !pl.buckets.show(clock())) return;
        return m.ask ? fireworks.hello(pl) : fireworks.press(pl);
      case "ping":
        return send(pl, { t: "pong", at: Number.isFinite(m.at) ? m.at : clock(), now: Math.round(clock()) });
      default:
        return bad(pl, `unknown type ${String(m.t).slice(0, 20)}`);
    }
  }

  const inBounds = (p) => Math.abs(p[0]) <= L.bound && Math.abs(p[2]) <= L.bound && p[1] >= -200 && p[1] <= L.maxY;
  // the world's edge (with the sky's shape): the tops of the ski mountains (edge.js), and over them the ring's border
  // (terrain.js RING). A move past it is pulled back onto it (or held up over it, coming down out there), as the client
  // holds you, so a modified client can't leave the map either
  const ringC = sky?.doc?.bounds ? [(sky.doc.bounds[0] + sky.doc.bounds[2]) / 2, (sky.doc.bounds[1] + sky.doc.bounds[3]) / 2] : null;
  const toRing = (p, from = null) => {
    if (!ringC) return p;
    const q = inBoundsAt(p, from, ringC[0], ringC[1]);
    const dx = q[0] - ringC[0], dz = q[2] - ringC[1], r = Math.hypot(dx, dz), B = RING.border;
    return r <= B + 0.5 ? q : [ringC[0] + (dx / r) * B, q[1], ringC[1] + (dz / r) * B];
  };

  /** The Playground (its islands and their instances) is @send's alone on the public game (the owner, 2026-12-07: "make
   *  the playground world only playable for the Send account"): anyone else is refused as if it weren't there. */
  const mayEnter = (pl, region) => !playgroundLocked || pl.owner || !ISLANDS.includes(region);

  function onHello(pl, m) {
    if (pl.hello) return bad(pl, "hello once");
    if (m.v !== 1) return pl.ws.close(1008, "this world speaks version 1");
    if (!WORLD_REGIONS.includes(m.region) || !mayEnter(pl, m.region)) return bad(pl, "unknown region");
    if (!finite3(m.p) || !inBounds(m.p)) return bad(pl, "bad position");
    pl.hello = true;
    clearTimeout(pl.helloTimer);
    pl.p = toRing(m.p).map((v) => round(v, 100)); // (inside the ski area boundary)
    pl.from = pl.p; // (where it said hello: nothing is saved until it moves off it)
    pl.ry = Number.isFinite(m.ry) ? wrapAngle(m.ry) : 0;
    pl.aura = m.aura !== false; // (its aura switched off: L in the world, meta/aura.js; the card says so)
    pl.lastMvAt = clock();
    pl.warp = false;
    enter(pl, m.region); // (into the race their last page dropped out of, if one's on: heldIn)
    // a hello lands anywhere, so the count of real travel starts here (travel.mjs), unless this is where the server last
    // saw this Send ID settled. Its next warp may land back there too (the page puts a reload where it was): once
    pl.backSpot = pl.account ? spotOf(pl.account) : null;
    leapt(pl, clock(), { back: Boolean(pl.backSpot?.settled) && backAt(pl.backSpot, pl.region, pl.p) });
    if (race) race.leapt(pl, pl.p), send(pl, race.hello()); // the sky race's ring now (everyone sees it, guests too); a hello lands anywhere
    fireworks?.hello(pl); // the New Year fireworks, when they're on
    if (party) for (const msg of party.hello(pl)) send(pl, msg); // AirDrop Parties: the open parties, every drop in the world now, your catches so far
  }

  /** Could they have got from `a` to `b` in `ms` by themselves? (Up to 3 s: a page that crosses many borders holds its moves back till its next region message may go, link.js flushRegion.) */
  function inStride(a, b, ms) {
    const s = Math.min(3000, Math.max(0, ms)) / 1000, dy = b[1] - a[1];
    return Math.hypot(b[0] - a[0], b[2] - a[2]) <= L.maxSpeed * s + L.slack && dy <= L.maxRise * s + L.slack && -dy <= L.maxFall * s + L.slack;
  }
  function onMove(pl, m) {
    if (!pl.buckets.mv(clock())) return; // over 15 a second: dropped
    pl.activeAt = clock();
    // a guest is unseen and moves nothing: its spot is for the world map's white dot alone (mapTick)
    if (pl.guest) return void (pl.hello && finite3(m.p) && inBounds(m.p) && (pl.p = toRing(m.p).map((v) => round(v, 100))));
    if (!finite3(m.p) || !inBounds(m.p)) return bad(pl, "bad position");
    const a = Number.isInteger(m.a) && m.a >= 0 && m.a < ANIMS.length ? m.a : 0;
    const ry = Number.isFinite(m.ry) ? wrapAngle(m.ry) : pl.ry;
    const t = clock();
    let p = m.p;
    // a warp's first move lands anywhere (and never passes a ring); a warp into the Holo Moon only in the club
    // (a racer's car put in its grid box lands there whenever that move comes: circuit.mjs gridLeap)
    const from = pl.p, prevT = pl.lastMvAt;
    // (walking or flying over a district's border sends a region message too, as a warp does: a next move no farther off
    // than they could have got by themselves is a step like any other, no leap: rings, drops, laps and travel go on)
    const border = pl.warp === true && pl.border === true && inStride(from, p, t - prevT);
    const leap = (pl.warp === true && !border) || (pl.warp === "club" && Boolean(sky?.inClub(p, t))) || Boolean(circuit?.gridLeap(pl, p)) || Boolean(ski?.backLeap(pl, p));
    pl.warp = pl.border = false;
    let bank = 0;
    if (!leap && !border) {
      // the network bunches moves (two in one packet, a late one and then the next at once): the time a move didn't need
      // carries over to the next (up to L.mvBank), so a car at speed isn't clamped back each time its packets arrive together
      const dt = Math.min(1000, Math.max(0, t - pl.lastMvAt)) / 1000, dtH = Math.min(1, dt + (pl.mvBank ?? 0)); // (the bank: across only)
      const dx = p[0] - pl.p[0];
      const dz = p[2] - pl.p[2];
      const dy = p[1] - pl.p[1];
      const h = Math.hypot(dx, dz);
      const speed = Math.max(L.maxSpeed, circuit ? circuit.cap(pl, a, p) : 0); // (a car on the circuit goes faster than anything else)
      const maxH = Math.min(speed * dtH + L.slack, swimReach(a, pl.a, dt, L.slack)); // swim after swim: the sea's own limit
      // a pad's launch climbs fast (pads.mjs), and so does a bounce off a cloud (clouds.mjs: its moves may each rise as far
      // as one at the client's own pace would, so two that arrive together aren't clamped)
      const bounce = clouds ? clouds.lift(pl, pl.p, p, t) : 0;
      const maxUp = Math.max(Math.max(L.maxRise, pads ? pads.lift(pl, pl.p, p, t) : 0) * dt, bounce * Math.max(dt, 1 / L.mvPerSec)) + L.slack;
      const maxDown = L.maxFall * dt + L.slack;
      if (h > maxH || dy > maxUp || -dy > maxDown) {
        const k = h > maxH ? maxH / h : 1;
        const y = dy > maxUp ? pl.p[1] + maxUp : -dy > maxDown ? pl.p[1] - maxDown : p[1];
        p = [pl.p[0] + dx * k, y, pl.p[2] + dz * k];
        err(pl, "clamped", "too fast: the server kept you here", { p: p.map((v) => round(v, 100)) });
      } else bank = Math.min(L.mvBank, dtH - h / speed);
    }
    pl.mvBank = bank;
    const kept = toRing(p, pl.p);
    if (kept !== p) (p = kept), err(pl, "clamped", "out of bounds: the server kept you inside the ski area boundary", { p: p.map((v) => round(v, 100)) });
    pl.p = p.map((v) => round(v, 100));
    // real travel (travel.mjs): a leap's landing starts the count again (but for a page put back where it was), a kept
    // move adds its metres
    const back = (leap || border) && Boolean(pl.backSpot?.settled) && backAt(pl.backSpot, pl.region, pl.p);
    if (leap || back) leapt(pl, t, { back });
    else stepped(pl, from, pl.p);
    if (leap) pl.cut = true; // (the others see them there at once, not flying over: tick)
    if (leap || border) pl.backSpot = null;
    if (race) leap ? race.leapt(pl, pl.p) : race.moved(pl, from, pl.p); // the sky race: a pass through its ring, as kept (clamped or not)
    if (ski) ski.moved(pl, from, pl.p, t, prevT, a, ry, leap); // the ski resort: gates, finish lines, the moves a trick is checked against
    if (circuit) circuit.moved(pl, from, pl.p, t, prevT, a, ry, leap); // the Send Sky Circuit: its gates, laps and races
    if (peak) peak.moved(pl, from, pl.p, t, prevT, a, ry, leap); // the Send Spire: a BASE jump's exit, pull and landing
    if (moonFlags) moonFlags.moved(pl, from, pl.p, t); // the Send Moon: a Send ID's first time on it (its flag's date)
    if (pads) {
      pads.seen(pl, pl.p, t); // standing on a launch pad starts its clock
      if (pl.launch?.fresh) {
        pl.launch.fresh = false;
        if (pl.instance) toInstance(pl.instance, { t: "launch", id: pl.id, pad: pl.launch.pad.id }, { except: pl }); // the others see the pad roar
      }
    }
    pl.ry = round(ry, 1000);
    pl.a = seaAnim(a, pl.p); // a swim code from over the water reads as idle (sea.mjs)
    pl.lastMvAt = t;
    // when its sender made it (their clock set to ours by link.js), so the others draw it there, not at the tick that
    // carried it; a time that can't be right is the arrival's
    pl.mvT = Math.max((pl.mvT ?? 0) + 1, Number.isFinite(m.at) && m.at > t - 2000 && m.at < t + 1000 ? Math.round(m.at) : t);
    pl.moved = true;
    pl.left ||= Math.hypot(pl.p[0] - pl.from[0], pl.p[1] - pl.from[1], pl.p[2] - pl.from[2]) > 0.5;
    pl.dirty = pl.left;
    if (party) party.moved(pl, from, pl.p, leap); // AirDrop Parties: a drop within reach of this kept move is caught (a warp's landing never)
  }

  function onChat(pl, m) {
    if (pl.guest) return err(pl, "guest", "Sign in with SendRH.com to chat.");
    if (pl.readOnly) return err(pl, "readonly", "Your account is read-only on-chain right now, so it can't chat.");
    const raw = typeof m.text === "string" ? m.text.trim() : "";
    if (!raw) return;
    if (raw.length > CHAT_MAX) return err(pl, "long", `Chat lines are at most ${CHAT_MAX} characters.`);
    if (raw.startsWith("/")) return command(pl, raw);
    const until = progress.mutedUntil(pl.account);
    if (until) return err(pl, "muted", "A moderator muted you for a while.", { until });
    if (!pl.buckets.chat(clock())) return err(pl, "slow", "Slow down a little: one line every 1.5 seconds.");
    if (!progress.chatBudget(pl.account, L.chatDaily)) return err(pl, "budget", "That's today's chat used up: it comes back at 00:00 UTC.");
    const text = cleanChat(raw);
    if (!text || !pl.instance) return;
    reports?.heard(pl.account, text); // (kept ten minutes in memory, in case the line is reported: reports.mjs)
    const line = JSON.stringify({ t: "chat", id: pl.id, name: pl.name, text, at: clock() });
    for (const to of pl.instance.players.values()) if (!ignores.get(to.account)?.has(pl.account)) sendRaw(to, line);
  }

  /** { t: "report", id, why }: a Send ID reports the player whose socket id is `id` (here now, or lately). */
  function onReport(pl, m) {
    if (pl.guest || !pl.account) return err(pl, "guest", "Sign in with SendRH.com to report a player.");
    const id = Number(m.id);
    const reported = Number.isInteger(id) && id > 0 ? (pl.instance?.players.get(id)?.account ?? wasHere.get(id) ?? 0) : 0;
    return report(pl, reported, m.why, (r) => send(pl, { t: "reported", id, merged: r.merged }));
  }
  /** Files `pl`'s report of Send ID `reported` (reports.mjs judges it: who, how often), then `done(result)`. */
  function report(pl, reported, why, done) {
    if (!reports) return err(pl, "report", "Reports aren't open here yet.");
    try {
      done(reports.report({ reporter: pl.account, reported, why }));
    } catch (e) {
      if (!e?.status) throw e;
      err(pl, "report", e.message);
    }
  }

  /** System lines (id 0) go to one player only. */
  const sys = (pl, text) => send(pl, { t: "chat", id: 0, name: "Send Town", text, at: clock(), sys: true });

  function command(pl, raw) {
    const [cmd, ...args] = raw.split(/\s+/);
    // anyone: stop seeing a player's chat (and see it again); they aren't told
    if (cmd === "/ignore" || cmd === "/unignore") {
      const target = Number(String(args[0] ?? "").replace(/^#/, ""));
      if (!Number.isInteger(target) || target <= 0) return err(pl, "bad", `Use ${cmd} <Send ID>, e.g. ${cmd} #12.`);
      if (target === pl.account) return err(pl, "bad", "That's you.");
      const set = ignores.get(pl.account) ?? new Set();
      if (cmd === "/unignore") set.delete(target);
      else if (set.size < 500) set.add(target);
      if (set.size) ignores.set(pl.account, set);
      else ignores.delete(pl.account);
      return sys(pl, cmd === "/ignore" ? `You won't see Send ID #${target}'s chat any more (/unignore #${target} brings it back). A moderator can mute for everyone: tell @send.` : `You see Send ID #${target}'s chat again.`);
    }
    // anyone with a Send ID: tell the moderators about a player (reports.mjs: their last chat lines go with it)
    if (cmd === "/report") {
      const target = Number(String(args[0] ?? "").replace(/^#/, ""));
      if (!Number.isInteger(target) || target <= 0) return err(pl, "bad", `Use /report <Send ID> [${REPORT_WHYS.join(" | ")}], e.g. /report #12 spam.`);
      const why = args[1] === undefined ? "abuse" : String(args[1]).toLowerCase();
      return report(pl, target, why, () => sys(pl, `Reported Send ID #${target} to the moderators. (/ignore #${target} hides their chat for you.)`));
    }
    if (cmd === "/mute" || cmd === "/unmute") {
      if (!pl.moderator) return err(pl, "forbidden", "Only moderators can mute.");
      const target = Number(String(args[0] ?? "").replace(/^#/, ""));
      if (!Number.isInteger(target) || target <= 0) return err(pl, "bad", "Use /mute <Send ID> <minutes>.");
      if (target === pl.account) return err(pl, "bad", "You can't mute yourself.");
      if (cmd === "/unmute") {
        progress.unmute(target);
        return sys(pl, `Send ID #${target} can chat again.`);
      }
      const min = Number(args[1]);
      if (!Number.isFinite(min) || min < 1 || min > L.muteMaxMin) return err(pl, "bad", `Minutes must be 1 to ${L.muteMaxMin}.`);
      const until = clock() + Math.round(min) * 60_000;
      progress.mute(target, until, pl.account);
      const them = byAccount.get(target);
      if (them) err(them, "muted", `A moderator muted you for ${Math.round(min)} min.`, { until });
      log(`world (${net}): moderator #${pl.account} muted #${target} for ${Math.round(min)} min`);
      return sys(pl, `Muted Send ID #${target} for ${Math.round(min)} min.`);
    }
    return err(pl, "bad", "Unknown command.");
  }

  function onEmote(pl, m) {
    if (pl.guest) return;
    if (!EMOTES.includes(m.e)) return bad(pl, "unknown emote");
    if (!pl.buckets.emote(clock()) || !pl.instance) return;
    pl.a = 5;
    pl.moved = true;
    toInstance(pl.instance, { t: "emote", id: pl.id, e: m.e });
  }

  /** Its aura off or on (L in the world: public/js/meta/aura.js): kept for its card, and the others in its instance hear. */
  function onAura(pl, m) {
    if (typeof m.on !== "boolean") return bad(pl, "aura is on or off");
    if (pl.guest || pl.aura === m.on) return; // (nobody sees a guest)
    pl.aura = m.on;
    pl.buckets.aura ??= bucket(4, 1000, clock());
    const tell = () => pl.instance && !pl.closed && toInstance(pl.instance, { t: "aura", id: pl.id, on: pl.aura }, { except: pl });
    clearTimeout(pl.auraLater);
    if (pl.buckets.aura(clock())) tell();
    else pl.auraLater = setTimeout(tell, 1000); // (pressed too fast: where it ended up goes a moment later)
  }

  /**
   * A quirk someone pressed (quirks.mjs checks it): everyone else in their instance plays it too. A beach ball's kick
   * or rest is the one thing kept (its instance's last word on it, stamped) and goes to the sender too; an ask about a
   * ball (guests may) is answered to the asker alone.
   */
  function onQuirk(pl, m) {
    const c = checkQuirk(m, pl.p);
    if (pl.guest && c.ball !== "ask") return;
    if (c.bad) return bad(pl, c.bad);
    pl.buckets.quirk ??= bucket(QUIRK_LIMITS.burst, QUIRK_LIMITS.everyMs, clock());
    if (!c.out || !pl.instance || !pl.buckets.quirk(clock())) return;
    if (c.ball === "ask") return send(pl, balls.answer(pl.instance, c.out.q, c.out.at));
    if (c.ball === "frame") {
      const f = balls.take(pl.instance, { ...c.out, id: pl.id }, c.of);
      return f && toInstance(pl.instance, f);
    }
    toInstance(pl.instance, { ...c.out, id: pl.id }, { except: pl });
  }

  function onRegion(pl, m) {
    if (!WORLD_REGIONS.includes(m.region) || !mayEnter(pl, m.region)) return bad(pl, "unknown region");
    if (!pl.buckets.region(clock())) return err(pl, "slow", "One warp at a time.");
    const want = Number(m.with), beside = Number.isInteger(want) && want > 0 && !pl.guest && Boolean(friends);
    const go = (friend) => {
      if (pl.closed) return;
      if (pl.account && pl.region && pl.left) save(pl);
      pl.border = pl.region !== m.region; // (another district: a border crossed, or a warp: onMove tells by where the next move lands)
      // the next move may land anywhere in the new region; space is flown into, but for a warp into the Holo Moon
      pl.warp = m.region !== SKY_REGION ? true : m.to === "holomoon" && sky ? "club" : false;
      // where a race of yours goes on, or the friend you're off to is; else the instance you're in, whenever it's on that list
      const mine = pl.instance?.shard === shardOf(m.region) ? pl.instance : null;
      const to = (pl.guest ? null : heldIn(pl, m.region)) ?? (friend && friend !== mine && hasRoom(friend, pl) ? friend : null) ?? mine;
      if (to && to === pl.instance) {
        cross(pl, m.region);
        if (beside) welcome(pl); // (a page that asked for a friend waits to hear who's there)
        return;
      }
      leaveInstance(pl);
      enter(pl, m.region, to);
    };
    if (!beside) return go(null);
    // beside a friend: their instance, when they are one (both follow each other) and on that list
    const on = (q) => q.instance?.shard === shardOf(m.region);
    const them = byAccount.get(want);
    if (!them || them.guest || !on(them)) return go(null);
    pl.held = [];
    friends
      .mutual(pl.account, want)
      .catch(() => false)
      .then((ok) => {
        const held = pl.held ?? [];
        pl.held = null;
        go(ok && on(them) ? them.instance : null);
        for (const f of held) if (!pl.closed) handle(pl, f);
      });
  }

  /** A wave to a friend anywhere in the world (never stored). Not online and not a friend say the same. */
  function onWave(pl, m) {
    if (pl.guest || !friends) return;
    const to = Number(m.to);
    if (!Number.isInteger(to) || to <= 0 || to === pl.account) return bad(pl, "wave whom?");
    pl.buckets.wave ??= bucket(3, 4000, clock());
    pl.waved ??= new Map(); // friend -> when (the same friend once per 20 s)
    const t = clock();
    if ((pl.waved.get(to) ?? -Infinity) > t - 20_000 || !pl.buckets.wave(t)) return err(pl, "slow", "One wave at a time: give it a moment.");
    pl.waved.set(to, t);
    if (pl.waved.size > 200) pl.waved.delete(pl.waved.keys().next().value);
    const nobody = () => err(pl, "wave", "They're not in the world right now. (Waves reach friends: Send IDs that follow each other.)");
    const them = byAccount.get(to);
    if (!them || them.guest || !them.hello || them.closed) return nobody();
    friends
      .mutual(pl.account, to)
      .catch(() => false)
      .then((ok) => {
        if (!ok || them.closed || pl.closed) return nobody();
        send(them, { t: "wave", from: pl.account, name: pl.name, region: pl.region });
        send(pl, { t: "waved", to, name: them.name });
      });
  }

  async function onLook(pl) {
    if (pl.guest || !pl.buckets.look(clock())) return;
    facts.forget(pl.account, ["loadout"]);
    sendlings?.forget(pl.account);
    await refreshLooks([pl], true);
  }

  // --- looks: loadouts, colours, the level, the SendRH.com badge and the active Sendling ------------------------
  /**
   * Re-reads the players' loadouts (one seasonLoadouts call), level (xp.mjs), SendRH.com badge (its Send Power: the
   * gate re-reads it from SendRH.com at most every 10 minutes) and active Sendling (sendlings.mjs, cached there) and
   * sends `look` for any that changed.
   */
  async function refreshLooks(players = [...all].filter((p) => !p.guest && !p.closed), force = false) {
    if (!players.length) return;
    const loadouts = await facts.loadouts(players.map((p) => p.account)).catch(() => new Map());
    const sendlingLooks = sendlings ? await sendlings.looksOf(players.map((p) => p.account)).catch(() => new Map()) : new Map();
    for (const pl of players) {
      const badge = badgeOf ? await Promise.resolve().then(() => badgeOf(pl.account)).catch(() => pl.badge ?? null) : null;
      const next = {
        loadout: loadouts.get(pl.account) ?? pl.loadout,
        lv: xp ? xp.plate(pl.account) ?? pl.lv : pl.lv,
        badge: badge ?? null,
        sendling: sendlingLooks.has(pl.account) ? sendlingLooks.get(pl.account) : pl.sendling ?? null,
      };
      const changed = ["loadout", "lv", "badge", "sendling"].some((k) => JSON.stringify(next[k]) !== JSON.stringify(pl[k]));
      Object.assign(pl, next);
      if ((changed || force) && pl.instance) toInstance(pl.instance, lookMsg(pl));
    }
  }
  /** A Send ID set its colours (POST /api/rh/meta/colors): everyone in its instance sees them now. */
  function colorsChanged(account, colors) {
    const pl = byAccount.get(account);
    if (!pl || !colors || !Object.values(colors).every((c) => HEX_COLOR.test(c))) return;
    pl.colors = colors;
    if (pl.instance) toInstance(pl.instance, lookMsg(pl));
  }
  /** A Send ID chose its ski gear (POST /api/rh/meta/ski): everyone in its instance sees it now. */
  function skiGearChanged(account, gear) {
    const pl = byAccount.get(account);
    if (!pl || !gear) return;
    pl.skiGear = gear;
    if (pl.instance) toInstance(pl.instance, lookMsg(pl));
  }
  /** Re-reads standing: a newly read-only account stops chatting, a banned one leaves (it may come back as a guest). */
  async function refreshStanding() {
    for (const pl of [...all]) {
      if (pl.guest || pl.closed) continue;
      const st = await facts.standing(pl.account).catch(() => null);
      if (!st) continue;
      if (st.banned) pl.ws.close(4003, "this account can't play right now");
      else pl.readOnly = st.readOnly || !st.known;
      pl.moderator = await facts.isModerator(pl.session, pl.account).catch(() => pl.moderator);
      if (playgroundLocked && facts.isOwnerSession) pl.owner = await facts.isOwnerSession(pl.session, pl.account).catch(() => pl.owner);
    }
  }

  // --- ticks -----------------------------------------------------------------------------------
  /** 10 Hz: one snapshot per instance with its movers, skipped for slow sockets. */
  function tick() {
    const now = clock();
    for (const list of shards.values()) {
      for (const inst of list) {
        const movers = [];
        for (const pl of inst.players.values()) {
          if (!pl.moved || !visible(pl)) continue;
          movers.push([pl.id, pl.p[0], pl.p[1], pl.p[2], pl.ry, pl.a, (pl.mvT ?? now) - now, ...(pl.cut ? [1] : [])]); // (when it was made: ms before n; 1: a warp's landing)
          pl.moved = pl.cut = false;
        }
        if (!movers.length) continue;
        const text = JSON.stringify({ t: "st", n: now, s: movers });
        for (const pl of inst.players.values()) {
          if (pl.ws.readyState !== 1) continue;
          if (pl.ws.bufferedAmount > L.snapBuffer) continue; // backpressure: this one is stale by the next tick anyway
          pl.ws.send(text);
        }
      }
    }
  }
  /** 1 Hz: the world map, `{ t: "map", s: [[id, x, y, z, v]] }` (whole metres; v 1: signed in with SendRH.com, its
   *  badge, else 0), every player in every region, guests too (the owner, 2026-12-08: "Show other users on the mini map
   *  always, show guests as white and verified users as green"; a guest is still unseen in the world itself), the seen
   *  ones first, the first L.mapMax in all, to every socket; nothing while there's no one to see anyone. */
  function mapTick() {
    if (all.size < 2) return;
    const s = [];
    for (const seen of [true, false])
      for (const pl of all) {
        if (s.length >= L.mapMax) break;
        if (!pl.hello || pl.closed || !pl.region || !pl.p || visible(pl) !== seen) continue;
        s.push([pl.id, Math.round(pl.p[0]), Math.round(pl.p[1]), Math.round(pl.p[2]), pl.badge ? 1 : 0]);
      }
    if (!s.length) return;
    const text = JSON.stringify({ t: "map", s });
    for (const pl of all) {
      if (!pl.hello || pl.closed || pl.ws.readyState !== 1 || pl.ws.bufferedAmount > L.snapBuffer) continue; // (a slow socket skips it, as a snapshot)
      pl.ws.send(text);
    }
  }
  /** Every few seconds: public barks, one NPC line now and then in each region with people in it, to them alone. They
   *  travel as `npc` (a speech bubble over the NPC), never as `chat`: the chat is the players' own. */
  function barkTick() {
    const t = clock();
    for (const list of shards.values()) {
      for (const inst of list) {
        for (const region of new Set([...inst.players.values()].map((pl) => pl.region))) {
          if (!inst.barks.has(region)) inst.barks.set(region, { at: t + 8000 + random() * 12_000, last: null }); // (not as the first one walks in)
          const next = inst.barks.get(region);
          if (t < next.at) continue;
          next.at = t + 30_000 + random() * 30_000;
          const lines = barks(region).filter((b) => b.text !== next.last);
          if (!lines.length) continue;
          const b = lines[Math.floor(random() * lines.length)];
          next.last = b.text;
          toInstance(inst, { t: "npc", npc: b.npc, text: b.text }, { region });
        }
      }
    }
  }
  /** Every 15 s: a socket that didn't answer the last ping is gone. */
  function heartbeat() {
    for (const pl of [...all]) {
      if (!pl.alive) {
        pl.ws.terminate();
        drop(pl);
        continue;
      }
      pl.alive = false;
      try {
        pl.ws.ping();
      } catch {}
    }
  }
  /** Every 30 s: positions saved, a half-empty instance joined to the one before it, looks and standing re-read. */
  async function slowTick() {
    for (const pl of all) if (pl.account && pl.dirty && pl.region) save(pl);
    gather();
    await refreshLooks().catch(() => {});
    await refreshStanding().catch(() => {});
  }

  let timers = [];
  return {
    connect,
    tick,
    mapTick,
    barkTick,
    heartbeat,
    slowTick,
    refreshLooks,
    colorsChanged,
    skiGearChanged,
    /** The races, the heats and what Send IDs were in the middle of alone, as the server before this one left them (keep.mjs). */
    wake() {
      each((g) => g.load?.());
    },
    start() {
      this.wake();
      timers = [setInterval(tick, 100), setInterval(mapTick, 1000), setInterval(barkTick, 5000), setInterval(heartbeat, 15_000), setInterval(() => slowTick().catch(() => {}), 30_000)];
      if (race) timers.push(setInterval(() => race.tick(), 1000)); // a ring nobody took moves on
      if (party) timers.push(setInterval(() => party.tick(), 250), setInterval(() => party.slow().catch(() => {}), 3000)); // AirDrop Parties: drops fall, catches reach the chain
      if (ski) timers.push(setInterval(() => ski.tick(), 250)); // the ski resort's heats: open, count down, go, results
      if (sports) timers.push(setInterval(() => sports.tick(), 1000 / 30), setInterval(() => sports.slow(), 5000)); // Send Sports: every live match at 30 Hz; bookings' promos
      if (circuit) timers.push(setInterval(() => circuit.tick(), 250), setInterval(() => circuit.drive(), 1000 / 30)); // the circuit's races: open, the grid, the lights, go, results; its NPC racers drive at 30 Hz
      for (const t of timers) t.unref?.();
    },
    stop(code = 1012, reason = "the world is restarting") {
      timers.forEach(clearInterval);
      timers = [];
      for (const pl of [...all]) {
        if (pl.account && pl.hello && pl.region) save(pl);
        pl.ws.close(code, reason);
        drop(pl);
      }
      // (everyone's away now, their places kept: what's on is written for the next server to take up again)
      each((g) => g.save?.());
    },
    /** A Send ID in the world now (for its friends: friends.mjs checks they are), or null. */
    presence(account) {
      const pl = byAccount.get(account);
      if (!pl || pl.guest || !pl.hello || pl.closed || !pl.instance) return null;
      return { name: pl.name, region: pl.region, instance: pl.instance.n, room: count(pl.instance) < L.instance };
    },
    /** Where a Send ID is right now (for the NPCs), or null. */
    whereIs: (account) => {
      const pl = byAccount.get(account);
      return pl?.region ? { region: pl.region, p: pl.p, settled: settled(pl, clock()) } : null; // (settled: really travelled there, travel.mjs)
    },
    /** `instances`: how many are in each region, guests too, by instance of its list. */
    stats: () => ({ connections: all.size, players: [...all].filter((p) => !p.guest && p.hello).length, instances: Object.fromEntries(WORLD_REGIONS.map((r) => [r, shards.get(shardOf(r)).map((i) => [...i.players.values()].filter((p) => p.region === r).length)])) }),
    _players: all,
  };
}
