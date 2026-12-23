/**
 * Starting state for AirDrop Parties (contracts/party/): the price the $10 redeem floor is checked against.
 * Mainnet prices $SEND on its own Robinhood v2 pool against WETH; these chains get a stand-in of it, a
 * MockV2Pair of the stand-in $SEND against the stand-in WETH from the stand-in factory rhCalls names
 * (1,000,000,000 SEND against 10 WETH: 1e-8 WETH a SEND, so the floor's 0.0037 WETH is 370,000 SEND and a
 * day's faucet drip is about $270 at the floor's $2,700 per ETH). rhCalls observes it once here (which
 * registers it), and the owner names it as the price pair. A credited price needs an hour of observations
 * every 15 minutes: the game server keeps it observed (game/meta/party.mjs).
 *
 * Each step reads the chain first and sends only what is missing; keys are `seed.party.<step>`.
 */
import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";

const E18 = 10n ** 18n;
const ZERO = "0x0000000000000000000000000000000000000000";
const POOL_SEND = 1_000_000_000n * E18;
const POOL_WETH = 10n * E18;

const read = <T>(ctx: SeedContext, to: string, contract: string, fn: string, args: unknown[] = []) => ctx.r.read(to, contract, fn, args) as Promise<T>;

export const party: Seed = {
  id: "party",
  async run(ctx) {
    const { r } = ctx;
    let pair = await read<string>(ctx, ctx.v2Factory, "MockV2Factory", "getPair", [ctx.sendToken, ctx.weth]);
    if (pair === ZERO) {
      await r.send("seed.party.pair", { to: ctx.v2Factory, contract: "MockV2Factory", fn: "createPair", args: [ctx.sendToken, ctx.weth] });
      pair = await read<string>(ctx, ctx.v2Factory, "MockV2Factory", "getPair", [ctx.sendToken, ctx.weth]);
    }
    const reserves = await read<bigint[]>(ctx, pair, "MockV2Pair", "getReserves");
    if (BigInt(reserves[0]) === 0n) {
      // the deployer is exempt from the stand-in's 1% fee, so the pool gets the whole amount
      await r.send("seed.party.lp-send", { to: ctx.sendToken, contract: "MockSendToken", fn: "transfer", args: [pair, POOL_SEND] });
      await r.send("seed.party.lp-weth", { to: ctx.weth, contract: "TestMemeToken", fn: "transfer", args: [pair, POOL_WETH] });
      await r.send("seed.party.lp-mint", { to: pair, contract: "MockV2Pair", fn: "mint", args: [r.deployer] });
    }
    const info = (await read<{ registered: boolean }>(ctx, ctx.diamond, "RhCallsViewFacet", "rhPairInfo", [pair])) as unknown as { registered: boolean };
    if (!info.registered) await r.send("seed.party.observe", { to: ctx.diamond, contract: "RhCallsSettleFacet", fn: "rhObserveMany", args: [[pair]] });
    const config = (await read<{ pricePair: string }>(ctx, ctx.diamond, "PartyViewFacet", "partyConfig")) as unknown as { pricePair: string };
    if (String(config.pricePair).toLowerCase() !== pair.toLowerCase())
      await r.send("seed.party.price-pair", { to: ctx.diamond, contract: "PartyAdminFacet", fn: "partySetPricePair", args: [pair] });
    return { pricePair: pair, poolSend: POOL_SEND.toString(), poolWeth: POOL_WETH.toString() };
  },
};

export const PARTY_SEEDS: Seed[] = [party];
