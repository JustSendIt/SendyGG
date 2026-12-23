// Shared pieces for the Send Farms panels: the kit, plus what every farm
// screen needs on top of it: cast pickers and "the cast acts" buttons, ETH and
// SEND top-ups for payable calls, live regions that also redraw while a form is
// typed into, honest countdowns against chain time, bars, number formatting
// for tiny prices, slippage, the time machine, and NFT helpers (collections,
// holdings, token-card images).
import { C, KIND, NET, TOKEN, call, ethAmount, ethUnit, fmtAmount, formatUnits, kindOf, makeId, nameOf, onTx, pendingTime, send, subOf, timeTravel } from "../../chain.js";
import { CAST, G, act, castOf, depositSend, me, sendAs, view, walletSend } from "../../game.js";
import { P } from "../../state.js";
import { btn, clear, h, toast } from "../../ui.js";
import { amount, bal, fmtSend as fmtSendKit, refuse, span } from "../kit.js";
import { keepPlace } from "../../engine/placekit.js";
import { isSendlingId, serialOf } from "../../meta/sendlings/data.js";
export { plusBps as plus } from "../../helpers.js";

export * from "../kit.js";
export { C, CAST, KIND, NET, TOKEN, castOf, ethAmount, ethUnit, formatUnits, kindOf, makeId, nameOf, subOf };

export const ETH = TOKEN.ETH;
export const SEND = TOKEN.SEND;
export const E18 = 10n ** 18n;
export const DAY = 86400;
export const HOUR = 3600;

// --- the two chains -------------------------------------------------------------------------
// The testnet's ETH comes from a faucet, so a play layer spends it in game units: ethAmount(n) is
// n ETH on the practice chain and n thousandths of an ETH on the testnet (see TESTNET.md).
/** `n` game ETH as the text of an amount field (whole ETH, as the field reads it): "0.1" here, "0.0001" on the testnet. */
export const ethText = (n) => {
  const s = formatUnits(ethAmount(n), 18);
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
};
/** A preset row's ETH entries in game units: [[label, value], ...] from [n, ...]. */
export const ethPresets = (...ns) => ns.map((n) => [ethText(n), ethText(n)]);
/**
 * A cast member's SEND for a big move (a lock, a gift): the same on the practice chain, a tenth
 * on the testnet, where the cast's pocket money is shared by every player.
 */
export const castScale = (wei) => (NET.testnet ? BigInt(wei) / 10n : BigInt(wei));
/**
 * fmtEth / fmtCur as the kit's, with three more decimals of ETH on the testnet: its ETH is
 * spent in thousandths, so "0.0000 ETH" would hide a real amount. (These shadow the kit's
 * re-exported ones for every importer of this file; the practice chain's text is unchanged.)
 */
export const fmtEth = (wei, digits = 4) => `${fmtAmount(wei ?? 0n, 18, NET.testnet ? digits + 3 : digits)} ETH`;
export const fmtCur = (wei, currency, digits) => (BigInt(currency) === TOKEN.ETH ? fmtEth(wei, digits) : fmtSendKit(wei, digits));
/** What a seed of lib/seeds/farms.ts left behind (P.world.seeds.<id>), or {}. */
export const seedOf = (id) => P.world?.seeds?.[id] ?? {};

// --- chain time ---------------------------------------------------------------------------
// The pending block's time, like the kit's now(), but the cache is dropped on
// every transaction and time-machine jump: the kit keeps it for 2 s even
// across a jump, so a countdown drawn right after one would be stale.
let clock = { time: 0, at: 0 };
onTx(() => (clock.at = 0));
/** The chain's "now": the pending block's time (cached ≤ 2 s, reset by any transaction or time jump). */
export async function now() {
  if (!clock.at || Date.now() - clock.at > 2000) clock = { time: await pendingTime(), at: Date.now() };
  return clock.time;
}

// --- actions --------------------------------------------------------------------------
/**
 * The kit's doBtn, plus `o.check`: an async pre-check that returns a reason
 * (string) to stop before anything is sent. Bad input is told as a toast
 * without going through act(), so it never counts as a failed transaction.
 */
