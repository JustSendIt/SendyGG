// Player progress: XP and levels, the daily streak, daily quests, the Codex of
// mastered contract features, and the activity feed. Saved on the game server:
// on the practice chain in game/.save/progress.json, next to the chain
// journal, so wiping one wipes both and they never disagree; on the testnet
// one save per player wallet (game/.testnet/players/).
//
// On the public game (NET.public, game/PUBLIC.md) the server picks the save from
// who you are, never from the page: your own practice account on the shared
// practice world, your Send Town session on the testnet. A testnet visitor who
// hasn't signed in keeps their progress in this browser (localStorage) until
// they do, and it comes along to the server then if the server has none.
import { C, ZeroAddress, api } from "./chain.js";
import { NET, Wallet } from "./net.js";
import { SFX } from "./sfx.js";
import { confetti, pop, toast } from "./ui.js";
import { dayBefore, dayOf } from "./engine/dayclock.js";
import { celebrate } from "./engine/celebrate.js";

export const P = {};
const listeners = new Set();
let saveTimer = 0;

/** What a player who typed no name is called (the owner, 2026-12-08; the NPCs already greeted players as "Sender!"). */
export const DEFAULT_NAME = "Sender";
const OLD_DEFAULT_NAME = "Forgemaster"; // (until 2026-12-08: a save that holds it never chose it, so it reads as the new one)

const DEFAULTS = () => ({
  v: 1,
  name: "",
  createdAt: Date.now(),
  xp: 0,
  shards: 0,
  streak: { count: 0, best: 0, lastDay: null },
  days: {},
  done: {},
  world: { diamond: null, contracts: {}, modules: {}, seeded: {} },
  stats: { txs: 0, reverts: 0, gas: "0", raids: 0, faces: 0 },
  feed: [],
  settings: { sound: true, motion: true, gfx: "auto", dist: "high" }, // gfx and dist: Settings → Graphics (meta/view.js)
  player: 0,
  sealed: [],
  tour: 0,
  farms: {}, // Send Farms panels: drop allowlists and gauge commit salts, so reveals survive a reload
});

// A testnet player without a wallet who signed in to Send Town with email
// (sendrh/shell.js) keeps their progress under a key made from their Send ID:
// the server files saves by a 40-hex key, so it is a stand-in address that no
// wallet holds ("0x5e4d0000e3a1" then the Send ID). Never an address to send to.
let emailKey = null;
export const setEmailSaveKey = (sendId) => (emailKey = sendId ? "0x5e4d0000e3a1" + BigInt(sendId).toString(16).padStart(28, "0") : null);
const saveKey = () => Wallet.account ?? emailKey;

/** Where this player's progress lives on the server. */
const progressUrl = () => (NET.public ? (NET.testnet ? "/api/progress?net=testnet" : "/api/progress") : NET.testnet ? `/api/progress?net=testnet&player=${saveKey()}` : "/api/progress");

// --- the public game: the server's save, or this browser's ----------------------------
let publicSession = false; // a public testnet visitor signed in to Send Town: the server keeps their save
export const setPublicSession = (on) => (publicSession = Boolean(on));
const LOCAL_SAVE = () => `send.progress.${NET.id}`;
const readLocal = () => {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_SAVE()) ?? "null");
  } catch {
    return null;
  }
};
const writeLocal = (body) => {
  try {
    localStorage.setItem(LOCAL_SAVE(), JSON.stringify(body));
  } catch {}
};
/** "server", "browser" (a public testnet visitor who hasn't signed in) or null (nobody to save for yet). */
function saveTo() {
  if (!NET.public) return NET.testnet && !saveKey() ? null : "server";
  if (NET.visitor) return C.accounts[0] && C.accounts[0] !== ZeroAddress ? "server" : null;
  return publicSession ? "server" : "browser";
}

