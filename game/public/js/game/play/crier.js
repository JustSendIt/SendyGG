// The Town Crier: Pepe in the square, shouting the chain's news. Every line
// is read from the diamond's own event logs (eth_getLogs, decoded with the
// game's ABI registry) or, for raids, from the blocks themselves (Rugger's
// transactions the diamond refused). No module, no contract: just the chain.
//   The square         the live feed of notable events, with filters; ring the bell for a summary
//   Loans coming due   loans taken against NFTs, with their deadlines, until repaid or seized
//   The raid ledger    every refused move of Rugger's in recent blocks
// Two rules: a source that could not be read is
// never shown as zero (a failed read says so), and only events from the
// diamond's own address are read, so nothing outside can plant a headline.
// The chain readers here (chainLog, chainTxs) are shared with the Stats Hall.
import { C, NET, TOKEN, decodeLog, fmtAmount, fnName, getAddress, rpc, spaced } from "../../chain.js";
import { G, me } from "../../game.js";
import { master } from "../../state.js";
import { clear, h } from "../../ui.js";
import { fmtEth, fmtSend, live } from "../../screens/kit.js";
import { now, who } from "../../screens/farms/common.js";
import { burst, floatText, shake } from "../../engine/juice.js";
import { countdown, fmtLeft, grid, rewards, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { sameText as same } from "../../helpers.js";

const PEPE = 7;
const RUGGER = 2;
const DAY = 86400;
const ZERO = "0x0000000000000000000000000000000000000000";
const hex = (n) => "0x" + Number(n).toString(16);

// --- reading the chain ----------------------------------------------------------------------
/** JSON-RPC batch through the game server: one POST, many calls (null for a call that failed). */
export async function rpcBatch(calls) {
  if (!calls.length) return [];
  const res = await fetch(NET.rpcPath, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(calls.map((c, i) => ({ jsonrpc: "2.0", id: i + 1, method: c[0], params: c[1] }))) });
  const out = await res.json();
  if (!Array.isArray(out)) throw new Error("the chain did not answer the batch");
  const byId = new Map(out.map((r) => [r.id, r]));
  return calls.map((_, i) => {
    const r = byId.get(i + 1);
    return r && !r.error ? r.result : null;
  });
}

const LOG = { diamond: null, to: -1, items: [], loading: null, span: 2000 };
/** The block the world was deployed at: nothing of the diamond's is older (the testnet's history starts long before). */
const firstBlock = () => (NET.testnet ? Number(C.manifest?.startBlock ?? 0) : 0);
/**
 * Every event the diamond has emitted, decoded, in chain order, read
 * incrementally (2,000 blocks a call on the practice chain; on the testnet
 * from the world's deploy block, in spans that halve when the node refuses
 * one as too big) and kept for the session:
 * { name, args, block, ts, tx, i, address }. Logs of other addresses are never read.
 */
