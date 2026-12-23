// The Sendling bar: your Sendling's slots and its Pocket on the world itself (a 👕 Slots chip under the minimap, by
// the 🧸 pill, that unfolds a card). It never opens a sheet or pauses anything, so steering (walk, orbit, zoom) keeps
// going while you dress it or move an ERC-20 in or out of its Pocket.
//
//   import { installSendlingHud } from "./meta/sendlings/hud.js";  installSendlingHud(layer);   (world.js, once)
//   openSendlingHud()   opens it (the My Sendling sheet's "Dress while you walk", the Menu's search)
//
// It shows the Sendling you play as (index.js reads it: window.metaSendlings.mine), its sixteen slots as the chain books
// them (wardrobeLoadoutOf: the ten named ones, and a spare one once something fills it; a two-handed toy fills both
// hands), each slot a way into the one wardrobe at that slot (My Sendling → 👕 Wardrobe: putting on and taking off are
// there, never here), and its Pocket. It acts through chain.js like the sheet: the Pocket's always your wallet's own
// (never relayed: contracts/sendlings/SENDLINGPOCKET.md). Without a Sendling it points at the Hatchery.
import { h, setDisabled } from "../../ui.js";
import { errorBox } from "../../engine/oops.js";
import { me } from "../../game.js";
import { formatUnits, parseUnits, short } from "../../chain.js";
import { isGuest } from "../../engine/guest.js";
import { RH, onRh } from "../../sendrh/rh.js";
import { NAMED_SLOTS, SLOT_ICON, SLOT_NAMES, armForfeit, armedFor, big, forfeitAllowed, forfeitWords, pieceOf } from "./data.js";
import { multiSlotsOf, wardrobeManifest } from "./look.js";
import { openSendling, refresh } from "./index.js";

