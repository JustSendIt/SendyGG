// What your hands feel of the game in VR (owner, 2026-12-28: "make sure all interactions in VR have subtle haptic feedback
// loops that are different and make sense per the interaction"): every kind of thing that happens to you has a short
// pattern of its own, in the hand it happens to, and as strong as it was. A game says what happened by the name of its own
// sound (meta/sounds.js, sfx.js; heard or not) or of the moment (SEE.feel); what goes on and on (an engine, an edge in the
// snow, a rail under a board) it says every frame (SEE.hum). Pure: pulse(side, k, ms) is session.js's, so the tests read it.

// a pattern: which hand, then its beats: [how strong 0 … 1, for how many ms, how many ms of nothing after it]
//   hand    the one that did it         both    your whole body
//   turns   one after the other         across  from one hand to the other, beat by beat
// (a number instead: the hand that did it, and that share of it in the other)
// (a game may also say the name of a pattern itself: SEE.feel("chest"))
const hand = (...b) => ({ to: "hand", b }), both = (...b) => ({ to: "both", b }), turns = (...b) => ({ to: "turns", b }), across = (...b) => ({ to: "across", b }), two = (share, ...b) => ({ to: share, b });
/** The same beat n times, each `by` as strong as the one before. */
const again = (n, [k, ms, gap], by = 1) => Array.from({ length: n }, (_, i) => [k * by ** i, ms, gap]);