export function chainLog() {
  if (!G.diamond) return Promise.resolve(LOG);
  if (!same(LOG.diamond, G.diamond)) Object.assign(LOG, { diamond: G.diamond, to: firstBlock() - 1, items: [], loading: null, span: NET.testnet ? 500_000 : 2000 });
  if (LOG.loading) return LOG.loading;
  LOG.loading = (async () => {
    const head = Number(await rpc("eth_blockNumber"));
    for (let from = LOG.to + 1; from <= head; ) {
      const to = Math.min(head, from + LOG.span - 1);
      let raw;
      try {
        raw = await rpc("eth_getLogs", [{ address: LOG.diamond, fromBlock: hex(from), toBlock: hex(to) }]);
      } catch (e) {
        if (!NET.testnet || LOG.span <= 500) throw e;
        LOG.span = Math.max(500, Math.floor(LOG.span / 4)); // too many logs in one answer: ask for less at a time
        continue;
      }
      const needTs = new Set();
      const batch = raw.map((l) => {
        const d = decodeLog(l);
        const ts = l.blockTimestamp ? Number(l.blockTimestamp) : null;
        if (ts === null) needTs.add(Number(l.blockNumber));
        return { name: d.name, args: d.args ?? null, block: Number(l.blockNumber), ts, tx: l.transactionHash, i: Number(l.logIndex) };
      });
      if (needTs.size) {
        const ns = [...needTs];
        const at = new Map();
        const per = NET.testnet ? 25 : 100; // the testnet's node is shared: ask it a little at a time
        for (let k = 0; k < ns.length; k += per) {
          const part = ns.slice(k, k + per);
          const bs = await rpcBatch(part.map((n) => ["eth_getBlockByNumber", [hex(n), false]]));
          part.forEach((n, j) => at.set(n, bs[j] ? Number(bs[j].timestamp) : null));
        }
        for (const e of batch) if (e.ts === null) e.ts = at.get(e.block);
      }
      LOG.items.push(...batch);
      LOG.to = to;
      from = to + 1;
    }
    return LOG;
  })().finally(() => (LOG.loading = null));
  return LOG.loading;
}

const TXS = { diamond: null, to: 0, txs: [], status: new Map(), loading: null };
/**
 * Every transaction sent to the diamond, read block by block (100 blocks a
 * batch) and kept for the session: { block, ts, hash, from, input }.
 */
export function chainTxs() {
  if (!G.diamond) return Promise.resolve(TXS);
  if (!same(TXS.diamond, G.diamond)) Object.assign(TXS, { diamond: G.diamond, to: 0, txs: [], status: new Map(), loading: null, seen: new Set() });
  if (TXS.loading) return TXS.loading;
  if (NET.testnet) return (TXS.loading = testnetTxs().finally(() => (TXS.loading = null)));
  TXS.loading = (async () => {
    const head = Number(await rpc("eth_blockNumber"));
    for (let from = TXS.to + 1; from <= head; from += 100) {
      const to = Math.min(head, from + 99);
      const ns = Array.from({ length: to - from + 1 }, (_, k) => from + k);
      const bs = await rpcBatch(ns.map((n) => ["eth_getBlockByNumber", [hex(n), true]]));
      bs.forEach((b) => {
        if (!b) return;
        for (const t of b.transactions ?? []) {
          if (t.to && same(t.to, TXS.diamond)) TXS.txs.push({ block: Number(b.number), ts: Number(b.timestamp), hash: t.hash, from: getAddress(t.from), input: t.input ?? t.data ?? "0x" });
        }
      });
      TXS.to = to;
    }
    return TXS;
  })().finally(() => (TXS.loading = null));
  return TXS.loading;
}

/**
 * The testnet's transactions to the diamond, as its logs name them: the
 * testnet's history is far too long to read block by block, so each
 * transaction that left an event in the diamond's logs is read by its hash
 * (25 a batch, kept for the session). A transaction that emitted nothing is
 * not seen here.
 */
async function testnetTxs() {
  const { items } = await chainLog();
  TXS.seen ??= new Set();
  const ask = [];
  for (const e of items) if (e.tx && !TXS.seen.has(e.tx)) (TXS.seen.add(e.tx), ask.push(e));
  for (let k = 0; k < ask.length; k += 25) {
    const part = ask.slice(k, k + 25);
    const ts = await rpcBatch(part.map((e) => ["eth_getTransactionByHash", [e.tx]]));
    part.forEach((e, j) => {
      const t = ts[j];
      if (t?.from) TXS.txs.push({ block: e.block, ts: e.ts, hash: e.tx, from: getAddress(t.from), input: t.input ?? t.data ?? "0x" });
    });
  }
  return TXS;
}