export async function loadProgress() {
  const to = saveTo();
  if (!to) {
    // nobody connected yet: a blank page of progress until a wallet is (or, on the public practice world, an account)
    for (const k of Object.keys(P)) delete P[k];
    Object.assign(P, DEFAULTS());
    return P;
  }
  let saved;
  let carried = false;
  if (to === "browser") saved = readLocal() ?? {};
  else {
    saved = await api(progressUrl()).catch((e) => {
      if (!NET.public) throw e;
      publicSession = false; // the session ended: this browser keeps the progress until the next sign-in
      return readLocal() ?? {};
    });
    // a visitor who played before signing in: their browser's progress comes along, if the server has none
    const local = NET.public && NET.testnet && !saved.name ? readLocal() : null;
    if (local?.name) (saved = { ...local, saveId: saved.saveId }), (carried = true);
  }
  for (const k of Object.keys(P)) delete P[k]; // a different wallet must not inherit the last one's progress
  Object.assign(P, DEFAULTS(), saved, { world: { ...DEFAULTS().world, ...(saved.world ?? {}) } });
  if (P.name === OLD_DEFAULT_NAME) P.name = DEFAULT_NAME;
  if (carried) save();
  return P;
}

/**
 * A public testnet visitor just signed in: the server keeps their save from now on. With a save there
 * already (another browser's), the page starts again from it; without one, this browser's progress goes up.
 */
export async function adoptServerSave() {
  if (!NET.public || !NET.testnet || publicSession) return;
  publicSession = true;
  const saved = await api(progressUrl()).catch(() => null);
  if (!saved) return void (publicSession = false);
  if (saved.name) {
    try {
      sessionStorage.setItem("title.seen", "1");
    } catch {}
    return location.reload();
  }
  P.saveId = saved.saveId;
  await saveNow().catch(() => {});
}
let pending = false; // a save is waiting out its 250 ms
export function save() {
  clearTimeout(saveTimer);
  const to = saveTo();
  if (!to) return; // nothing to save until a wallet is connected (or an email account signed in, or a practice account made)
  pending = true;
  saveTimer = setTimeout(() => {
    pending = false;
    if (saveTo() === "browser") writeLocal(P);
    else api(progressUrl(), P, "PUT").catch(saveFailed);
  }, 250);
  for (const fn of listeners) fn();
}
/**
 * The page is going away (a closed tab, a reload, another app in front): write a waiting save now,
 * so XP earned in its last 250 ms isn't lost. keepalive lets the request outlive the page; browsers
 * cap such a body at 64 KiB, so a bigger save goes as a plain request (a closing tab may cut it short).
 */
function flushSave() {
  if (!pending) return;
  clearTimeout(saveTimer);
  pending = false;
  if (saveTo() === "browser") return writeLocal(P);
  const body = JSON.stringify(P);
  fetch(progressUrl(), { method: "PUT", headers: { "content-type": "application/json" }, body, keepalive: new TextEncoder().encode(body).length < 60_000 }).catch(() => {});
}
addEventListener("pagehide", flushSave);
addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flushSave());
/** A save the server refuses as stale means the world was reset under this page: start over from the new one. */
function saveFailed(e) {
  if (String(e?.message).startsWith("stale save")) location.reload();
  else if (NET.public && /sign in|session ended|still being set up|start a practice game|saving too often/i.test(String(e?.message))) {
    // the public game: no session (any more), or a moment's limit: this browser keeps it meanwhile
    if (!/saving too often/i.test(String(e?.message))) publicSession = false;
    writeLocal(P);
  } else console.error("save failed", e);
}
/** Saves right away (before a reload, which would drop the debounced save). */
export function saveNow() {
  clearTimeout(saveTimer);
  pending = false;
  for (const fn of listeners) fn();
  const to = saveTo();
  if (to !== "server") return Promise.resolve(to === "browser" ? writeLocal(P) : undefined);
  return api(progressUrl(), P, "PUT").catch((e) => {
    saveFailed(e);
    throw e;
  });
}
export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// --- levels -----------------------------------------------------------------
// A guest's level: the page's own count of its XP (this table). A Send ID's level is the game server's (meta/uxp.js,
// game/meta/xp.mjs: one level from everything earned in Sendy Universe, never going down), which this page only shows;
// P.xp still fills the Starter Pass's tiers.
/** Set by meta/uxp.js: () => this Send ID's level from the server, or null. */
export const SERVER_LEVEL = { of: null };
/**
 * A step only the page sees (a chapter, a campaign step, a tour stop, a Codex mastery, a daily quest): told to the game
 * server, which pays a Send ID by its own table (game/meta/steps.mjs); meta/uxp.js sets `done`. A guest's stays the page's.
 */
