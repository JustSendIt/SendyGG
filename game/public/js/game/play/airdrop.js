// The Airdrop Tower: Pepe's tower, where SEND drops float down to a list of
// accounts. A drop keeps only the merkle root of its (account, amount) list;
// each account on it catches its share once, with a proof, before the deadline,
// and after the deadline the funder takes back whatever nobody caught.
//   The tower top       tick who is on the list and how much each gets, then launch: airdropCreate
//   The sky             every drop as a balloon drifting down; pick one to see who caught theirs
//   The landing field   catch yours with your proof (airdropClaim); the cast catch theirs; Rugger forges one
//   Your drops          the drops you funded: top up while open, take back the rest after the deadline
//   👑 Owner's desk     the longest claim window, strays
// The list itself never goes on chain. The tower keeps the lists it builds in
// your save, and finds equal-share lists over the cast from the root alone, so
// every proof here is computed in this page, as the Summoning Circle does.
import { AbiCoder, keccak256 } from "/vendor/ethers.min.js";
import { C, NET, TOKEN, parseUnits, timeTravel } from "../../chain.js";
import { CAST, G, me, refreshAll, sendAs, view } from "../../game.js";
import { P, save } from "../../state.js";
import { clear, h } from "../../ui.js";
import { eventOf, fmtSend, live, refuse } from "../../screens/kit.js";
import { ensureSend, now, num, who } from "../../screens/farms/common.js";
import { merkle } from "../../screens/farms/launch.js";
import { burst, flash, floatText, flyTo, shake } from "../../engine/juice.js";
import { countdown, fmtLeft, grid, presets, rewards, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { sameText as same } from "../../helpers.js";

const PEPE = 7;
const RUGGER = 2;
const DAY = 86400;
const E18 = 10n ** 18n;
// the testnet runs on real time, so it offers the contract's shortest claim window (1 day) first
const WINDOWS = () => (NET.testnet ? [[DAY, "1 day"], [2 * DAY, "2 days"], [7 * DAY, "7 days"], [30 * DAY, "30 days"]] : [[2 * DAY, "2 days"], [7 * DAY, "7 days"], [30 * DAY, "30 days"], [90 * DAY, "90 days"]]);
/** What Pepe drops on each name: the cast's testnet wallets hold 20,000,000 SEND, so a tenth of the practice chain's. */
const PEPE_EACH = () => (NET.testnet ? 200_000n : 2_000_000n) * 10n ** 18n;
const SHOWN = 6; // balloons in the sky at once (the newest)
const st = { on: null, each: null, window: null, half: false, pick: null, chat: null };
const meIdx = () => P.player ?? 0;
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
const chat = (i, text) => st.chat && clear(st.chat, say(i, text));
const clock = (ts, t, o) => (Number(ts) > t ? countdown(Number(ts), o) : h("span.countdown.chip.is-ready", o.tip ? { "data-tip": o.tip } : {}, o.ready));
const fold = (title, sub, tip, ...stations) => h("details.pl-airdrop-fold", h("summary", { "data-tip": tip }, title, h("small", sub)), grid(...stations));
/** "14 Nov 27": a chain timestamp as a short date. */
const day = (ts) => new Date(Number(ts) * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" });
const compact = (wei) => {
  const n = num(wei);
  return n.toLocaleString("en-US", { notation: n >= 1e5 ? "compact" : "standard", maximumFractionDigits: n >= 1e5 ? 2 : 0 });
};
const wei = (value, what) => {
  try {
    const v = parseUnits(String(value || "0").trim(), 18);
    if (v <= 0n) throw 0;
    return v;
  } catch {
    throw refuse(`${what}: "${value}" is not an amount above 0`);
  }
};

// --- lists: kept in the save, or found from the root --------------------------------------------
const saved = () => ((P.frontier ??= {}).airdrop ??= {});
const remember = (id, root, entries) => {
  saved()[String(id)] = { root, entries: entries.map((e) => ({ addr: e.addr, amount: String(e.amount) })) };
  save();
};
const coder = AbiCoder.defaultAbiCoder();
const leafCache = new Map();
/** The leaf the module checks: keccak256(keccak256(abi.encode(diamond, account, amount))), as airdropLeaf answers. */
function leafOf(addr, amount) {
  const k = `${addr}:${amount}`;
  if (!leafCache.has(k)) leafCache.set(k, keccak256(keccak256(coder.encode(["address", "address", "uint256"], [G.diamond, addr, amount]))));
  return leafCache.get(k);
}
const found = new Map(); // root -> entries | null
/** An equal-share list over the cast whose tree has this root (for drops made outside this save). */
function equalSplit(root, total) {
  const key = `${root}:${total}`;
  if (found.has(key)) return found.get(key);
  let out = null;
  const accts = C.accounts.slice(0, CAST.length);
  for (let mask = 1; mask < 1 << accts.length && !out; mask++) {
    const members = accts.filter((_, k) => mask & (1 << k));
    const k = BigInt(members.length);
    if (total % k) continue;
    const each = total / k;
    if (merkle(members.map((a) => leafOf(a, each))).root.toLowerCase() === String(root).toLowerCase()) out = members.map((addr) => ({ addr, amount: each }));
  }
  found.set(key, out);
  return out;
}
/** The (account, amount) list behind drop `d`, with every proof, or null when this page can't know it. */
function listOf(d) {
  const s = saved()[String(d.id)];
  let entries = s && same(s.root, d.root) ? s.entries.map((e) => ({ addr: e.addr, amount: BigInt(e.amount) })) : null;
  entries ??= equalSplit(d.root, d.total);
  if (!entries) return null;
  const tree = merkle(entries.map((e) => leafOf(e.addr, e.amount)));
  return entries.map((e, k) => ({ ...e, proof: tree.proofs[k] }));
}

/** One drop with its list, who caught theirs, and where the player stands. */
async function dropOf(id) {
  const d = await view("AirdropViewFacet", "airdropGet", [BigInt(id)]);
  const list = listOf(d);
  const caught = list ? await Promise.all(list.map((e) => view("AirdropViewFacet", "airdropHasClaimed", [d.id, e.addr]))) : [];
  const mine = list?.find((e) => same(e.addr, me())) ?? null;
  const mineCaught = await view("AirdropViewFacet", "airdropHasClaimed", [d.id, me()]);
  return { d, list, caught, mine, mineCaught };
}
/** The newest drops, as dropOf() reads them. */
async function drops(limit = SHOWN) {
  const count = Number(await view("AirdropViewFacet", "airdropCount"));
  const ids = [];
  for (let id = count; id >= 1 && ids.length < limit; id--) ids.push(id);
  return Promise.all(ids.map(dropOf));
}
const canCatch = (x) => x.d.open && x.mine && !x.mineCaught && x.d.left >= x.mine.amount;

export default {
  hostWho: PEPE,
  host: () => "Up here we drop SEND on whoever's on the list. Make a list, fund it, and watch the balloons come down. Miss the deadline and the funder gets it back.",
  intro: [
    { who: PEPE, text: "Welcome to the Airdrop Tower! A drop is a list of wallets and how much SEND each one gets." },
    { who: PEPE, text: "Only the list's merkle root goes on chain. To catch your balloon you show a proof that you and your amount are on that list, and you can only catch it once." },
    { who: PEPE, text: "Every drop has a deadline. After it, whoever funded the drop takes back what nobody caught." },
  ],

  async ready() {
    const list = await drops();
    const waiting = list.filter(canCatch);
    if (waiting.length) return { count: waiting.length, text: `A SEND balloon is waiting for you at the Airdrop Tower (drop #${waiting[0].d.id})` };
    const back = list.filter((x) => same(x.d.funder, me()) && !x.d.open && x.d.left > 0n);
    return back.length ? { count: back.length, text: `Your airdrop #${back[0].d.id} has closed: take back the ${fmtSend(back[0].d.left, 0)} nobody caught` } : null;
  },

  play(root) {
    useCss("css/play/airdrop.css");
    st.chat = h("div.pl-airdrop-chat", { "aria-live": "polite" });
    st.on ??= new Set([meIdx(), 1, 3, 4, 6, 7]);
    st.each ??= CAST.map((_, i) => (NET.testnet ? (i === meIdx() ? "400000" : "200000") : i === meIdx() ? "2000000" : "1000000"));
    st.window ??= NET.testnet ? DAY : 7 * DAY;
    root.append(grid(towerTop(), sky(), landing(), yourDrops(), fold("👑 Owner's desk", "claim window, strays", "Settings only the diamond's owner can change; anyone else is refused", desk())));
  },
};

// --- the tower top: build the list and launch ----------------------------------------------------
function towerTop() {
  const rows = h("div.pl-airdrop-list");
  const preview = live(async () => {
    const [cfg, t] = await Promise.all([view("AirdropViewFacet", "airdropConfig"), now()]);
    let total = 0n;
    let n = 0;
    for (const i of st.on) {
      try {
        total += wei(st.each[i], "Amount");
        n++;
      } catch {}
    }
    const funded = st.half ? total / 2n : total;
    return h(
      "div.pl-airdrop-preview",
      stat({ label: "On the list", value: String(n), icon: "📜", tip: "Accounts ticked; each catches its own amount once" }),
      stat({ label: "You give", value: compact(funded), unit: "SEND", icon: "🪂", kind: "gold", tip: `What airdropCreate moves from your ledger into the tower (at least ${fmtSend(cfg.minTotal, 0)})` }),
      stat({ label: "Deadline", value: fmtLeft(st.window), icon: "⏳", kind: "ice", tip: `Claims are open until then (${fmtLeft(Number(cfg.minClaimWindow))} to ${fmtLeft(Number(cfg.maxClaimWindow))}, airdropConfig); then you take back the rest` }),
      st.half ? stat({ label: "Short by", value: compact(total - funded), unit: "SEND", icon: "⚠️", kind: "red", tip: "The list promises more than you fund: late catchers find it empty until someone tops it up" }) : null,
      h("span.pl-airdrop-when", { "aria-hidden": "true" }, `closes ${day(t + st.window)}`),
    );
  });
  const draw = () =>
    clear(
      rows,
      CAST.map((c, i) => {
        const box = h("input", { type: "checkbox", checked: st.on.has(i), "aria-label": `${c.name()} on the list`, "data-tip": `Puts ${c.name()} on the list`, onchange: (e) => (e.target.checked ? st.on.add(i) : st.on.delete(i), preview.redraw()) });
        const amt = h("input", { type: "number", min: 0, step: "any", value: st.each[i], "aria-label": `SEND for ${c.name()}`, "data-tip": `How much SEND ${c.name()} catches`, oninput: (e) => ((st.each[i] = e.target.value), preview.redraw()) });
        return h(`label.pl-airdrop-entry${st.on.has(i) ? ".is-on" : ""}`, box, h("span", { "aria-hidden": "true" }, c.emoji), h("b", c.name(), i === meIdx() ? " (you)" : ""), amt);
      }),
    );
  draw();
  const windows = h("div.row.pl-airdrop-chips");
  const drawWin = () => clear(windows, WINDOWS().map(([s, l]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(s === st.window), "data-tip": `Claims stay open for ${l}`, onclick: () => ((st.window = s), drawWin(), preview.redraw()) }, l)), h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.half), "data-tip": "Fund only half of what the list promises, to see a drop run short (and get topped up)", onclick: () => ((st.half = !st.half), drawWin(), preview.redraw()) }, st.half ? "Funding half" : "Funding all"));
  drawWin();
  const launch = verb(
    "Give it out",
    "airdropCreate: builds the merkle tree of the ticked list from airdropLeaf, then moves the funding from your ledger SEND into the tower with the root and the deadline (topped up from your wallet if short). The list itself stays in your save.",
    async () => {
      const entries = [...st.on].sort((a, b) => a - b).map((i) => ({ addr: C.accounts[i], amount: wei(st.each[i], `SEND for ${CAST[i].name()}`) }));
      if (!entries.length) throw refuse("Tick at least one account for the list.");
      const total = entries.reduce((a, e) => a + e.amount, 0n);
      const funded = st.half ? total / 2n : total;
      const cfg = await view("AirdropViewFacet", "airdropConfig");
      if (funded < cfg.minTotal) throw refuse(`A drop needs at least ${fmtSend(cfg.minTotal, 0)}.`);
      const leaves = await Promise.all(entries.map((e) => view("AirdropViewFacet", "airdropLeaf", [e.addr, e.amount])));
      const { root } = merkle(leaves);
      await ensureSend(funded);
      // on the testnet the block lands a little after the chain time read here: a margin keeps the shortest window valid
      const r = await sendAs("AirdropFacet", "airdropCreate", [root, funded, BigInt((await now()) + st.window + (NET.testnet ? 300 : 0))], { label: `Launch an airdrop for ${entries.length}` });
      const e = eventOf(r, "AirdropCreated");
      if (e) remember(e.id, root, entries);
      return r;
    },
    {
      icon: "🎈", big: true, fn: "AirdropFacet.airdropCreate", xp: 40, sound: "launch", done: "Airdrop launched",
      after: (r, b) => {
        const e = eventOf(r, "AirdropCreated");
        if (e) st.pick = e.id;
        const skyEl = document.querySelector(".pl-airdrop-sky");
        flyTo(b, skyEl ?? b, { icon: "🎈", count: 8 });
        flash("rgba(255,255,255,.22)", 380);
        chat(PEPE, st.half ? "Up she goes! Only half funded though... the late ones might find the crate empty." : "Up she goes! Balloons for everyone on the list.");
      },
    },
  );
  return station({
    icon: "🗼",
    title: "The tower top",
    desc: "Tick who is on the list and how much SEND each one catches, pick how long claims stay open, and launch. Only the list's merkle root goes on chain.",
    wide: true,
    glow: true,
    children: [rows, h("small.mute", "Claims stay open for"), windows, preview, st.chat, h("div.station-actions", launch)],
  });
}