/** Rugger's transactions to the diamond that the diamond refused (receipt status 0), newest first. */
async function raids(limit = 30) {
  // on the testnet a move that would revert is checked first and never broadcast, so no refused raid is ever on chain
  if (NET.testnet) return [];
  const { txs, status } = await chainTxs();
  const his = txs.filter((t) => same(t.from, C.accounts[RUGGER])).slice(-limit);
  const ask = his.filter((t) => !status.has(t.hash));
  const rs = await rpcBatch(ask.map((t) => ["eth_getTransactionReceipt", [t.hash]]));
  ask.forEach((t, k) => rs[k] && status.set(t.hash, Number(rs[k].status)));
  return his.filter((t) => status.get(t.hash) === 0).reverse();
}

// --- what is news --------------------------------------------------------------------------
export const CATS = {
  swap: { icon: "🔁", label: "Big swaps", tip: "Trades in the SEND/ETH market and on the rocket's curve, above the size set" },
  lock: { icon: "🔒", label: "New locks", tip: "SEND or LP locked: staking, the Lighthouse, the fields, the Fee Locker, premium passes" },
  launch: { icon: "🚀", label: "Launches", tip: "New sales on the curve, launches into the pool, NFT drops, new pools" },
  loan: { icon: "💸", label: "Loans", tip: "Loans taken, repaid" },
  liquidation: { icon: "⚠️", label: "Liquidations", tip: "Collateral seized: defaulted loans and liquidations" },
  auction: { icon: "🛎️", label: "Auctions", tip: "Lots put up, sold and settled at the Auction House" },
  raid: { icon: "🦹", label: "Raids", tip: "Rugger's moves the diamond refused" },
  council: { icon: "🏛️", label: "Council", tip: "Votes, grants, bounties, revenue epochs" },
  kingdom: { icon: "⚔️", label: "Kingdom", tip: "Heroes minted and sold, fights won, quests ended, crafting" },
  crown: { icon: "👑", label: "Crown", tip: "Diamond cuts, ownership, pause switches, the treasury" },
};
const ethLeg = (a) => (a.amount0In > 0n ? a.amount0In : a.amount0Out);
const sendLeg = (a) => (a.amount1In > 0n ? a.amount1In : a.amount1Out);
const KINGDOM = new Set(["HeroMinted", "HeroLeveledUp", "ArenaFought", "MonsterFought", "ExchangeHeroSold", "CraftCrafted", "QuestGoldEnded", "QuestGemEnded", "TreasureDropClaimed", "HeroDropClaimed"]);
const COUNCIL = new Set(["GaugeVoted", "GaugeVoteRevealed", "GrantProposed", "GrantExecuted", "GrantMilestonePaid", "BountyCreated", "BountyCompleted", "RevenueEpochDistributed", "BribeDeposited"]);
const CROWN = new Set(["DiamondCut", "OwnershipTransferred", "OwnershipTransferStarted", "AdminModulePaused", "AdminTreasurySet"]);
/** The first address among an event's arguments (who did it, for most events). */
function actorOf(e) {
  for (const v of e.args ? [...e.args] : []) if (typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v) && !same(v, ZERO) && !same(v, G.diamond)) return v;
  return null;
}
/** Each lot's currency, learned from its AuctionCreated log (logs are read in chain order). */
const LOT_CUR = new Map();
const lotMoney = (id, wei) => {
  const eth = LOT_CUR.get(String(id)) === TOKEN.ETH;
  return eth ? fmtEth(wei, 4) : fmtSend(wei, 0);
};
const durText = (s) => (Number(s) >= 365 * DAY ? `${(Number(s) / (365 * DAY)).toFixed(1)} years` : fmtLeft(Number(s)));

/**
 * One decoded event as news: { cat, icon, text, actor, eth } or null when it
 * isn't news (ledger transfers, syncs, settings…). `minEth` is the big-swap bar.
 */
