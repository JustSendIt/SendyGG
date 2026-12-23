/**
 * Starting state for the core area: what a player who is not the owner needs
 * before they can play it (see index.ts). Each step's key is
 * `seed.<id>.<step>`, so a resumed deploy skips what is done.
 *
 * The Ledger Bank's "Trust" station lets the player collect SEND from a
 * cast member who approved them (transferFrom), and the Chronicle shows what
 * the cast keeps inside the diamond. The cast start with $SEND only in their
 * own wallets, so without this every such move would be refused until a cast
 * member paid for an approve and a deposit of their own (two testnet
 * transactions each, from their small ETH allowance).
 *
 * So the deployer, who is fee-exempt on the stand-in $SEND, deposits once and
 * hands each cast member some ledger SEND with plain ledger transfers. Nothing
 * here needs the owner's powers; it only saves the cast's ETH.
 */
import type { Seed } from "./index.ts";

/** Ledger SEND each cast member starts with. */
const CAST_LEDGER_SEND = { local: 10_000_000n * 10n ** 18n, testnet: 2_000_000n * 10n ** 18n } as const;
const SEND_ID = 2n; // LibLedger.SEND

export const CORE_SEEDS: Seed[] = [
  {
    id: "core",
    async run({ r, net, diamond, sendToken, cast }) {
      const each = CAST_LEDGER_SEND[net];
      const total = each * BigInt(cast.length);
      await r.send("seed.core.approve", { to: sendToken, contract: "MockSendToken", fn: "approve", args: [diamond, total] });
      await r.send("seed.core.deposit", { to: diamond, contract: "LedgerFacet", fn: "ledgerDepositSend", args: [total] });
      for (const [i, who] of cast.entries()) {
        await r.send(`seed.core.cast.${i}`, { to: diamond, contract: "LedgerFacet", fn: "transfer", args: [who, SEND_ID, each] });
      }
      return { castLedgerSend: each.toString() };
    },
  },
];
