/**
 * Helpers for building ERC-2535 FacetCut structs off-chain.
 * Used by the Ignition deployment module, scripts/ and the TypeScript tests.
 */
import { Fragment, Interface, type InterfaceAbi, type JsonFragment } from "ethers";

/** Mirrors `IDiamond.FacetCutAction` (Add = 0, Replace = 1, Remove = 2). */
export const FacetCutAction = {
  Add: 0,
  Replace: 1,
  Remove: 2,
} as const;

export type FacetCutActionValue = (typeof FacetCutAction)[keyof typeof FacetCutAction];

export interface FacetCut {
  facetAddress: string;
  action: FacetCutActionValue;
  functionSelectors: string[];
}

/** One entry of `IDiamondLoupe.facets()`. */
export interface LoupeFacet {
  facetAddress: string;
  functionSelectors: readonly string[];
}

const ZERO = "0x0000000000000000000000000000000000000000";

function toInterface(abi: Interface | InterfaceAbi): Interface {
  return abi instanceof Interface ? abi : new Interface(abi);
}

/**
 * Every 4-byte function selector in an ABI, including inherited functions,
 * sorted by signature (ethers' Interface order; ERC-2535 imposes none).
 * `exclude` takes function names ("init") or signatures ("init(uint256)").
 * Use it for a facet that bundles its own initialiser: that function should
 * run only through diamondCut's `_init` delegatecall, never as a diamond
 * function.
 */
export function getSelectors(abi: Interface | InterfaceAbi, exclude: string[] = []): string[] {
  const iface = toInterface(abi);
  const selectors: string[] = [];
  iface.forEachFunction((fn) => {
    if (exclude.includes(fn.name) || exclude.includes(fn.format("sighash"))) return;
    selectors.push(fn.selector);
  });
  return selectors;
}

/** The selector of one function signature, e.g. `getSelector("owner()")`. */
export function getSelector(signature: string): string {
  return new Interface([`function ${signature}`]).getFunction(signature)!.selector;
}

/** `selectors` without the ones named by `signatures` (e.g. `["facets()"]`). */
export function removeSelectors(selectors: readonly string[], signatures: readonly string[]): string[] {
  const drop = new Set(signatures.map(getSelector));
  return selectors.filter((s) => !drop.has(s));
}

/** Index of `facetAddress` in a `facets()` result, or -1 (order is not guaranteed by ERC-2535). */
export function findFacetPosition(facets: readonly LoupeFacet[], facetAddress: string): number {
  const target = facetAddress.toLowerCase();
  return facets.findIndex((f) => f.facetAddress.toLowerCase() === target);
}

/**
 * Plan the cuts that make `newFacet` serve `newSelectors` on a diamond whose
 * current facets are `current` (from `IDiamondLoupe.facets()`):
 *  - selectors nobody serves yet      -> Add
 *  - selectors served by another facet -> Replace
 *  - selectors `newFacet` already serves -> nothing
 *  - with `replaces`: selectors that old facet serves and the new one does not -> Remove
 * Throws on a selector the diamond itself serves (an immutable function).
 * Returns at most three cuts, in the order Add, Replace, Remove, each only if non-empty.
 */
export function planFacetUpgrade(
  current: readonly LoupeFacet[],
  newFacet: string,
  newSelectors: readonly string[],
  opts: { replaces?: string; diamond?: string } = {},
): FacetCut[] {
  const servedBy = new Map<string, string>();
  for (const f of current) {
    for (const s of f.functionSelectors) servedBy.set(s.toLowerCase(), f.facetAddress.toLowerCase());
  }
  const target = newFacet.toLowerCase();
  const diamond = opts.diamond?.toLowerCase();
  const add: string[] = [];
  const replace: string[] = [];
  for (const sel of newSelectors) {
    const key = sel.toLowerCase();
    const by = servedBy.get(key);
    if (by === undefined) add.push(sel);
    else if (by === target) continue;
    else if (diamond !== undefined && by === diamond) throw new Error(`selector ${sel} is an immutable function of the diamond and cannot be replaced`);
    else replace.push(sel);
  }
  const remove: string[] = [];
  if (opts.replaces) {
    const old = opts.replaces.toLowerCase();
    const keep = new Set(newSelectors.map((s) => s.toLowerCase()));
    for (const [sel, by] of servedBy) if (by === old && !keep.has(sel)) remove.push(sel);
  }
  const cuts: FacetCut[] = [];
  if (add.length) cuts.push({ facetAddress: newFacet, action: FacetCutAction.Add, functionSelectors: add });
  if (replace.length) cuts.push({ facetAddress: newFacet, action: FacetCutAction.Replace, functionSelectors: replace });
  if (remove.length) cuts.push({ facetAddress: ZERO, action: FacetCutAction.Remove, functionSelectors: remove });
  return cuts;
}

/**
 * One ABI for a diamond: every function, event and error of its facets (and
 * of the diamond contract itself) once. Constructors, fallback and receive
 * are dropped. With `strict` (the default) two ABIs that define the same
 * function signature throw, because only one facet can serve a selector.
 */
export function mergeAbis(abis: readonly (Interface | InterfaceAbi)[], opts: { strict?: boolean } = {}): JsonFragment[] {
  const strict = opts.strict ?? true;
  const seen = new Map<string, number>();
  const out: JsonFragment[] = [];
  abis.forEach((abi, i) => {
    for (const fragment of toInterface(abi).fragments) {
      if (fragment.type === "constructor" || fragment.type === "fallback") continue;
      const sig = (fragment as Fragment & { format(f: string): string }).format("sighash");
      const key = `${fragment.type}:${sig}`;
      const owner = seen.get(key);
      if (owner !== undefined) {
        if (strict && fragment.type === "function" && owner !== i) {
          throw new Error(`function ${sig} is defined by ABI #${owner} and ABI #${i}; a diamond can serve it from only one facet`);
        }
        continue;
      }
      seen.set(key, i);
      out.push(JSON.parse(fragment.format("json")) as JsonFragment);
    }
  });
  return out;
}

/** The ERC-165 ids of the interfaces a freshly deployed Send diamond supports. */
export const INTERFACE_IDS = {
  ERC165: "0x01ffc9a7",
  DiamondCut: "0x1f931c1c",
  DiamondLoupe: "0x48e2b093",
  ERC173: "0x7f5828d0",
} as const;