export const FEELS = {
  // the page, and the hologram on your wrist
  over: hand([0.12, 14]), press: hand([0.5, 22]), tap: hand([0.2, 14]), slide: hand([0.08, 8]), no: hand([0.24, 26, 36], [0.24, 26]),
  told: hand([0.18, 16, 50], [0.28, 26]), open: hand([0.2, 12, 16], [0.36, 14, 16], [0.55, 20]), close: hand([0.35, 14, 18], [0.18, 12]),
  // your legs
  step: turns([0.07, 9]), jump: both([0.18, 20]), leap: both([0.12, 12, 24], [0.26, 20]), land: both([0.62, 34], [0.18, 44]), pound: both([0.9, 60, 14], [0.35, 90]),
  dodge: across([0.24, 26], [0.16, 30]), bump: both([0.42, 26]), sit: both([0.2, 30, 40], [0.1, 40]),
  // flying
  liftoff: both([0.1, 40], [0.22, 40], [0.4, 70]), cutoff: both([0.24, 40], [0.1, 60]), blast: both([0.6, 60], [0.34, 60], [0.15, 90]), thrum: both([0.08, 50]),
  ready: hand([0.12, 8, 50], [0.24, 12]), notyet: hand([0.14, 44]), low: both([0.26, 26, 60], [0.26, 26]),
  // doors, warps, what's near
  near: hand([0.1, 10]), door: hand([0.2, 10, 60], [0.38, 26]), warp: across([0.1, 40], [0.2, 45], [0.32, 50], [0.16, 60]), arrive: both([0.1, 50, 16], [0.2, 50, 16], [0.3, 60]), region: both([0.09, 100]),
  // water
  splash: both([0.5, 34], [0.24, 60], [0.1, 90]), stroke: turns([0.07, 40], [0.18, 70], [0.07, 50]), bubble: turns([0.06, 8]), dive: both([0.28, 50], [0.12, 130]), gasp: both([0.24, 70]),
  heart: both([0.34, 26, 110], [0.2, 36]), spray: both(...again(4, [0.16, 12, 16], 0.8)), wave: both([0.14, 80], [0.34, 120], [0.16, 160]),
  // a wall, a rope
  grab: hand([0.36, 16]), catch: hand([0.6, 24, 24], [0.26, 40]), foot: both([0.08, 10]), slip: hand(...again(5, [0.34, 12, 14], 0.8)), chalk: both(...again(5, [0.12, 8, 24])), clip: hand([0.2, 8, 34], [0.42, 9]),
  rope: both([0.36, 40], [0.18, 130]), tired: both(...again(4, [0.14, 16, 20])), bell: both([0.5, 30], [0.28, 120], [0.13, 240]), perfect: hand([0.16, 8, 36], [0.26, 8, 36], [0.4, 14]),
  // boards, skis, wheels
  pop: both([0.38, 14]), push: hand([0.2, 34]), trick: both([0.14, 8, 40], [0.26, 12]), big: both([0.18, 12, 34], [0.28, 14, 34], [0.44, 34]), bail: both([0.75, 44, 26], [0.42, 36, 40], [0.2, 30]),
  gate: both([0.24, 14]), miss: both([0.28, 50, 40], [0.16, 80]), rough: both([0.3, 18, 10], [0.2, 18]), clack: both([0.32, 9, 26], [0.24, 9]), shove: both([0.24, 44]), gear: both([0.34, 14]), rev: both([0.16, 24, 6], [0.36, 40, 6], [0.2, 70]), crash: both([0.85, 50], [0.4, 80], [0.15, 110]),
  // a ball, by what meets it
  kick: hand([0.62, 28]), stick: two(0.5, [0.6, 10], [0.14, 34]), strings: hand([0.55, 16], [0.13, 40]), slap: hand([0.52, 26], [0.14, 26]), bat: two(0.7, [0.95, 16], [0.3, 40], [0.12, 60]), glove: hand([0.55, 40]), bounce: hand([0.16, 12]),
  loose: hand([0.24, 14]), hold: hand([0.34, 18]), rim: hand([0.22, 10], [0.09, 80]), swish: both(...again(4, [0.12, 8, 18], 0.85)), net: both([0.2, 60]), post: both([0.36, 12], [0.14, 110]), boards: both([0.5, 30], [0.2, 60]),
  tackle: both([0.8, 46], [0.3, 60]), pins: both(...again(5, [0.4, 10, 22], 0.78)), roll: hand([0.3, 20], [0.14, 120]),
  club: two(0.6, [0.85, 14], [0.16, 60]), putt: two(0.4, [0.28, 10]), cup: both([0.18, 9, 60], [0.18, 9, 50], [0.34, 18]), swing: hand([0.16, 40]),
  // guns, each class its own
  pistol: hand([0.55, 22]), smg: hand([0.34, 14]), rifle: two(0.35, [0.5, 20]), marksman: two(0.45, [0.66, 28]), sniper: two(0.6, [1, 44], [0.32, 70]), shotgun: two(0.6, [0.95, 48], [0.28, 50]), lmg: two(0.5, [0.48, 18]),
  launcher: two(0.7, [0.4, 24], [0.9, 70], [0.25, 90]), special: hand([0.2, 14, 8], [0.4, 14]), hit: hand([0.16, 10]), head: hand([0.22, 8, 30], [0.42, 12]), kill: hand([0.26, 14, 40], [0.5, 32]), reload: two(0.6, [0.24, 12]), empty: hand([0.16, 6]),
  whiz: both([0.12, 16]), plant: hand([0.26, 18, 60], [0.26, 18]), boom: both([0.9, 60], [0.45, 90], [0.18, 140]), metal: both([0.4, 12], [0.12, 50]),
  // hurt, and hand to hand
  hurt: both([0.62, 44]), strike: hand([0.6, 22]), heavy: hand([0.85, 34], [0.25, 40]), guard: both([0.5, 14, 12], [0.22, 50]), parry: two(0.6, [0.68, 12, 8], [0.12, 10, 8], [0.3, 60]), magic: hand([0.1, 30], [0.2, 30], [0.34, 40]), down: both([0.6, 60], [0.4, 90], [0.2, 140]), roar: both(...again(6, [0.3, 26, 10], 0.9)),
  // what you find, win and lose
  pick: hand([0.14, 8, 44], [0.26, 10]), coins: hand(...again(3, [0.17, 7, 40])), gift: both([0.08, 70], [0.18, 70], [0.32, 70], [0.65, 40]), chest: both([0.18, 18, 30], [0.28, 18, 30], [0.5, 44]),
  win: both([0.2, 16, 70], [0.3, 16, 70], [0.5, 56]), lose: both([0.32, 60, 60], [0.18, 120]), news: hand([0.14, 14, 50], [0.14, 14]), count: both([0.2, 18]), go: both([0.6, 100]), quake: both(...again(3, [0.2, 50, 6])),
  // things and weather
  soft: hand([0.14, 34]), squeeze: hand([0.1, 20], [0.24, 24]), spring: both([0.1, 20], [0.3, 26], [0.14, 30]), purr: both(...again(6, [0.12, 22, 14])), beat: hand([0.17, 20]), note: hand([0.13, 22]), clunk: both([0.32, 20, 30], [0.16, 24]),
  zap: both(...again(5, [0.42, 8, 12], 0.88)), thunder: both([0.12, 70], [0.42, 120], [0.2, 180], [0.08, 240]), gust: both([0.08, 70], [0.2, 110], [0.08, 90]), glow: both([0.06, 90], [0.13, 120], [0.06, 90]), firework: both([0.24, 22, 20], [0.1, 90], [0.05, 130]), horn: both([0.2, 320]),
};