export function newsOf(e, minEth = 0n) {
  const a = e.args;
  const n = e.name;
  if (!n || !a) return null;
  try {
    switch (n) {
      case "AmmSwap": {
        const eth = ethLeg(a);
        if (eth < minEth) return null;
        const buy = a.amount0In > 0n;
        return { cat: "swap", text: `${who(a.to)} ${buy ? "bought" : "sold"} ${fmtSend(sendLeg(a), 0)} for ${fmtEth(eth, 4)}`, actor: a.to, eth };
      }
      case "CurveBought":
        return a.ethIn < minEth ? null : { cat: "swap", text: `${who(a.buyer)} bought ${fmtSend(a.sendOut, 0)} on rocket #${a.id}'s curve for ${fmtEth(a.ethIn, 4)}`, actor: a.buyer, eth: a.ethIn };
      case "CurveSold":
        return a.ethOut < minEth ? null : { cat: "swap", text: `${who(a.seller)} sold ${fmtSend(a.sendIn, 0)} back to rocket #${a.id}'s curve for ${fmtEth(a.ethOut, 4)}`, actor: a.seller, eth: a.ethOut };
      case "StakeLocked":
        return { cat: "lock", text: `${who(a.owner)} locked ${fmtSend(a.amount, 0)} for ${durText(a.lockDuration)} at the Staking Temple`, actor: a.owner, send: a.amount };
      case "LadderStaked":
        return { cat: "lock", text: `${who(a.user)} climbed the Lighthouse: ${fmtSend(a.amount, 0)} for ${durText(a.duration)}`, actor: a.user, send: a.amount };
      case "FeeLockerLocked":
        return { cat: "lock", text: `${who(a.owner)} locked ${fmtAmount(a.lp, 18, 2)} LP in fee locker #${a.lockId}${a.unlockAt === 0n ? ", for good" : ""}`, actor: a.owner, lp: a.lp };
      case "FarmStaked":
        return { cat: "lock", text: `${who(a.account)} planted ${fmtAmount(a.amount, 18, 2)} LP in field #${a.farmId}`, actor: a.account, lp: a.amount };
      case "PremiumPassLocked":
        return { cat: "lock", text: `${who(a.user)} locked a pass at the Premium Club`, actor: a.user };
      case "CurveSaleOpened":
        return { cat: "launch", text: `Rocket #${a.id} is on the pad: ${fmtSend(a.sendAmount, 0)} for sale, opened by ${who(a.opener)}`, actor: a.opener };
      case "CurveGraduated":
        return { cat: "launch", text: `Rocket #${a.id} launched into the pool with ${fmtEth(a.ethToPool, 3)} and ${fmtSend(a.sendToPool, 0)}`, actor: null };
      case "DropCreated":
        return { cat: "launch", text: `New NFT drop: "${a.name}" (${a.maxSupply} max) by ${who(a.creator)}`, actor: a.creator };
      case "HeroDropCreated":
        return { cat: "launch", text: `A new hero drop opens at the Summoning Circle`, actor: actorOf(e) };
      case "AmmPoolCreated":
        return { cat: "launch", text: `The SEND/ETH market opened (pool #${a.poolId})`, actor: null };
      case "NftLoanAccepted":
        return { cat: "loan", text: `${who(a.borrower)} borrowed ${fmtEth(a.principal, 4)} from ${who(a.lender)} against an NFT, loan #${a.loanId}`, actor: a.borrower, eth: a.principal };
      case "NftLoanRepaid":
        return { cat: "loan", text: `${who(a.borrower)} repaid loan #${a.loanId}: ${fmtEth(a.principal + a.interest, 4)}`, actor: a.borrower };
      case "NftLoanDefaultClaimed":
        return { cat: "liquidation", text: `Loan #${a.loanId} defaulted: ${who(a.lender)} seized the collateral`, actor: a.lender };
      case "AuctionCreated":
        LOT_CUR.set(String(a.auctionId), a.currency);
        return { cat: "auction", text: `${who(a.seller)} put lot #${a.auctionId} up: ${a.lotSize} item${a.lotSize === 1n ? "" : "s"} from ${lotMoney(a.auctionId, a.startPrice)}, falling`, actor: a.seller };
      case "AuctionBought":
        return { cat: "auction", text: `${who(a.buyer)} won an item of lot #${a.auctionId} for ${lotMoney(a.auctionId, a.price)}`, actor: a.buyer };
      case "AuctionSettled":
        return { cat: "auction", text: `Lot #${a.auctionId} settled: ${a.sold} sold at a clearing price of ${lotMoney(a.auctionId, a.clearingPrice)}`, actor: a.seller };
      case "AuctionCancelled":
        return { cat: "auction", text: `${who(a.seller)} took lot #${a.auctionId} down unsold`, actor: a.seller };
      case "HeroMinted":
        return { cat: "kingdom", text: `A hero is born: ${a.name}, for ${who(a.owner)}`, actor: a.owner };
      case "ExchangeHeroSold":
        return { cat: "kingdom", text: `Hero #${a.heroId} sold on the Exchange to ${who(a.buyer)}`, actor: a.buyer };
      case "DiamondCut":
        return { cat: "crown", text: `The diamond was cut: ${a[0]?.length ?? 0} facet change${a[0]?.length === 1 ? "" : "s"}`, actor: null };
      case "AdminModulePaused":
        return { cat: "crown", text: `A pause switch was ${a.paused ? "thrown" : "released"}`, actor: null };
      default:
        break;
    }
    // other modules, by what their events are called (their settings and sweeps are not news)
    if (/(Set|Changed|Swept|Proposed|Cancelled|Withdrawn)$/.test(n)) return null;
    if (/Liquidat|Seiz/.test(n)) return { cat: "liquidation", text: spaced(n), actor: actorOf(e) };
    if (/Borrow|Loan|Repa/.test(n)) return { cat: "loan", text: spaced(n), actor: actorOf(e) };
    if (/Launch|Graduat/.test(n)) return { cat: "launch", text: spaced(n), actor: actorOf(e) };
    if (/Lock(ed)?$/.test(n) && !/Unlock/.test(n)) return { cat: "lock", text: spaced(n), actor: actorOf(e) };
    if (KINGDOM.has(n)) return { cat: "kingdom", text: spaced(n), actor: actorOf(e) };
    if (COUNCIL.has(n)) return { cat: "council", text: spaced(n), actor: actorOf(e) };
    if (CROWN.has(n)) return { cat: "crown", text: spaced(n), actor: actorOf(e) };
  } catch {
    return null;
  }
  return null;
}

