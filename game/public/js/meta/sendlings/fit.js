// How worn pieces go on together. Nothing worn ever comes off or hides for another piece (the owner, 2026-12-02): two
// pieces that would cross standing (assets-src/blender/wardrobe/audit/fitsearch.py checks every pair) are fitted
// instead, one of them moved out a little or scaled about its attach point (fit.json `fit`), so both show. A back
// piece over a body piece stands out by that pair's push, so it sits on the garment rather than in it.
//
//   const fit = await fitData();
//   fitKey({ kind: "wardrobe", typeId: 12 }) -> "w12";  fitKey({ kind: "season", key: "cyberVisor" }) -> "s:cyberVisor"
//   fitsOf(fit, [key, …])                -> Map(key -> { d: [x, y, z] metres, s: scale }) for the pieces that move
//   takesOff(fills, worn)                 -> the slots a piece going on clears: only its own (never another slot's)
//   freePlace(at, fills, worn)            -> the slot it can go on with nothing coming off, or null
//   backPush(fit, bodyKey, backKey)       -> metres

export const FIT_ORDER = ["body", "head", "back", "face", "eyes", "hand", "handL", "pet", "feet"];
/** worn[16]'s slots as fit groups (sendlings/data.js SLOT_ATTACH: slot 1 is the face, slot 2 the eyes, slot 10 the feet). */
export const FIT_GROUP = ["body", "face", "eyes", "head", "handL", "hand", "back", null, "pet", null, "feet"];

let fitP = null;
export function fitData() {
  fitP ??= fetch("/models/wardrobe/fit.json")
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}))
    .then(readFit);
  return fitP;
}
/** fit.json as the game reads it. */
export const readFit = (f = {}) => ({ push: f.push ?? {}, clash: new Set(f.clash ?? []), fit: f.fit ?? {} });

export const fitKey = (p) => (p?.kind === "wardrobe" ? `w${p.typeId}` : p?.kind === "season" && p.key ? `s:${p.key}` : null);
const pair = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
export const clashes = (fit, a, b) => Boolean(fit?.clash?.has(pair(a, b)));

/**
 * Of pieces (fit keys) worn together, how each one that moves goes on: the largest move out on each axis and the
 * largest scale its pairs ask for (a scale under 1, a piece shrunk inside another, only when none grows it). Every
 * piece shows: nothing here hides one.
 */
export function fitsOf(fit, keys) {
  const list = [...new Set(keys.filter(Boolean))].sort();
  const out = new Map();
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const m = fit?.fit?.[`${list[i]}|${list[j]}`];
      if (!m?.k) continue;
      const f = out.get(m.k) ?? { d: [0, 0, 0], s: 1 };
      if (m.d) f.d = f.d.map((v, n) => (Math.abs(m.d[n]) > Math.abs(v) ? m.d[n] : v));
      if (m.s) f.s = m.s > 1 ? Math.max(f.s, m.s) : f.s > 1 ? f.s : Math.min(f.s, m.s);
      out.set(m.k, f);
    }
  }
  return out;
}

/** The slots a piece going on clears first: the ones it fills itself (`fills`: a two-handed toy's both hands), and
 *  only those that hold something else. Never another slot's piece, whatever it touches. */
export const takesOff = (fills, worn, piece = null) => fills.filter((f) => worn[f] && String(worn[f]) !== String(piece ?? ""));

/** The slot of `at` a piece can go on with nothing coming off for it (`fills`: all of a two-handed toy's), or null. Of two
 *  free hands, the right one. */
export const freePlace = (at, fills, worn) => [...at].reverse().find((s) => (fills ?? [s]).every((f) => !worn[f])) ?? null;

export const backPush = (fit, body, back) => (body && back && Number(fit?.push?.[body]?.[back])) || 0;
