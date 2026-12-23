// The Send Farms district: every DeFi module of the diamond, cut in as
// facets of the Send diamond that deal only in SEND and ETH.
import { renderDistrict } from "./district.js";
import { PANELS } from "./farms-panels.js";

export function render(root) {
  renderDistrict(root, {
    group: "Send Farms",
    emoji: "🌾",
    title: "Send Farms",
    intro: "Send Farms, the DeFi suite in your diamond: the SEND/ETH pool and its router, the fee router, referrals, revenue for stakers, protocol-owned liquidity, lock-ladder staking, LP farms, gauge votes, bribes, grants, meme bounties, premium, drops, the SEND sale curve, NFT pools and NFT loans.",
    panels: PANELS,
  });
}