// --- the sky: every drop as a balloon ---------------------------------------------------------------
function sky() {
  const body = live(async () => {
    const [list, t] = await Promise.all([drops(), now()]);
    if (!list.length) return h("div.pl-airdrop-sky", h("div.pl-airdrop-clouds", { "aria-hidden": "true" }), h("p.pl-airdrop-empty.dim", "The sky is empty. Launch a drop from the tower top, or ask Pepe to drop some SEND on the cast."));
    if (st.pick === null || !list.some((x) => x.d.id === st.pick)) st.pick = (list.find(canCatch) ?? list[0]).d.id;
    return h(
      "div.pl-airdrop-sky",
      h("div.pl-airdrop-clouds", { "aria-hidden": "true" }),
      list.map((x, k) => {
        const caught = x.caught.filter(Boolean).length;
        const state = x.d.reclaimed || (!x.d.open && x.d.left === 0n) ? "is-done" : !x.d.open ? "is-closed" : canCatch(x) ? "is-mine" : "";
        return h(
          `button.pl-airdrop-balloon${state ? "." + state : ""}${x.d.id === st.pick ? ".is-picked" : ""}`,
          { type: "button", style: { "--k": String(k) }, "data-tip": `airdropGet: drop #${x.d.id} by ${who(x.d.funder)}, ${fmtSend(x.d.left, 0)} left of ${fmtSend(x.d.total, 0)}; ${x.list ? `${caught} of ${x.list.length} caught` : "a list made elsewhere"}`, "aria-pressed": String(x.d.id === st.pick), onclick: () => ((st.pick = x.d.id), refreshAll()) },
          h("span.pl-airdrop-env", { "aria-hidden": "true" }, x.d.open ? "🎈" : x.d.reclaimed ? "🏁" : "🪂"),
          h("span.pl-airdrop-rope", { "aria-hidden": "true" }),
          h("span.pl-airdrop-crate", { "aria-hidden": "true" }, "📦"),
          h("span.pl-airdrop-tag", `#${x.d.id} · ${compact(x.d.left)} left`),
          x.d.open ? clock(x.d.deadline, t, { prefix: "", ready: "closed", tip: "Claims close at the deadline" }) : h("span.chip.pl-airdrop-state", x.d.reclaimed ? "taken back" : x.d.left ? "closed" : "all caught"),
        );
      }),
      h("div.pl-airdrop-ground", { "aria-hidden": "true" }),
    );
  });
  return station({
    icon: "☁️",
    title: "The sky",
    desc: "Every airdrop drifts down as a balloon. A glowing one is waiting for you. Pick one to see its landing field.",
    wide: true,
    children: [body],
  });
}