export function doBtn(label, tip, run, o = {}) {
  return btn(
    label,
    tip,
    async (e) => {
      const near = e.currentTarget;
      if (o.check) {
        if (G.busy) return toast("One thing at a time: the last transaction is still going.", { kind: "gold" });
        let why;
        try {
          why = await o.check();
        } catch (err) {
          why = err?.decoded?.text ?? String(err?.message ?? err);
        }
        if (why) return toast(`✋ ${why}`, { kind: "gold", ms: 4200 });
      }
      return act(o.done ?? label.replace(/^[^\p{L}\p{N}]+/u, ""), run, { near, ...o });
    },
    { kind: o.kind ?? "primary", cls: o.cls ?? "" },
  );
}

/**
 * "Drop a stray": a plain ledger transfer of `id` into a module's escrow, which
 * the module does not count, so its sweep has something real to return.
 * escrowOf() → the escrow address.
 */
export function strayBtn(label, escrowOf, id, amount, what) {
  return doBtn(label, `A plain ledger transfer of ${what} into the escrow (LedgerFacet.transfer). The module does not count it, so the sweep beside this can return it.`, async () => sendAs("LedgerFacet", "transfer", [await escrowOf(), await id(), await amount()], { label: `Drop ${what} into an escrow` }), { xp: 10, kind: "ghost" });
}

/** A button for a read (no transaction): shows the answer, or the chain's refusal, in a result box. */
export function peekBtn(label, tip, fn, res) {
  return btn(
    label,
    tip,
    async () => {
      try {
        await fn();
      } catch (e) {
        res.show("warn", "The chain said no", e?.decoded?.text ?? String(e?.message ?? e));
      }
    },
    { kind: "ghost" },
  );
}

// --- who --------------------------------------------------------------------------
/** "🧻 Paper Hands" for a cast address, else the chain's name for it. */
export function who(addr) {
  const i = castOf(addr);
  // the practice chain has 20 accounts and 8 characters: a numbered account past the cast is named by its address
  return i >= 0 && CAST[i] ? `${CAST[i].emoji} ${CAST[i].name()}` : nameOf(addr);
}
export const castName = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
export const isMe = (addr) => String(addr).toLowerCase() === me().toLowerCase();
export const ZERO = "0x0000000000000000000000000000000000000000";
/** The other cast members (not the player), as indexes. */
export const others = () => CAST.map((_, i) => i).filter((i) => i !== (P.player ?? 0));
/** A cast member other than the player, preferring `pref` (an index). */
export const otherThan = (pref) => (pref !== (P.player ?? 0) ? pref : others()[0]);

/** A cast picker field; read() → { i, addr }. */
export function castPick(label, { def, skip = [], tip } = {}) {
  const opts = CAST.map((c, i) => ({ i, label: `${c.emoji} ${c.name()}${i === (P.player ?? 0) ? " (you)" : ""}` })).filter((o) => !skip.includes(o.i));
  const sel = h("select", { "aria-label": label, "data-tip": tip ?? "Pick one of the characters on your chain" }, opts.map((o) => h("option", { value: String(o.i), selected: o.i === def }, o.label)));
  return { el: h("label.field", label, sel), sel, read: () => ({ i: Number(sel.value), addr: C.accounts[Number(sel.value)] }) };
}

// --- money -----------------------------------------------------------------------------
export const ledgerEth = (addr = me()) => bal(ETH, addr);
export const ledgerSend = (addr = me()) => bal(SEND, addr);

/** ETH to attach to a payable call so `need` of ledger ETH is there: the shortfall, from the wallet. */
export async function ethShortfall(need, addr = me()) {
  const have = await ledgerEth(addr);
  return need > have ? need - have : 0n;
}
/**
 * Tops a character's ledger SEND up to `need` from their own wallet (approve +
 * deposit). $SEND takes a transfer fee on the way in (1% here, the
 * Forgemaster exempt), so the deposit is grossed up by what
 * ledgerDepositSendPreview says actually arrives.
 */
