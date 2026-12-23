/**
 * Starting state for SendRH (contracts/sendrh/): the game server as the
 * operator, the owner as a moderator, the invite gate open so any player can
 * join, the pin and call price sources, and, as testnet scaffolding, three
 * meme coins with v2 pairs against the stand-in WETH and a faucet for each,
 * listed (rhTokenSetListed) so there is something to call, hop on, pin and
 * found a community for.
 *
 * Each step reads the chain first and sends only what is missing; keys are
 * `seed.sendrh.<step>`.
 */
import { readFileSync } from "node:fs";
import { AbiCoder, keccak256 } from "ethers";
import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";

const E18 = 10n ** 18n;

/**
 * The 100 ghosts (SendRH.com's eggs) the game hides across its buildings, with
 * their secrets: game/public/js/sendrh/ghosts.json. The owner commits each one's
 * `keccak256(abi.encode(id, secret))` (POINTS.md, rhEggSetHashes). The secrets ship
 * in the game client, so a find is self-attested, exactly as on the site.
 */
export function ghostHashes(): { ids: bigint[]; hashes: string[] } {
  const { ghosts } = JSON.parse(readFileSync(new URL("../../game/public/js/sendrh/ghosts.json", import.meta.url), "utf8")) as { ghosts: { id: number; secret: string }[] };
  const coder = AbiCoder.defaultAbiCoder();
  const sorted = [...ghosts].sort((a, b) => a.id - b.id);
  return { ids: sorted.map((g) => BigInt(g.id)), hashes: sorted.map((g) => keccak256(coder.encode(["uint256", "bytes32"], [g.id, g.secret]))) };
}
const ZERO = "0x0000000000000000000000000000000000000000";

const read = <T>(ctx: SeedContext, to: string, contract: string, fn: string, args: unknown[] = []) => ctx.r.read(to, contract, fn, args) as Promise<T>;
const at = (ctx: SeedContext, key: string, contract: string, fn: string, args: unknown[] = [], value?: bigint) =>
  ctx.r.send(`seed.sendrh.${key}`, { to: ctx.diamond, contract, fn, args, value });

/** The three coins: what a SendRH call, Sent It and Conviction Play can point at on these chains. */
const MEMES = [
  { name: "Sendy Rocket (test)", symbol: "ROCKET" },
  { name: "Moon Frog (test)", symbol: "FROG" },
  { name: "Diamond Dog (test)", symbol: "DDOG" },
];
const MEME_SUPPLY = 1_000_000_000n * E18;
const POOL_TOKENS = 100_000_000n * E18; // against 10 stand-in WETH: well above the calls' 0.74 WETH floor
const POOL_WETH = 10n * E18;
const MEME_DRIP = 1_000_000n * E18; // a day, from each coin's faucet
const WETH_DRIP = 1n * E18; // a day of stand-in WETH (not real ETH): enough to trade the pairs
const CAST_MEMES = 2_000_000n * E18;
const CAST_WETH = 2n * E18;
const OPERATOR_ETH = 10n ** 16n; // 0.01 testnet ETH: about ten thousand relayed taps at 0.01 gwei