// --- the play layer ----------------------------------------------------------------------
const BARS = [[0n, "Any"], [10n ** 16n, "0.01 ETH"], [10n ** 17n, "0.1 ETH"], [10n ** 18n, "1 ETH"]];
const st = { off: new Set(), minEth: 10n ** 16n, mine: false, seen: null, scroll: null, chat: null, head: 0 };
const chat = (text) => st.chat && clear(st.chat, say(PEPE, text));
const ago = (ts, t) => (ts ? (t - ts < 60 ? "just now" : `${fmtLeft(Math.max(0, t - ts))} ago`) : "");

/** Every piece of news, newest first, raids included. */
async function feed() {
  const [log, rs] = await Promise.all([chainLog(), raids()]);
  const out = [];
  for (const e of log.items) {
    const x = newsOf(e, st.minEth);
    if (x) out.push({ ...x, block: e.block, ts: e.ts, tx: e.tx, i: e.i, name: e.name });
  }
  for (const t of rs) out.push({ cat: "raid", text: `Rugger tried ${spaced(fnName(t.input.slice(0, 10)).split("(")[0])} and the diamond refused`, actor: t.from, block: t.block, ts: t.ts, tx: t.hash, i: -1, name: "refused" });
  out.sort((a, b) => b.block - a.block || b.i - a.i);
  return out;
}