// --- the landing field: catch yours, the cast catch theirs ----------------------------------------
function landing() {
  const body = live(async () => {
    const count = Number(await view("AirdropViewFacet", "airdropCount"));
    if (!count) return h("p.dim", "No drop has landed yet.");
    if (st.pick === null || st.pick > BigInt(count)) {
      const recent = await drops();
      st.pick = (recent.find(canCatch) ?? recent[0]).d.id;
    }
    const x = await dropOf(st.pick);
    st.pick = x.d.id;
    const t = await now();
    const d = x.d;
    const myVerify = x.mine ? await view("AirdropViewFacet", "airdropVerify", [d.id, me(), x.mine.amount, x.mine.proof]) : false;
    const head = h(
      "div.pl-airdrop-crate-head",
      h("span.pl-airdrop-big", { "aria-hidden": "true" }, d.open ? "🎈" : "🪂"),
      h(
        "div.stack",
        h("b.pl-airdrop-name", `Drop #${d.id} from ${who(d.funder)}`),
        rewards([
          { icon: "🪙", text: `${fmtSend(d.left, 0)} left of ${fmtSend(d.total, 0)}`, kind: d.left ? "green" : "" },
          { icon: "🙌", text: `${d.claims} caught` },
          d.reclaimed ? { icon: "🏁", text: `${fmtSend(d.reclaimedAmount, 0)} taken back` } : null,
        ]),
        h("div.row", d.open ? clock(d.deadline, t, { prefix: "Closes in", ready: "Closed", tip: "airdropGet.deadline: claims are open until then", onReady: () => chat(PEPE, `Drop #${d.id} has closed. Whatever's left goes back to its funder.`) }) : h("span.chip", { "data-tip": "Past its deadline: no more claims" }, "Closed"), h("code.pl-airdrop-root", { "data-tip": "The merkle root on chain: all the drop knows about its list" }, `${String(d.root).slice(0, 10)}…${String(d.root).slice(-6)}`)),
      ),
    );
    if (!x.list) return h("div.stack", head, h("p.dim", NET.testnet ? "This drop's list was made by another player (only its root is on chain), so the tower can't compute its proofs here." : "This drop's list was made outside this game, so the tower can't compute its proofs."));
    const mineRow = x.mine
      ? h(
          "div.pl-airdrop-ticket",
          h("span", { "aria-hidden": "true" }, x.mineCaught ? "✅" : "🎟️"),
          h("div.stack", h("b", x.mineCaught ? `You caught ${fmtSend(x.mine.amount, 0)}` : `Your ticket: ${fmtSend(x.mine.amount, 0)}`), h("small.mute", { "data-tip": "airdropVerify: your proof checked against the root, without claiming" }, myVerify ? `Proof of ${x.mine.proof.length} hash${x.mine.proof.length === 1 ? "" : "es"} checks out on chain.` : "Your proof does not match the root.")),
          canCatch(x)
            ? verb("Catch your balloon", "airdropClaim: sends your amount and your proof; the tower checks it against the root and pays you, once", () => sendAs("AirdropFacet", "airdropClaim", [d.id, x.mine.amount, x.mine.proof], { label: `Catch drop #${d.id}` }), {
                icon: "🙌", kind: "gold", fn: "AirdropFacet.airdropClaim", xp: 30, sound: "cashout", done: "Balloon caught", fly: { icon: "🪙", to: "#hud-send", count: 10 }, win: true,
                after: (r, b) => {
                  const e = eventOf(r, "AirdropClaimed");
                  if (e) floatText(b, `+${fmtSend(e.amount, 0)}`, { kind: "gain", big: true });
                  burst(b, { kind: "confetti", count: 30 });
                  chat(PEPE, "Caught it! Nice hands.");
                },
              })
            : x.mineCaught || !d.open
              ? null
              : h("small.pl-airdrop-short", { "data-tip": "airdropGet.left is below your amount" }, `The crate holds ${fmtSend(d.left, 0)}: too little for your ticket until someone tops it up.`),
        )
      : h("p.dim", "You are not on this drop's list.");
    const cast = x.list
      .map((e, k) => ({ e, k, i: C.accounts.slice(0, CAST.length).findIndex((a) => same(a, e.addr)) }))
      .filter((r) => !same(r.e.addr, me()));
    const rows = cast.map(({ e, k, i }) =>
      h(
        `div.pl-airdrop-row${x.caught[k] ? ".is-caught" : ""}`,
        h("span", { "aria-hidden": "true" }, i >= 0 ? CAST[i].emoji : "👤"),
        h("b", i >= 0 ? CAST[i].name() : who(e.addr)),
        h("small.mute", `${compact(e.amount)} SEND`),
        x.caught[k]
          ? h("span.chip.green", { "data-tip": "airdropHasClaimed: true" }, "✅ caught")
          : d.open && i >= 0 && d.left >= e.amount
            ? verb("Catch", `${CAST[i].name()} calls airdropClaim from their own account with their own proof`, () => sendAs("AirdropFacet", "airdropClaim", [d.id, e.amount, e.proof], { from: e.addr, label: `${nm(i)} catches drop #${d.id}` }), {
                icon: "🪂", kind: "ghost", fn: "AirdropFacet.airdropClaim", xp: 5, sound: "coin", done: `${CAST[i].name()} caught theirs`,
                after: () => chat(i, i === RUGGER ? "Heh. Legit, for once." : "Got it! Thanks, tower!"),
              })
            : h("span.chip", d.open ? "crate too light" : "missed it"),
      ),
    );
    const victim = x.list.find((e) => !same(e.addr, C.accounts[RUGGER]));
    const forge =
      d.open && victim && !x.list.some((e) => same(e.addr, C.accounts[RUGGER]))
        ? verb("Rugger forges a ticket", `Rugger isn't on the list. He calls airdropClaim with ${who(victim.addr)}'s amount and proof, as if they were his: the leaf binds the account, so the root says no.`, () => sendAs("AirdropFacet", "airdropClaim", [d.id, victim.amount, victim.proof], { from: C.accounts[RUGGER], label: `${nm(RUGGER)} forges a claim on drop #${d.id}` }), {
            icon: "🦹", kind: "danger", fn: "AirdropFacet.airdropClaim", xp: 15, expectRevert: true, revertText: "The proof doesn't fit", done: "Rugger was refused",
            after: (r, b) => {
              shake(b.closest(".station") ?? b, 6, 300);
              chat(PEPE, "Nice try, Rugger. A proof only works for the wallet it was made for.");
            },
          })
        : null;
    return h("div.stack", head, mineRow, h("div.pl-airdrop-field", rows), forge ? h("div.station-actions", forge) : null);
  });
  return station({
    icon: "🛬",
    title: "The landing field",
    desc: "The picked drop's list, worked out in this page. Catch yours with your proof; the cast catch theirs from their own accounts, each once.",
    children: [body],
  });
}

