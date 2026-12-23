/**
 * The element sets (contracts/sendlings/ELEMENTS.md "The element sets"): each element's eleven wardrobe types (the
 * catalogue's `event: "element"` pieces, lib/seeds/wardrobe-catalogue.json, one a slot) set once by the diamond's owner,
 * and a set for every Sendling already adopted whose holder hasn't got one (the owner's `sendlingElementSetGive`; the
 * game server gives each new Sendling's as it is adopted). The live upgrade (game/upgrade.mjs presentsStep) sends
 * `elementSetCalls` after the calls that add the types; a world whose wardrobe hasn't the types yet sends nothing here.
 * Keys are `seed.sendlingElementSets.<step>`.
 */
import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";
import { CATALOGUE } from "./wardrobe.ts";

/** The catalogue's slot order of a set (LibSendlingElementSets: slots 0..10), "hand" the right hand's either-hand piece. */
export const SET_SLOTS = ["body", "face", "eyes", "head", "handLeft", "hand", "back", "trail", "pet", "wrap", "feet"] as const;
export const ELEMENT_KEYS = ["fire", "water", "earth", "air", "lightning", "ice"] as const;

/** Each element's eleven catalogue types, in slot order. */
export const SET_TYPES: number[][] = ELEMENT_KEYS.map((e) =>
  SET_SLOTS.map((slot) => {
    const t = CATALOGUE.fits.find((f) => (f as { element?: string }).element === e && f.slot === slot);
    if (!t) throw new Error(`wardrobe-catalogue.json: no ${e} piece for the ${slot} slot`);
    return t.id;
  }),
);
/** A Sendling's ledger id from its serial (LibSendlingIds: makeId(KIND_DROP, 7_777_777 << 64 | serial)). */
const sendlingId = (serial: number) => (6n << 248n) | (7_777_777n << 64n) | BigInt(serial);

export interface SetCall {
  key: string;
  label: string;
  contract: string;
  fn: string;
  args: unknown[];
  what: string;
}

/**
 * The owner's calls the element sets still need: each element's types where not set (once the diamond has them, or, with
 * `upTo`, the catalogue's types up to that id that an earlier call of the same run adds), then a set for every adopted
 * Sendling whose holder hasn't got one (one held in an escrow waits: its give would be refused). [] when nothing.
 */
export async function elementSetCalls(read: (contract: string, fn: string, args?: unknown[]) => Promise<any>, opts: { upTo?: number } = {}): Promise<SetCall[]> {
  const info = await read("SendlingElementSetsFacet", "sendlingElementSetsInfo").catch(() => null);
  const config = await read("WardrobeViewFacet", "wardrobeConfig").catch(() => null);
  if (!info || !config) return []; // the module or the wardrobe isn't on this world (yet)
  const have = Math.max(Number(config.types), opts.upTo ?? 0);
  const calls: SetCall[] = [];
  let ready = Number(info[1]);
  ELEMENT_KEYS.forEach((e, i) => {
    if (ready & (1 << i) || Math.max(...SET_TYPES[i]) > have) return;
    ready |= 1 << i;
    calls.push({ key: `types.${e}`, label: "Element sets", contract: "SendlingElementSetsFacet", fn: "sendlingElementSetsAdminSetTypes", args: [i, SET_TYPES[i]], what: `the ${e} set's eleven wardrobe types (${SET_TYPES[i][0]}–${SET_TYPES[i][10]})` });
  });
  if (!ready) return calls;
  const minted = Number((await read("SendlingRulesViewFacet", "sendlingConfig")).minted);
  const ids: bigint[] = [];
  for (let s = 1; s <= minted; s++) ids.push(sendlingId(s));
  const given: boolean[] = ids.length ? [...(await read("SendlingElementSetsFacet", "sendlingElementSetsGiven", [ids]))] : [];
  for (let k = 0; k < ids.length; k++) {
    if (given[k]) continue;
    const v = await read("SendlingViewFacet", "sendlingInfo", [ids[k]]);
    if (Number(v.status) !== 4 || BigInt(v.holderAccount) === 0n) continue; // a box, sent off, or in an escrow: not now
    const element = Number(BigInt(await elementOf(read, ids[k])));
    if (!(ready & (1 << element))) continue;
    calls.push({ key: `give.${k + 1}`, label: "Element sets", contract: "SendlingElementSetsFacet", fn: "sendlingElementSetGive", args: [ids[k]], what: `Sendling #${k + 1}'s ${ELEMENT_KEYS[element]} set to its holder (Send ID ${v.holderAccount})` });
  }
  return calls;
}
const elementOf = async (read: (contract: string, fn: string, args?: unknown[]) => Promise<any>, id: bigint) => (await read("SendlingElementsFacet", "sendlingElementOf", [id])).element;

export const sendlingElementSets: Seed = {
  id: "sendlingElementSets",
  async run(ctx: SeedContext) {
    const { r } = ctx;
    const calls = await elementSetCalls((contract, fn, args = []) => r.read(ctx.diamond, contract, fn, args));
    for (const c of calls) await r.send(`seed.sendlingElementSets.${c.key}`, { to: ctx.diamond, contract: c.contract, fn: c.fn, args: c.args });
    const info = (await r.read(ctx.diamond, "SendlingElementSetsFacet", "sendlingElementSetsInfo", [])) as readonly [unknown, number | bigint, bigint];
    return { typesSet: Number(info[1]), given: Number(info[2]) };
  },
};

export const SENDLING_ELEMENT_SETS_SEEDS: Seed[] = [sendlingElementSets];
