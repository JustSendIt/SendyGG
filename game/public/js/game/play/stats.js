// The Stats Hall: Sendy's charts of the realm, every number read from the
// chain. Trading volume and active players come from the diamond's own logs
// and blocks (shared readers with the Town Crier); the value each module holds
// is its ledger escrow's SEND and ETH, read live from the ledger; the top
// movers are every account's net ledger change, replayed from the ledger's
// Transfer logs. No module, no contract, no library: SVG drawn here.
//   The board           headline tiles for the range picked
//   Trading volume      ETH traded in the SEND/ETH market, per hour, day or week
//   Value held          each module's escrow: SEND, and ETH valued at the pool's price
//   Active players      who sent transactions to the diamond, per period
//   Top movers          the biggest net gains and losses in the ledger
import { C, NET, TOKEN, fmtAmount, getAddress } from "../../chain.js";
import { G, me } from "../../game.js";
import { P, master } from "../../state.js";
import { clear, h } from "../../ui.js";
import { fmtEth, fmtSend, live } from "../../screens/kit.js";
import { now, tryView, who } from "../../screens/farms/common.js";
import { LOCATIONS, placeOf } from "../../engine/locations.js";
import { grid, stat, station, useCss } from "../../engine/ui-game.js";
import { chainLog, chainTxs } from "./crier.js";
import { AbiCoder, dataSlice, encodeBytes32String, keccak256 } from "/vendor/ethers.min.js";
import { sameText as same } from "../../helpers.js";

const HOUR = 3600;
const DAY = 86400;
const RANGES = [[DAY, "24 hours"], [7 * DAY, "7 days"], [30 * DAY, "30 days"], [0, "All time"]];
// chart colours, validated as a set against the game's dark surface (blue, orange, aqua)
const BLUE = "#3987e5";
const ORANGE = "#d95926";
const AQUA = "#199e70";
const RED = "#e66767";
const st = { range: 7 * DAY };
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const coder = AbiCoder.defaultAbiCoder();
const E18 = 10n ** 18n;
const big = (wei) => Number(wei / 10n ** 12n) / 1e6; // wei → whole tokens, as a JS number (display and scale only)

/** A module's escrow address, as LibLedger.escrow derives it: keccak256(abi.encode("send.escrow", key)). */
const escrowOf = (key) => getAddress(dataSlice(keccak256(coder.encode(["string", "bytes32"], ["send.escrow", encodeBytes32String(key)])), 12));
let book = null;
/**
 * Every module escrow of the world: address (lowercase) → { label }. Each
 * built module is asked for its escrow by its own views (any no-argument
 * view named like "…Escrow" returning an address, or returning a struct with
 * an "escrow" field); a module without one is matched by the key its escrow
 * is derived from ("farms.<id>", "frontier.<id>", "kingdoms.<id>").
 */
async function escrows() {
  if (book && book.diamond === G.diamond) return book.map;
  const map = new Map();
  const add = (addr, label) => addr && /^0x[0-9a-fA-F]{40}$/.test(addr) && !map.has(addr.toLowerCase()) && map.set(addr.toLowerCase(), { label });
  const prefix = { Kingdoms: "kingdoms", "Send Farms": "farms", "Send Frontier": "frontier" };
  for (const m of C.world?.modules ?? []) {
    if (!P.world.modules?.[m.id]) continue;
    const loc = LOCATIONS[placeOf(m.id) ?? m.id];
    const label = `${loc?.emoji ?? "🏠"} ${loc?.name ?? m.title}`;
    for (const f of m.facets) {
      for (const fn of C.artifacts[f]?.abi ?? []) {
        if (fn.type !== "function" || fn.inputs.length || !["view", "pure"].includes(fn.stateMutability) || fn.outputs.length !== 1) continue;
        const o = fn.outputs[0];
        if (o.type === "address" && /escrow/i.test(fn.name)) add(await tryView(f, fn.name, [], null), /pot/i.test(fn.name) ? `${label} (pot)` : label);
        else if (o.type === "tuple" && o.components?.some((c) => c.type === "address" && /escrow/i.test(c.name))) {
          const r = await tryView(f, fn.name, [], null);
          if (r) for (const c of o.components) if (c.type === "address" && /escrow/i.test(c.name)) add(r[c.name], /dead/i.test(c.name) ? `${label} (locked for good)` : label);
        }
      }
    }
    if (prefix[m.group]) add(escrowOf(`${prefix[m.group]}.${m.id}`), label);
  }
  book = { diamond: G.diamond, map };
  return map;
}

