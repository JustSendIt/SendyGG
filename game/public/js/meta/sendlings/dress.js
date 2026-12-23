// Dressing an avatar as a player looks: with a Sendling, its tint pack, its eyes, its wardrobe pieces (an element set's
// drawn at its gear tier) and its Season pieces (and, in head, face, back and trail slots it leaves empty, the Send ID's
// own Season Hall look, which keeps working as it is; a wardrobe trail in the trail slot, a map find, draws its own
// trail); without one, today's look (the player's colours and Season Hall items).
//
//   const trail = await dressAvatar(avatar, { loadout, colors, sendling }, token);
//
// `token` is per avatar (players.js keeps one per player): overlapping calls keep only the newest, and an unchanged
// slot is never reloaded. Returns the trail to draw ({ key, week } or null), as looks.js's wear() does.
import { defaultColors, itemsOf, wear } from "../social/looks.js";
import { normalizeSendling, packColors, seasonLoadoutWith, wardrobePieces, wardrobeTrailOf } from "./data.js";
import { FIT_GROUP, backPush, fitData, fitsOf } from "./fit.js";
import { applyEyes, hangWardrobe, looksData, multiSlotsOf, wardrobeManifest } from "./look.js";

export async function dressAvatar(avatar, { loadout = {}, colors = null, sendling = null } = {}, token = {}) {
  const s = normalizeSendling(sendling);
  const stamp = (token.dressN = (token.dressN ?? 0) + 1);
  const L = s ? await looksData() : null;
  if (stamp !== token.dressN) return token.trail ?? null;
  const tints = (s && packColors(L, s.tint)) || colors || defaultColors();
  avatar.setTints(tints);
  avatar.setFace?.(!s); // (no Sendling: the base Sendy's face, in SendRH.com's greens)
  if (s) avatar.setPetSeed?.(Number(s.id) || 1); // (its pet's idle acts, the same on every page: pets/steer.js idleAct)
  const eyesKey = s ? `${s.eyeShape}:${s.eyeColour}` : "own";
  const jobs = [];
  if (token.eyes !== eyesKey) {
    token.eyes = eyesKey;
    token.eyesJob = applyEyes(avatar, s ? { eyeShape: s.eyeShape, eyeColour: s.eyeColour } : null).then(() => stamp === token.dressN && avatar.setTints(tints));
    jobs.push(token.eyesJob);
  }
  // every piece shows: two that would cross go on fitted round each other, never one taken off (sendlings/fit.js)
  const season = s ? seasonLoadoutWith(s, loadout) : { ...(loadout ?? {}) };
  const [fit, man, items] = await Promise.all([fitData(), wardrobeManifest(), itemsOf(season)]);
  if (stamp !== token.dressN) return token.trail ?? null;
  const pieces = wardrobePieces(s ? s.worn : [], (t) => multiSlotsOf(man, t)).map((p) => ({ key: `w${p.typeId}`, group: FIT_GROUP[p.slot], hang: `w${p.slot}` }));
  for (const g of ["head", "face", "back"]) if (items[g]?.stand) pieces.push({ key: `s:${items[g].stand}`, group: g, hang: `item:${g}` });
  const fits = fitsOf(fit, pieces.map((p) => p.key));
  const on = (g) => pieces.find((p) => p.group === g)?.key;
  avatar.setBackPush?.(backPush(fit, on("body"), on("back")));
  avatar.setFits?.(Object.fromEntries(pieces.filter((p) => fits.has(p.key)).map((p) => [p.hang, fits.get(p.key)])));
  // (an element set's pieces are drawn at the Sendling's gear tier and branch: elementgear.js)
  // (eyewear and face pieces go round the eyes: built once the eye shape is on)
  jobs.push(hangWardrobe(avatar, s ? s.worn : [], token, s ? { gear: s.gear, style: s.style, eyes: token.eyesJob, eyesKey } : {}));
  const trail = await wear(avatar, season, token);
  await Promise.all(jobs);
  // a wardrobe trail in the trail slot (a map find) draws instead of a Season Hall one
  const own = s ? wardrobeTrailOf(s.worn, man) : null;
  if (own && stamp === token.dressN) token.trail = own;
  return own ?? trail;
}

/** The colours a look draws in (the tint pack's with a Sendling, else the player's own). */
export async function colorsOf({ colors = null, sendling = null } = {}) {
  const s = normalizeSendling(sendling);
  return (s && packColors(await looksData(), s.tint)) || colors || defaultColors();
}