export async function ensureSend(need, addr = me()) {
  const have = await ledgerSend(addr);
  if (have >= need) return;
  const short = need - have;
  let amount = short;
  const pv = await tryView("LedgerFacet", "ledgerDepositSendPreview", [addr, short]);
  const got = pv ? BigInt(pv.received ?? pv[1]) : short;
  if (got > 0n && got < short) amount = (short * short + got - 1n) / got + 1n;
  await castTopUp(addr, amount);
  // say what is short before anything is sent (the token's own refusal reads "transfer failed")
  const wallet = await walletSend(addr);
  if (wallet < amount) {
    const mine = String(addr).toLowerCase() === String(me()).toLowerCase();
    throw refuse(
      mine
        ? `That needs ${fmtAmount(amount, 18, 0)} SEND from your wallet (with $SEND's 1% transfer fee), and it holds ${fmtAmount(wallet, 18, 0)}. ${NET.testnet ? "Take the faucet's daily test $SEND (the 🌐 pill), or buy SEND at the Riverside Market." : "Buy SEND at the Riverside Market."}`
        : `${who(addr)} needs ${fmtAmount(amount, 18, 0)} SEND from their wallet and holds ${fmtAmount(wallet, 18, 0)}.${NET.testnet ? " The cast's test $SEND is shared by every player; the faucet refills each of them once a day." : ""}`,
    );
  }
  await depositSend(amount, addr);
}
/**
 * On the testnet the cast's pocket money is shared by every player: a cast member short of
 * wallet $SEND takes the faucet's daily drip (SendFaucet.drip, signed by the game for them)
 * before a deposit. The player's own wallet is never topped up behind their back.
 */
async function castTopUp(addr, amount) {
  const faucet = P.world?.contracts?.SendFaucet;
  if (!NET.testnet || !faucet || castOf(addr) < 1 || String(addr).toLowerCase() === String(me()).toLowerCase()) return;
  if ((await walletSend(addr)) >= amount) return;
  const [next, t] = await Promise.all([call(faucet, "SendFaucet", "nextDripAt", [addr], addr).catch(() => null), now()]);
  if (next === null || Number(next) > t) return; // the deposit says what is short
  await send({ from: addr, to: faucet, contract: "SendFaucet", fn: "drip", label: `${who(addr)} takes the faucet's daily test $SEND` });
}
/** Tops a character's ledger ETH up to `need` from their own wallet. */
export async function ensureEth(need, addr = me()) {
  const short = await ethShortfall(need, addr);
  if (short > 0n) await sendAs("LedgerFacet", "ledgerDepositEth", [], { from: addr, value: short, label: `${who(addr)} deposits ETH` });
}

// --- numbers ------------------------------------------------------------------------------
/** wei → JS number (display only). */
export const num = (wei, dec = 18) => Number(formatUnits(BigInt(wei ?? 0n), dec));
/** A number with up to `sig` significant digits, never "0" for a tiny non-zero value. */
export function sig(x, sigDigits = 4) {
  if (!Number.isFinite(x)) return "—";
  if (x === 0) return "0";
  const a = Math.abs(x);
  if (a >= 1000) return x.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (a >= 1) return x.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return x.toLocaleString("en-US", { maximumSignificantDigits: sigDigits });
}
/** A 1e18-scaled price as text. */
export const price = (e18, sigDigits) => sig(num(e18), sigDigits);
/** amount × (10,000 − bps) / 10,000. */
export const minus = (amt, bps) => (BigInt(amt) * (10000n - BigInt(bps))) / 10000n;
/** part / whole in basis points (0 when whole is 0). */
export const bpsOf = (part, whole) => (BigInt(whole) === 0n ? 0n : (BigInt(part) * 10000n) / BigInt(whole));
export const clampPct = (x) => Math.max(0, Math.min(100, x));
export const short = (s, n = 64) => (String(s).length > n ? String(s).slice(0, n - 1) + "…" : String(s));

// --- time ----------------------------------------------------------------------------------
/** "in 3h 20m" / "ready now" for a unix timestamp, against chain time (pass t = await now()). */
export function when(ts, t, { ready = "ready now", past } = {}) {
  const d = Number(ts) - t;
  if (Number(ts) === 0) return "—";
  if (d > 0) return `in ${span(d)}`;
  return past ? `${span(-d)} ago` : ready;
}
export const dur = (sec) => {
  const s = Number(sec);
  if (s >= 365 * DAY && s % (365 * DAY) === 0) return `${s / (365 * DAY)} year${s === 365 * DAY ? "" : "s"}`;
  if (s >= DAY && s % DAY === 0) return `${s / DAY} day${s === DAY ? "" : "s"}`;
  if (s >= HOUR && s % HOUR === 0) return `${s / HOUR} h`;
  if (s >= 60 && s % 60 === 0) return `${s / 60} min`;
  return span(s);
};

