import hardhatToolboxMochaEthersPlugin from "@nomicfoundation/hardhat-toolbox-mocha-ethers";
import { configVariable, defineConfig } from "hardhat/config";

// Robinhood Chain public RPCs are rate-limited. Point these at an Alchemy (or
// other provider) endpoint for anything beyond a one-off deployment.
const ROBINHOOD_RPC_URL = process.env.ROBINHOOD_RPC_URL ?? "https://rpc.mainnet.chain.robinhood.com";
const ROBINHOOD_TESTNET_RPC_URL =
  process.env.ROBINHOOD_TESTNET_RPC_URL ?? "https://rpc.testnet.chain.robinhood.com";

export default defineConfig({
  plugins: [hardhatToolboxMochaEthersPlugin],
  // A copy of the build without the compilers' raw output (game/ops/contracts-test.sh runs the suite on one).
  ...(process.env.HARDHAT_ARTIFACTS ? { paths: { artifacts: process.env.HARDHAT_ARTIFACTS } } : {}),
  solidity: {
    profiles: {
      // Cancun keeps the bytecode deployable on L2s that have not adopted
      // newer EVM versions yet (solc 0.8.34 would otherwise target Osaka).
      // Robinhood Chain (ArbOS 61 on 2026-10-14) supports it.
      default: {
        version: "0.8.34",
        settings: {
          evmVersion: "cancun",
        },
      },
      // `hardhat ignition deploy` and `hardhat verify` use this profile.
      // Run `npm run test:production` to test the exact bytecode that ships.
      production: {
        version: "0.8.34",
        settings: {
          evmVersion: "cancun",
          optimizer: {
            enabled: true,
            runs: 200,
          },
        },
      },
    },
  },
  networks: {
    hardhatMainnet: {
      type: "edr-simulated",
      chainType: "l1",
    },
    // Robinhood Chain: Arbitrum Orbit L2, chain id 4663.
    // Private key: `npx hardhat keystore set ROBINHOOD_PRIVATE_KEY`
    robinhood: {
      type: "http",
      chainType: "generic",
      chainId: 4663,
      url: ROBINHOOD_RPC_URL,
      accounts: [configVariable("ROBINHOOD_PRIVATE_KEY")],
    },
    // A local fork of Robinhood Chain mainnet: the whole world against the real
    // $SEND token, its pair and router (test/robinhood-fork.ts). Nothing is
    // sent to the chain. Run with `ROBINHOOD_FORK=1 npm run test:fork`; the
    // public RPC keeps about 14 minutes of state, so a fork is pinned to
    // `latest` and must finish inside that.
    robinhoodFork: {
      type: "edr-simulated",
      chainType: "generic",
      chainId: 4663,
      hardfork: "prague",
      forking: { url: ROBINHOOD_RPC_URL, enabled: process.env.ROBINHOOD_FORK === "1" },
    },
    // A local stand-in for the testnet, to rehearse scripts/deploy-testnet.ts
    // and the game's wallet mode: `npx hardhat node --chain-id 46630 --port 8546`.
    forgeRehearsal: {
      type: "http",
      chainType: "generic",
      url: process.env.FORGE_REHEARSAL_RPC_URL ?? "http://127.0.0.1:8546",
    },
    // Robinhood Chain Testnet, chain id 46630. Faucet: faucet.testnet.chain.robinhood.com
    // Private key: `npx hardhat keystore set ROBINHOOD_TESTNET_PRIVATE_KEY`
    robinhoodTestnet: {
      type: "http",
      chainType: "generic",
      chainId: 46630,
      url: ROBINHOOD_TESTNET_RPC_URL,
      accounts: [configVariable("ROBINHOOD_TESTNET_PRIVATE_KEY")],
    },
  },
  // Block explorers for `hardhat verify` / `ignition deploy --verify`.
  chainDescriptors: {
    4663: {
      name: "Robinhood Chain",
      chainType: "generic",
      // ArbOS 61 runs Prague (EIP-7702 wallets are in use there); a local fork
      // needs this to execute at the fork block.
      hardforkHistory: { prague: { blockNumber: 0 } },
      blockExplorers: {
        blockscout: {
          url: "https://robinhoodchain.blockscout.com",
          apiUrl: "https://robinhoodchain.blockscout.com/api",
        },
      },
    },
    46630: {
      name: "Robinhood Chain Testnet",
      chainType: "generic",
      hardforkHistory: { prague: { blockNumber: 0 } },
      blockExplorers: {
        blockscout: {
          url: "https://explorer.testnet.chain.robinhood.com",
          apiUrl: "https://explorer.testnet.chain.robinhood.com/api",
        },
      },
    },
  },
  verify: {
    // Sourcify supports both chains and Blockscout imports Sourcify matches.
    // The mainnet Blockscout API itself sits behind a Cloudflare challenge
    // that rejects Hardhat's HTTP client (403 measured 2026-10-14); the
    // testnet explorer API answers normally. Etherscan V2 lists mainnet 4663
    // (robin.etherscan.io) but not the testnet: to use it, run
    // `npx hardhat keystore set ETHERSCAN_API_KEY` and flip `enabled` to true.
    etherscan: { enabled: false, apiKey: configVariable("ETHERSCAN_API_KEY") },
    blockscout: { enabled: true },
    sourcify: { enabled: true },
  },
});
