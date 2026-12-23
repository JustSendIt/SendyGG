// The Meme Market: Send Town's test coins. Three meme coins, each in a
// Uniswap-v2-style pair against a stand-in WETH, with a faucet each. This is
// testnet scaffolding (contracts/testnet/MockV2Pair.sol, TestMemeToken.sol,
// lib/seeds/sendrh.ts), never part of the Send world: it exists so a player has
// coins to call at the Calls Exchange and to hold for a funded "Sent It".
//   The faucets       stand-in WETH and each coin, once a day each (SendFaucet.drip)
//   The swap          wallet-signed swapExactIn on a pair: it moves money-like test tokens
//   The pairs         each pair's price, reserves, pool value and its observed prices
//   Market day        the cast trade from their own wallets, so prices move
//   The dev desk      a coin's deployer can renounce it (transferOwnership(0))
// Money is never relayed: every swap and drip is signed in the player's own
// wallet (one pop-up each on the testnet), as SendRH's rule says.
import { C, ZeroAddress, call, fmtAmount, parseUnits, send } from "../../chain.js";
import { CAST, G, fnId, me, quietly, view, walletless } from "../../game.js";
import { P, master } from "../../state.js";
import { clear, h } from "../../ui.js";
import { live as kitLive, now, refuse } from "../../screens/kit.js";
import { burst } from "../../engine/juice.js";
import { castPicker, countdown, grid, presets, rewards, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { mustConfirm } from "../../screens/forge.js";
import { shortAddr as short } from "../../helpers.js";

/** A readout that redraws itself: its reads are the game's, never the player's Codex. */
const live = (draw, tag) => kitLive(quietly(draw), tag);

const E18 = 10n ** 18n;
const MAX = (1n << 256n) - 1n;
const memes = () => P.world.seeds?.sendrh?.memes ?? [];
const wethAddr = () => C.manifest?.weth ?? null;
const wethFaucet = () => P.world.seeds?.sendrh?.wethFaucet ?? null;
const fmt = (w, d = 2) => fmtAmount(w ?? 0n, 18, d);
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
const st = { coin: 0, buy: true, slip: 100n, cast: 7 };

/** A price too small to read in plain decimals, the way token screeners write it: 0.0₆1234. */
export function tiny(x) {
  if (!Number.isFinite(x) || x <= 0) return "0";
  if (x >= 1) return x.toLocaleString("en-US", { maximumFractionDigits: 4 });
  if (x >= 0.001) return x.toFixed(6).replace(/0+$/, "");
  const s = x.toExponential(3); // "1.234e-7"
  const [m, e] = s.split("e");
  const zeros = -Number(e) - 1;
  const digits = m.replace(".", "").replace(/0+$/, "") || "0";
  const sub = String(zeros).split("").map((d) => "₀₁₂₃₄₅₆₇₈₉"[d]).join("");
  return `0.0${sub}${digits}`;
}
const wad = (input, what) => {
  try {
    const v = parseUnits(String(input.value || "0").trim(), 18);
    if (v <= 0n) throw 0;
    return v;
  } catch {
    throw refuse(`${what}: "${input.value}" is not an amount above 0`);
  }
};

/** A coin's pair as the chain has it now: reserves on each side, the spot price and the pool's value in WETH. */
async function pairState(m) {
  const [[r0, r1], t0] = await Promise.all([call(m.pair, "MockV2Pair", "getReserves"), call(m.pair, "MockV2Pair", "token0")]);
  const coinIs0 = t0.toLowerCase() === m.token.toLowerCase();
  const rCoin = BigInt(coinIs0 ? r0 : r1);
  const rWeth = BigInt(coinIs0 ? r1 : r0);
  const price = rCoin > 0n ? Number((rWeth * 10n ** 18n) / rCoin) / 1e18 : 0; // WETH per coin
  return { rCoin, rWeth, price, value: rWeth * 2n, coinIs0 };
}
const balOf = (token, who = me()) => call(token, "TestMemeToken", "balanceOf", [who]);
async function faucetState(addr, who = me()) {
  const [next, drip, left] = await Promise.all([call(addr, "SendFaucet", "nextDripAt", [who]), call(addr, "SendFaucet", "dripAmount"), call(addr, "SendFaucet", "remaining")]);
  return { next: Number(next), drip, left };
}

/** The player's own wallet moves here: an email-only player is asked to connect one first (as sendAs does). */
function ownWallet() {
  if (!walletless()) return;
  G.needWallet?.();
  throw Object.assign(new Error("Connect a wallet to play this: it moves test tokens, which only your own wallet can sign. You're signed in with email, so connect a wallet (the ✉️ pill) and play on."), { userFacing: true, needWallet: true });
}

/** Lets `spender` take `token` from `from`: on the testnet the wallet asks once, for good. */
async function ensureAllowance(token, spender, amount, from = me(), label) {
  const have = await call(token, "TestMemeToken", "allowance", [from, spender]);
  if (have >= amount) return null;
  return send({ from, to: token, contract: "TestMemeToken", fn: "approve", args: [spender, MAX], label: label ?? "Let the pair take this coin (asked once)" });
}

/** A swap on a coin's pair, from `from`'s own wallet: buy (WETH in) or sell (coin in). */
async function swap(m, buy, amountIn, from = me(), { slip = st.slip, label } = {}) {
  const ps = await pairState(m);
  const [rIn, rOut] = buy ? [ps.rWeth, ps.rCoin] : [ps.rCoin, ps.rWeth];
  const out = await call(m.pair, "MockV2Pair", "getAmountOut", [amountIn, rIn, rOut]);
  const minOut = (out * (10000n - slip)) / 10000n;
  const tokenIn = buy ? wethAddr() : m.token;
  await ensureAllowance(tokenIn, m.pair, amountIn, from, from === me() ? `Let the ${m.symbol} pair take your ${buy ? "WETH" : m.symbol} (your wallet asks once)` : undefined);
  const r = await send({ from, to: m.pair, contract: "MockV2Pair", fn: "swapExactIn", args: [tokenIn, amountIn, minOut, from], label: label ?? `Swap on the ${m.symbol} pair` });
  if (from === me()) master(fnId("MockV2Pair", "swapExactIn"), null, 5);
  const ev = r.logs.find((l) => l.name === "Swap")?.args;
  const got = ev ? (BigInt(ev.amount0Out) > 0n ? BigInt(ev.amount0Out) : BigInt(ev.amount1Out)) : out;
  return { ...r, got, buy, amountIn, before: ps.price, after: (await pairState(m)).price };
}

export default {
  host: () => (memes().length ? "Fresh coins, fresh pools! Grab some from the taps, swap a little, then go call one at the Calls Exchange. Test coins only, of course: on mainnet, calls use real Robinhood Chain pairs." : "The stalls are empty: this world has no test coins."),
  intro: [
    { who: 7, text: "Welcome to the Meme Market! I'm Pepe. I buy every launch." },
    { who: 7, text: "These three coins are test coins for the game. Each sits in its own pool against a stand-in WETH, and every swap moves its price, just like a real meme pair." },
    { act: "point", text: "Get free coins from the taps, swap with your own wallet, and hold some: a Sent It at the Calls Exchange only pays when one of your linked wallets holds the coin." },
  ],

  async ready() {
    const list = memes();
    if (!list.length || !me() || me() === ZeroAddress) return null;
    const t = await now().catch(() => 0);
    const taps = [wethFaucet(), ...list.map((m) => m.faucet)].filter(Boolean);
    const states = await Promise.all(taps.map((f) => faucetState(f).catch(() => null)));
    const ready = states.filter((s) => s && s.left > 0n && s.next <= t).length;
    return ready ? { count: ready, text: `${ready} faucet tap${ready > 1 ? "s are" : " is"} ready: take a drip` } : null;
  },

  play(root) {
    useCss("css/play/memes.css");
    if (!memes().length) {
      root.append(grid(station({ icon: "🏚️", title: "No test coins here", desc: "This world was deployed without the SendRH seed's test coins (lib/seeds/sendrh.ts), so there is nothing to trade. The Calls Exchange needs them too." })));
      return;
    }
    const banner = h(
      "div.pl-memes-banner",
      { role: "note" },
      h("b", "🧪 Test coins for the game"),
      h("span", " ROCKET, FROG and DDOG and the WETH they trade against are test tokens worth nothing. On mainnet, Send Calls use real Robinhood Chain pairs."),
    );
    root.append(banner, grid(swapStation(), faucets(), marketDay(), pairsBoard()), devDesk());
  },
};

// --- the swap ---------------------------------------------------------------------------------
function swapStation() {
  const amount = h("input", { type: "number", min: 0, step: "any", value: "0.1", inputmode: "decimal", "aria-label": "Amount to pay", "data-tip": "How much you pay, in whole tokens" });
  const coinTabs = h("div.pl-memes-tabs", { role: "tablist", "aria-label": "Which coin" });
  const flip = h("button.pl-memes-flip", { type: "button", "aria-label": "Flip buy and sell", "data-tip": "Flip: buy the coin with WETH, or sell it for WETH" }, "⇅");
  const payLbl = h("span.pl-memes-sym");
  const getLbl = h("span.pl-memes-sym");
  const quote = h("div.pl-memes-quote", { "aria-live": "polite" }, "…");
  const bal = h("small.pl-memes-bal");
  const slip = h("select", { "aria-label": "Slippage", "data-tip": "How far the price may move against you before the swap refuses (the minimum you'll accept)" }, [["50", "0.5%"], ["100", "1%"], ["300", "3%"]].map(([v, l]) => h("option", { value: v, selected: BigInt(v) === st.slip || null }, l)));
  slip.addEventListener("change", () => ((st.slip = BigInt(slip.value)), draw()));
  const m = () => memes()[st.coin];
  let seq = 0;
  const draw = async () => {
    const mine = ++seq;
    const coin = m();
    payLbl.textContent = st.buy ? "WETH" : coin.symbol;
    getLbl.textContent = st.buy ? coin.symbol : "WETH";
    amount.dataset.tip = `How much ${st.buy ? "WETH" : coin.symbol} you pay`;
    try {
      const [ps, wb, cb] = await Promise.all([pairState(coin), wethAddr() ? balOf(wethAddr()) : 0n, balOf(coin.token)]);
      if (mine !== seq) return;
      clear(bal, `You hold ${fmt(wb, 4)} WETH · ${fmt(cb, 0)} ${coin.symbol}`);
      let amt;
      try {
        amt = wad(amount, "Amount");
      } catch {
        clear(quote, h("span.dim", "Type an amount to see the quote."));
        return;
      }
      const [rIn, rOut] = st.buy ? [ps.rWeth, ps.rCoin] : [ps.rCoin, ps.rWeth];
      const out = await call(coin.pair, "MockV2Pair", "getAmountOut", [amt, rIn, rOut]);
      if (mine !== seq) return;
      const spot = Number(rOut) / Number(rIn);
      const exec = Number(out) / Number(amt);
      const impact = spot > 0 ? Math.max(0, (1 - exec / spot) * 100) : 0;
      const minOut = (out * (10000n - st.slip)) / 10000n;
      const short = (st.buy ? wb : cb) < amt;
      clear(
        quote,
        h("div.pl-memes-out", h("b", fmt(out, st.buy ? 0 : 6)), " ", getLbl.textContent),
        h("small", `≥ ${fmt(minOut, st.buy ? 0 : 6)} after ${Number(st.slip) / 100}% slippage · price impact ${impact.toFixed(2)}% · 0.3% pool fee`),
        impact > 5 ? h("small.pl-memes-warn", "⚠️ A big trade for this pool: the price moves a lot.") : null,
        short ? h("small.pl-memes-warn", `⚠️ You hold ${fmt(st.buy ? wb : cb, 4)} ${payLbl.textContent}: take a drip from the faucets first.`) : null,
      );
    } catch (e) {
      if (mine === seq) clear(quote, h("span.bad", e.decoded?.text ?? e.message ?? String(e)));
    }
  };
  const drawTabs = () =>
    clear(
      coinTabs,
      memes().map((c, i) =>
        h("button.chip.btnlike", { type: "button", role: "tab", "aria-selected": String(i === st.coin), "aria-pressed": String(i === st.coin), "data-tip": `${c.name}: its pair ${short(c.pair)}`, onclick: () => ((st.coin = i), drawTabs(), draw()) }, c.symbol),
      ),
    );
  drawTabs();
  flip.addEventListener("click", () => {
    st.buy = !st.buy;
    amount.value = st.buy ? "0.1" : "100000";
    draw();
  });
  amount.addEventListener("input", () => draw());
  draw();
  const go = verb(
    "Swap",
    "MockV2Pair.swapExactIn(tokenIn, amountIn, minOut, you): your own wallet pays the amount into the pair and the pair sends what the v2 formula gives back (0.3% fee), or refuses below your minimum. The first swap of each coin also asks your wallet once to let the pair take it (approve).",
    async () => {
      ownWallet();
      const coin = m();
      const amt = wad(amount, "Amount");
      const have = await balOf(st.buy ? wethAddr() : coin.token);
      if (have < amt) throw refuse(`You hold ${fmt(have, 4)} ${st.buy ? "WETH" : coin.symbol}, less than ${fmt(amt, 4)}: take a drip from the faucets.`);
      return swap(coin, st.buy, amt, me(), { label: `${st.buy ? "Buy" : "Sell"} ${coin.symbol} on its pair` });
    },
    {
      icon: "🔁",
      big: true,
      fn: "MockV2Pair.swapExactIn",
      xp: 12,
      sound: "swap",
      done: "Swapped",
      float: (r) => `+${fmt(r.got, r.buy ? 0 : 5)} ${r.buy ? m().symbol : "WETH"}`,
      after: (r, b) => {
        burst(b, { kind: "coins", count: 18 });
        draw();
      },
    },
  );
  return station({
    icon: "🔁",
    title: "The swap",
    desc: "Buy a coin with stand-in WETH or sell it back, straight on its pair. Your own wallet signs it: it moves test tokens, so it is never relayed.",
    wide: true,
    glow: true,
    children: [
      coinTabs,
      h(
        "div.pl-memes-swap",
        h("label.pl-memes-leg", h("small", "You pay"), h("div.pl-memes-legrow", amount, payLbl)),
        flip,
        h("div.pl-memes-leg.is-out", h("small", "You get (estimated)"), h("div.pl-memes-legrow", quote, getLbl)),
      ),
      presets(amount, [["0.1", () => (st.buy ? "0.1" : "100000")], ["0.5", () => (st.buy ? "0.5" : "1000000")], ["Half", async () => fmtAmount((await balOf(st.buy ? wethAddr() : m().token)) / 2n, 18, 6).replace(/,/g, "")], ["Max", async () => fmtAmount(await balOf(st.buy ? wethAddr() : m().token), 18, 6).replace(/,/g, "")]]),
      h("div.row.wrap", h("label.field", "Slippage", slip), bal),
    ],
    actions: [go],
  });
}

// --- the faucets -------------------------------------------------------------------------------
function faucets() {
  const taps = () => [{ symbol: "WETH", name: "Stand-in WETH (a test token, not real ETH)", faucet: wethFaucet(), token: wethAddr() }, ...memes().map((m) => ({ symbol: m.symbol, name: m.name, faucet: m.faucet, token: m.token }))].filter((t) => t.faucet);
  const body = live(async () => {
    const list = taps();
    const t = await now();
    const rows = await Promise.all(list.map(async (tp) => ({ tp, s: await faucetState(tp.faucet), held: await balOf(tp.token) })));
    return h(
      "div.pl-memes-taps",
      rows.map(({ tp, s, held }) =>
        h(
          "div.pl-memes-tap",
          h(
            "div.pl-memes-tapname",
            h("b", tp.symbol),
            h("small.dim", `${fmt(s.drip, 0)} a day · you hold ${fmt(held, tp.symbol === "WETH" ? 3 : 0)}`),
            s.left === 0n
              ? h("span.chip.red", { "data-tip": "SendFaucet.remaining(): this tap has nothing left" }, "Empty")
              : s.next > t
                ? countdown(s.next, { prefix: "Next drip in", ready: "Ready", tip: `SendFaucet.nextDripAt(you): one ${tp.symbol} drip a day, on the chain's clock`, onReady: () => body.redraw() })
                : h("span.chip.green", { "data-tip": `SendFaucet.nextDripAt(you) has passed: the ${tp.symbol} tap is ready` }, "Ready now"),
          ),
          // tagged with a step of its own, not SendFaucet.drip: the story's $SEND-faucet step must not point here
          verb("Drip", `SendFaucet.drip() on the ${tp.symbol} tap: sends ${fmt(s.drip, 0)} ${tp.symbol} to your own wallet, once a day (one wallet transaction). Testnet scaffolding, not a diamond function. Before the day is up the tap refuses, with nothing sent.`, () => (ownWallet(), send({ from: me(), to: tp.faucet, contract: "SendFaucet", fn: "drip", label: `🚰 ${tp.symbol} drip` })), { icon: "🚰", kind: s.next <= t && s.left > 0n ? "primary" : "ghost", step: `memes-drip-${tp.symbol.toLowerCase()}`, xp: 8, sound: "coins", done: `${tp.symbol} is in your wallet`, fly: { icon: tp.symbol === "WETH" ? "💧" : "🪙", to: "#hud-send", count: 6 } }),
        ),
      ),
    );
  });
  return station({
    icon: "🚰",
    title: "The faucets",
    desc: "One drip a day from each tap, straight to your wallet: stand-in WETH to trade with, and each coin to hold. Each drip is one wallet transaction.",
    children: [body],
  });
}

// --- the pairs board ---------------------------------------------------------------------------
function pairsBoard() {
  const body = live(async () => {
    const t = await now();
    const cards = await Promise.all(
      memes().map(async (m) => {
        const [ps, supply, owner, mine, info] = await Promise.all([pairState(m), call(m.token, "TestMemeToken", "totalSupply"), call(m.token, "TestMemeToken", "owner"), balOf(m.token), view("RhCallsViewFacet", "rhPairInfo", [m.pair]).catch(() => null)]);
        const obs = info && info.registered ? await observations(m.pair, info, 16) : [];
        const mcap = Number(supply / E18) * ps.price;
        return h(
          "article.pl-memes-pair",
          h("header", h("b.pl-memes-tick", m.symbol), h("small.dim", m.name)),
          h("div.pl-memes-price", { "data-tip": "The spot price now, from the pair's reserves (getReserves): WETH per coin" }, h("b", tiny(ps.price)), h("small", " WETH")),
          h(
            "div.pl-memes-facts",
            stat({ label: "Pool", value: fmt(ps.value, 2), unit: "WETH", icon: "💧", tip: "Both sides of the pool, valued in WETH (2 × the WETH reserve)" }),
            stat({ label: "Market cap", value: mcap >= 1000 ? Math.round(mcap).toLocaleString("en-US") : mcap.toFixed(2), unit: "WETH", icon: "🏷️", tip: "totalSupply × the spot price, in WETH (no USD here)" }),
            stat({ label: "You hold", value: fmt(mine, 0), unit: m.symbol, icon: "👛", kind: mine ? "green" : "", tip: "This coin in your own wallet (balanceOf): what makes a Sent It funded" }),
          ),
          h("small.dim", `Reserves ${fmt(ps.rCoin, 0)} ${m.symbol} · ${fmt(ps.rWeth, 4)} WETH`),
          spark(obs, ps.price, t, info),
          h("small.dim", { "data-tip": "TestMemeToken.owner(): a call on a coin whose owner is one of your wallets is refused (not your own token)" }, owner === ZeroAddress ? "👑 Renounced (no owner)" : `👑 Owner ${owner.toLowerCase() === me().toLowerCase() ? "you" : short(owner)}`),
        );
      }),
    );
    return h("div.pl-memes-pairs", cards);
  });
  return station({
    icon: "📈",
    title: "The pairs",
    desc: "Each coin's pool against WETH. The line is the pair's observed prices: averages over each 15-minute observation interval, which is what the Calls Exchange credits. The dot is the spot price now.",
    wide: true,
    children: [body],
  });
}

/** The pair's last `n` observations, oldest first (rhPairInfo + rhObservation), for the price line. */
async function observations(pair, info, n) {
  const last = Number(info.latest.seq);
  const first = Math.max(Number(info.oldestSeq), last - n + 1);
  const seqs = [];
  for (let s = first; s <= last; s++) seqs.push(s);
  const out = await Promise.all(seqs.map((s) => view("RhCallsViewFacet", "rhObservation", [pair, BigInt(s)]).catch(() => null)));
  return out.filter((o) => o && Number(o.interval) > 0 && BigInt(o.average) > 0n).map((o) => ({ t: Number(o.timestamp), p: Number(o.average) / 2 ** 112, creditable: o.creditable }));
}

/** A tiny price line: the observed averages and the spot price now. */
function spark(obs, spot, t, info) {
  if (!obs.length)
    return h("small.pl-memes-nochart", info?.registered ? `Watched since ${new Date(Number(info.latest.timestamp) * 1000).toLocaleTimeString("en-US")}: the first price interval closes at the next observation, 15 minutes or more after that.` : "Not watched yet: the Calls Exchange starts observing a pair at its first call (or anyone's rhObserve).");
  const pts = [...obs, { t, p: spot, now: true }];
  const lo = Math.min(...pts.map((x) => x.p));
  const hi = Math.max(...pts.map((x) => x.p));
  const t0 = pts[0].t;
  const t1 = Math.max(t0 + 1, pts.at(-1).t);
  const X = (tt) => 4 + ((tt - t0) / (t1 - t0)) * 192;
  const Y = (p) => (hi === lo ? 30 : 54 - ((p - lo) / (hi - lo)) * 48);
  const line = obs.map((o, i) => `${i ? "L" : "M"}${X(o.t).toFixed(1)},${Y(o.p).toFixed(1)}`).join(" ");
  const up = spot >= obs[0].p;
  return h("div.pl-memes-spark", {
    role: "img",
    "aria-label": `Observed price from ${tiny(obs[0].p)} to ${tiny(obs.at(-1).p)} WETH; spot ${tiny(spot)}`,
    "data-tip": `${obs.length} observed averages (rhObservation); now ${tiny(spot)} WETH (spot)`,
    html: `<svg viewBox="0 0 200 60" preserveAspectRatio="none"><path d="${line}" class="${up ? "is-up" : "is-down"}"/><circle cx="${X(t).toFixed(1)}" cy="${Y(spot).toFixed(1)}" r="3.5" class="pl-memes-dot"/></svg>`,
  });
}

// --- market day: the cast trade ------------------------------------------------------------------
const PERSONAS = [
  { i: 7, line: "Aping in, ser. Wen moon?", what: "apes in with up to 1 WETH", buy: true, frac: null, weth: E18 },
  { i: 4, line: "Buying the dip. I never sell.", what: "buys with up to 0.5 WETH", buy: true, frac: null, weth: E18 / 2n },
  { i: 5, line: "A little honest buying, nothing more.", what: "buys with up to 0.2 WETH", buy: true, frac: null, weth: E18 / 5n },
  { i: 3, line: "Sell! Sell! It's going to zero!", what: "panic-sells a quarter of their bag", buy: false, frac: 4n },
  { i: 2, line: "Heh. Who's holding the bag now?", what: "dumps half his bag", buy: false, frac: 2n },
];

/** One cast trade on a coin, from their own wallet (they hold some of each coin and some WETH from the seed). */
async function castTrade(p, m) {
  const from = C.accounts[p.i];
  if (!from) throw refuse(`${CAST[p.i].name()} isn't in this world.`);
  let amt;
  if (p.buy) {
    const w = await balOf(wethAddr(), from);
    amt = w < p.weth ? w / 2n : p.weth;
    if (amt === 0n) throw refuse(`${CAST[p.i].name()} is out of WETH: someone has to sell to them first.`);
  } else {
    const b = await balOf(m.token, from);
    amt = b / p.frac;
    if (amt === 0n) throw refuse(`${CAST[p.i].name()} holds no ${m.symbol} to sell.`);
  }
  return swap(m, p.buy, amt, from, { slip: 300n, label: `${nm(p.i)} ${p.buy ? "buys" : "sells"} ${m.symbol}` });
}

function marketDay() {
  const line = h("div.pl-memes-line", { "aria-live": "polite" });
  const tape = h("ul.pl-memes-tape", { "aria-label": "Trades just now" });
  const coinSel = h("select", { "aria-label": "Coin", "data-tip": "Which coin the cast trades" }, memes().map((m, i) => h("option", { value: String(i) }, m.symbol)));
  const byI = (i) => PERSONAS.find((p) => p.i === i);
  const avail = () => PERSONAS.filter((p) => C.accounts[p.i] && p.i !== (P.player ?? 0));
  if (!byI(st.cast) || st.cast === (P.player ?? 0)) st.cast = avail()[0]?.i ?? 7;
  const drawLine = () => {
    const p = byI(st.cast);
    if (p) clear(line, say(p.i, p.line), h("small.dim", `${CAST[p.i].name()} ${p.what}, from their own wallet.`));
  };
  drawLine();
  const picker = castPicker({ value: st.cast, skip: CAST.map((_, i) => i).filter((i) => !avail().some((p) => p.i === i)), onPick: (i) => ((st.cast = i), drawLine()), label: "Who trades?" });
  const logTrade = (p, m, r) => {
    const move = r.before > 0 ? ((r.after - r.before) / r.before) * 100 : 0;
    tape.prepend(h(`li.${r.buy ? "is-buy" : "is-sell"}`, `${nm(p.i)} ${r.buy ? "bought" : "sold"} ${r.buy ? fmt(r.got, 0) : fmt(r.amountIn, 0)} ${m.symbol} `, h("b", `${move >= 0 ? "+" : ""}${move.toFixed(1)}%`)));
    while (tape.children.length > 6) tape.lastChild.remove();
  };
  return station({
    icon: "🎭",
    title: "Market day",
    desc: "The cast trade too, each from their own wallet, so the prices really move. A run of buys is what lets a call climb the X ladder at the Calls Exchange; a dump can sink it.",
    children: [picker, h("label.field", "Coin", coinSel), line, tape],
    actions: [
      verb("Make their move", "The character you picked swaps from their own wallet on the coin's pair (MockV2Pair.swapExactIn; their wallet approves the pair once). It moves the price for everyone.", async () => {
        const p = byI(st.cast);
        const m = memes()[Number(coinSel.value)];
        const r = await castTrade(p, m);
        logTrade(p, m, r);
        return r;
      }, { icon: "🎲", xp: 8, sound: "swap", done: "The market moved", float: (r) => `${r.after >= r.before ? "📈" : "📉"} ${(((r.after - r.before) / (r.before || 1)) * 100).toFixed(1)}%`, floatKind: "info" }),
      verb("Market day!", "Three of the cast trade the coin one after another, buyers and sellers mixed (MockV2Pair.swapExactIn each, from their own wallets).", async () => {
        const m = memes()[Number(coinSel.value)];
        const crowd = avail();
        const picks = [crowd.find((p) => p.i === 7) ?? crowd[0], crowd[Math.floor(Math.random() * crowd.length)], crowd.find((p) => p.buy && p.i !== 7) ?? crowd[1]].filter(Boolean);
        let last = null;
        let first = null;
        for (const p of picks) {
          try {
            const r = await castTrade(p, m);
            first ??= r.before;
            last = r;
            logTrade(p, m, r);
            clear(line, say(p.i, p.line));
          } catch (e) {
            if (!e.userFacing) throw e;
          }
        }
        if (!last) throw refuse("Nobody could trade: the cast are out of WETH and coins.");
        return { ...last, before: first };
      }, { icon: "📣", kind: "gold", xp: 15, sound: "swap", done: "Market day!", float: (r) => `${r.after >= r.before ? "📈" : "📉"} ${(((r.after - r.before) / (r.before || 1)) * 100).toFixed(1)}%`, floatKind: "info" }),
    ],
  });
}

// --- the dev desk ------------------------------------------------------------------------------------
function devDesk() {
  const coinSel = h("select", { "aria-label": "Coin", "data-tip": "Which coin" }, memes().map((m, i) => h("option", { value: String(i) }, m.symbol)));
  const body = live(async () => {
    const rows = await Promise.all(memes().map(async (m) => ({ m, owner: await call(m.token, "TestMemeToken", "owner") })));
    return rewards(rows.map(({ m, owner }) => ({ icon: owner === ZeroAddress ? "🔓" : "👑", text: `${m.symbol}: ${owner === ZeroAddress ? "renounced" : owner.toLowerCase() === me().toLowerCase() ? "you own it" : `owned by ${short(owner)}`}`, kind: owner === ZeroAddress ? "green" : owner.toLowerCase() === me().toLowerCase() ? "gold" : "" })));
  });
  return h(
    "details.pl-memes-fold",
    h("summary", { "data-tip": "Who owns each coin, and renouncing it" }, "👑 The dev desk ", h("small", "who owns each coin")),
    grid(
      station({
        icon: "👑",
        title: "The dev desk",
        desc: "Each test coin has an owner(), as many real meme coins do, and no other power. The Calls Exchange refuses a call on a coin whose owner is one of your own wallets. The world's seed renounced every test coin when it made them, so nobody owns one and anyone may call them; if a coin ever does belong to you, renounce it here before calling it.",
        children: [body, h("label.field", "Coin", coinSel)],
        actions: [
          verb("Renounce it", "TestMemeToken.transferOwnership(0x0): the coin's owner gives up ownership for good. Only its current owner may: anyone else is refused (NotOwner), with nothing sent. The owner is asked to confirm first.", async () => {
            ownWallet();
            const m = memes()[Number(coinSel.value)];
            const owner = await call(m.token, "TestMemeToken", "owner");
            if (String(owner).toLowerCase() === String(me()).toLowerCase()) await mustConfirm(renounceAsk(m));
            const r = await send({ from: me(), to: m.token, contract: "TestMemeToken", fn: "transferOwnership", args: [ZeroAddress], label: `Renounce ${m.symbol}` });
            master(fnId("TestMemeToken", "transferOwnership"), null, 5);
            return r;
          }, { icon: "🔓", kind: "danger", fn: "TestMemeToken.transferOwnership", xp: 10, sound: "stamp", done: "Renounced: nobody owns it now" }),
        ],
      }),
    ),
  );
}

/** What renouncing a coin does, for the owner's confirm (it can't be undone, and every player shares the coin). */
const renounceAsk = (m) => ({
  title: `Renounce $${m.symbol} for good?`,
  lines: [`transferOwnership(0x0) on the ${m.symbol} test coin: its owner() becomes nobody, forever.`, "The coin has no other power, but nobody could ever own it again, and this can't be undone."],
  ok: "Renounce it",
});

export { pairState, swap, castTrade, PERSONAS, balOf, renounceAsk };