/** A sound of your own doing → what it feels like. (null: nothing of it reaches a hand, and why) */
export const SOUND = {
  // the world (meta/sounds.js)
  jump: "jump", doubleJump: "leap", land: "land", pound: "pound", step: "step", bump: "bump", dodge: "dodge", flyOn: "liftoff", flyOff: "cutoff", blast: "blast", nitro: "blast", nitroReady: "ready", notReady: "notyet", thrum: "thrum",
  blip: "near", door: "door", warp: "warp", respawn: "arrive", region: "region",
  // the sea, the sky
  splash: "splash", stroke: "stroke", bubble: "bubble", dashWater: "blast", dive: "dive", gasp: "gasp", lowAir: "low", outOfAir: "heart", climb: "grab", scuba: "ready", clamShut: "clunk", treasure: "chest", torchOn: "tap", torchOff: "tap",
  cloudBoing: "spring", cloudHush: "gust", rustle: "soft", skyStar: "win", ringNew: "news", ringWin: "win", ringLost: "miss", padTick: "count", padRumble: "quake", padGo: "go", gondolaClunk: "clunk",
  thunder: "thunder", wxPuff: "gust", wxMist: "glow", wxGust: "gust", wxSun: "glow", wxThermal: "liftoff", wxPillow: "spring", wxRainbow: "win", wxZap: "zap", wxSplash: "splash",
  // things you use, gifts, the party
  useWhoosh: "swing", useSlam: "heavy", useZap: "magic", useGulp: "squeeze", usePop: "slap", useShine: "glow", useSplash: "splash", useStrum: "note", useJingle: "coins", useFlash: "press",
  presentOpen: "gift", newYearOpen: "gift", fwTick: "count", partyNews: "news", partySlip: "miss", partyCatch: "glove", success: "win",
  // ski, skate, surf, the circuit
  skiBeep: "count", skiGo: "go", skiGate: "gate", skiTrick: "trick", skiSend: "big", skPop: "pop", skKick: "push", skLand: "land", skSketch: "rough", skGrind: "clack", skTrick: "trick", skBig: "big", skSend: "big", skBail: "bail",
  surfPop: "pop", surfSet: "wave", surfTrick: "trick", surfCrash: "wave", cirLight: "count", cirGo: "go", cirBest: "win", cirHit: "crash", cirItem: "pick", cirShift: "gear",
  // Send Peak, Climbing, Skiing, Surfing, Golf
  pkGrab: "grab", pkClip: "clip", pkCatch: "catch", pkChalk: "chalk", pkSlip: "slip", pkOpen: "gust", pkCrash: "crash", pkSent: "bell",
  clmBeep: "count", clmGo: "go", clmGrab: "grab", clmFoot: "foot", clmLeap: "jump", clmCatch: "catch", clmPerfect: "perfect", clmChalk: "chalk", clmTired: "tired", clmHit: "crash", clmRope: "rope", clmWarn: "low", clmBell: "bell",
  skrBeep: "count", skrGo: "go", skrClack: "clack", skrShove: "shove", skrGate: "gate", skrShot: "rifle", skrHit: "head", skrMiss: "miss", skrHome: "win", skrTrick: "trick", skrBig: "big", skrCrash: "crash",
  srfBeep: "count", srfGo: "go", srfHorn: "horn", srfPop: "pop", srfMove: "trick", srfBig: "big", srfSmack: "slap", srfSplash: "wave", srfSpit: "spray", srfBank: "win",
  golfHit: "club", golfCup: "cup",
  // Send Royale and Arenas: a gun by its class (meta/royale/haptics.js), and the way down
  "gun:pistol": "pistol", "gun:smg": "smg", "gun:rifle": "rifle", "gun:marksman": "marksman", "gun:sniper": "sniper", "gun:shotgun": "shotgun", "gun:lmg": "lmg", "gun:launcher": "launcher", "gun:special": "special",
  "gun:boom": "boom", "gun:metal": "metal", "gun:heart": "heart", "gun:hit": "hit", "gun:head": "head", "gun:kill": "kill", "gun:hurt": "hurt", "gun:step": "reload", "gun:empty": "empty", "gun:near": "whiz", "gun:plant": "plant", "gun:land": "land",
  royalePack: "clip", royaleSputter: "tired", royaleFuel: "low", royaleHop: "jump", royaleHatch: "clunk", royaleWing: "gust", royaleThump: "land",
  // Send Sports, by hand (sports/hands.js): what the ball meets
  spKick: "kick", spClack: "stick", spPock: "strings", spSlap: "slap", spCrack: "bat", spMitt: "glove", spBounce: "bounce", spRim: "rim", spPost: "post", spSwish: "swish", spNetThud: "net", spBoards: "boards", spThud: "tackle", spPins: "pins", spRoll: "roll",
  // a fight, hand to hand (meta/combat/sounds.js)
  "fight:swing": "swing", "fight:hit": "strike", "fight:crit": "heavy", "fight:heavy": "heavy", "fight:slam": "pound", "fight:pound": "pound", "fight:splat": "heavy", "fight:broken": "crash", "fight:dash": "dodge", "fight:dodge": "dodge", "fight:block": "guard", "fight:parry": "parry", "fight:boom": "boom", "fight:cast": "magic",
  "fight:lock": "tap", "fight:unlock": "tap", "fight:hurt": "hurt", "fight:ko": "down", "fight:tell": null, // (a foe about to strike: seen, and heard from its side)
  // the quirks and the cubes (meta/fun)
  bling: "coins", popOut: "slap", juke: "dodge", puffed: "tired", powerDown: "cutoff", stomp: "land", bloom: "glow", boing: "spring", hic: "bump", march: "beat", bonk: "bump", spill: "coins", shard: "pick", secret: "perfect", star: "win", save: "glow", alert: "news",
  encounter: "zap", hit: "strike", hitBig: "heavy", hitWeak: "soft", ouch: "hurt", pump: "magic", dump: "magic", hodl: "guard", toss: "loose", zap: "zap", wobble: "soft", lock: "clip", caught: "win", breakout: "slap", faint: "down", flee: "dodge", retroOn: "liftoff", retroOff: "cutoff",
  q_boing: "spring", q_superBoing: "liftoff", q_hodlPress: "guard", q_vend: "clunk", q_rockTalk: "purr", q_tile: "note", q_beat: "beat", q_moleUp: "near", q_bonk: "strike", q_goldBonk: "heavy", q_moleEnd: "win", q_boom: "boom", q_squeak: "squeeze", q_quack: "squeeze", q_coin: "coins",
  q_zipOn: "clip", q_zipWhir: "thrum", q_zipOff: "land", q_kick: "kick", q_gong: "bell", q_shutter: "press", q_meow: "soft", q_purr: "purr", q_buzz: "no", q_alarm: "low", q_pop: "tap", q_sad: "miss", q_portal: "warp", q_thunder: "thunder", q_drip: null, q_sunny: "glow", q_ding: "note",
  q_woof: "soft", q_chime: "note", q_tweet: null, q_clunk: "clunk", q_whoosh: "swing", q_fanfare: "win", q_tick: "count", q_pluck: "note", q_found: "perfect", // (a drip off a roof, a bird: only heard)
  jetski: "rev", atvRev: "rev", motoRev: "rev", sledRev: "rev", royalePad: "liftoff", lilyBoing: "spring", boop: "soft",
  golfLand: null, golfPlop: null, rideHum: null, emote: null, dolphin: null, gm: null, puff: null, derp: null, whale: null, squidJet: null, royaleFire: null, royaleFuse: null, frogCroak: null, frogEep: null, frogPlop: null, // (over there: only heard)
  type: null, menu: null, whoosh: null, // (a letter as it's written; the Menu is a press already; air going by)
};
/** What runs on, by the sound of it, said again five times a second: which hum, and how much of it is its engine turning. */
export const RUNS = { jetHum: "engine", sledHum: "engine", atvHum: "engine", motoHum: "engine" };
/** Sounds that come from a place in the world and are yours all the same. */
const YOURS = new Set(["golfHit", "golfCup", "jetski", "atvRev", "motoRev", "sledRev", "royalePad", "lilyBoing", "boop", ...Object.keys(RUNS), "fight:hit", "fight:crit", "fight:heavy"]);
/** The page's own sounds (sfx.js): only what's more than the press that did it. */
export const PAGE = {
  success: "win", coin: "pick", coins: "coins", gem: "pick", shield: "guard", levelup: "win", achievement: "win", "quest-complete": "win", unlock: "chest", chest: "chest", rare: "chest", reveal: "perfect", purchase: "coins", powerup: "liftoff",
  error: "no", "error-soft": "no", notify: "news", toast: null, sword: "swing", hit: "strike", crit: "heavy", ko: "down", magic: "magic", "monster-roar": "roar", crash: "crash", cut: "clip", stamp: "press", time: "beat", launch: "blast", "gift-charge": "quake", "gift-burst": "gift", "pick-land": "land",
}; // (a toast comes up before you, and that's felt: told)