/** A time-machine button: moves the private chain's clock forward (no transaction). Not on the testnet, which runs on real time. */
export function timeBtn(seconds, label, tip) {
  if (!NET.timeMachine) return null;
  return doBtn(
    label ?? `⏩ +${dur(seconds)}`,
    tip ?? `Time machine: moves your private chain's clock forward ${dur(seconds)} (it mines one empty block)`,
    () => timeTravel(seconds, { free: true }),
    { kind: "ghost", xp: 10, quest: "time", sound: "time", done: `Time machine: +${dur(seconds)}` },
  );
}

// --- layout bits -----------------------------------------------------------------------------
/** A progress bar 0-100. kind: "" | gold | red | ice */
export const bar = (pct, kind = "", tip) => h(`div.bar${kind ? "." + kind : ""}`, tip ? { "data-tip": tip, role: "img", "aria-label": tip } : {}, h("i", { style: { width: `${clampPct(pct).toFixed(1)}%` } }));
/** Key/value lines. rows: [[k, v, tip?], ...] */
export const kv = (rows) =>
  h(
    "div.fx-kv",
    rows.filter(Boolean).map(([k, v, tip]) => h("div", tip ? { "data-tip": tip } : {}, h("span", k), h("b", v))),
  );
export const chip = (text, kind = "", tip) => h(`span.chip.fx-chip${kind ? "." + kind : ""}`, tip ? { "data-tip": tip } : {}, text);
export const msg = (kind, title, ...body) => h(`div.msg.${kind}`, h("h4", title), ...body);
export const sub = (text) => h("h4.fx-sub", text);
/**
 * A drop-down filled from the chain: loader() → [{ value, label }]. read() →
 * the chosen value (BigInt-able string → BigInt), or `fallback` while empty.
 * reload() refills it, keeping the choice when it still exists.
 */
export function chainSelect(label, tip, loader, { fallback = 0n, emptyText = "None yet" } = {}) {
  const sel = h("select", { "aria-label": label, "data-tip": tip });
  let first = true;
  const reload = async () => {
    if (document.activeElement === sel) return; // never pull the list from under an open drop-down
    const keep = sel.value;
    let opts = [];
    try {
      opts = await loader();
    } catch {}
    const sig_ = opts.map((o) => `${o.value}:${o.label}`).join("|");
    if (sig_ !== sel.dataset.sig) {
      sel.dataset.sig = sig_;
      clear(sel, opts.length ? opts.map((o) => h("option", { value: String(o.value), selected: String(o.value) === keep }, o.label)) : h("option", { value: "" }, emptyText));
    }
    if (first || sel.value !== keep) sel.dispatchEvent(new Event("change"));
    first = false;
  };
  reload();
  G.refreshers.add(reload);
  return { el: h("label.field", label, sel), sel, reload, read: () => (sel.value === "" ? fallback : BigInt(sel.value)) };
}

/** A row of choice chips (pressed state); onPick(value). */
export function chips(items, cur, onPick, tipFor) {
  const wrap = h("div.row.fx-chips");
  const draw = (v) =>
    clear(
      wrap,
      items.map((it) =>
        h("button.chip.btnlike", { type: "button", "aria-pressed": String(it.value === v), "data-tip": tipFor ? tipFor(it) : it.tip ?? it.label, onclick: () => { draw(it.value); onPick(it.value); } }, it.label),
      ),
    );
  draw(cur);
  return wrap;
}

/** A box that shows what the last action did. show(kind, title, ...body) */
export function resultBox() {
  const el = h("div.fx-result", { "aria-live": "polite" });
  return {
    el,
    show: (kind, title, ...body) => clear(el, msg(kind, title, ...body)),
    clear: () => clear(el),
  };
}

/**
 * Like the kit's live(), but returns { el, refresh } so a form can redraw it
 * (debounced) as the player types; it still joins G.refreshers.
 */
export function reactive(draw, tag = "div.stack") {
  const el = h(tag);
  let run = 0;
  let timer = 0;
  const self = { el, error: null };
  const go = async () => {
    const mine = ++run;
    try {
      const out = await draw(el);
      if (mine === run) self.error = null;
      if (mine === run && out !== undefined) clear(el, out);
    } catch (e) {
      if (mine !== run) return;
      self.error = e?.decoded?.text ?? String(e.message ?? e);
      clear(el, h("div.msg.warn", h("h4", "No quote right now"), self.error));
    }
  };
  G.refreshers.add(go);
  go();
  const refresh = () => {
    clearTimeout(timer);
    timer = setTimeout(go, 220);
  };
  return Object.assign(self, { refresh, now: go });
}
/**
 * live() for regions that hold form controls (NFT pickers, selects, folded
 * "more" panels): the 15 s tick skips the redraw while the player is using
 * them (focus inside, something typed or ticked, or a <details> open), so
 * nothing is wiped mid-choice. Redraws after actions as usual.
 */
