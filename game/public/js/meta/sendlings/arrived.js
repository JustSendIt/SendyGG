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
//   dressWith(typeId)                          what a "Wear it" button does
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

const kit = () =>
  Promise.all([import("./index.js"), import("./chain.js"), import("./data.js"), import("./fit.js"), import("./look.js"), import("./wardrobe-view.js"), import("../../ui.js")]).then(([I, C, D, F, L, V, U]) => ({ open: I.openSendling, C, D, F, manifest: L.wardrobeManifest, words: V.pieceWords, say: U.toast }));

/** The Sendling you play as (0n: none yet), what its slots hold, and your copy of `typeId` to put on. */
async function wearing(C, D, typeId) {
  const id = D.big((await C.accountOf()).active);
  if (!id) return { id, worn: [], piece: null };
  const [lo, held] = await Promise.all([C.loadoutOf(id), C.wardrobeHeld([typeId])]);
  return { id, worn: [...lo.booked].map(D.big), piece: held[0]?.ledgerId ?? null };
}

/**
 * What "Wear it" does for piece `typeId`: puts it on the Sendling you play as, at once, in a free slot where it has the
 * choice (a hand piece); what its slot holds goes back to your wardrobe first, and each move says so. With no Sendling
 * yet the Toy Box opens; with no copy to put on (lent out, on another Sendling) the wardrobe does, at its slot.
 * Resolves to the move's result once it is on.
 */
export async function dressWith(typeId, using = kit()) {
  const { open, C, D, F, manifest, words, say } = await using;
  const items = await manifest().then((m) => m.items ?? {}, () => ({}));
  const item = items[String(typeId)] ?? null, name = item?.name ?? "this piece";
  const { at, fills } = D.placesOf(item);
  const now = await wearing(C, D, typeId).catch(() => null); // (the chain didn't answer: the wardrobe says so itself)
  if (now && !now.id) {
    say(`👗 Pick your Sendling first, then it can wear the ${name}.`, { kind: "gold", ms: 6000 });
    return open("box");
  }
  if (now && !now.piece && now.worn.includes(D.wardrobeLedgerId(typeId))) return void say(`👗 Your Sendling wears the ${name} already.`);
  if (!now?.piece || !at.length) return open("dress", at[0] ?? null);
  const slot = F.freePlace(at, fills, now.worn) ?? at.at(-1);
  const on = await C.putOn(now.id, slot, fills ?? [slot], now.piece, name, now.worn, async (p) => (await words(p, items))?.name ?? "a piece");
  if (on && item.wrap) say("🛞 Hop on anything you ride: it wears the wrap.");
  return on;
}