export const STEP = { done: null, waiting: [] };
export const stepDone = (kind, id = null) => {
  try {
    if (STEP.done) STEP.done(kind, id);
    else if (STEP.waiting.length < 50) STEP.waiting.push([kind, id, today(), Date.now()]); // (before meta/uxp.js starts: told then)
  } catch {}
};
/** XP needed to go from level L to L+1. */
export const stepFor = (L) => 200 + 150 * (L - 1);
export function levelOf(xp) {
  let L = 1, need = stepFor(1), left = xp;
  while (left >= need) {
    left -= need;
    L++;
    need = stepFor(L);
  }
  return { level: L, into: left, need };
}
const RANKS = [
  [1, "Rough Stone"],
  [3, "Cutter"],
  [5, "Polisher"],
  [8, "Jeweler"],
  [12, "Gemsmith"],
  [16, "Diamond Hands"],
  [20, "Legend of Send"],
];
export const rankOf = (level) => RANKS.filter(([l]) => level >= l).at(-1)[1];

export function gainXP(n, near) {
  if (!n) return;
  const before = levelOf(P.xp).level;
  P.xp += n;
  pop(`+${n} XP`, near);
  const after = levelOf(P.xp).level;
  if (after > before && !SERVER_LEVEL.of?.()) {
    P.shards += 25 * (after - before);
    SFX.play("levelup");
    confetti(innerWidth / 2, innerHeight / 3, { count: 60 });
    toast(`🏆 Level ${after}! You are now a ${rankOf(after)}. +${25 * (after - before)} 💎 shards`, { ms: 4200 });
    // Sendy's small pop (engine/celebrate.js: it takes no input, so a level up in the middle of a game is never in the way)
    celebrate({ kind: "level", tier: "small", title: `Level ${after}!`, sub: `${rankOf(after)} · +${25 * (after - before)} 💎` });
  }
  save();
}

// --- days, streak and quests --------------------------------------------------
// One day for everything daily: the game server's, which is the UTC day (engine/dayclock.js). The calendar and the
// quests used to turn over at this device's own midnight while the Send Blocks and the boards turned over on the
// server's, so "tomorrow" came at two moments.
export const today = () => dayOf();

// A save made before the days moved to the server's has its last check-in under this device's calendar day, which can be
// a day either side of the server's. Until the first check-in on the new clock (streak.clock), a streak holds across
// that one-day slip, so nobody loses theirs to the change.
const continues = (t) => {
  const last = P.streak.lastDay, y = dayBefore(t);
  return Boolean(last) && (last === y || (P.streak.clock !== "utc" && last === dayBefore(y)));
};
/** The streak count today's check-in would make (it continues from yesterday, else starts again). */
export const nextStreak = () => (checkedInToday() ? P.streak.count : continues(today()) ? P.streak.count + 1 : 1);
/** What a check-in at streak `n` pays: the same formula checkIn uses. */
export const checkInPay = (n) => ({ xp: Math.min(10, n) * 10 + 20, shards: 5 + Math.min(10, n) });

export function checkedInToday() {
  return Boolean(P.streak.lastDay) && P.streak.lastDay >= today(); // (>=: an old save's device day can be the server's tomorrow)
}
/** Daily check-in: once a day (the server's day); the streak continues from yesterday, else restarts. */
export function checkIn(near) {
  const t = today();
  if (checkedInToday()) return false;
  P.streak.count = continues(t) ? P.streak.count + 1 : 1;
  P.streak.best = Math.max(P.streak.best, P.streak.count);
  P.streak.lastDay = t;
  P.streak.clock = "utc";
  const { xp: bonus, shards } = checkInPay(P.streak.count);
  P.shards += shards;
  SFX.play("coin");
  confetti(near ? near.getBoundingClientRect().left + 40 : innerWidth / 2, near ? near.getBoundingClientRect().top : innerHeight / 3);
  gainXP(bonus, near);
  toast(`🔥 Day ${P.streak.count} streak! +${bonus} XP, +${shards} 💎`, { ms: 3600 });
  return true;
}