// --- your drops: top up, take back -------------------------------------------------------------------
function yourDrops() {
  const topAmt = h("input", { type: "number", min: 0, step: "any", value: NET.testnet ? "100000" : "1000000", "aria-label": "Top-up SEND", "data-tip": "How much SEND a top-up adds to a drop" });
  const body = live(async () => {
    const res = await view("AirdropViewFacet", "airdropsByFunder", [me(), 0n, 0n]);
    const total = Number(res.total);
    if (!total) return h("p.dim", "You haven't funded a drop yet.");
    const page = (await view("AirdropViewFacet", "airdropsByFunder", [me(), BigInt(Math.max(0, total - 6)), 6n])).page;
    const t = await now();
    const ds = await Promise.all([...page].reverse().map((id) => view("AirdropViewFacet", "airdropGet", [id])));
    return h(
      "div.pl-airdrop-mine",
      h("small.mute", { "data-tip": "airdropsByFunder: the drops you funded" }, `You funded ${total} drop${total === 1 ? "" : "s"}${total > 6 ? " (the latest 6 here)" : ""}.`),
      ds.map((d) =>
        h(
          "div.pl-airdrop-row",
          h("span", { "aria-hidden": "true" }, d.open ? "🎈" : d.reclaimed ? "🏁" : "🪂"),
          h("b", `#${d.id}`),
          h("small.mute", `${d.claims} caught · ${compact(d.left)} left`),
          d.open
            ? [
                clock(d.deadline, t, { prefix: "closes in", ready: "closed", tip: "Claims are open until then" }),
                verb("Top up", "airdropTopUp: adds the amount below from your ledger SEND to this drop while it is open (anyone may). What is left still comes back to you.", async () => {
                  const a = wei(topAmt.value, "Top-up");
                  await ensureSend(a);
                  return sendAs("AirdropFacet", "airdropTopUp", [d.id, a], { label: `Top up drop #${d.id}` });
                }, { icon: "➕", kind: "ghost", fn: "AirdropFacet.airdropTopUp", xp: 10, sound: "coin", done: "Drop topped up" }),
                verb("Skip to its deadline →", `Time machine: moves your private chain's clock ${fmtLeft(Math.max(1, Number(d.deadline) - t))} forward, to this drop's deadline`, () => timeTravel(Math.max(1, Number(d.deadline) - t)), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "The deadline passed", local: true }),
                NET.testnet ? h("small.mute", { "data-tip": "The testnet runs on real time" }, "After its deadline, take back what nobody caught right here.") : null,
              ]
            : d.left > 0n
              ? verb("Take back the rest", "airdropReclaim: from the deadline on, the funder takes back what nobody caught", () => sendAs("AirdropFacet", "airdropReclaim", [d.id], { label: `Take back drop #${d.id}` }), {
                  icon: "🏁", kind: "gold", fn: "AirdropFacet.airdropReclaim", xp: 20, sound: "cashout", done: "Leftovers taken back", fly: { icon: "🪙", to: "#hud-send", count: 8 },
                  after: (r, b) => {
                    const e = eventOf(r, "AirdropReclaimed");
                    if (e) floatText(b, `+${fmtSend(e.amount, 0)}`, { kind: "gain", big: true });
                  },
                })
              : h("span.chip", d.reclaimed ? "taken back" : "all caught"),
        ),
      ),
    );
  });
  const pepeBar = live(async () => {
    const res = await view("AirdropViewFacet", "airdropsByFunder", [C.accounts[PEPE], 0n, 50n]);
    let back = null;
    for (const id of res.page) {
      const d = await view("AirdropViewFacet", "airdropGet", [id]);
      if (!d.open && d.left > 0n) back = d; // open is the chain's own clock
    }
    return h(
      "div.station-actions",
      verb("Pepe airdrops the cast", `Pepe calls airdropCreate from his own account: ${fmtSend(PEPE_EACH(), 0)} each for you, Sendy, Paper Hands and Merlina, open for 7 days. Its list is an equal split, so the tower can find it from the root.`, async () => {
        const from = C.accounts[PEPE];
        const members = [meIdx(), 1, 3, 6].filter((v, k, a) => a.indexOf(v) === k).map((i) => C.accounts[i]);
        const each = PEPE_EACH();
        const entries = members.map((addr) => ({ addr, amount: each }));
        const { root } = merkle(entries.map((e) => leafOf(e.addr, e.amount)));
        await ensureSend(each * BigInt(entries.length), from);
        const r = await sendAs("AirdropFacet", "airdropCreate", [root, each * BigInt(entries.length), BigInt((await now()) + 7 * DAY)], { from, label: `${nm(PEPE)} launches an airdrop` });
        const e = eventOf(r, "AirdropCreated");
        if (e) {
          remember(e.id, root, entries);
          st.pick = e.id;
        }
        return r;
      }, { icon: "🐸", kind: "ghost", fn: "AirdropFacet.airdropCreate", xp: 10, sound: "launch", done: "Pepe launched a drop", after: () => chat(PEPE, `Balloons for my friends! ${fmtSend(PEPE_EACH(), 0)} each. Catch them before the week is out.`) }),
      back
        ? verb("Pepe takes his back", `Pepe calls airdropReclaim on his drop #${back.id}, closed with ${fmtSend(back.left, 0)} nobody caught`, () => sendAs("AirdropFacet", "airdropReclaim", [back.id], { from: C.accounts[PEPE], label: `${nm(PEPE)} takes back drop #${back.id}` }), { icon: "🏁", kind: "ghost", fn: "AirdropFacet.airdropReclaim", xp: 10, sound: "coin", done: "Pepe took his leftovers back", after: () => chat(PEPE, "Their loss! Back in the bag it goes.") })
        : null,
    );
  });
  return station({
    icon: "🧾",
    title: "Your drops",
    desc: "The drops you funded. Top one up while it is open; after its deadline, take back what nobody caught. Pepe funds drops too.",
    children: [body, h("label.field", "Top up by", topAmt), presets(topAmt, [["100,000", "100000"], ["1M", "1000000"], ["5M", "5000000"]]), pepeBar],
  });
}