export default {
  hostWho: PEPE,
  host: async () => {
    const log = await chainLog().catch(() => null);
    return log ? `Hear ye! ${log.items.length.toLocaleString("en-US")} things have happened on this chain, and I've read every one. Ring my bell for the news.` : "Hear ye… my scroll won't load. The chain isn't answering me.";
  },
  intro: [
    { who: PEPE, text: "Pepe, the Town Crier! Every big moment on the chain, I shout it from this square." },
    { who: PEPE, text: "I read the diamond's own logs, nothing else: big swaps, new locks, launches, loans, liquidations, raids, auctions." },
    { who: PEPE, text: "Pick what you want to hear about, and ring the bell for the day's summary." },
  ],
  ready: null,

  play(root) {
    useCss("css/play/crier.css");
    st.chat = h("div.pl-crier-chat", { "aria-live": "polite" });
    root.append(grid(square(), due(), raidLedger()));
    // new blocks (from any page or the cast) are shouted as they arrive
    const timer = setInterval(async () => {
      try {
        const head = Number(await rpc("eth_blockNumber"));
        if (st.head && head > st.head) for (const fn of G.refreshers) fn({ tick: true });
        st.head = head;
      } catch {}
    }, 6000);
    return () => clearInterval(timer);
  },
};

// --- the square: the feed ------------------------------------------------------------------
function square() {
  const filters = h("div.stack");
  const drawFilters = (counts = {}) =>
    clear(
      filters,
      h(
        "div.row.pl-crier-filters",
        Object.entries(CATS).map(([k, c]) =>
          h("button.chip.btnlike", { type: "button", "aria-pressed": String(!st.off.has(k)), "data-tip": `${c.tip}. Click to ${st.off.has(k) ? "hear" : "mute"} them.`, onclick: () => (st.off.has(k) ? st.off.delete(k) : st.off.add(k), body.redraw()) }, `${c.icon} ${c.label}`, counts[k] ? h("small", ` ${counts[k]}`) : null),
        ),
      ),
      h(
        "div.row",
        h("small.mute", "Big swap means at least"),
        BARS.map(([v, l]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.minEth === v), "data-tip": `Shout swaps of ${l === "Any" ? "any size" : `${l} or more`}`, onclick: () => ((st.minEth = v), body.redraw()) }, l)),
        h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.mine), "data-tip": "Only news that names you", onclick: () => ((st.mine = !st.mine), body.redraw()) }, "📜 Only about me"),
      ),
    );
  drawFilters();
  const body = live(async () => {
    const [items, t] = await Promise.all([feed(), now()]);
    const counts = {};
    for (const x of items) counts[x.cat] = (counts[x.cat] ?? 0) + 1;
    drawFilters(counts);
    const shown = items.filter((x) => !st.off.has(x.cat) && (!st.mine || (x.actor && same(x.actor, me())))).slice(0, 40);
    const fresh = st.seen === null ? new Set() : new Set(shown.filter((x) => x.block > st.seen).map((x) => `${x.tx}:${x.i}`));
    const top = items[0]?.block ?? 0;
    if (st.seen !== null && fresh.size) {
      const loud = shown.find((x) => fresh.has(`${x.tx}:${x.i}`));
      if (loud) setTimeout(() => chat(`Hear ye! ${loud.text}!`), 50);
    }
    st.seen = Math.max(st.seen ?? 0, top);
    if (!shown.length) return h("div.pl-crier-quiet", h("span", { "aria-hidden": "true" }, "🦗"), h("p", items.length ? "Nothing matches those filters. Unmute something, or lower the big-swap bar." : "Not a thing has happened on this chain yet."));
    return h(
      "ol.pl-crier-feed",
      shown.map((x) => {
        const c = CATS[x.cat];
        return h(
          `li.pl-crier-news.is-${x.cat}${fresh.has(`${x.tx}:${x.i}`) ? ".is-new" : ""}`,
          { "data-tip": `${x.name} in block ${x.block} (tx ${x.tx.slice(0, 10)}…)` },
          h("span.pl-crier-icon", { "aria-hidden": "true" }, c.icon),
          h("span.pl-crier-text", x.text),
          h("small.pl-crier-when", ago(x.ts, t)),
        );
      }),
    );
  });
  const bell = h("span.pl-crier-bell", { "aria-hidden": "true" }, "🔔");
  st.scroll = h("div.pl-crier-scroll", { hidden: true, "aria-live": "polite" });
  return station({
    icon: "📯",
    title: "The square",
    desc: NET.testnet ? "The chain's news as it happens, read from the diamond's own logs since the world was deployed: every player's moves, not just yours. Mute what you don't care about; ring the bell for a summary of the last day." : "The chain's news as it happens, read from the diamond's own logs. Mute what you don't care about; ring the bell for a summary of the last day.",
    wide: true,
    glow: true,
    children: [h("div.pl-crier-top", bell, filters), st.chat, st.scroll, body],
    actions: [
      verb("Ring the bell", "Pepe reads the last day of the chain's logs (eth_getLogs) and its blocks, and proclaims what happened: no transaction, just reading", () => ring(), {
        icon: "🔔", big: true, kind: "gold", step: "fr-crier", sound: "cut", done: "The crier proclaims",
        after: (r, b) => {
          master("crier", b, 30);
          bell.classList.remove("is-ringing");
          void bell.offsetWidth;
          bell.classList.add("is-ringing");
          shake(bell, 6, 400);
          burst(bell, { kind: "stars", count: 18 });
        },
      }),
    ],
  });
}

