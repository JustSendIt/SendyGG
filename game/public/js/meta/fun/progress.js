// The world's own progress for the fun on the way (UNIVERSE.md §6): shards,
// the Send Blocks bopped today, stars and the Glitchdex. A signed-in Send ID's
// lives on the server (/api/rh/meta/…); the server rolls a guest's blocks and
// catches too but saves nothing (`saved: false`), so a guest's lives in this
// browser until they sign in with a Send ID: then it is offered to carry over,
// once (POST /api/rh/meta/carry, game/meta/carry.mjs checks and caps it).
// Which Glitchlings you have *seen* is this browser's for everyone. Shards,
// stars and Glitchlings are the game's own: never tokens, never money. No
// three.js here.
import { NET } from "../../chain.js";
import { onRh, rhApi, rhSignedIn } from "../../sendrh/rh.js";
import { h, modal, toast } from "../../ui.js";
import { guestKey, guestRecord, guestSummary, guestWords, plural, readLocal, writeLocal } from "./guest-record.js";

export { guestRecord, guestSummary, guestWords };

const DAY = 86_400_000;
const utcDay = (t = Date.now()) => Math.floor(t / DAY);
const nextMidnight = (t = Date.now()) => (utcDay(t) + 1) * DAY;

// --- the world's items: Send Blocks, placed shards, Glitchlings (shared with the server) --------------
let itemsP = null;
/** public/meta/world-items.json, with lookups: { items, blocks, shards, byId, species, speciesList, regionsOf }. */
export function worldItems() {
  return (itemsP ??= fetch("/meta/world-items.json", { cache: "no-store" })
    .then((r) => r.json())
    .then((doc) => {
      const byId = new Map(doc.items.map((it) => [it.id, it]));
      const species = new Map(doc.glitchlings.map((g, i) => [g.id, { ...g, no: i + 1 }]));
      const shards = doc.items.filter((it) => it.kind === "shard");
      const shardRegions = {};
      for (const s of shards) (shardRegions[s.region] ??= []).push(s.id);
      return { doc, items: doc.items, byId, blocks: doc.items.filter((it) => it.kind === "sendBlock"), shards, shardRegions, species, speciesList: [...species.values()] };
    }));
}

// --- the state everything draws from -------------------------------------------------------------------
export const ST = {
  ready: false,
  guest: true, // nothing saves server-side (no Send ID signed in)
  account: 0,
  name: "",
  shards: 0,
  stars: [], // "shards:<region>", "dex:<type>"
  found: new Set(), // placed shards found (ever)
  blocks: new Set(), // Send Blocks bopped today (UTC)
  backAt: nextMidnight(),
  dex: new Map(), // species → { count, best }
  seen: new Set(), // species met in a battle (this browser)
};
const subs = new Set();
/** Calls fn(ST) whenever progress changes; returns the unsubscribe. */
export const onProgress = (fn) => (subs.add(fn), () => subs.delete(fn));
const changed = () => subs.forEach((fn) => fn(ST));

// --- a guest's progress and the seen list, in this browser (guest-record.js) ------------------------------
const seenKey = () => `meta.fun.seen.${NET.id}.${ST.account || "guest"}`;
function loadGuest() {
  const g = readLocal(guestKey(), {});
  ST.shards = g.shards ?? 0;
  ST.found = new Set(g.found ?? []);
  ST.blocks = new Set(g.day === utcDay() ? (g.blocks ?? []) : []);
  ST.stars = g.stars ?? [];
  ST.dex = new Map(Object.entries(g.dex ?? {}));
}
function saveGuest() {
  writeLocal(guestKey(), { shards: ST.shards, found: [...ST.found], day: utcDay(), blocks: [...ST.blocks], stars: ST.stars, dex: Object.fromEntries(ST.dex) });
}
/** A guest earns stars by the server's rules: every placed shard of a region, every Glitchling of a type. */
async function guestStars() {
  const w = await worldItems();
  const got = [];
  for (const [r, ids] of Object.entries(w.shardRegions)) if (ids.every((id) => ST.found.has(id)) && !ST.stars.includes(`shards:${r}`)) got.push(`shards:${r}`);
  for (const type of ["pump", "dump", "hodl"])
    if (w.speciesList.filter((g) => g.type === type).every((g) => ST.dex.has(g.id)) && !ST.stars.includes(`dex:${type}`)) got.push(`dex:${type}`);
  ST.stars.push(...got);
  return got[0] ?? null;
}