/** Period buckets for a window [from, to]: hours for up to two days, days up to sixty, then weeks. */
function bucketsFor(from, to) {
  const span = Math.max(1, to - from);
  const size = span <= 2 * DAY ? HOUR : span <= 60 * DAY ? DAY : 7 * DAY;
  const last = Math.floor(to / size) * size;
  const first = Math.max(Math.floor(from / size) * size, last - 59 * size);
  const n = (last - first) / size + 1;
  return { size, list: Array.from({ length: n }, (_, k) => first + k * size) };
}
const periodLabel = (t, size) => {
  const d = new Date(t * 1000);
  if (size === HOUR) return `${String(d.getUTCHours()).padStart(2, "0")}:00`;
  return d.toISOString().slice(5, 10);
};

/** The window picked, in chain time: [from, to]; "all time" starts at the first event. */
async function windowOf() {
  const [log, t] = await Promise.all([chainLog(), now()]);
  const first = log.items.find((e) => e.ts)?.ts ?? t;
  return { log, t, from: st.range ? t - st.range : Math.min(first, t), to: t };
}

/** The SEND/ETH pool's price: SEND per ETH as a fraction { send, eth }, or null with no pool. */
async function price() {
  const id = await tryView("AmmFacet", "ammPoolOf", [TOKEN.ETH, TOKEN.SEND], 0n);
  if (!id) return null;
  const p = await tryView("AmmViewFacet", "ammPool", [id]);
  if (!p || !p.reserve0 || !p.reserve1) return null;
  return p.token0 === TOKEN.ETH ? { eth: p.reserve0, send: p.reserve1 } : { eth: p.reserve1, send: p.reserve0 };
}
const inSend = (eth, px) => (px ? (eth * px.send) / px.eth : 0n);

// --- charts (hand-drawn SVG; every mark carries its exact value in a tooltip) --------------------------
/** Vertical bars over periods, one series. */
function columns(data, { color = BLUE, label, fmt }) {
  // drawn at about the size it shows, so the period labels stay readable on a phone
  const W = Math.round(Math.max(300, Math.min(960, innerWidth - 90)));
  const H = W < 600 ? 170 : 210;
  const padL = 8;
  const padB = 24;
  const max = Math.max(...data.map((d) => d.v), 0);
  const slot = (W - padL * 2) / Math.max(1, data.length);
  const bw = Math.max(3, Math.min(slot - 4, 46));
  const yOf = (v) => (max ? (H - padB - 10) * (v / max) : 0);
  const every = Math.ceil(data.length / Math.max(3, Math.floor(W / 90)));
  const marks = data
    .map((d, k) => {
      const x0 = padL + k * slot;
      const x = x0 + (slot - bw) / 2;
      const hh = yOf(d.v);
      const r = Math.min(4, bw / 2, hh);
      const bar = hh > 0 ? `<path d="M${x.toFixed(1)},${H - padB} v${-(hh - r).toFixed(1)} q0,${-r} ${r},${-r} h${(bw - 2 * r).toFixed(1)} q${r},0 ${r},${r} v${(hh - r).toFixed(1)} z" fill="${color}"/>` : "";
      const tick = k % every === 0 ? `<text x="${(x0 + slot / 2).toFixed(1)}" y="${H - 7}" text-anchor="middle" class="pl-stats-tick">${esc(d.label)}</text>` : "";
      return `<g data-tip="${esc(`${d.label}: ${fmt(d)}`)}"><rect x="${x0.toFixed(1)}" y="0" width="${slot.toFixed(1)}" height="${H - padB}" fill="transparent"/>${bar}${tick}</g>`;
    })
    .join("");
  return h("div.pl-stats-chart", { html: `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}"><line x1="${padL}" x2="${W - padL}" y1="${H - padB}" y2="${H - padB}" class="pl-stats-axis"/>${marks}</svg>` });
}

/** A table view of the same numbers, folded away. */
const table = (head, rows) =>
  h("details.pl-stats-table", h("summary", { "data-tip": "The same numbers as a table" }, "Show as a table"), h("table", h("thead", h("tr", head.map((x) => h("th", x)))), h("tbody", rows.map((r) => h("tr", r.map((x) => h("td", x)))))));