const S = { root: null, body: null, toggle: null, open: false, busy: false, pick: null, token: "", amount: "", ff: "", armed: null, say: "", drawing: null, again: false };
/** How long a forfeit stays armed after its first press (the second press, naming the amount, gives it up). */
const ARMED_MS = 15_000;
const lazy = () => import("./chain.js");
const css = () => {
  if (!document.querySelector('link[href="/css/meta-sendlings.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-sendlings.css" }));
};
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Mounts the bar once: a 👕 Slots chip in the world's chip column (.fun-hud, under the minimap, beside the 🧸 pill),
 * which unfolds the card under it. Steering is never held and the world never paused. Hidden without the module or
 * a Send ID, as the 🧸 pill is.
 */
export function installSendlingHud(layer) {
  if (S.root) return S.root;
  css();
  S.body = h("div.sl-hud-body", { hidden: true }, h("p.dim", "Reading your Sendling…"));
  S.toggle = h(
    "button.fun-pill.sl-hud-toggle",
    { type: "button", "aria-expanded": "false", "data-tip": "Your Sendling's slots and its Pocket, while you keep walking", "aria-label": "Sendling slots and Pocket", onclick: () => (S.open ? closeSendlingHud() : openSendlingHud()) },
    h("span.fun-pill-icon", { "aria-hidden": "true" }, "👕"),
    h("b.sl-hud-label", "Slots"),
  );
  S.root = h("aside.sl-hud", { hidden: true, "aria-label": "Your Sendling's slots and Pocket" }, S.toggle, S.body);
  const place = (tries = 0) => {
    const col = layer?.querySelector(".fun-hud");
    if (col) {
      const pill = col.querySelector(".sl-pill");
      pill ? pill.after(S.root) : col.prepend(S.root);
    } else if (tries < 40) setTimeout(() => place(tries + 1), 250);
    else (layer ?? document.body).append(h("div.fun-hud.sl-hud-col", S.root));
  };
  place();
  sync();
  onRh(() => (sync(), S.open && draw()));
  return S.root;
}

/** Shown while the world has Sendlings and you have a Send ID (or once asked for). */
async function sync() {
  const c = await lazy();
  if (S.root) S.root.hidden = !S.open && !(c.hasSendlings() && RH.account > 0 && !isGuest());
}

export function openSendlingHud() {
  if (!S.root) installSendlingHud(window.meta?.host?.querySelector(".meta-layer"));
  S.open = true;
  S.root.hidden = false;
  S.body.hidden = false;
  S.toggle.querySelector(".sl-hud-label").textContent = "Hide";
  S.toggle.setAttribute("aria-expanded", "true");
  S.root.classList.add("is-open");
  return draw();
}
export function closeSendlingHud() {
  if (!S.root) return;
  S.open = false;
  S.pick = null;
  S.body.hidden = true;
  S.toggle.querySelector(".sl-hud-label").textContent = "Slots";
  S.toggle.setAttribute("aria-expanded", "false");
  S.root.classList.remove("is-open");
  sync();
}

const btn = (label, tip, onclick, cls = "") => h(`button.sl-hud-btn${cls}`, { type: "button", "data-tip": tip, onclick }, label);
const put = (...kids) => S.body.replaceChildren(...kids.flat().filter(Boolean));

/** One move at a time; then re-read the Sendling (index.js puts the look on you) and redraw. */
async function act(run) {
  if (S.busy) return null;
  S.busy = true;
  S.root.classList.add("is-busy");
  try {
    const r = await run();
    if (r) {
      S.pick = null;
      await refresh();
    }
    return r;
  } finally {
    S.busy = false;
    S.root.classList.remove("is-busy");
    draw();
  }
}

// one redraw at a time; one asked for meanwhile runs right after
function draw() {
  if (!S.root || !S.open) return Promise.resolve();
  if (S.drawing) {
    S.again = true;
    return S.drawing;
  }
  S.drawing = paint()
    .catch((e) => put(errorBox("Couldn't read your Sendling", "Try again in a moment.", { detail: e?.shortMessage ?? e?.message ?? e, retry: () => draw() })))
    .finally(() => {
      S.drawing = null;
      if (S.again) {
        S.again = false;
        draw();
      }
    });
  return S.drawing;
}

async function paint() {
  const c = await lazy();
  if (!c.hasSendlings()) return put(h("p.dim", "This world's diamond has no Sendlings yet."));
  if (isGuest() || !(RH.account > 0)) return put(h("p.dim", "A Sendling belongs to a Send ID: sign up (free, no wallet), then claim your free Toy Box at the Hatchery."), btn("🥚 The Hatchery", "Open My Sendling at its Toy Box", () => openSendling("box")));
  const mine = window.metaSendlings?.mine ?? (await refresh());
  if (!mine?.active) return put(h("p.dim", "You play as no Sendling yet: your free Toy Box waits. Open it and adopt one of the ten inside."), btn("🎁 My Toy Box", "Open My Sendling at its Toy Box", () => openSendling("box")));
  const id = mine.active;
  // its stats (SENDLINGSTATS.md): level, base Shine, pat points and the thirteen skills, what it wears raising them
  const S = await import("./stats.js");
  const [st, pl] = await Promise.all([S.statsOf(id), S.playOf(id)]);
  const kit = await import("../../screens/kit.js");
  const now = st ? await kit.now().catch(() => Date.now() / 1000) : 0;
  const parts = [
    h(
      "p.sl-hud-who",
      h("b", mine.look.name),
      h("small", ` · Lv ${Number(mine.info.level)}`),
      st ? h("small", { "data-tip": `Base Shine (its base rarity score), from its rarity roll (★${st.baseLevel} of 10); with what it wears, Shine ${st.shine}` }, ` · 🌟 ${st.baseShine}`) : null,
    ),
  ];
  if (st) parts.push(h("small.dim", { "data-tip": S.FRENSHIP_RULE }, `💛 ${S.frenshipText(st, pl, now)}`), S.skillsEl(st, { compact: true }));
  parts.push(c.hasWardrobe() ? await slotsEl(c, id, st) : h("p.dim", "This world has no Fitting Room (the wardrobe module)."));
  if (c.hasPocket()) parts.push(await pocketEl(c, id));
  put(parts);
}

// --- the slots ------------------------------------------------------------------------------------------------------
// What it wears in each slot, at a glance; pressing one opens the one wardrobe (My Sendling → 👕 Wardrobe) at that slot,
// where you put on and take off: one place to dress, never two.
async function slotsEl(c, id, st = null) {
  const { boostText } = await import("./stats.js");
  const man = await wardrobeManifest();
  const items = man.items ?? {};
  const lo = await c.loadoutOf(id);
  const booked = [...lo.booked].map(big);
  const nameOf = async (piece) => {
    const p = pieceOf(piece);
    if (!p) return null;
    if (p.kind === "wardrobe") return items[String(p.typeId)]?.name ?? `Item #${p.typeId}`;
    const { itemOf } = await import("../social/looks.js");
    return (await itemOf(p.itemId))?.name ?? "Season item";
  };
  const shown = SLOT_NAMES.map((name, slot) => ({ name, slot })).filter(({ slot }) => slot < NAMED_SLOTS || booked[slot]);
  const cells = await Promise.all(
    shown.map(async ({ name, slot }) => {
      const piece = booked[slot];
      const p = pieceOf(piece);
      const both = p?.kind === "wardrobe" && multiSlotsOf(man, p.typeId);
      const nm = piece ? ((await nameOf(piece)) ?? "a piece") : null;
      const up = st?.pieces?.[slot] ? boostText(st.pieces[slot]) : ""; // the skill this piece raises
      return h(
        `button.sl-hud-slot${piece ? ".on" : ""}`,
        { type: "button", "data-tip": `Open your wardrobe at the ${name}: put on or take off there${up ? `. It raises ${up}` : ""}`, "aria-label": `${cap(name)}: ${nm ?? "empty"}${up ? `, ${up}` : ""}. Open the wardrobe here`, onclick: () => openSendling("dress", slot) },
        h("i", { "aria-hidden": "true" }, SLOT_ICON[slot]),
        h("span", h("small", cap(name)), h("b", nm ? `${nm}${both ? " ✋✋" : ""}` : "Empty"), up ? h("small.sl-piece-skill", up) : null),
      );
    }),
  );
  // F of the f4d8199 check: one outfit counts toward one Sendling's Shine place at a time
  return h("section.sl-hud-sec", { "aria-label": "Slots" }, h("div.sl-hud-slots", cells), h("small.dim.sl-hud-hold", "🏁 Changing what it keeps (its own pieces, not borrowed copies) takes it off this season's Shine board until the new outfit has stayed a week."));
}

// --- the Pocket -------------------------------------------------------------------------------------------------------
/** Does Sendling `id`'s pocket still hold exactly the armed amount of the armed token (read now, just before the move)? */
async function stillHolds(c, id, armed) {
  const row = (await c.pocketOf(id)).find((x) => x.token.toLowerCase() === armed.token.toLowerCase());
  return Boolean(row) && big(row.amount) === armed.base;
}
async function pocketEl(c, id) {
  const [cfg, list] = await Promise.all([c.pocketConfig(), c.pocketOf(id)]);
  const facts = new Map(await Promise.all(list.map(async (r) => [r.token.toLowerCase(), await c.tokenFacts(r.token, null)])));
  S.token ||= c.practiceToken() ?? list[0]?.token ?? ""; // putting in and taking out (giving up picks its own, below)
  const tokenIn = h("input.sl-hud-in", { value: S.token, placeholder: "ERC-20 address (0x…)", "aria-label": "ERC-20 token address", spellcheck: "false", autocomplete: "off", oninput: (e) => (S.token = e.target.value.trim()) });
  const amountIn = h("input.sl-hud-in", { value: S.amount, placeholder: "Amount (whole tokens, e.g. 100)", "aria-label": "Amount", inputmode: "decimal", autocomplete: "off", oninput: (e) => (S.amount = e.target.value.trim()) });
  const read = async () => {
    const token = S.token;
    if (!/^0x[0-9a-fA-F]{40}$/.test(token)) throw new Error("Type the token's address: 0x and 40 hex digits.");
    const f = await c.tokenFacts(token, me(), cfg.pocket);
    let amount;
    try {
      amount = parseUnits(S.amount || "0", f.decimals);
    } catch {
      throw new Error(`"${S.amount}" is not an amount.`);
    }
    if (amount <= 0n) throw new Error("How much? Type an amount above 0.");
    return { token, amount, label: `${S.amount} ${f.symbol}`, f };
  };
  const note = h("small.sl-hud-note", { role: "status", "aria-live": "polite" });
  const go = (fn) => async () => {
    try {
      const a = await read();
      note.textContent = "";
      await act(() => fn(a));
    } catch (e) {
      note.textContent = e.message;
    }
  };
  const dep = btn("⬇ Put in", "sendlingPocketDeposit: from your wallet into its Pocket (your wallet signs: it approves the pocket contract, not the diamond). What arrives is what counts.", go((a) => c.pocketDeposit(id, a.token, a.amount, a.label)), ".is-on");
  dep.dataset.fn = "SendlingPocketFacet.sendlingPocketDeposit";
  const wd = btn("⬆ Take out", "sendlingPocketWithdraw: from its Pocket to the wallet holding your Sendling (your wallet signs; open even while the Pocket is paused)", go((a) => c.pocketWithdraw(id, a.token, a.amount, a.label)));
  wd.dataset.fn = "SendlingPocketFacet.sendlingPocketWithdraw";
  // giving a token up (#9 of the f4d8199 check): never the token box's token; picked from the pocket's own list, offered
  // only when a dry run of taking all of it out fails, and confirmed by a second press that names the address and amount
  const ffRows = list.map((r) => ({ ...r, f: facts.get(r.token.toLowerCase()) }));
  if (S.ff && !ffRows.some((r) => r.token.toLowerCase() === S.ff.toLowerCase())) S.ff = "";
  // R29 of the c0b2dc9 check: a confirm is armed for one Sendling, one token and the amount it names; another Sendling
  // (or a changed balance) is never armed by it
  if (S.armed && S.armed.id !== big(id)) S.armed = null;
  const ffRow = ffRows.find((x) => x.token.toLowerCase() === S.ff.toLowerCase());
  const armed = ffRow ? armedFor(S.armed, { id, token: ffRow.token, base: ffRow.amount }) : null;
  if (armed) note.textContent = armed.msg;
  if (S.say) [note.textContent, S.say] = [S.say, ""];
  const ffPick = h(
    "select.sl-hud-in",
    { "aria-label": "Token to give up", "data-tip": "Pick, from this pocket, a token that won't come out (paused, blocking the pocket, keeping a residue)", onchange: (e) => ((S.ff = e.target.value), (S.armed = null), draw()) },
    h("option", { value: "" }, "🗑 Give up a token that won't come out…"),
    ffRows.map((r) => h("option", { value: r.token, selected: S.ff.toLowerCase() === r.token.toLowerCase() }, `${r.f ? formatUnits(r.amount, r.f.decimals) : r.amount.toString()} ${r.f?.symbol ?? ""} · ${r.token}`)),
  );
  const ff = btn(armed ? `🗑 Confirm: give up ${armed.amount} ${armed.symbol}` : "🗑 Give up", "sendlingPocketForfeit: all of the picked token leaves your Sendling's books (only for one that won't come out), so it can still be sent off. The tokens stay in the pocket contract for the owner's sweep. Your wallet signs; it can't be undone.", async () => {
    try {
      note.textContent = "";
      const r = ffRows.find((x) => x.token.toLowerCase() === S.ff.toLowerCase());
      if (!r) throw new Error("Pick the token to give up from the pocket's list: only one that won't come out.");
      const amount = r.f ? formatUnits(r.amount, r.f.decimals) : r.amount.toString();
      const symbol = r.f?.symbol ?? "tokens";
      if (armed && !(await stillHolds(c, id, armed))) {
        S.armed = null;
        S.say = "The pocket's amount of that token changed since you pressed Give up: nothing was given up. Press Give up again.";
        draw();
        return;
      }
      if (armed) {
        S.armed = null;
        await act(() => c.pocketForfeit(id, r.token, `${amount} ${symbol}`));
        return;
      }
      const dry = await c.pocketWithdrawDryRun(id, r.token, r.amount);
      if (!forfeitAllowed(dry, r.amount)) throw new Error(`That token comes out: use ⬆ Take out (a dry run of taking all ${amount} ${symbol} out succeeds). Give up is only for a token that won't.`);
      const w = forfeitWords({ token: r.token, amount, base: r.amount, symbol });
      S.armed = armForfeit({ id, token: r.token, base: r.amount, amount, symbol, ms: ARMED_MS, msg: `${w.lines.join(" ")} Press Confirm within ${ARMED_MS / 1000} s to give it up.` });
      draw();
      setTimeout(() => S.armed?.until <= Date.now() && ((S.armed = null), draw()), ARMED_MS + 100);
    } catch (e) {
      note.textContent = e.message;
    }
  }, armed ? ".is-danger" : "");
  ff.dataset.fn = "SendlingPocketFacet.sendlingPocketForfeit";
  if (cfg.paused) setDisabled(dep, true);
  return h(
    "section.sl-hud-sec.sl-hud-pocket",
    { "aria-label": "Pocket" },
    h("h4", "👛 Pocket", h("small", ` · ${list.length} of ${Number(cfg.maxTokens)} tokens`)),
    list.length
      ? h(
          "ul.sl-hud-list",
          list.map((r) => {
            const f = facts.get(r.token.toLowerCase());
            return h("li", { "data-tip": `${r.token}: anyone can make a token with any name; its address is what tells them apart` }, h("b", f ? formatUnits(r.amount, f.decimals) : r.amount.toString()), ` ${f?.symbol ?? ""} `, h("code.sl-hud-addr", r.token));
          }),
        )
      : h("p.dim", "Empty: put an ERC-20 in and it goes wherever your Sendling goes."),
    tokenIn,
    amountIn,
    h("div.sl-hud-row", dep, wd),
    list.length ? h("div.sl-hud-row.sl-hud-ff", ffPick, ff) : null,
    h("small.dim", `Your wallet's own moves, never relayed. You approve the pocket ${short(cfg.pocket)}, not the diamond.${cfg.paused ? " Paused: taking out still works." : ""}`),
    note,
  );
}