// --- reading it ---------------------------------------------------------------------------------------
let refreshing = null;
/** (Re)reads your progress: the server's for a signed-in Send ID, this browser's for a guest. */
export function refresh() {
  return (refreshing ??= (async () => {
    let me = null;
    if (rhSignedIn()) me = await rhApi("meta/me").catch(() => null);
    if (me?.account) {
      ST.guest = false;
      ST.account = me.account;
      ST.name = me.name ?? "";
      ST.shards = me.shards ?? 0;
      ST.stars = me.starList ?? [];
      ST.found = new Set(me.found ?? []);
      ST.blocks = new Set(me.blocksToday ?? []);
      ST.backAt = me.blocksBackAt ?? nextMidnight();
      ST.dex = new Map((me.glitchdex ?? []).map((d) => [d.species, { count: d.count, best: d.best }]));
    } else {
      ST.guest = true;
      ST.account = 0;
      ST.name = "";
      ST.backAt = nextMidnight();
      loadGuest();
    }
    ST.seen = new Set(readLocal(seenKey(), []));
    for (const id of ST.dex.keys()) ST.seen.add(id);
    ST.ready = true;
    changed();
    if (!ST.guest) offerCarry().catch(() => {}); // a guest's progress in this browser: bring it along? (once)
    return ST;
  })().finally(() => (refreshing = null)));
}
// a sign-in, a sign-out or a new Send ID: read it all again
let lastWho = null;
onRh(() => {
  const who = rhSignedIn();
  if (who === lastWho) return;
  lastWho = who;
  if (ST.ready) refresh();
});

