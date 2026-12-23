// Curated Send Farms panels, keyed by world module id. Each panel is a game
// screen for one module (helpers live in ./farms/); the Workshop card under it
// still offers a raw form for every function.
import { ammPanel, feeRouterPanel, twapPanel } from "./farms/dex.js";
import { polPanel, referralPanel, revenuePanel } from "./farms/flows.js";
import { bribePanel, farmPanel, gaugePanel, stakingPanel } from "./farms/stake.js";
import { bountyPanel, grantPanel, premiumPanel } from "./farms/gov.js";
import { curvePanel, dropPanel } from "./farms/launch.js";
import { ladderPanel, nftLoanPanel, nftPoolPanel, uriPanel } from "./farms/nft.js";

export const PANELS = {
  amm: ammPanel,
  twap: twapPanel,
  referral: referralPanel,
  revenue: revenuePanel,
  pol: polPanel,
  feeRouter: feeRouterPanel,
  staking: stakingPanel,
  farm: farmPanel,
  gauge: gaugePanel,
  bribe: bribePanel,
  grant: grantPanel,
  bounty: bountyPanel,
  premium: premiumPanel,
  drop: dropPanel,
  curve: curvePanel,
  ladder: ladderPanel,
  nftPool: nftPoolPanel,
  nftLoan: nftLoanPanel,
  uri: uriPanel,
};
