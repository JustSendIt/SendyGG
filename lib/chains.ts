/**
 * The chains the Send world targets, Robinhood Chain first, with what each
 * one gives the contracts. Measured on Robinhood Chain mainnet 2026-10-24
 * (L2 block ~97.18M): an Arbitrum Orbit L2 (ArbOS 61) settling to Ethereum.
 *
 * What the world relies on, chain by chain:
 *   - `block.number` inside the EVM: on Robinhood (Arbitrum) it is the parent
 *     chain's (Ethereum's) block number, ~12 s apart, while L2 blocks come
 *     every ~0.17 s. `blockhash(n)` is the hash of the last L2 block of
 *     parent block n: nobody can know it while n is current. The arena settles
 *     a challenge from it once `block.number` has moved on (≈12 s on
 *     Robinhood); a challenge expires 256 parent blocks later (≈51 min).
 *   - `block.prevrandao` is the constant 1 on Arbitrum chains: nothing in the
 *     world reads it.
 *   - Contract size: every facet stays under EIP-170's 24,576 bytes (Nitro's
 *     default too), checked by test/world.ts on both build profiles.
 *   - Per-transaction gas: Nitro caps a transaction at 32M gas; every deploy,
 *     cut and play fits (test/robinhood-fork.ts measures it on a fork).
 *   - EVM version: the contracts compile for Cancun (ArbOS 61 supports it).
 */

export interface ChainParams {
  name: string;
  chainId: number;
  /** The $SEND ERC-20 the ledger takes in (undefined: deploy a stand-in). */
  sendToken?: string;
  /** WETH and the Uniswap-v2 factory SendRH's calls price against (undefined: deploy stand-ins). */
  weth?: string;
  v2Factory?: string;
  /** Seconds between the `block.number` steps contracts see. */
  evmBlockSeconds: number;
  /** Nitro's (or the chain's) per-transaction gas cap. */
  maxTxGas: bigint;
}

/** Robinhood Chain mainnet: the world's home. */
export const ROBINHOOD: ChainParams & { sendToken: string; weth: string; v2Factory: string } = {
  name: "Robinhood Chain",
  chainId: 4663,
  // "SEND IT" (SEND_IT): a fee on every transfer set by its owner (1% each
  // way on 2026-10-24, capped at 25%), kept by the token contract, plus an
  // owner blacklist. The ledger credits what arrives and previews the fee
  // (LedgerFacet.ledgerDepositSendPreview / ledgerWithdrawSendPreview).
  sendToken: "0xa40a9C0e2E9bf7a3b9deb9ebed2b59E77d01e105",
  // SendRH's calls price tokens from their Uniswap-v2 pairs against WETH: the chain's WETH and
  // the v2 factory SendRH.com prices from (JustSendIt server.js), so only real pairs count.
  weth: "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73",
  v2Factory: "0x8bceaa40b9acdfaedf85adf4ff01f5ad6517937f",
  evmBlockSeconds: 12,
  maxTxGas: 32_000_000n,
};

/** Robinhood Chain testnet: no real $SEND; deploy MockSendToken as the stand-in. */
export const ROBINHOOD_TESTNET: ChainParams = {
  name: "Robinhood Chain Testnet",
  chainId: 46630,
  evmBlockSeconds: 12,
  maxTxGas: 32_000_000n,
};

/** The local Hardhat chain (tests, the Diamond Forge game): MockSendToken as $SEND. */
export const LOCAL: ChainParams = {
  name: "Local Hardhat chain",
  chainId: 31337,
  evmBlockSeconds: 1,
  maxTxGas: 30_000_000n,
};

export const CHAINS: ChainParams[] = [ROBINHOOD, ROBINHOOD_TESTNET, LOCAL];

export function chainParams(chainId: number | bigint): ChainParams | undefined {
  return CHAINS.find((c) => c.chainId === Number(chainId));
}
