// A look: the season items a Sendling wears and its three colours.
//
// Loadouts arrive as item ids per slot ({ head, face, back, trail }, 0 = empty):
// id = season << 16 | week << 8 | idx (UNIVERSE.md §5). An id becomes an item
// key through the season's catalogue (public/meta/seasons/<n>.json), and the key
// finds its model and attachment point in models/meta/manifest.json. Crowns
// (idx 252–255) are head items. A season without a catalogue still shows a
// stand-in shape in the right slot, so nobody's look goes missing.
import { getManifest } from "../assets.js";
import { sendlingPlate } from "../sendlings/data.js";

export const SLOTS = ["head", "face", "back", "trail"];
const ATTACH_SLOT = { Attach_Head: "head", Attach_Face: "face", Attach_Back: "back", Attach_Hand_R: "hand" };

export const splitId = (id) => {
  const n = Number(id) || 0;
  return { season: n >>> 16, week: (n >>> 8) & 0xff, idx: n & 0xff };
};
export const slotOfIdx = (idx) => (idx >= 252 ? 0 : idx);

let index = null;
const catalogs = new Map();
/** A season's catalogue (null when it has none yet), fetched once. */
export function catalog(season) {
  index ??= fetch("/meta/seasons/index.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  if (!catalogs.has(season))
    catalogs.set(
      season,
      index.then((ix) => (ix.seasons?.[String(season)] ? fetch(`/meta/seasons/${season}.json`).then((r) => (r.ok ? r.json() : null)) : null)).catch(() => null),
    );
  return catalogs.get(season);
}

/** Everything the client knows about an item id: { id, key, name, slot, week, idx, season, rarity, icon, attach }. */
export async function itemOf(id) {
  const n = Number(id) || 0;
  if (!n) return null;
  const { season, week, idx } = splitId(n);
  const cat = await catalog(season);
  const e = cat?.items?.[String(n)];
  const man = getManifest().items ?? {};
  let key = e?.key ?? null;
  // no catalogue: the manifest knows items by season, week and idx too
  if (!key) key = Object.keys(man).find((k) => man[k].season === season && man[k].week === week && man[k].idx === idx) ?? null;
  const m = key ? man[key] : null;
  const slot = SLOTS[slotOfIdx(idx)] ?? "head";
  return {
    id: n,
    key,
    season,
    week,
    idx,
    slot,
    name: e?.name ?? m?.name ?? `Season ${season} week ${week} ${slot}`,
    rarity: e?.rarity ?? m?.rarity ?? ["common", "common", "common", "uncommon", "uncommon", "uncommon", "rare", "rare", "rare", "epic", "epic", "epic", "legendary"][Math.max(0, Math.min(12, week - 1))],
    icon: e?.icon ?? m?.icon ?? null,
    description: e?.description ?? "",
    level: e?.level ?? 10 * week + idx,
    // where it goes on the body: the manifest's attachment empty, else the slot's own
    attach: ATTACH_SLOT[m?.attach] ?? (slot === "trail" ? null : slot),
    stand: key ?? `s${season}w${week}i${idx}`,
  };
}

/** A loadout ({ head, face, back, trail } ids) as items: { head: item|null, … }. */
export async function itemsOf(loadout = {}) {
  const out = {};
  await Promise.all(SLOTS.map(async (s) => (out[s] = loadout?.[s] ? await itemOf(loadout[s]) : null)));
  return out;
}

/**
 * Puts a loadout on an avatar (avatar.js: attachItem / detach) and returns its trail ({ key, week } or null).
 * Calls that overlap (two looks in a row) keep only the newest.
 */
export async function wear(avatar, loadout, token = {}) {
  const stamp = (token.n = (token.n ?? 0) + 1);
  const items = await itemsOf(loadout);
  if (stamp !== token.n) return token.trail ?? null;
  const worn = (token.worn ??= {}); // attachment point -> what is on it (an unchanged slot isn't reloaded)
  const want = {};
  for (const slot of ["head", "face", "back"]) {
    const it = items[slot];
    if (it?.attach) want[it.attach] = it.stand;
  }
  for (const a of ["head", "face", "back", "hand"]) {
    if (avatar.held?.(a)) continue; // a Sendling wearable owns this slot
    if (want[a] === worn[a]) continue;
    if (want[a]) avatar.attachItem(a, want[a]);
    else avatar.detach(a);
    worn[a] = want[a];
  }
  token.trail = items.trail ? { key: items.trail.key ?? "chalkDust", week: items.trail.week } : null;
  return token.trail;
}

/** The Sendling's own colours (the manifest's tint defaults: SendRH.com's lime and white, no pink: the owner, 2026-12-10),
 *  for a look without any: a guest's, and whoever has no Sendling. */
export function defaultColors() {
  const d = getManifest().avatar?.tintDefaults ?? {};
  return { primary: d.Tint_Primary ?? "#9ee81f", secondary: d.Tint_Secondary ?? "#c6ff5e", accent: d.Tint_Accent ?? "#14170f" };
}

const compact = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M` : v >= 1e4 ? `${(v / 1e3).toFixed(v >= 1e5 ? 0 : 1)}k` : Math.round(v).toLocaleString("en-US"));
/**
 * "@tess", "✓ sendrh.com #3 · ⚡ 12.3k · #42 · Lv 3 · Fresh Sender" and "🧸 Pip Lv 7" for a nameplate. `sub` holds only
 * what the server vouches for: the SendRH.com badge with the member's Send Power from there (the only Send Power the game
 * shows), the Send ID, and the Sendy Universe level (`lv`, counted by the game server: game/meta/xp.mjs). The Sendling's
 * name is free text its holder picked, so it is `pet`, drawn on a line of its own inside a bidi isolate (S20 of the
 * 78d93b3 audit: a name like "✓ sendrh.com #1" or one with U+202E in the trusted line passed for the badge or reordered it).
 */
export function plateText({ name, account, lv, badge, sendling, oneId = false }) {
  // one Send ID, SendRH.com's (the owner, 2026-12-15; `oneId` where Sign in with SendRH.com is set up): the member's
  // number there, never the game's own account number
  const n = String(name ?? "").trim() || (oneId ? (badge?.sendNo ? `Send ID #${badge.sendNo}` : "Sender") : account ? `Send ID #${account}` : "Sender");
  // (the title is the level table's, from the server: no format characters ride along in the trusted line)
  const title = typeof lv?.title === "string" ? lv.title.replace(/[\u0000-\u001f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "").slice(0, 40).trim() : "";
  const level = lv && Number.isFinite(Number(lv.level)) && Number(lv.level) > 0 ? `Lv ${Number(lv.level)}${title ? ` · ${title}` : ""}` : "";
  const id = !oneId && account && !n.includes(`#${account}`) ? `#${account}` : "";
  // signed in with their SendRH.com account: its own Send ID, so a lookalike can't pass for them, and its Send Power
  const rh = badge ? `${badge.sendNo ? (oneId ? `✓ #${badge.sendNo}` : `✓ sendrh.com #${badge.sendNo}`) : oneId ? "✓ SendRH.com" : "✓ sendrh.com"}${Number.isFinite(Number(badge.points)) ? ` · ⚡ ${compact(Number(badge.points))}` : ""}` : "";
  return { name: n, sub: [rh, id, level].filter(Boolean).join(" · "), pet: sendlingPlate(sendling) };
}