// --- the owner's desk ------------------------------------------------------------------------------------
function desk() {
  const days = h("input", { type: "number", min: 1, max: 1095, step: 1, value: "180", "aria-label": "Longest claim window in days", "data-tip": "The longest a new drop may stay open, in days (1 to 1,095)" });
  const info = live(async () => {
    const [cfg, held, count] = await Promise.all([view("AirdropViewFacet", "airdropConfig"), view("AirdropViewFacet", "airdropHeld"), view("AirdropViewFacet", "airdropCount")]);
    return h(
      "div.stack",
      h("div.pl-airdrop-preview",
        stat({ label: "Drops", value: String(count), icon: "🎈", tip: "airdropCount: drop ids issued" }),
        stat({ label: "Waiting in the tower", value: compact(held), unit: "SEND", icon: "🪙", kind: "gold", tip: "airdropHeld: what open and closed-but-unclaimed drops still hold" }),
      ),
      h("small.mute", { "data-tip": "airdropConfig" }, `New drops stay open ${fmtLeft(Number(cfg.minClaimWindow))} to ${fmtLeft(Number(cfg.maxClaimWindow))} (never more than ${fmtLeft(Number(cfg.maxClaimWindowCap))}) and hold at least ${fmtSend(cfg.minTotal, 0)}. Escrow ${who(cfg.escrow)}.`),
    );
  });
  return station({
    icon: "📡",
    title: "Flight control",
    desc: "The diamond's owner sets the longest a new drop may stay open. Nobody, the owner included, can touch what a drop holds.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused (NotContractOwner)" }],
    children: [info, h("label.field", "Longest claim window (days)", days)],
    actions: [
      verb("Set the claim window", "airdropSetMaxClaimWindow: the longest a new drop may stay open (1 day to 3 years). Drops already made keep their deadline. Only the diamond's owner may.", () => sendAs("AirdropFacet", "airdropSetMaxClaimWindow", [BigInt(Math.round(Number(days.value) * DAY))], { label: "Set the longest claim window" }), { icon: "📏", kind: "ghost", fn: "AirdropFacet.airdropSetMaxClaimWindow", xp: 10, done: "Claim window set" }),
      verb("Drop 10,000 SEND in", "A plain ledger transfer (LedgerFacet.transfer) of 10,000 SEND straight into the tower's escrow: no drop counts it, so the sweep beside this can return it", async () => sendAs("LedgerFacet", "transfer", [(await view("AirdropViewFacet", "airdropConfig")).escrow, TOKEN.SEND, 10_000n * E18], { label: "Drop SEND into the tower escrow" }), { icon: "🍃", kind: "ghost", xp: 5, done: "SEND dropped in" }),
      verb("Sweep the strays", "airdropSweepStranded: returns SEND that reached the escrow outside any drop to you (never what drops hold). Only the diamond's owner may.", () => sendAs("AirdropFacet", "airdropSweepStranded", [me()], { label: "Sweep stray SEND" }), { icon: "🧹", kind: "ghost", fn: "AirdropFacet.airdropSweepStranded", xp: 10, sound: "coin", done: "Strays swept" }),
    ],
  });
}
