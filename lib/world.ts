/**
 * Deploys the whole Send world described by lib/world.json: the diamond with
 * its core facets, then one diamondCut per module (Add every selector of the
 * module's facets, then delegatecall its initialiser). Used by test/world.ts;
 * the game does the same steps from the browser.
 */
import { readFileSync } from "node:fs";
import type { HardhatEthers } from "@nomicfoundation/hardhat-ethers/types";

import { FacetCutAction, getSelectors, type FacetCut } from "./diamond.ts";

export interface InitSpec {
  contract: string;
  function: string;
  /** literal values, or "$name" filled from the deployment's `vars` */
  args?: unknown[];
}

export interface WorldModule {
  id: string;
  group: string;
  title: string;
  summary: string;
  facets: string[];
  init?: InitSpec;
  /** A module added after the game's worlds were built: a fresh build includes it, and a practice save without
   *  it keeps playing (game/server.mjs worldIsOutdated) instead of being set aside. */
  optional?: boolean;
}

export interface WorldManifest {
  core: { facets: string[]; init: InitSpec };
  modules: WorldModule[];
}

export const WORLD: WorldManifest = JSON.parse(readFileSync(new URL("./world.json", import.meta.url), "utf8"));

export interface DeployedWorld {
  diamond: string;
  /** contract name -> address, for every facet and initialiser deployed */
  contracts: Record<string, string>;
  /** module id -> number of selectors it added */
  selectors: Record<string, number>;
}

/** Fills "$name" init arguments from `vars`. */
export function initArgs(spec: InitSpec, vars: Record<string, unknown>): unknown[] {
  return (spec.args ?? []).map((a) => {
    if (typeof a !== "string" || !a.startsWith("$")) return a;
    const v = vars[a.slice(1)];
    if (v === undefined) throw new Error(`init ${spec.contract}.${spec.function} needs ${a}`);
    return v;
  });
}

/**
 * @param vars  values for "$name" init arguments, e.g. { sendToken }
 * @param only  module ids to deploy (with their order kept); all when omitted
 */
export async function deployWorld(
  ethers: HardhatEthers,
  owner: string,
  vars: Record<string, unknown>,
  only?: string[],
): Promise<DeployedWorld> {
  const contracts: Record<string, string> = {};
  const selectors: Record<string, number> = {};
  const deploy = async (name: string) => {
    const c = await ethers.deployContract(name);
    await c.waitForDeployment();
    contracts[name] = await c.getAddress();
    return c;
  };

  const coreCuts: FacetCut[] = [];
  for (const name of WORLD.core.facets) {
    const facet = await deploy(name);
    coreCuts.push({ facetAddress: contracts[name], action: FacetCutAction.Add, functionSelectors: getSelectors(facet.interface) });
  }
  const coreInit = await deploy(WORLD.core.init.contract);
  const send = await ethers.deployContract("Send", [
    coreCuts,
    { owner, init: contracts[WORLD.core.init.contract], initCalldata: coreInit.interface.encodeFunctionData(WORLD.core.init.function) },
  ]);
  await send.waitForDeployment();
  const diamond = await send.getAddress();
  const cut = await ethers.getContractAt("DiamondCutFacet", diamond);

  for (const mod of WORLD.modules) {
    if (only && !only.includes(mod.id)) continue;
    const cuts: FacetCut[] = [];
    for (const name of mod.facets) {
      const facet = await deploy(name);
      cuts.push({ facetAddress: contracts[name], action: FacetCutAction.Add, functionSelectors: getSelectors(facet.interface) });
    }
    let init = ethers.ZeroAddress;
    let data = "0x";
    if (mod.init) {
      const initContract = await deploy(mod.init.contract);
      init = contracts[mod.init.contract];
      data = initContract.interface.encodeFunctionData(mod.init.function, initArgs(mod.init, vars));
    }
    await (await cut.diamondCut(cuts, init, data)).wait();
    selectors[mod.id] = cuts.reduce((n, c) => n + c.functionSelectors.length, 0);
  }
  return { diamond, contracts, selectors };
}