/**
 * Quest templates: things to do in Sendy Universe. `guest` = nobody needs an account for it (a guest's three come from
 * these alone); `needs` = world module ids that must be cut in first; `go` = where its Go button leads (engine/hud.js
 * questGo: a Menu tab, a Menu feature, a page, or the world with a hint), and a quest with `needs` and no `go` goes to
 * the place its first module lives at. The XP is the size it always was (25 to 70).
 */
export const QUEST_POOL = [
  { id: "visit", text: "Step inside 3 different places", key: "visit", target: 3, xp: 40, guest: true, go: { menu: "places" } },
  { id: "talk", text: "Talk to 2 of the characters (Sendy, Ribbit, Shibe…)", key: "talk", target: 2, xp: 60, guest: true, go: { feature: "social" } },
  { id: "warp", text: "Warp to a place from the Menu", key: "warp", target: 1, xp: 25, guest: true, go: { menu: "places" } },
  { id: "guide", text: "Read 3 parts of the guide in About", key: "guide", target: 3, xp: 50, guest: true, go: { route: "about" } },
  { id: "emote", text: "Do 3 emotes in the world", key: "emote", target: 3, xp: 40, guest: true, go: { world: "Press 1 to 6 (or tap 😀) to do an emote" } },
  { id: "photo", text: "Take a photo in the world", key: "photo", target: 1, xp: 60, guest: true, go: { world: "Press P for photo mode (or tap 📸), then take the picture" } },
  { id: "hero", text: "Send a hero on a quest at Adventurers' Gate", key: "quest", target: 1, xp: 50, needs: ["quest"] },
  { id: "train", text: "Train a hero at the Training Grounds", key: "train", target: 1, xp: 40, needs: ["train"] },
  { id: "fight", text: "Win 2 fights at the Monster Lair", key: "fight-win", target: 2, xp: 70, needs: ["monster"] },
  { id: "arena", text: "Fight in the arena at The Colosseum", key: "arena", target: 1, xp: 60, needs: ["arena"] },
  { id: "craft", text: "Craft or buy an item at the General Store", key: "item", target: 1, xp: 50, needs: ["shop"] },
  { id: "gold", text: "Claim your daily SEND at The Colosseum", key: "daily-gold", target: 1, xp: 30, needs: ["arena"] },
  { id: "swap", text: "Make 3 swaps at Riverside Market", key: "swap", target: 3, xp: 60, needs: ["amm"] },
  { id: "lp", text: "Add two tokens to a pool at Riverside Market", key: "lp", target: 1, xp: 60, needs: ["amm"] },
  { id: "stake", text: "Lock SEND at the Staking Temple", key: "stake", target: 1, xp: 70, needs: ["staking"] },
  { id: "claim", text: "Collect your rewards at the Staking Temple", key: "claim", target: 1, xp: 40, needs: ["staking"] },
  { id: "farm", text: "Farm with pool shares at The Fields", key: "farm", target: 1, xp: 60, needs: ["farm"] },
  { id: "vote", text: "Vote at Town Hall with your locked SEND", key: "vote", target: 1, xp: 60, needs: ["gauge"] },
  { id: "launch", text: "Buy or sell twice at the Rocket Pad", key: "curve", target: 2, xp: 60, needs: ["curve"] },
  { id: "drop", text: "Mint from a drop at the NFT Gallery", key: "drop", target: 1, xp: 50, needs: ["drop"] },
  { id: "nft", text: "Trade on an NFT pool or take a loan", key: "nft-trade", target: 1, xp: 70, needs: ["nftPool"] },
];
const QUEST = Object.fromEntries(QUEST_POOL.map((q) => [q.id, q]));

function hash(s) {
  let x = 2166136261;
  for (const c of s) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0;
  return x;
}

// (engine/guest.js isGuest, said again here: that module draws the sign-up card and so imports the page's pieces)
const noAccount = () => Boolean(NET.visitor) && (!C.accounts[0] || /^0x0{40}$/i.test(C.accounts[0]));
/** The quests this player could be given today: a guest's need no account; anyone else's world must have the place. */
export const openQuests = () => (noAccount() ? QUEST_POOL.filter((q) => q.guest) : QUEST_POOL.filter((q) => !q.needs || q.needs.every((m) => P.world.modules[m])));