// --- a guest's progress, carried over to a Send ID (game/meta/carry.mjs) ---------------------------------------
// When a Send ID signs in on a browser that played as a guest, it is offered the guest's record once. The server
// takes placed shards and Glitchlings checked against the world, Send Block shards and catches up to a cap, today's
// bopped blocks, and works the stars out itself. Stars of space stay behind (the server must see you fly to one).
// The Glitchlings you've seen are this browser's and come along as they are.
const carryKey = () => `meta.fun.carry.${NET.id}`; // { "<Send ID>": "done" | "no" }: what this browser was told
const laterKey = (a) => `meta.fun.carry.later.${NET.id}.${a}`; // "Not now", for this browser session
function told(account, what) {
  const t = readLocal(carryKey(), {});
  t[account] = what;
  writeLocal(carryKey(), t);
}
// another dialog first (the title, Sendy's welcome, a reward card, a sheet, a talk, the tour): the offer waits its
// turn, until nothing has been up for a few seconds (a chain of dialogs has short gaps between them)
const busy = () => document.querySelector(".title-screen, .modal, .dlg, .fx-reveal, .meta-sheet.open, .meta-talk.open, .sheet.open, .tour-card");
async function quiet(account) {
  for (let calm = 0; calm < 3; calm = busy() ? 0 : calm + 1) {
    if (ST.account !== account) return false;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return ST.account === account;
}
let offering = 0; // the Send ID this page is asking (or has asked)
/**
 * Offers this browser's guest progress to the signed-in Send ID: a dry run first (what the server would take),
 * then a dialog that says what comes along and what doesn't. Asked once per Send ID per browser session; "No"
 * is remembered in this browser, a carry by the server.
 */
export async function offerCarry({ force = false } = {}) {
  const account = ST.account;
  const g = guestRecord();
  if (ST.guest || !account || !g || offering === account) return;
  if (!force) {
    if (readLocal(carryKey(), {})[account]) return;
    try {
      if (sessionStorage.getItem(laterKey(account))) return;
    } catch {}
  }
  offering = account;
  let plan;
  try {
    plan = await rhApi("meta/carry", { ...g, dryRun: true });
  } catch (e) {
    if (e?.body?.already) told(account, "done");
    return;
  }
  if (plan.nothing || !(await quiet(account))) return;
  const c = plan.carried;
  const s = guestSummary(g);
  const stars = (c.stars ?? []).map((x) => starName(x)).join(", ");
  const li = (icon, text) => h("li", h("span", { "aria-hidden": "true" }, icon), " ", text);
  const leftBehind = [
    plan.left?.blockShards ? `${plural(plan.left.blockShards, "Send Block shard")} (older days can't be checked, so a day's worth, ${plan.left.blockShardCap}, comes along)` : "",
    plan.left?.catches ? `${plural(plan.left.catches, "catch", "catches")} beyond ten of a kind` : "",
    s?.skyStars ? `${plural(s.skyStars, "star")} of space (fly to ${s.skyStars === 1 ? "it" : "them"} again as yourself: the server has to see you there)` : "",
  ].filter(Boolean);
  let chose = false;
  const later = () => {
    try {
      sessionStorage.setItem(laterKey(account), "1");
    } catch {}
  };
  const body = h(
    "div.fun-carry",
    h("p", `Bring what you found as a guest in this browser to ${ST.name || "your Send ID"} (Send ID #${account})? A Send ID takes a guest's finds once.`),
    h(
      "ul.fun-carry-list",
      { style: "list-style: none; padding: 0; margin: 0.5rem 0; display: grid; gap: 0.3rem" }, // the icons are the bullets
      c.shards ? li("💎", `${plural(c.shards, "world shard")}${c.blockShards && c.foundShards ? ` (${c.foundShards} placed, ${c.blockShards} from Send Blocks)` : ""}`) : null,
      c.catches ? li("👾", `${plural(c.catches, "Glitchling catch", "Glitchling catches")}, ${plural(c.species, "kind")}`) : null,
      c.stars?.length ? li("⭐", `${plural(c.stars.length, "star")}: ${stars}`) : null,
      c.blocks ? li("🧱", `${plural(c.blocks, "Send Block")} you bopped today (${c.blocks === 1 ? "it doesn't" : "they don't"} pay again today)`) : null,
    ),
    h("p.dim", leftBehind.length ? `Stays behind: ${leftBehind.join("; ")}. ` : "", "Shards, stars and Glitchlings are the game's own: no Send Power, no tokens."),
  );
  const go = h("button.btn.btn-primary", { type: "button", "data-tip": "Add these to your Send ID, once: they leave this browser's guest record" }, "🎒 Bring them");
  const notNow = h("button.btn.btn-ghost", { type: "button", "data-tip": "Ask again next time you come back" }, "Not now");
  const no = h("button.btn.btn-ghost", { type: "button", "data-tip": "Keep this Send ID as it is: the guest's finds stay in this browser, and you won't be asked again here" }, "No, start fresh");
  const m = modal("🎒 Bring your guest finds?", body, { actions: [go, notNow, no], onclose: () => chose || later() });
  notNow.onclick = () => ((chose = true), later(), m.close());
  no.onclick = () => ((chose = true), told(account, "no"), m.close());
  go.onclick = async () => {
    go.disabled = notNow.disabled = no.disabled = true;
    go.textContent = "Bringing them…";
    try {
      const r = await rhApi("meta/carry", g);
      chose = true;
      told(account, "done");
      // the guest's record moved: it can't go to a second Send ID; what they saw is this browser's and comes along
      writeLocal(seenKey(), [...new Set([...readLocal(`meta.fun.seen.${NET.id}.guest`, []), ...ST.seen])]);
      try {
        localStorage.removeItem(guestKey());
      } catch {}
      m.close();
      toast(`🎒 Brought over: ${guestWords({ shards: r.carried.shards, catches: r.carried.catches, stars: r.carried.stars.length, skyStars: 0 }) || "today's Send Blocks"}. They're your Send ID's now.`, { kind: "good", ms: 5200 });
      await refresh();
    } catch (e) {
      chose = true;
      if (e?.body?.already) told(account, "done");
      m.close();
      toast(e?.body?.already ? "This Send ID already took a guest's finds once: they stay in this browser." : `Couldn't bring them over: ${e?.message ?? e}`, { kind: "bad" });
    }
  };
}

/** A new UTC day brings the Send Blocks back. */
export function dayRolled() {
  if (Date.now() < ST.backAt) return false;
  ST.blocks.clear();
  ST.backAt = nextMidnight();
  if (ST.guest) saveGuest();
  changed();
  return true;
}

const already = (e) => e?.status === 409 || e?.body?.already;

// --- the moves -----------------------------------------------------------------------------------------
/**
 * Bops a Send Block from below. → { shards, saved } (fresh), { already: true } (bopped today), or throws.
 */
export async function hitBlock(blockId) {
  try {
    const r = await rhApi("meta/block", { blockId });
    ST.blocks.add(blockId);
    if (r.backAt) ST.backAt = r.backAt;
    if (r.saved) ST.shards = r.total ?? ST.shards + r.shards;
    else if (ST.guest) {
      ST.shards += r.shards;
      saveGuest();
    }
    changed();
    return { shards: r.shards, saved: Boolean(r.saved) };
  } catch (e) {
    if (!already(e)) throw e;
    ST.blocks.add(blockId);
    if (e.body?.backAt) ST.backAt = e.body.backAt;
    changed();
    return { already: true };
  }
}

/** Picks up a placed shard. → { saved, star } (new), { already: true }, or throws. */
export async function takeShard(shardId) {
  try {
    const r = await rhApi("meta/shard", { shardId });
    ST.found.add(shardId);
    let star = r.star ?? null;
    if (r.saved) {
      ST.shards = r.total ?? ST.shards + 1;
      if (star && !ST.stars.includes(star)) ST.stars.push(star);
    } else if (ST.guest) {
      ST.shards += 1;
      star = await guestStars();
      saveGuest();
    }
    changed();
    return { saved: Boolean(r.saved), star };
  } catch (e) {
    if (!already(e)) throw e;
    ST.found.add(shardId);
    changed();
    return { already: true };
  }
}

/**
 * Takes a star of space (sky.json, js/meta/space.js): the server's for a Send ID (it must have seen you near it on the
 * world socket), this browser's for a guest. → { saved, xp } (new), { already: true }, { notHere: true } (fly closer, or
 * wait a moment for the socket to catch up), or throws.
 */
export async function takeSkyStar(starId) {
  const id = `sky:${starId}`;
  if (ST.stars.includes(id)) return { already: true };
  try {
    const r = await rhApi("meta/skystar", { starId });
    if (!ST.stars.includes(id)) ST.stars.push(id);
    if (!r.saved && ST.guest) saveGuest();
    changed();
    return { saved: Boolean(r.saved), xp: r.xp ?? 0 };
  } catch (e) {
    if (e?.body?.notHere) return { notHere: true };
    if (!already(e)) throw e;
    if (!ST.stars.includes(id)) ST.stars.push(id);
    changed();
    return { already: true };
  }
}

/** A signed encounter in `region`: { encounter, species, name, type, rarity, level, maxHp, expiresAt }. */
export const encounter = (region) => rhApi("meta/encounter", { region });

/**
 * Throws the Capture Cube: the server rolls it from the species' rarity and the HP left.
 * → { caught, chance, fainted?, star?, saved, species, name, level } (a 410 comes back as { expired: true }).
 */
export async function tryCatch(token, hp) {
  let r;
  try {
    r = await rhApi("meta/catch", { encounter: token, hp: Math.max(0, Math.round(hp)) });
  } catch (e) {
    if (e?.status === 410 || e?.status === 409) return { caught: false, expired: true, msg: e.message };
    throw e;
  }
  if (r.caught) {
    const d = ST.dex.get(r.species) ?? { count: 0, best: 0 };
    ST.dex.set(r.species, { count: d.count + 1, best: Math.max(d.best, r.level ?? 0) });
    ST.seen.add(r.species);
    if (r.saved) {
      if (r.star && !ST.stars.includes(r.star)) ST.stars.push(r.star);
    } else if (ST.guest) {
      r.star = await guestStars();
      saveGuest();
    }
    changed();
  }
  return r;
}

/** Marks a species as seen (met in a battle). */
export function markSeen(species) {
  if (ST.seen.has(species)) return;
  ST.seen.add(species);
  writeLocal(seenKey(), [...ST.seen]);
  changed();
}

// The placed shards come in five sets, named for the old islands they were first laid out on (a star is saved under its
// set's id, so the sets stay as they are: they run across the districts now).
const SETS = { forge: "Forge set", kingdom: "Kingdom set", valley: "Valley set", frontier: "Frontier set", town: "Town set" };
export const setName = (id) => SETS[id] ?? `${String(id ?? "")[0]?.toUpperCase() ?? ""}${String(id ?? "").slice(1)} set`;

/** What a star is for, in words. */
export function starName(star) {
  const [kind, what] = String(star).split(":");
  if (kind === "shards") return `Every shard of the ${setName(what)}`;
  if (kind === "dex") return `Every ${what[0].toUpperCase()}${what.slice(1)} Glitchling caught`;
  if (kind === "sky") return `A star of space (${what})`;
  return star;
}

/** The server's catch odds (game/meta/items.mjs catchChance): 0..1 for a creature of `rarity` with `hp` of `maxHp` left. */
export function catchOdds(rarity, hp, maxHp) {
  if (hp <= 0) return 0;
  const left = Math.min(1, Math.max(0, hp / maxHp));
  const base = rarity === "rare" ? 0.3 : 0.6;
  return Math.min(0.92, Math.max(0.05, base * (1.5 - 1.2 * left)));
}

export const TYPES = ["pump", "hodl", "dump"]; // pump > hodl > dump > pump
/** 1.7 when move `a` beats type `b`, 0.55 when `b` beats `a`, else 1. */
export function typeMul(a, b) {
  const i = TYPES.indexOf(a), j = TYPES.indexOf(b);
  if (i < 0 || j < 0 || i === j) return 1;
  return (i + 1) % 3 === j ? 1.7 : 0.55;
}
export const TYPE_LOOK = {
  pump: { icon: "🚀", color: "#c6f000", word: "Pump" },
  dump: { icon: "📉", color: "#ff2bd6", word: "Dump" },
  hodl: { icon: "💎", color: "#9fe0ff", word: "Hodl" },
};
