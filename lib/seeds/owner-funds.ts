/**
 * Ledger SEND in the diamond owner's own balance, for a seed whose owner lever takes it from there (a practice Prize
 * Draw's prizes, a Rarity Rally pot). The deployer holds the stand-in $SEND's supply: it deposits what is missing on
 * the ledger, and, when the diamond has an owner of its own by now (a module cut into a world whose owner was handed
 * on: game/upgrade.mjs, @send on sendy.gg), passes it to that owner. When the owner is the deployer (every fresh
 * build) the steps and their keys are the ones the seeds always had: `<prefix>.approve`, `<prefix>.deposit`.
 */
import type { SeedContext } from "../forge-world.ts";

const SEND = 2n;
const MAX = (1n << 256n) - 1n;
const big = (v: unknown) => BigInt(v as bigint);

/** Makes sure the owner's ledger holds `need` SEND; answers the owner's address. */
export async function ownerLedgerSend(ctx: SeedContext, need: bigint, prefix: string): Promise<string> {
  const { r } = ctx;
  const owner = ctx.owner ?? r.deployer;
  const self = owner.toLowerCase() === r.deployer.toLowerCase();
  const balance = async (who: string) => big(await r.read(ctx.diamond, "LedgerFacet", "balanceOf", [who, SEND]));
  const have = await balance(owner);
  if (have >= need) return owner;
  const short = need - have;
  const deposit = self ? short : short - ((await balance(r.deployer)) >= short ? short : await balance(r.deployer));
  if (deposit > 0n) {
    await r.send(`${prefix}.approve`, { to: ctx.sendToken, contract: "MockSendToken", fn: "approve", args: [ctx.diamond, MAX] });
    await r.send(`${prefix}.deposit`, { to: ctx.diamond, contract: "LedgerFacet", fn: "ledgerDepositSend", args: [deposit], as: "deployer" });
  }
  if (!self) await r.send(`${prefix}.to-owner`, { to: ctx.diamond, contract: "LedgerFacet", fn: "transfer", args: [owner, SEND, short], as: "deployer" });
  return owner;
}