/** Today's three quests, drawn from what the player can do. */
export function dailyQuests() {
  const t = today();
  if (!P.days[t]) P.days[t] = { quests: [], bonus: false };
  const day = P.days[t];
  // a quest that is no longer in the pool (the old diamond tasks) gives its place to a new one
  if (day.quests.some((q) => !QUEST[q.id])) day.quests = day.quests.filter((q) => QUEST[q.id]);
  if (day.quests.length < 3 && !day.drawn) {
    const pool = openQuests().filter((q) => !day.quests.some((x) => x.id === q.id));
    let seed = hash(t + P.name);
    // two of a day's three are things to do in the world itself (the ones a guest can do: no building needed), so a
    // day is never three building tasks; the third is from everything open
    while (day.quests.length < 3 && pool.length) {
      seed = Math.imul(seed ^ (seed >>> 15), 2246822507) >>> 0;
      const world = pool.filter((q) => q.guest);
      const from = world.length && day.quests.filter((q) => QUEST[q.id].guest).length < 2 ? world : pool;
      const q = from[seed % from.length];
      pool.splice(pool.indexOf(q), 1);
      day.quests.push({ id: q.id, progress: 0, done: false });
    }
    day.drawn = true;
    save();
  }
  return day.quests.map((q) => ({ ...QUEST[q.id], ...q }));
}

/**
 * Something done in the world that a daily quest may count (the page's "sendy:did" event, engine/did.js). With an `id`
 * it counts once a day per id: three different places, two different characters.
 */
export function did(key, id = null) {
  if (!P.name && !noAccount()) return; // (no game yet)
  dailyQuests();
  const day = P.days[today()];
  if (id != null) {
    const seen = ((day.seen ??= {})[key] ??= []);
    if (seen.includes(id)) return;
    seen.push(id);
  }
  track(key, 1);
}
if (typeof addEventListener === "function") addEventListener("sendy:did", (e) => did(e.detail?.key, e.detail?.id ?? null));

/** Records something the player did: daily quests advance, and so does the Codex. */
export function track(key, amount = 1, near) {
  const t = today();
  const day = P.days[t];
  if (day) {
    for (const q of day.quests) {
      const tpl = QUEST_POOL.find((x) => x.id === q.id);
      if (!tpl || q.done || tpl.key !== key) continue;
      q.progress = Math.min(tpl.target, q.progress + amount);
      if (q.progress >= tpl.target) {
        q.done = true;
        SFX.play("powerup");
        toast(`✅ Quest done: ${tpl.text}`);
        gainXP(tpl.xp, near);
        stepDone("quest", tpl.id);
        P.shards += 5;
      }
    }
    if (!day.bonus && day.quests.length && day.quests.every((q) => q.done)) {
      day.bonus = true;
      P.shards += 30;
      confetti(innerWidth / 2, innerHeight / 3, { count: 70 });
      toast("🎁 All three daily quests done! +30 💎 and a bonus 150 XP", { ms: 4200 });
      celebrate({ kind: "done", tier: "small", title: "All three quests done!", sub: "+30 💎 · +150 XP" });
      gainXP(150, near);
      stepDone("quests");
    }
  }
  save();
}

// --- the Codex: every contract feature, mastered by doing it --------------------
export function master(featureId, near, xp = 30) {
  if (P.done[featureId]) return false;
  P.done[featureId] = Date.now();
  gainXP(xp, near);
  if (xp > 0) stepDone("codex", featureId);
  return true;
}
export const mastered = (featureId) => Boolean(P.done[featureId]);

// --- the activity feed -----------------------------------------------------------
export function logTx(entry) {
  P.feed.unshift({ t: Date.now(), ...entry });
  P.feed.length = Math.min(P.feed.length, 120);
  if (entry.ok === false) P.stats.reverts++;
  else P.stats.txs++;
  if (entry.gas) P.stats.gas = (BigInt(P.stats.gas) + BigInt(entry.gas)).toString();
  save();
}