export default {
  hostWho: "sendy",
  host: async () => {
    const log = await chainLog().catch(() => null);
    return log ? `Welcome to the Stats Hall! Every chart here is read from the chain: ${log.items.length.toLocaleString("en-US")} events so far, and counting.` : "Welcome to the Stats Hall! The chain isn't answering right now, so I won't show you a single made-up number.";
  },
  intro: [
    { who: "sendy", text: "The Stats Hall! Charts of the whole of Sendy Universe, read straight from the chain: its event logs, its blocks and the ledger." },
    { who: "sendy", text: "Pick a range at the top: the last day, the last week, a month, or everything since the diamond was minted. On the testnet that's every player's moves, not just yours." },
  ],
  ready: null,

  play(root) {
    useCss("css/play/stats.css");
    const ranges = h("div.row.pl-stats-ranges");
    const drawRanges = () => clear(ranges, h("small.mute", "Range:"), RANGES.map(([v, l]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.range === v), "data-step": "fr-stats", "data-tip": `Show the ${l === "All time" ? "whole history" : `last ${l}`} of chain time`, onclick: (e) => ((st.range = v), master("stats", e.currentTarget, 30), drawRanges(), [board, volume, players, movers].forEach((x) => x.redraw())) }, l)));
    drawRanges();
    const board = boardLive();
    const volume = volumeLive();
    const players = playersLive();
    const movers = moversLive();
    root.append(
      ranges,
      grid(
        station({ icon: "📊", title: "The board", desc: "Sendy Universe at a glance, for the range picked. Every figure is read from the chain; hover one for where it comes from.", wide: true, glow: true, children: [board] }),
        station({ icon: "📈", title: "Trading volume", desc: "ETH traded in the SEND/ETH market (both directions), summed from the market's swap logs.", wide: true, children: [volume] }),
        station({ icon: "🏦", title: "Value held, by module", desc: "What each module's escrow holds in the ledger right now: SEND, plus ETH valued at the pool's price. LP shares and NFTs are left out (the pool's own reserves already count once).", wide: true, children: [tvlLive()] }),
        station({ icon: "🧑‍🤝‍🧑", title: "Active players", desc: NET.testnet ? "Different accounts that sent the diamond a transaction, per period: every transaction its logs name, read by its hash (the testnet's history is too long to read block by block)." : "Different accounts that sent the diamond a transaction, per period, read from the blocks.", wide: true, children: [players] }),
        station({ icon: "🚀", title: "Top movers", wide: true, desc: "The biggest net gains and losses of SEND and ETH (valued in SEND) in the ledger over the range, replayed from its Transfer logs. Module escrows are left out.", children: [movers] }),
      ),
    );
  },
};

// --- the board ------------------------------------------------------------------------------
function boardLive() {
  return live(async () => {
    const [{ log, from, to }, txs, px] = await Promise.all([windowOf(), chainTxs(), price()]);
    const swaps = log.items.filter((e) => e.name === "AmmSwap" && e.ts >= from);
    const vol = swaps.reduce((s, e) => s + (e.args.amount0In > 0n ? e.args.amount0In : e.args.amount0Out), 0n);
    const players = new Set(txs.txs.filter((t) => t.ts >= from).map((t) => t.from.toLowerCase()));
    const events = log.items.filter((e) => e.ts >= from).length;
    const tvl = await tvlRows(px);
    const totalSend = tvl.reduce((s, r) => s + r.send, 0n);
    const totalEth = tvl.reduce((s, r) => s + r.eth, 0n);
    return h(
      "div.pl-stats-tiles",
      stat({ label: "Volume", value: fmtEth(vol, 3), icon: "🔁", kind: "gold", tip: `${swaps.length} AmmSwap logs in the range; the ETH side of each trade, summed` }),
      stat({ label: "Trades", value: swaps.length.toLocaleString("en-US"), icon: "🧾", tip: "AmmSwap logs in the range" }),
      stat({ label: "Value held", value: px ? fmtSend(totalSend + inSend(totalEth, px), 0) : fmtSend(totalSend, 0), unit: px ? "" : `+ ${fmtEth(totalEth, 3)}`, icon: "🏦", kind: "ice", tip: `Every module escrow's ledger SEND (${fmtSend(totalSend, 0)}) and ETH (${fmtEth(totalEth, 4)})${px ? ", the ETH valued at the pool's price now" : "; with no pool there is no price to add them up"}` }),
      stat({ label: "Active players", value: players.size.toLocaleString("en-US"), icon: "🧑‍🤝‍🧑", tip: NET.testnet ? "Different accounts whose transactions to the diamond left an event in its logs in the range (the testnet never broadcasts a refused move)" : "Different accounts that sent the diamond a transaction in the range (refused ones included)" }),
      stat({ label: "Events", value: events.toLocaleString("en-US"), icon: "📜", tip: "Logs the diamond emitted in the range" }),
    );
  });
}

