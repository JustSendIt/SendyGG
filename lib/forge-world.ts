/**
 * The recipe for a playable Send world: the stand-in $SEND, the diamond with
 * every module of lib/world.json, the testnet $SEND faucet, the Workshop's
 * example contracts, the starting state the modules need (lib/seeds/), and
 * pocket money for the game's cast of characters.
 *
 * It runs on two kinds of chain:
 *   - Robinhood Chain Testnet, from scripts/deploy-testnet.ts with the key in
 *     the Hardhat keystore. That runner journals every step, so a deploy that
 *     stops halfway resumes where it left off.
 *   - The Diamond Forge's practice chain, from game/server.mjs on a fresh save,
 *     through the server's journaled transactions.
 *
 * Every step has a stable key; a runner that has already done a key returns
 * its earlier result instead of sending again.
 */
import { Interface } from "ethers";

import { getSelectors } from "./diamond.ts";
import { SEEDS } from "./seeds/index.ts";
import { WORLD, initArgs } from "./world.ts";

export type Net = "local" | "testnet";

export interface Runner {
  /** The account that deploys the world and owns it. */
  deployer: string;
  /** Deploys `name` with constructor `args` (resumable by `key`); returns its address. */
  deploy(key: string, name: string, args?: unknown[]): Promise<string>;
  /**
   * Sends one call from the deployer (resumable by `key`). `as` matters only where the diamond's owner is not the
   * deployer (game/upgrade.mjs on a world whose owner was handed on): a call to the diamond goes as its owner unless
   * `as: "deployer"` says it is the deployer's own (a deposit of its SEND), and any other call goes as the deployer.
   */
  send(key: string, call: { to: string; contract: string; fn: string; args?: unknown[]; value?: bigint; as?: "deployer" | "owner" }): Promise<void>;
  /** Sends plain ETH from the deployer (resumable by `key`). */
  pay(key: string, to: string, value: bigint): Promise<void>;
  /** A read (eth_call) as the deployer. */
  read(to: string, contract: string, fn: string, args?: unknown[]): Promise<unknown>;
  iface(name: string): Interface;
  log(message: string): void;
}

export interface ForgeOptions {
  net: Net;
  chainId: number;
  /** The cast's addresses (Sendy, Rugger, ...), funded with $SEND and ETH. */
  cast: string[];
  /** SendRH's operator: the game server's key that relays, vouches and runs Rocket Run (named and funded by a seed). */
  operator?: string;
  /** `optional` modules (lib/world.json) to leave out, with their seeds: a world as it was before they existed, to rehearse
   *  cutting them in later (game/upgrade.mjs). A module that isn't optional can't be left out. */
  without?: string[];
}

/** What each chain gets. The testnet's ETH comes from a faucet, so it is spent in thousandths. */
export const AMOUNTS = {
  local: {
    sendSupply: 10_000_000_000n * 10n ** 18n,
    sendFeeBps: 100n,
    castSend: 100_000_000n * 10n ** 18n,
    castEth: 0n, // the practice chain's accounts already hold 10,000 ETH
    faucetFund: 5_000_000_000n * 10n ** 18n,
    faucetDrip: 1_000_000n * 10n ** 18n, // a new player's start, and each day's drip (the owner, 2026-12-14: "Reduce starting Send to 1mil per user for the practice")
    faucetCooldown: 86_400n,
    wethSupply: 1_000_000n * 10n ** 18n, // the stand-in WETH (not real ETH): pairs, faucets, the cast
    /** One "game ETH": what a play layer means by 1 ETH. */
    ethUnit: 10n ** 18n,
    /** The Fields' smallest stake (farmSetMinStake): the contract's 1,000 LP. */
    farmMinStake: 1_000n * 10n ** 18n,
    /** The Revenue Well's smallest distribution (revenueSetMinDistribute): the contract's 1 ETH. */
    revenueMinDistribute: 10n ** 18n,
    /** Sales the Rocket Pad keeps open, so a launch never leaves it empty. */
    rockets: 3,
  },
  testnet: {
    sendSupply: 10_000_000_000n * 10n ** 18n,
    sendFeeBps: 100n,
    castSend: 20_000_000n * 10n ** 18n,
    castEth: 3n * 10n ** 15n, // 0.003 ETH each: gas plus a few of their own moves
    faucetFund: 5_000_000_000n * 10n ** 18n,
    faucetDrip: 10_000_000n * 10n ** 18n,
    faucetCooldown: 86_400n,
    wethSupply: 1_000_000n * 10n ** 18n, // the stand-in WETH (not real ETH): pairs, faucets, the cast
    ethUnit: 10n ** 15n,
    // The seeded pool is 1,000 LP in all (100,000,000 SEND and 0.01 ETH), so the contract's 1,000 LP minimum
    // was the whole pool: 1 LP (about 100,000 SEND) is a day's faucet with room to spare.
    farmMinStake: 10n ** 18n,
    // Players hold 0.05 to 0.5 testnet ETH: one game ETH (0.001) is an inbox they can fill.
    revenueMinDistribute: 10n ** 15n,
    rockets: 3,
  },
} as const;

