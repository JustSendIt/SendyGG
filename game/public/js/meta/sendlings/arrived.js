// Pieces the game server puts in your wardrobe: a hunt's present (../xmas.js, ../newyear.js), a sunken chest (../sea/treasure.js), a
// map find (../finds.js), a gift (../social/index.js). None is a move of your own, so nothing on the page heard of it:
// the wardrobe went on showing the list it had read minutes before, without the new piece (the owner, 2026-12-26:
// "presents that are received after the 25th don't show in the sendling's wardrobe", as the hunt's last days are opened
// one after the other). Whatever keeps a list of what you hold reads it again when one lands (`onArrived`), and the
// wardrobe shows the newcomers first, marked new (`arrivals`: this browser's, a few days).
//
//   pieceArrived(RH.account, r.typeId);        a piece landed (one type, or several)
//   const off = onArrived((account) => …);     hear it
//   arrivals(RH.account)                       { typeId: { at (ms), seen } } of the last NEW_DAYS
const KEY = "ward.new";
export const NEW_DAYS = 3;
const MOST = 60; // pieces remembered
const heard = new Set();
let kept = null; // { account: { typeId: [at, seen] } }

function load() {
  if (kept) return kept;
  try {
    kept = JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {}
  if (!kept || typeof kept !== "object" || Array.isArray(kept)) kept = {};
  return kept;
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {} // (a full or private browser: new for this visit only)
}

/** Hears a piece land for a Send ID; returns the way to stop. */
export function onArrived(fn) {
  heard.add(fn);
  return () => heard.delete(fn);
}

/** `typeIds` (one or a list) landed in Send ID `account`'s wardrobe, given by the game server. */
export function pieceArrived(account, typeIds, now = Date.now()) {
  const ids = [typeIds].flat().map(Number).filter((t) => t > 0);
  if (!(account > 0) || !ids.length) return;
  const mine = Object.entries({ ...load()[account], ...Object.fromEntries(ids.map((t) => [t, [now, 0]])) });
  kept = { [account]: Object.fromEntries(mine.filter(([, v]) => now - v?.[0] < NEW_DAYS * 86_400_000).sort((a, b) => b[1][0] - a[1][0]).slice(0, MOST)) }; // (one account a browser: the one here now)
  save();
  for (const fn of heard) {
    try {
      fn(account);
    } catch (e) {
      console.error(e);
    }
  }
}

/** The pieces that landed for `account` lately: { typeId: { at, seen } }. */
export function arrivals(account, now = Date.now()) {
  const out = {};
  for (const [t, v] of Object.entries(load()[account] ?? {})) if (Array.isArray(v) && now - v[0] < NEW_DAYS * 86_400_000) out[t] = { at: Number(v[0]), seen: Boolean(v[1]) };
  return out;
}

/** The wardrobe has shown `account` these: a filter kept from last time may hide them again. */
export function sawArrivals(account, typeIds) {
  const mine = load()[account];
  let any = false;
  for (const t of typeIds) if (mine?.[t] && !mine[t][1]) any = Boolean((mine[t][1] = 1));
  if (any) save();
}

/** Opens the wardrobe at the slot `typeId` goes on (its "Put it on" button sits first in the list there). */
export async function dressWith(typeId) {
  const [{ openSendling }, slot] = await Promise.all([
    import("./index.js"),
    Promise.all([import("./look.js"), import("./data.js")]).then(async ([L, D]) => D.placesOf((await L.wardrobeManifest()).items?.[String(typeId)]).at[0] ?? null).catch(() => null),
  ]);
  return openSendling("dress", slot);
}