// --- trading volume -------------------------------------------------------------------------
function volumeLive() {
  return live(async () => {
    const { log, from, to } = await windowOf();
    const { size, list } = bucketsFor(from, to);
    const sums = list.map(() => ({ eth: 0n, n: 0 }));
    for (const e of log.items) {
      if (e.name !== "AmmSwap" || !e.ts || e.ts < list[0]) continue;
      const k = Math.min(list.length - 1, Math.floor((e.ts - list[0]) / size));
      sums[k].eth += e.args.amount0In > 0n ? e.args.amount0In : e.args.amount0Out;
      sums[k].n += 1;
    }
    const data = list.map((t, k) => ({ label: periodLabel(t, size), v: big(sums[k].eth), eth: sums[k].eth, n: sums[k].n }));
    if (!data.some((d) => d.n)) return h("p.dim", "No trades in this range. The cast trades at the Riverside Market and the Fee Locker's trading floor.");
    return h(
      "div.stack",
      columns(data, { color: BLUE, label: `ETH traded per ${size === HOUR ? "hour" : size === DAY ? "day" : "week"}`, fmt: (d) => `${fmtEth(d.eth, 4)} in ${d.n} trade${d.n === 1 ? "" : "s"}` }),
      h("small.mute", `Per ${size === HOUR ? "hour" : size === DAY ? "day" : "week"} of chain time (UTC). Hover a bar for its exact figure.`),
      table(["Period", "ETH traded", "Trades"], data.filter((d) => d.n).map((d) => [d.label, fmtEth(d.eth, 4), String(d.n)])),
    );
  });
}