/** What runs on, told every frame: how strong it is, and whether it shakes (its beat in ms; 0: even). k: 0 … 1. */
export const HUMS = {
  charge: [0.3, 0], engine: [0.17, 0], skid: [0.34, 38], snow: [0.2, 0], ice: [0.3, 46], water: [0.13, 90], wheels: [0.13, 54], rail: [0.34, 30], rope: [0.24, 44], wind: [0.12, 120], grip: [0.16, 70], tube: [0.16, 60], fire: [0.32, 40],
};

/**
 * A ball match's moments (sports/main.js): your own touch of the ball where a button made it (one by your hand has been felt
 * by then), what another player does to you, and the points. A name for each sport, or one for them all.
 */
const BALL = { soccer: "kick", hockey: "stick", tennis: "strings", volley: "slap", bowling: "roll", putt: "putt" };
const YOU = {
  shot: BALL, pass: BALL, clear: BALL, serve: BALL, hit: BALL, bowl: BALL, pitch: BALL, throw: BALL, putt: BALL, contact: "bat", catch: "glove", rebound: "glove", int: "glove", fielded: "glove", save: "glove", won: "hold",
  steal: "strike", block: "slap", tackle: "tackle", crossover: "dodge", score: "swish", holed: "cup", swingMiss: "swing", whiff: "swing", drop: "miss", bobble: "miss", airball: "miss", foul: "no", clock: "no",
};
const ON = { tackle: "tackle", steal: "slip", foul: "shove", block: "miss" };
const POINTS = { goal: ["win", "lose"], td: ["win", "lose"], homer: ["win", "lose"], over: ["win", "lose"], score: ["news"], point: ["news"], game: ["news"] };
/** e: one of the match's events; me: who you play; mine: your side; at: whose turn at bat it is. → one of FEELS, or null. */
export function matchFeel(sport, e, me, mine, at = null) {
  if (e.by === me && me >= 0 && YOU[e.e]) return e.hand ? null : typeof YOU[e.e] === "string" ? YOU[e.e] : (YOU[e.e][sport] ?? "loose");
  if (e.on === me && me >= 0 && ON[e.e]) return ON[e.e];
  if (e.e === "switch" && e.to === me) return "ready"; // (you're another player now)
  const side = e.side ?? e.winner ?? (e.e === "homer" ? at : null);
  return (side != null && mine >= 0 && POINTS[e.e]?.[side === mine ? 0 : 1]) || null;
}