export const sendrh: Seed = {
  id: "sendrh",
  async run(ctx) {
    const { r } = ctx;
    // roles: the game server relays, vouches and runs Rocket Run; the owner moderates
    if (ctx.operator) {
      if (!(await read<boolean>(ctx, ctx.diamond, "RhAccountsViewFacet", "rhIsOperator", [ctx.operator]).catch(() => false)))
        await at(ctx, "operator", "RhAccountsAdminFacet", "rhSetOperator", [ctx.operator, true]);
      if (ctx.net === "testnet") await r.pay("seed.sendrh.operator-eth", ctx.operator, OPERATOR_ETH);
      // RhAccountsInit makes whoever ran the cut (the owner) an operator; with the game server as the
      // operator, the owner stops being one, so a player who owns the world can't commit Rocket Run
      // seeds the server could never reveal, or relay as anyone
      if (ctx.operator.toLowerCase() !== r.deployer.toLowerCase() && (await read<boolean>(ctx, ctx.diamond, "RhAccountsViewFacet", "rhIsOperator", [r.deployer]).catch(() => false)))
        await at(ctx, "owner-not-operator", "RhAccountsAdminFacet", "rhSetOperator", [r.deployer, false]);
    }
    if (!(await read<boolean>(ctx, ctx.diamond, "RhAccountsViewFacet", "rhIsModerator", [r.deployer]).catch(() => false)))
      await at(ctx, "moderator", "RhAccountsAdminFacet", "rhSetModerator", [r.deployer, true]);
    // the site's beta invite gate stays switchable (rhSetInviteGate); the game opens it so anyone can join
    await at(ctx, "invite-gate", "RhAccountsAdminFacet", "rhSetInviteGate", [false]);
    // Conviction Plays and calls read v2 pairs from this factory, priced in WETH
    await at(ctx, "pin-source", "RhGraphFacet", "rhSocialSetPairSource", [ctx.v2Factory]);
    await at(ctx, "pin-quote", "RhGraphFacet", "rhSocialSetQuote", [ctx.weth, true]);

    // the meme coins, their pairs, liquidity and faucets (testnet scaffolding: contracts/testnet/)
    const wethFaucet = await r.deploy("seed.sendrh.weth-faucet", "SendFaucet", [ctx.weth, WETH_DRIP, 86_400n]);
    if ((await read<bigint>(ctx, ctx.weth, "TestMemeToken", "balanceOf", [wethFaucet])) === 0n)
      await r.send("seed.sendrh.weth-faucet.fund", { to: ctx.weth, contract: "TestMemeToken", fn: "transfer", args: [wethFaucet, 200_000n * E18] });
    const memes = [];
    for (const m of MEMES) {
      const k = m.symbol.toLowerCase();
      const token = await r.deploy(`seed.sendrh.${k}`, "TestMemeToken", [m.name, m.symbol, 18, MEME_SUPPLY, r.deployer]);
      let pair = await read<string>(ctx, ctx.v2Factory, "MockV2Factory", "getPair", [token, ctx.weth]);
      if (pair === ZERO) {
        await r.send(`seed.sendrh.${k}.pair`, { to: ctx.v2Factory, contract: "MockV2Factory", fn: "createPair", args: [token, ctx.weth] });
        pair = await read<string>(ctx, ctx.v2Factory, "MockV2Factory", "getPair", [token, ctx.weth]);
      }
      const reserves = await read<bigint[]>(ctx, pair, "MockV2Pair", "getReserves");
      if (BigInt(reserves[0]) === 0n) {
        await r.send(`seed.sendrh.${k}.lp-token`, { to: token, contract: "TestMemeToken", fn: "transfer", args: [pair, POOL_TOKENS] });
        await r.send(`seed.sendrh.${k}.lp-weth`, { to: ctx.weth, contract: "TestMemeToken", fn: "transfer", args: [pair, POOL_WETH] });
        await r.send(`seed.sendrh.${k}.lp-mint`, { to: pair, contract: "MockV2Pair", fn: "mint", args: [r.deployer] });
      }
      const faucet = await r.deploy(`seed.sendrh.${k}.faucet`, "SendFaucet", [token, MEME_DRIP, 86_400n]);
      if ((await read<bigint>(ctx, token, "TestMemeToken", "balanceOf", [faucet])) === 0n)
        await r.send(`seed.sendrh.${k}.faucet.fund`, { to: token, contract: "TestMemeToken", fn: "transfer", args: [faucet, 300_000_000n * E18] });
      for (const [i, who] of ctx.cast.entries()) {
        if ((await read<bigint>(ctx, token, "TestMemeToken", "balanceOf", [who])) === 0n)
          await r.send(`seed.sendrh.${k}.cast${i}`, { to: token, contract: "TestMemeToken", fn: "transfer", args: [who, CAST_MEMES] });
      }
      // nobody owns a test coin (a call on your own token is refused, and the deployer is often the player)
      if (String(await read<string>(ctx, token, "TestMemeToken", "owner")).toLowerCase() === r.deployer.toLowerCase())
        await r.send(`seed.sendrh.${k}.renounce`, { to: token, contract: "TestMemeToken", fn: "transferOwnership", args: [ZERO] });
      // calls, Sent Its and new communities take listed tokens only (LibRhTokens): the owner lists each coin
      if (!(await read<boolean>(ctx, ctx.diamond, "RhCommunityViewFacet", "rhTokenIsListed", [token]).catch(() => false)))
        await at(ctx, `${k}.list`, "RhCommunityAdminFacet", "rhTokenSetListed", [token, true]);
      memes.push({ symbol: m.symbol, name: m.name, token, pair, faucet });
    }
    for (const [i, who] of ctx.cast.entries()) {
      if ((await read<bigint>(ctx, ctx.weth, "TestMemeToken", "balanceOf", [who])) === 0n)
        await r.send(`seed.sendrh.weth.cast${i}`, { to: ctx.weth, contract: "TestMemeToken", fn: "transfer", args: [who, CAST_WETH] });
    }
    // the first price observation of each pair, so a call's clock can start
    await at(ctx, "observe", "RhCallsSettleFacet", "rhObserveMany", [memes.map((m) => m.pair)]);

    // the ghost hunt: hide all 100 eggs at once (rhEggSetHashes takes up to 100); a world that has them all hidden skips it
    const eggs = ghostHashes();
    let hidden = 0;
    for (const id of eggs.ids) if (await read<boolean>(ctx, ctx.diamond, "RhPointsViewFacet", "rhEggHidden", [id]).catch(() => false)) hidden++;
    if (hidden < eggs.ids.length) await at(ctx, "eggs", "RhPointsFacet", "rhEggSetHashes", [eggs.ids, eggs.hashes]);
    return { operator: ctx.operator ?? null, wethFaucet, memes, ghosts: eggs.ids.length };
  },
};

export const SENDRH_SEEDS: Seed[] = [sendrh];