// --- value held, by module ----------------------------------------------------------------------
/** Each module escrow that holds SEND or ETH, read from the ledger now: { label, send, eth }. */
async function tvlRows(px) {
  const map = await escrows();
  const rows = [];
  // ask only about escrows the ledger has ever moved currency into (from its Transfer logs)
  const { items } = await chainLog();
  const seen = new Set();
  for (const e of items) {
    if (e.name !== "Transfer" || !e.args) continue;
    const id = e.args.id;
    if (id !== TOKEN.SEND && id !== TOKEN.ETH) continue;
    const to = String(e.args.receiver).toLowerCase();
    if (map.has(to)) seen.add(to);
  }
  for (const a of seen) {
    const [s, e] = await Promise.all([tryView("LedgerFacet", "balanceOf", [a, TOKEN.SEND], 0n), tryView("LedgerFacet", "balanceOf", [a, TOKEN.ETH], 0n)]);
    if (s || e) rows.push({ addr: a, label: map.get(a).label, send: s, eth: e, total: s + inSend(e, px) });
  }
  rows.sort((x, y) => (y.total > x.total ? 1 : y.total < x.total ? -1 : 0));
  return rows;
}
function tvlLive() {
  return live(async () => {
    const px = await price();
    const rows = await tvlRows(px);
    if (!rows.length) return h("p.dim", "No module holds any SEND or ETH yet.");
    const max = rows.reduce((m, r) => (r.total > m ? r.total : m), 0n) || 1n;
    const pctOf = (v) => Number((v * 10000n) / max) / 100;
    return h(
      "div.stack",
      h("div.pl-stats-legend", h("span", h("i", { style: { background: BLUE } }), "SEND"), h("span", h("i", { style: { background: ORANGE } }), px ? "ETH, valued in SEND at the pool's price" : "ETH (no pool: not valued)")),
      h(
        "div.pl-stats-hbars",
        rows.slice(0, 14).map((r) => {
          const ethVal = inSend(r.eth, px);
          return h(
            "div.pl-stats-hrow",
            { "data-tip": `${r.label}: ${fmtSend(r.send, 0)} and ${fmtEth(r.eth, 4)}${px ? ` (${fmtSend(ethVal, 0)} at the pool's price)` : ""}, read with LedgerFacet.balanceOf on its escrow ${r.addr.slice(0, 8)}…` },
            h("span.pl-stats-hlabel", r.label),
            h("span.pl-stats-htrack", h("i", { style: { width: `${pctOf(r.send)}%`, background: BLUE } }), ethVal > 0n ? h("i", { style: { width: `${pctOf(ethVal)}%`, background: ORANGE } }) : null),
            h("b.pl-stats-hval", px ? fmtSend(r.total, 0) : `${fmtSend(r.send, 0)} + ${fmtEth(r.eth, 3)}`),
          );
        }),
      ),
      table(["Module", "SEND", "ETH", px ? "Total in SEND" : ""], rows.map((r) => [r.label, fmtSend(r.send, 0), fmtEth(r.eth, 4), px ? fmtSend(r.total, 0) : ""])),
    );
  });
}

// --- active players ---------------------------------------------------------------------------
function playersLive() {
  return live(async () => {
    const [{ from, to }, txs] = await Promise.all([windowOf(), chainTxs()]);
    const { size, list } = bucketsFor(from, to);
    const sets = list.map(() => new Set());
    for (const t of txs.txs) {
      if (t.ts < list[0]) continue;
      sets[Math.min(list.length - 1, Math.floor((t.ts - list[0]) / size))].add(t.from.toLowerCase());
    }
    const data = list.map((t, k) => ({ label: periodLabel(t, size), v: sets[k].size, who: [...sets[k]] }));
    if (!data.some((d) => d.v)) return h("p.dim", "Nobody sent the diamond anything in this range.");
    return h(
      "div.stack",
      columns(data, { color: AQUA, label: `Active players per ${size === HOUR ? "hour" : size === DAY ? "day" : "week"}`, fmt: (d) => `${d.v} player${d.v === 1 ? "" : "s"}: ${d.who.map((a) => who(getAddress(a))).join(", ")}` }),
      table(["Period", "Players"], data.filter((d) => d.v).map((d) => [d.label, d.who.map((a) => who(getAddress(a))).join(", ")])),
    );
  });
}

// --- top movers --------------------------------------------------------------------------------
function moversLive() {
  return live(async () => {
    const [{ log, from }, px] = await Promise.all([windowOf(), price()]);
    const skip = await escrows();
    const net = new Map();
    const add = (a, v) => {
      const k = String(a).toLowerCase();
      if (skip.has(k) || same(k, G.diamond) || k === "0x0000000000000000000000000000000000000000") return;
      net.set(k, (net.get(k) ?? 0n) + v);
    };
    for (const e of log.items) {
      if (e.name !== "Transfer" || !e.args || (e.ts ?? 0) < from) continue;
      const id = e.args.id;
      if (id !== TOKEN.SEND && id !== TOKEN.ETH) continue;
      const v = id === TOKEN.SEND ? e.args.amount : inSend(e.args.amount, px);
      if (id === TOKEN.ETH && !px) continue;
      add(e.args.sender, -v);
      add(e.args.receiver, v);
    }
    const all = [...net.entries()].filter(([, v]) => v !== 0n).sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0));
    if (!all.length) return h("p.dim", "No SEND or ETH changed hands in this range.");
    const ups = all.filter(([, v]) => v > 0n).slice(0, 5);
    const downs = all.filter(([, v]) => v < 0n).slice(-5).reverse();
    const max = all.reduce((m, [, v]) => (v < 0n ? -v : v) > m ? (v < 0n ? -v : v) : m, 1n);
    const row = ([a, v]) => {
      const up = v > 0n;
      const w = Number(((up ? v : -v) * 10000n) / max) / 100;
      const name = who(getAddress(a));
      return h(
        `div.pl-stats-mrow${up ? ".is-up" : ".is-down"}`,
        { "data-tip": `${name}: ${up ? "+" : "−"}${fmtSend(up ? v : -v, 0)} net${px ? " (ETH valued at the pool's price)" : " (SEND only: no pool to value ETH)"}${same(a, me()) ? " — that's you" : ""}` },
        h("span.pl-stats-mname", name),
        h("span.pl-stats-mtrack", h("i", { style: { width: `${Math.max(2, w)}%`, background: up ? BLUE : RED } })),
        h("b", `${up ? "▲ +" : "▼ −"}${fmtAmount(up ? v : -v, 18, 0)}`),
      );
    };
    return h(
      "div.stack",
      ups.length ? h("div.stack", h("small.mute", "Gained the most (SEND)"), ups.map(row)) : null,
      downs.length ? h("div.stack", h("small.mute", "Spent or lost the most (SEND)"), downs.map(row)) : null,
      table(["Account", "Net (SEND)"], [...ups, ...downs].map(([a, v]) => [who(getAddress(a)), `${v > 0n ? "+" : "−"}${fmtAmount(v > 0n ? v : -v, 18, 0)}`])),
    );
  });
}