/** The Workshop's contracts: shared by every player's pocket diamond. */
export const LAB_CONTRACTS = ["ExampleFacetA", "ExampleFacetB", "ExampleInit", "RevertingInit", "PayableInit", "ObservingInit", "DiamondMultiInit"];

export interface WorldManifest {
  version: 1;
  net: Net;
  chainId: number;
  deployer: string;
  owner: string;
  diamond: string;
  sendToken: string;
  faucet: string;
  /** the WETH the SendRH calls price against, and the v2 factory whose pairs count (stand-ins on these chains) */
  weth: string;
  v2Factory: string;
  operator?: string;
  /** contract name -> address: every facet, initialiser, lab contract, the token and the faucet */
  contracts: Record<string, string>;
  /** module id -> selectors it added */
  modules: Record<string, number>;
  /** seed id -> what it left behind (pool ids, collection ids, ...) */
  seeds: Record<string, unknown>;
  cast: string[];
  ethUnit: string;
}

export interface SeedContext {
  r: Runner;
  net: Net;
  diamond: string;
  sendToken: string;
  weth: string;
  v2Factory: string;
  operator?: string;
  /** The diamond's owner: the deployer when the world is built, possibly another account when a module is cut in later. */
  owner?: string;
  contracts: Record<string, string>;
  amounts: (typeof AMOUNTS)[Net];
  cast: string[];
}