/** The summary of the last day of chain time (since the chain began, if younger). */
async function ring() {
  const [log, rs, t] = await Promise.all([chainLog(), raids(200), now()]);
  const since = t - DAY;
  const day = log.items.filter((e) => (e.ts ?? 0) >= since);
  const news = day.map((e) => newsOf(e, 0n)).filter(Boolean);
  const by = (c) => news.filter((x) => x.cat === c);
  const swaps = by("swap");
  const vol = swaps.reduce((s, x) => s + (x.eth ?? 0n), 0n);
  const biggest = swaps.reduce((m, x) => (!m || (x.eth ?? 0n) > (m.eth ?? 0n) ? x : m), null);
  const locks = by("lock");
  const lockedSend = locks.reduce((s, x) => s + (x.send ?? 0n), 0n);
  const lockedLp = locks.reduce((s, x) => s + (x.lp ?? 0n), 0n);
  const raidCount = rs.filter((x) => x.ts >= since).length;
  const lines = [
    { icon: "🔁", text: swaps.length ? `${swaps.length} swap${swaps.length === 1 ? "" : "s"}, ${fmtEth(vol, 4)} of ETH traded${biggest ? `; the biggest: ${biggest.text}` : ""}` : "No swaps today" },
    { icon: "🔒", text: locks.length ? `${locks.length} new lock${locks.length === 1 ? "" : "s"}: ${fmtSend(lockedSend, 0)}${lockedLp ? ` and ${fmtAmount(lockedLp, 18, 2)} LP` : ""} put away` : "Nobody locked anything" },
    { icon: "🚀", text: by("launch").length ? `${by("launch").length} launch${by("launch").length === 1 ? "" : "es"}: ${by("launch")[0].text}` : "No launches" },
    { icon: "💸", text: `${by("loan").length} loan event${by("loan").length === 1 ? "" : "s"}, ${by("liquidation").length} liquidation${by("liquidation").length === 1 ? "" : "s"}` },
    { icon: "🛎️", text: `${by("auction").length} auction event${by("auction").length === 1 ? "" : "s"}` },
    { icon: "🦹", text: NET.testnet ? "Rugger's raids are refused before they reach the testnet, so none is on chain to count" : raidCount ? `${raidCount} raid${raidCount === 1 ? "" : "s"} by Rugger, every one refused` : "Rugger kept his hands to himself" },
    { icon: "📜", text: `${day.length.toLocaleString("en-US")} events in all, from block ${day[0]?.block ?? "—"} to ${day[day.length - 1]?.block ?? "—"}` },
  ];
  clear(st.scroll, h("h4", "📜 The proclamation"), h("small.mute", `The last day of chain time, up to now: read from ${day.length} logs and ${rs.length} refused transactions.`), rewards(lines.map((l) => ({ icon: l.icon, text: l.text }))));
  st.scroll.hidden = false;
  chat(swaps.length || locks.length ? `Hear ye, hear ye! ${swaps.length} swaps and ${locks.length} locks today${raidCount ? `, and Rugger was turned away ${raidCount} time${raidCount === 1 ? "" : "s"}` : ""}!` : "Hear ye… a quiet day in Sendy Universe. Somebody do something!");
  return true;
}