const LONG = 45, WALK = 170, NEAR = 700; // ms: what's told twice in that long is one thing; feet are never faster than that; and nor is what you walk by
const peak = (b, i = 0) => b.slice(i).reduce((m, [k]) => Math.max(m, k), 0);

/** pulse(side, k, ms): the headset's own; soft(): how much of it you want (Settings: 0 none … 1). */
export function createFeel(pulse, soft = () => 1) {
  const H = { left: { b: null, i: 0, at: 0, k: 0, hum: 0 }, right: { b: null, i: 0, at: 0, k: 0, hum: 0 } }, last = {}, hums = new Map();
  let turn = "left";
  const other = (s) => (s === "left" ? "right" : "left");
  const beat = (side, now) => {
    const h = H[side], [k, ms, gap = 0] = h.b[h.i++], s = soft();
    if (k * h.k * s > 0.012) pulse(side, Math.min(1, k * h.k * s), ms);
    h.at = now + ms + gap;
    if (h.i >= h.b.length) h.b = null, (h.hum = h.at);
  };
  /** A pattern in one hand: a stronger one takes over from a weaker, and a weaker waits for no one: it's left out. */
  const start = (side, b, k, now) => {
    const h = H[side];
    if (!(k > 0) || (h.b && peak(h.b, h.i) * h.k > peak(b) * k * 1.4)) return;
    Object.assign(h, { b, i: 0, k }), beat(side, now);
  };
  return {
    /** name: one of FEELS; side: the hand that did it; k: how strong (1: as it's written). */
    play(name, side = "right", k = 1, now = performance.now()) {
      const f = FEELS[name];
      if (!f || !soft() || now - (last[name + side] ?? -1e9) < (f.to === "turns" ? WALK : name === "near" ? NEAR : LONG)) return false;
      last[name + side] = now;
      if (f.to === "both") start("left", f.b, k, now), start("right", f.b, k, now);
      else if (f.to === "turns") start((turn = other(turn)), f.b, k, now);
      else if (f.to === "across") {
        // (each hand has its own beats, and waits through the other's)
        const wait = f.b.map(([, ms]) => [0, ms]);
        start(other(side), f.b.map((x, i) => (i % 2 ? wait[i] : x)), k, now), start(side, f.b.map((x, i) => (i % 2 ? x : wait[i])), k, now);
      } else start(side, f.b, k, now), typeof f.to === "number" && start(other(side), f.b, k * f.to, now);
      return true;
    },
    /** A sound of the game's (o: what it was played with; from: whose table it's in), felt if it's yours: not somebody else's, nor a letter being written, nor what's a way off. */
    heard(name, o = null, side = "right", now = performance.now(), from = SOUND) {
      if (o?.tap === false || o?.felt === false || (o?.at && !YOURS.has(name)) || (name.startsWith("q_") && o?.v < 0.4)) return false;
      if (RUNS[name]) return this.hum(RUNS[name], 0.35 + 0.65 * (o?.rpm ?? 0.5), null, now + 160), true;
      const k = o?.impact ?? o?.k ?? o?.v ?? null;
      return this.play(name === "golfHit" && o?.putt ? "putt" : name in from ? from[name] : name, side, k == null ? 1 : 0.35 + 0.65 * Math.max(0, Math.min(1.4, k)), now);
    },
    /** What runs on: said again within a tenth of a second, or it's over. side: one hand's own, or null for both. */
    hum(name, k, side = null, now = performance.now()) {
      if (HUMS[name]) hums.set(name + (side ?? ""), { name, k: Math.max(0, Math.min(1, k)), side, at: now });
    },
    /** Every frame. */
    update(now = performance.now()) {
      for (const side of ["left", "right"]) {
        const h = H[side];
        while (h.b && now >= h.at) beat(side, Math.max(now - 30, h.at));
        if (h.b || now < h.hum) continue;
        let best = 0;
        for (const [key, u] of hums) {
          if (now - u.at > 100) hums.delete(key);
          else if (!u.side || u.side === side) {
            const [top, every] = HUMS[u.name];
            best = Math.max(best, top * u.k * (every ? 0.35 + 0.65 * ((now / every + (side === "left" ? 0.5 : 0)) % 1) : 1));
          }
        }
        if ((best *= soft()) > 0.02) pulse(side, best, 34), (h.hum = now + 26);
      }
    },
    stop() {
      for (const h of Object.values(H)) h.b = null;
      hums.clear();
    },
  };
}