export function liveKeep(draw, tag = "div.stack") {
  const el = h(tag);
  let run = 0;
  let dirty = false;
  let drawn = false;
  el.addEventListener("input", () => (dirty = true));
  el.addEventListener("change", () => (dirty = true));
  const go = async (o) => {
    if (o?.tick && (dirty || el.contains(document.activeElement) || el.querySelector("details[open]"))) return;
    const mine = ++run;
    try {
      const out = await draw(el);
      if (mine !== run) return;
      dirty = false;
      if (out !== undefined) {
        // a rebuild keeps the player's place: each inner scroller's position, the focus (engine/placekit.js)
        const back = drawn ? keepPlace(el) : null;
        clear(el, out);
        back?.();
        drawn = true;
      }
    } catch (e) {
      if (mine !== run) return;
      // a read that failed tries once more on its own before saying so; what was on show stays until then
      if (!o?.again) return void setTimeout(() => mine === run && go({ again: true }), 1200);
      clear(
        el,
        h(
          "div.msg.warn",
          { role: "status" },
          h("h4", "This part didn't load"),
          h("p", "The chain didn't answer this read. Nothing of yours changed."),
          h("small.dim", e?.decoded?.text ?? String(e?.message ?? e)),
          h("div.row", h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Reads this part of the page again", onclick: () => go() }, "↻ Try again")),
        ),
      );
    }
  };
  G.refreshers.add(go);
  go();
  el.refresh = () => go();
  return el;
}

/** Redraws every live region when a picker outside them changes (e.g. "who acts"). */
export function redrawOnChange(field) {
  (field.sel ?? field.input ?? field).addEventListener("change", () => {
    for (const fn of G.refreshers) fn();
  });
  return field;
}

/** Wires inputs/selects so typing redraws `r` (a reactive()). */
export function watch(r, ...fields) {
  for (const f of fields) {
    const node = f?.input ?? f?.sel ?? f;
    node?.addEventListener?.("input", r.refresh);
    node?.addEventListener?.("change", r.refresh);
  }
  return r;
}

/** An amount field whose read() never throws: 0 on junk, never negative. */
export function amt(label, value, tip) {
  const f = amount(label, value, tip);
  const read = f.read;
  f.safe = () => {
    try {
      const v = read();
      return v > 0n ? v : 0n;
    } catch {
      return 0n;
    }
  };
  f.read = f.safe;
  return f;
}
/** Sets an amount field to an exact wei value. */
export function setAmt(f, wei) {
  const s = formatUnits(BigInt(wei), 18);
  const [w, d = ""] = s.split(".");
  f.input.value = d.replace(/0+$/, "") ? `${w}.${d.replace(/0+$/, "")}` : w;
  f.input.dispatchEvent(new Event("input"));
}

/**
 * Fills an amount field from the chain once, unless the player typed first,
 * and can rewrite its tip from the same read: read() → { value?, tip? }.
 * Minimums and caps then come from the contracts' own views.
 */
export function fromChain(f, read) {
  let typed = false;
  f.input.addEventListener("input", (e) => {
    if (e.isTrusted) typed = true;
  });
  (async () => {
    try {
      const { value, tip } = await read();
      if (tip) f.input.dataset.tip = tip;
      if (!typed && value !== undefined && value !== null) setAmt(f, value);
    } catch {}
  })();
  return f;
}
/** "1,000 SEND" from wei, for tips and notes. */
export const sendWords = (wei) => `${fmtAmount(BigInt(wei ?? 0n), 18, 2)} SEND`;

/** A small button that fills an amount field (no transaction). */
export const fillBtn = (label, tip, fn) => btn(label, tip, fn, { kind: "ghost" });

// --- reads that may not exist yet -------------------------------------------------------------
/** view() that answers `fallback` instead of throwing (for modules not cut in, or empty state); `o.block` as view()'s. */
export async function tryView(contract, fn, args = [], fallback = null, o) {
  try {
    return await view(contract, fn, args, undefined, o);
  } catch {
    return fallback;
  }
}
export const hasModule = (id) => Boolean(P.world.modules[id]);

// --- NFTs ----------------------------------------------------------------------------------
export const SERIAL_BITS = 64n;
export const dropKey = (c) => makeId(KIND.DROP, BigInt(c) << SERIAL_BITS);
export const dropToken = (c, serial) => makeId(KIND.DROP, (BigInt(c) << SERIAL_BITS) | BigInt(serial));
export const dropOfToken = (id) => ({ c: subOf(id) >> SERIAL_BITS, serial: subOf(id) & ((1n << SERIAL_BITS) - 1n) });
export const KIND_NAME = { 1: "LP share", 2: "Stake position", 3: "Hero", 4: "Item", 5: "Gear", 6: "Drop NFT", 8: "Treasure" };
export const KIND_EMOJI = { 1: "💧", 2: "🔒", 3: "🦸", 4: "🎒", 5: "🗡️", 6: "🖼️", 8: "💰" };

const dropNames = new Map();
/** Names of drop collections (cached per page). */
export async function dropName(c) {
  const k = String(c);
  if (!dropNames.has(k)) {
    const d = await tryView("DropViewFacet", "dropAt", [BigInt(c)]);
    dropNames.set(k, d ? d.name : `Drop #${c}`);
  }
  return dropNames.get(k);
}

/** A collection key as words: "Drop: Send Tomatoes", "Every hero". */
export async function collectionName(key) {
  key = BigInt(key);
  if (isSendlingId(key)) return "🧸 Sendlings"; // a drop-kind key, but no launchpad drop: never "Drop #…"
  const kind = kindOf(key);
  if (kind === KIND.DROP) return `🖼️ ${await dropName(subOf(key) >> SERIAL_BITS)}`;
  if (kind === KIND.HERO) return "🦸 Every hero";
  if (kind === KIND.GEAR) return "🗡️ Every gear piece";
  if (kind === KIND.STAKE) return "🔒 Every stake position";
  return `#${key}`;
}
/** One NFT id as words: "Send Tomatoes #3", "Hero #7". */
export async function nftName(id) {
  id = BigInt(id);
  if (isSendlingId(id)) return `Sendling #${serialOf(id)}`;
  const kind = kindOf(id);
  if (kind === KIND.DROP) {
    const { c, serial } = dropOfToken(id);
    return `${await dropName(c)} #${serial}`;
  }
  return `${KIND_NAME[kind] ?? "Token"} #${subOf(id)}`;
}

/**
 * Whether NFT pools take staking positions. They don't: a position bought and
 * sold back in one transaction could strip its owner's rewards and boosts
 * (NftPoolStakeNotPoolable). Heroes, gear and drops stay poolable; positions
 * stay loan collateral.
 */
export const POOLS_TAKE_STAKE_POSITIONS = false;

/**
 * Every collection that exists on this world: each drop, plus heroes/gear/stakes
 * when those modules are in. `{ forPools: true }` leaves out what NFT pools refuse.
 */
export async function collections({ forPools = false } = {}) {
  const out = [];
  const n = Number((await tryView("DropViewFacet", "dropCount", [], 0n)) ?? 0n);
  for (let c = 0; c < n; c++) out.push({ key: dropKey(c), label: `🖼️ ${await dropName(c)}`, drop: c });
  if (hasModule("hero")) out.push({ key: makeId(KIND.HERO, 0), label: "🦸 Every hero" });
  if (hasModule("equip")) out.push({ key: makeId(KIND.GEAR, 0), label: "🗡️ Every gear piece" });
  if (hasModule("staking") && !(forPools && !POOLS_TAKE_STAKE_POSITIONS)) out.push({ key: makeId(KIND.STAKE, 0), label: "🔒 Every stake position" });
  return out;
}

/**
 * The unique NFTs `addr` holds in its own ledger account: drop NFTs (every
 * collection), staking positions and heroes (when those modules are in),
 * optionally only of one collection key. Read from the chain each time.
 */
export async function nftsOf(addr, key = null, { forPools = false } = {}) {
  const out = [];
  const want = key === null ? null : BigInt(key);
  const n = Number((await tryView("DropViewFacet", "dropCount", [], 0n)) ?? 0n);
  for (let c = 0; c < n; c++) {
    if (want !== null && want !== dropKey(c)) continue;
    const d = await tryView("DropViewFacet", "dropAt", [BigInt(c)]);
    if (!d || d.minted === 0n) continue;
    const ids = await tryView("DropViewFacet", "dropOwnedOf", [addr, BigInt(c), 1n, d.minted], []);
    for (const id of ids ?? []) out.push(BigInt(id));
  }
  if (hasModule("staking") && !(forPools && !POOLS_TAKE_STAKE_POSITIONS) && (want === null || want === makeId(KIND.STAKE, 0))) {
    const ps = await tryView("StakingViewFacet", "stakePositionViewsOf", [addr], []);
    for (const p of ps ?? []) if (p.exists) out.push(BigInt(p.ledgerId));
  }
  if (hasModule("hero") && (want === null || want === makeId(KIND.HERO, 0))) {
    const heroes = await tryView("HeroViewFacet", "heroIdsOf", [addr], []);
    for (const hid of heroes ?? []) if (!forPools || (await isBareHero(BigInt(hid)))) out.push(makeId(KIND.HERO, BigInt(hid)));
  }
  return out;
}

/**
 * Whether a hero can go into an NFT pool: idle, wearing no gear and with no
 * monster stake (the pools refuse anything else, NftPoolHeroNotBare /
 * KdHeroBusy), read from HeroViewFacet.heroGet and MonsterFacet.monsterStakeOf.
 */
export async function isBareHero(heroId) {
  const hero = await tryView("HeroViewFacet", "heroGet", [heroId]);
  if (!hero || Number(hero.status) !== 0) return false;
  if ([...hero.gear].some((g) => BigInt(g) !== 0n)) return false;
  if (hasModule("monster") && (await tryView("MonsterFacet", "monsterStakeOf", [heroId], 0n))) return false;
  return true;
}

/** An <img> of a token card: uriSvgOf when the uri module is in, else the drop's own card. */
export function tokenImg(id, { alt, cls = "fx-nftimg" } = {}) {
  const img = h(`img.${cls}`, { alt: alt ?? "Token card", loading: "lazy", decoding: "async" });
  (async () => {
    try {
      let src = null;
      if (kindOf(id) === KIND.DROP) {
        const uri = await view("DropViewFacet", "dropTokenURI", [BigInt(id)]);
        src = jsonImage(uri);
      }
      if (!src && hasModule("uri")) {
        // a plain read: showing a card picture is not the player using the Card Museum
        const svg = await call(G.diamond, "UriFacet", "uriSvgOf", [BigInt(id)], me());
        src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
      }
      if (src) img.src = src;
      else img.replaceWith(h("div.fx-nftph", KIND_EMOJI[kindOf(id)] ?? "🎟️"));
    } catch {
      img.replaceWith(h("div.fx-nftph", KIND_EMOJI[kindOf(id)] ?? "🎟️"));
    }
  })();
  return img;
}
/** The image of a data:application/json;base64 token URI (or null). */
export function jsonImage(uri) {
  try {
    const j = decodeJsonUri(uri);
    return typeof j?.image === "string" ? j.image : null;
  } catch {
    return null;
  }
}
export function decodeJsonUri(uri) {
  const s = String(uri);
  const b64 = "data:application/json;base64,";
  if (s.startsWith(b64)) return JSON.parse(decodeURIComponent(escape(atob(s.slice(b64.length)))));
  if (s.startsWith("data:application/json,")) return JSON.parse(decodeURIComponent(s.slice(22)));
  return null;
}

/** A checkbox grid of NFTs to pick; read() → bigint[]. */
export function nftPicker(ids, { label = "Pick NFTs", empty = "None to pick", max = 100 } = {}) {
  const boxes = [];
  const grid = h(
    "div.fx-pick",
    { role: "group", "aria-label": label },
    ids.length
      ? ids.map((id) => {
          const cb = h("input", { type: "checkbox", "data-tip": "Include this NFT", "aria-label": "Include this NFT" });
          boxes.push([cb, id]);
          const name = h("span.fx-pickname", "…");
          nftName(id).then((t) => (name.textContent = t));
          return h("label.fx-pickitem", cb, tokenImg(id, { cls: "fx-pickimg" }), name);
        })
      : h("p.dim", empty),
  );
  return {
    el: h("div.stack", h("div.dim", label), grid),
    read: () => boxes.filter(([cb]) => cb.checked).map(([, id]) => id).slice(0, max),
    count: () => boxes.filter(([cb]) => cb.checked).length,
    boxes,
  };
}