// --- loans coming due ----------------------------------------------------------------------
function due() {
  const body = live(async () => {
    const [log, t] = await Promise.all([chainLog(), now()]);
    const open = new Map();
    for (const e of log.items) {
      if (e.name === "NftLoanAccepted") open.set(String(e.args.loanId), e.args);
      else if (e.name === "NftLoanRepaid" || e.name === "NftLoanDefaultClaimed") open.delete(String(e.args.loanId));
    }
    const loans = [...open.values()].sort((a, b) => Number(a.deadline - b.deadline));
    if (!loans.length) return h("p.dim", "No loan is open against an NFT right now.");
    return h(
      "div.stack",
      loans.slice(0, 8).map((l) => {
        const late = Number(l.deadline) <= t;
        return h(
          `div.pl-crier-row${late ? ".is-late" : ""}`,
          h("span", { "aria-hidden": "true" }, late ? "⚠️" : "⏳"),
          h("small", `#${l.loanId}: ${who(l.borrower)} owes ${who(l.lender)} ${fmtEth(l.principal, 4)} + interest`),
          late ? h("span.chip.red", { "data-tip": "Past the deadline: the lender may seize the collateral at the Valley Bank" }, "Overdue") : countdown(Number(l.deadline), { prefix: "Due in", ready: "Due now", tip: "The loan's deadline, from its NftLoanAccepted log", onReady: () => chat(`Hear ye! Loan #${l.loanId} is due! Pay up, ${who(l.borrower)}!`) }),
        );
      }),
    );
  });
  return station({ icon: "⏳", title: "Loans coming due", desc: "Every loan taken against an NFT and not yet repaid or seized, by its deadline. Read from the loans' own logs.", children: [body] });
}

// --- the raid ledger ------------------------------------------------------------------------
function raidLedger() {
  const body = live(async () => {
    const [rs, t] = await Promise.all([raids(), now()]);
    if (NET.testnet) return h("p.dim", "On the testnet every move is checked before it is sent, and a move the diamond would refuse is never broadcast: Rugger's raids leave nothing on chain to read. (On the practice chain they are mined and fail, and are listed here.)");
    if (!rs.length) return h("p.dim", "Rugger hasn't tried anything yet. Give him time.");
    return h(
      "div.stack",
      h("small.mute", `${rs.length} refused move${rs.length === 1 ? "" : "s"} among his last 30 transactions to your diamond:`),
      rs.slice(0, 8).map((x) => h("div.pl-crier-row", { "data-tip": `Transaction ${x.hash.slice(0, 12)}… in block ${x.block}, status 0 (reverted)` }, h("span", { "aria-hidden": "true" }, "🛡️"), h("small", `${spaced(fnName(x.input.slice(0, 10)).split("(")[0])}`), h("small.mute", ago(x.ts, t)))),
    );
  });
  return station({ icon: "🦹", title: "The raid ledger", desc: "Rugger's transactions that the diamond refused, read from the blocks themselves (a refused transaction leaves no log, only a failed receipt).", children: [body] });
}