/** Builds (or resumes building) the whole world. */
export async function forgeWorld(r: Runner, o: ForgeOptions): Promise<WorldManifest> {
  const without = new Set(o.without ?? []);
  for (const id of without) {
    const m = WORLD.modules.find((x) => x.id === id);
    if (!m?.optional) throw new Error(`only an optional module can be left out of a world (${id} is ${m ? "not optional" : "not a module"})`);
  }
  const amounts = AMOUNTS[o.net];
  const contracts: Record<string, string> = {};
  const modules: Record<string, number> = {};
  const deploy = async (key: string, name: string, args: unknown[] = []) => (contracts[name] = await r.deploy(key, name, args));

  // 1. the stand-in $SEND: same supply and 1% fee as the real one; the supply holder is exempt
  r.log("$SEND stand-in");
  const sendToken = await deploy("token", "MockSendToken", [amounts.sendSupply, amounts.sendFeeBps]);
  await r.send("token.exempt-deployer", { to: sendToken, contract: "MockSendToken", fn: "excludeFromFees", args: [r.deployer, true] });

  // 2. the diamond and its core facets
  r.log("the core diamond");
  const coreCuts: [string, number, string[]][] = [];
  for (const name of WORLD.core.facets) coreCuts.push([await deploy(`core.${name}`, name), 0, getSelectors(r.iface(name))]);
  const coreInit = await deploy(`core.${WORLD.core.init.contract}`, WORLD.core.init.contract);
  const initCalldata = r.iface(WORLD.core.init.contract).encodeFunctionData(WORLD.core.init.function, []);
  const diamond = await r.deploy("core.Send", "Send", [coreCuts, [r.deployer, coreInit, initCalldata]]);
  contracts.Send = diamond;

  // 3. Robinhood Chain's WETH and Uniswap-v2 factory, as testnet scaffolding: SendRH's calls price
  //    tokens from their v2 pairs against WETH (contracts/sendrh/CALLS.md). Mainnet uses the real ones.
  r.log("WETH and the v2 factory (stand-ins)");
  const weth = await deploy("weth", "TestMemeToken", ["Wrapped Ether (test)", "WETH", 18, amounts.wethSupply, r.deployer]);
  contracts.WETH = weth;
  const v2Factory = await deploy("v2Factory", "MockV2Factory");

  // 4. every module: its facets, its initialiser, one diamondCut
  const vars = { sendToken, weth, v2Factory };
  for (const mod of WORLD.modules) {
    if (without.has(mod.id)) continue;
    r.log(`module ${mod.id}`);
    const cuts: [string, number, string[]][] = [];
    for (const name of mod.facets) cuts.push([await deploy(`facet.${name}`, name), 0, getSelectors(r.iface(name))]);
    let init = "0x0000000000000000000000000000000000000000";
    let data = "0x";
    if (mod.init) {
      init = await deploy(`init.${mod.id}`, mod.init.contract);
      data = r.iface(mod.init.contract).encodeFunctionData(mod.init.function, initArgs(mod.init, vars));
    }
    await r.send(`cut.${mod.id}`, { to: diamond, contract: "DiamondCutFacet", fn: "diamondCut", args: [cuts, init, data] });
    modules[mod.id] = cuts.reduce((n, c) => n + c[2].length, 0);
  }

  // 5. the $SEND faucet (fee-exempt, so a drip arrives whole)
  r.log("the $SEND faucet");
  const faucet = await deploy("faucet", "SendFaucet", [sendToken, amounts.faucetDrip, amounts.faucetCooldown]);
  await r.send("faucet.exempt", { to: sendToken, contract: "MockSendToken", fn: "excludeFromFees", args: [faucet, true] });
  await r.send("faucet.fund", { to: sendToken, contract: "MockSendToken", fn: "transfer", args: [faucet, amounts.faucetFund] });

  // 6. the Workshop's example contracts
  r.log("the Workshop's contracts");
  for (const name of LAB_CONTRACTS) await deploy(`lab.${name}`, name);

  // 7. the cast's pocket money
  r.log("the cast's pocket money");
  for (const [i, who] of o.cast.entries()) {
    await r.send(`cast.${i}.send`, { to: sendToken, contract: "MockSendToken", fn: "transfer", args: [who, amounts.castSend] });
    if (amounts.castEth > 0n) await r.pay(`cast.${i}.eth`, who, amounts.castEth);
  }

  // 8. the starting state the modules need before a non-owner can play them
  const seeds: Record<string, unknown> = {};
  const ctx: SeedContext = { r, net: o.net, diamond, sendToken, weth, v2Factory, operator: o.operator, owner: r.deployer, contracts, amounts, cast: o.cast };
  for (const seed of SEEDS) {
    if (without.has(seed.id)) continue; // a left-out module's own seed (seed id = module id)
    r.log(`seed ${seed.id}`);
    seeds[seed.id] = (await seed.run(ctx)) ?? true;
  }

  return {
    version: 1,
    net: o.net,
    chainId: o.chainId,
    deployer: r.deployer,
    owner: r.deployer,
    diamond,
    sendToken,
    faucet,
    weth,
    v2Factory,
    ...(o.operator ? { operator: o.operator } : {}),
    contracts,
    modules,
    seeds,
    cast: o.cast,
    ethUnit: amounts.ethUnit.toString(),
  };
}
