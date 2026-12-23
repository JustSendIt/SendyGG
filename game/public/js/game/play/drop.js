// The NFT Gallery: the NFT launchpad, where every collection is
// priced in SEND or ETH and every NFT is a unique id in the diamond's ledger.
// Pepe the Hodler keeps the door (and buys every launch).
//   The gallery wall   the selected collection's minted cards, and packs to open (dropMint)
//   The launch stage   launch a collection (dropCreate)
//   The sale desk      phase, price, wallet cap and the allowlist (creator only)
//   The curtain        placeholder, freeze, the Big Reveal and the collection URI (creator only)
//   The till           proceeds, hand-over, cancel (creator only)
//   The curator's desk the platform fee (owner only) and the launchpad's books
import { C, TOKEN, call, fmtAmount, parseUnits } from "../../chain.js";
import { CAST, G, me, refreshAll, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { clear, h } from "../../ui.js";
import { eventOf, live, pct, refuse } from "../../screens/kit.js";
import { fmtCur } from "../../screens/farms/common.js"; // three more ETH decimals on the testnet
import { ZERO, dropToken, ensureSend, ethShortfall, ethText, isMe, jsonImage, now, tryView, who } from "../../screens/farms/common.js";
import { allowOf, merkle, proofFor, setAllow } from "../../screens/farms/launch.js";
import { burst, flash, floatText, flyTo, pulse, reveal, shake } from "../../engine/juice.js";
import { Story } from "../../engine/story.js";
import { castPicker, fmtLeft, grid, meter, presets, rewards, say, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";

const PEPE = 7;
const PAPER = 3;
const PHASE = ["Closed", "Guests only", "Open to all", "Canceled"];
const PHASE_ICON = ["🚪", "📜", "🎉", "⛔"];
const PHASE_KIND = ["", "gold", "green", "red"];
const ZERO32 = "0x" + "0".repeat(64);

/** The selected collection (ids run from 0). Kept while the page is open. */
const st = { form: null, sel: null, qty: 1n, guests: new Set([1, 3, 4, 7]), each: 2n, pay: TOKEN.SEND, opens: 2, chat: null };

const meIdx = () => P.player ?? 0;
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
const wei = (input, what = "amount") => {
  try {
    const v = parseUnits(String(input.value || "0").trim(), 18);
    if (v < 0n) throw 0;
    return v;
  } catch {
    throw refuse(`"${input.value}" is not a valid ${what}`);
  }
};
const whole = (input, what) => {
  const n = Number(input.value);
  if (!Number.isFinite(n) || n < 0 || Math.floor(n) !== n) throw refuse(`${what}: "${input.value}" is not a whole number`);
  return BigInt(n);
};
const safeSrc = (s) => (typeof s === "string" && /^data:image\/(svg\+xml|png|jpeg|gif|webp)[;,]/.test(s) ? s.replace(/"/g, "%22") : null);
const ago = (s) => (s < 60 ? "moments" : fmtLeft(Math.round(s)));
const svgData = (svg) => `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;

/** The picture of one drop token: its own token URI's image (the unrevealed card), else the token-card module's. */
async function cardSrc(tokenId) {
  // plain calls: hanging a card must not tick the Card Museum's Codex (or this one's) by itself
  try {
    const src = safeSrc(jsonImage(await call(G.diamond, "DropViewFacet", "dropTokenURI", [tokenId], me())));
    if (src) return src;
  } catch {}
  try {
    return svgData(await call(G.diamond, "UriFacet", "uriSvgOf", [tokenId], me()));
  } catch {
    return null;
  }
}
function cardImg(tokenId, alt) {
  const img = h("img.pl-drop-img", { alt, loading: "lazy", decoding: "async" });
  cardSrc(tokenId).then((src) => (src ? (img.src = src) : img.replaceWith(h("div.pl-drop-ph", { "aria-hidden": "true" }, "🖼️"))));
  return img;
}

/**
 * The selected collection id, defaulting to the newest one open to all (on the shared testnet
 * the newest may be someone's closed launch), else the newest (null when none exists).
 */
async function pick() {
  const n = await view("DropViewFacet", "dropCount");
  if (!n) return (st.sel = null);
  if (st.sel === null || st.sel >= n) {
    st.sel = n - 1n;
    for (let id = n - 1n; id >= 0n && id >= n - 12n; id--) {
      const d = await view("DropViewFacet", "dropAt", [id]);
      if (Number(d.phase) === 2 && d.minted < d.maxSupply) {
        st.sel = id;
        break;
      }
    }
  }
  return st.sel;
}
const need = async () => {
  const id = await pick();
  if (id === null) throw refuse("No collection yet: launch one on the launch stage first.");
  return id;
};
const chat = (who, text) => st.chat && clear(st.chat, say(who, text));
/** A collapsed shelf of secondary stations at the bottom of the building. */
const fold = (title, sub, tip, ...stations) => h("details.pl-drop-fold", h("summary", { "data-tip": tip }, title, h("small", sub)), grid(...stations));
/** A percent field ("5" or "2.5") as basis points. */
const bps = (input, what, max) => {
  const v = Number(input.value);
  if (!Number.isFinite(v) || v < 0) throw refuse(`${what}: "${input.value}" is not a percentage`);
  const b = Math.round(v * 100);
  if (max !== undefined && b > max) throw refuse(`${what} can be at most ${max / 100}%.`);
  return b;
};
/** How many `addr` may mint of collection `id` right now (0 when the sale won't take them). */
async function roomFor(id, addr) {
  const [d, m, pf] = await Promise.all([view("DropViewFacet", "dropAt", [id]), view("DropViewFacet", "dropMinterOf", [id, addr]), proofFor(id, addr)]);
  const ph = Number(d.phase);
  let room = ph === 1 || ph === 2 ? d.maxSupply - d.minted : 0n;
  if (d.maxPerWallet) room = mn(room, d.maxPerWallet > m.minted ? d.maxPerWallet - m.minted : 0n);
  if (ph === 1) {
    const ok = pf.allowed ? await view("DropViewFacet", "dropVerifyProof", [id, addr, pf.allowed, pf.proof]) : false;
    room = ok ? mn(room, pf.allowed > m.allowlistClaimed ? pf.allowed - m.allowlistClaimed : 0n) : 0n;
  }
  return { d, ph, room: mn(room, 50n) };
}
const mn = (a, b) => (a < b ? a : b);

export default {
  hostWho: PEPE,
  async host() {
    const n = await view("DropViewFacet", "dropCount").catch(() => 0n);
    return n ? `Gm! ${n} collection${n === 1n ? "" : "s"} on the walls. Pick one, open a pack, and I'll buy the next one. I always do.` : "Gm! The walls are bare. Launch the first collection and I'll be first in line to mint it.";
  },
  intro: [
    { who: PEPE, text: "Welcome to the NFT Gallery. Anyone can launch an NFT collection here, priced in SEND or ETH." },
    { who: PEPE, text: "Every NFT you mint is a one-of-a-kind id in the diamond's ledger. Until the creator's Big Reveal, each one shows a mystery card drawn on chain." },
    { act: "point", text: "Launch a collection, open a pack, then pull the curtain. And watch Pepe: he buys every launch." },
  ],

  async ready() {
    const n = await view("DropViewFacet", "dropCount");
    if (!n) return null;
    const d = await view("DropViewFacet", "dropAt", [n - 1n]);
    if (isMe(d.creator) && d.proceeds > 0n && (Number(d.phase) === 0 || d.minted >= d.maxSupply)) return { count: 1, text: `${d.name}'s proceeds are ready at the till` };
    return null;
  },

  play(root) {
    useCss("css/play/drop.css");
    st.chat = h("div.pl-drop-chat", { "aria-live": "polite" });
    st.form = launchForm();
    root.append(
      grid(
        wall(),
        launchStage(),
        fold("🎛️ Creator's studio", "open the doors, the guest list, the Big Reveal, the till", "The creator's tools for the collection on the wall: phase, price, guest list, placeholder and reveal, proceeds and hand-over", saleDesk(), curtain(), till(), book()),
        fold("👑 Owner's desk", "the gallery's fee", "Settings only the diamond's owner can change; anyone else is refused", curator()),
      ),
    );
  },
};

// --- the gallery wall ------------------------------------------------------------------------------
function wall() {
  const qtyIn = h("input", { type: "number", min: 1, max: 50, step: 1, value: String(st.qty), "aria-label": "Pack size", "data-tip": "How many NFTs to mint in one go (1 to 50)" });
  qtyIn.addEventListener("input", () => {
    const n = Number(qtyIn.value);
    if (Number.isInteger(n) && n >= 1) st.qty = BigInt(n);
    quote.redraw();
  });
  const strip = live(async () => {
    const n = await view("DropViewFacet", "dropCount");
    await pick();
    if (!n) return h("p.dim", "No collections yet. Launch one on the launch stage below.");
    const out = [];
    for (let id = n - 1n; id >= 0n && out.length < 8; id--) {
      const d = await view("DropViewFacet", "dropAt", [id]);
      const ph = Number(d.phase);
      out.push(
        tile({
          icon: PHASE_ICON[ph],
          title: d.name,
          sub: `${PHASE[ph]} · ${d.minted}/${d.maxSupply}`,
          rarity: d.revealed ? "legendary" : ph === 2 ? "rare" : "common",
          selected: id === st.sel,
          tip: `Show ${d.name} (${d.symbol}) on the wall: collection #${id} by ${who(d.creator)}`,
          onclick: () => {
            st.sel = id;
            refreshAll();
          },
        }),
      );
    }
    return h("div.loot-grid.pl-drop-strip", out);
  });

  const head = live(async () => {
    const id = await pick();
    if (id === null) return null;
    const [d, mine, pf] = await Promise.all([view("DropViewFacet", "dropAt", [id]), view("DropViewFacet", "dropMinterOf", [id, me()]), proofFor(id, me())]);
    const ph = Number(d.phase);
    const verified = ph === 1 && pf.allowed ? await view("DropViewFacet", "dropVerifyProof", [id, me(), pf.allowed, pf.proof]) : false;
    const owned = d.minted ? await view("DropViewFacet", "dropOwnedOf", [me(), id, 1n, d.minted]) : [];
    return h(
      "div.stack",
      h(
        "div.pl-drop-title",
        h("h4.display", `${d.name}`, h("small", ` (${d.symbol})`)),
        h("div.row", h(`span.chip${PHASE_KIND[ph] ? "." + PHASE_KIND[ph] : ""}`, { "data-tip": "The sale phase the creator set (dropSetPhase)" }, `${PHASE_ICON[ph]} ${PHASE[ph]}`), h("span.chip", { "data-tip": "Who launched it: its creator gets the proceeds and royalties" }, `by ${who(d.creator)}`), d.revealed ? h("span.chip.gold", { "data-tip": "The creator pulled the curtain (dropReveal)" }, "✨ revealed") : h("span.chip", { "data-tip": "Mystery cards until the creator's Big Reveal" }, "🎭 unrevealed")),
      ),
      meter({ label: "Minted", value: Number(d.minted), max: Number(d.maxSupply), kind: d.minted >= d.maxSupply ? "gold" : "green", icon: "🖼️", text: `${d.minted} / ${d.maxSupply}`, tip: "dropAt: minted so far of the collection's max supply" }),
      rewards([
        { icon: "🏷️", text: d.mintPrice ? `${fmtCur(d.mintPrice, d.payToken, 4)} each` : "free", kind: "green" },
        { icon: "🎒", text: `You hold ${owned.length} · minted ${mine.minted}${d.maxPerWallet ? ` of ${d.maxPerWallet}` : ""}`, kind: owned.length ? "ice" : "" },
        { icon: "👑", text: `Royalty ${pct(d.royaltyBps)} · platform ${pct(d.platformFeeBps)}` },
      ]),
      ph === 1
        ? h(`div.msg.${verified ? "win" : "warn"}`, verified ? `📜 You are on the guest list for ${pf.allowed} (dropVerifyProof checked your proof on chain).` : pf.allowed ? "📜 Your saved proof no longer matches the root: the creator rewrote the list." : "📜 Guests only, and you are not on the list.")
        : null,
    );
  });

  const wallEl = live(async () => {
    const id = await pick();
    if (id === null) return h("div.pl-drop-bare", h("span", { "aria-hidden": "true" }, "🖼️"), h("p", "Bare walls. Launch a collection to hang its first cards here."));
    const d = await view("DropViewFacet", "dropAt", [id]);
    if (!d.minted) return h("div.pl-drop-bare", h("span", { "aria-hidden": "true" }, "📦"), h("p", `${d.name} has no cards yet. Open the first pack!`));
    const lo = d.minted > 12n ? d.minted - 11n : 1n;
    const places = await escrowPlaces();
    const holderName = (a) => places.get(String(a).toLowerCase()) ?? who(a);
    const frames = [];
    for (let s = d.minted; s >= lo; s--) {
      const tid = await view("DropViewFacet", "dropTokenId", [id, s]);
      const info = await view("DropViewFacet", "dropTokenInfo", [tid]);
      const mine = isMe(info.holder);
      frames.push(
        h(
          `button.pl-drop-frame${mine ? ".is-mine" : ""}`,
          { type: "button", "data-tip": `${d.name} #${s}, held by ${holderName(info.holder)}. Click for a closer look (dropRoyaltyInfo, dropTokenURI)`, onclick: () => inspect(id, s, tid) },
          cardImg(tid, `${d.name} #${s}`),
          h("span.pl-drop-plaque", h("b", `#${s}`), " ", mine ? "yours" : holderName(info.holder)),
        ),
      );
    }
    return h("div.pl-drop-wall", frames, d.minted > 12n ? h("p.dim", `…and ${d.minted - 12n} older cards.`) : null);
  });

  // the main action: a pack when one can be opened, else the next useful thing (open the doors, empty the till, launch)
  const bar = live(async () => {
    const id = await pick();
    const launch = verb(id === null ? "Launch a collection" : "Launch a new collection", "dropCreate: launches a collection from the launch stage's form, with you as its creator", () => launchFromForm(), { icon: "🚀", big: true, fn: "DropFacet.dropCreate", step: "f-drop", xp: 40, sound: "launch", fx: "confetti", done: "Collection launched", after: afterLaunch });
    if (id === null) return h("div.station-actions", launch);
    const { d, ph, room } = await roomFor(id, me());
    const sold = d.minted >= d.maxSupply;
    let big = launch;
    if (room > 0n) {
      big = verb(Number(mn(st.qty, room)) === 1 ? "Buy 1 card" : `Buy ${mn(st.qty, room)} cards`, "dropMint: mints a pack of this collection to you, paid from your ledger (SEND topped up from your wallet, or ETH sent with the call), at most the quoted cost. On a guest-list sale it sends your merkle proof.", async () => {
        const r2 = (await roomFor(id, me())).room;
        if (r2 < 1n) throw refuse("This collection can't sell you any more right now.");
        return mintAs(meIdx(), mn(st.qty, r2));
      }, { icon: "📦", big: true, fn: "DropFacet.dropMint", step: "f-drop", xp: 35, quest: "drop", sound: "chest", done: "Pack opened", after: (r) => packOpen(r, wallEl) });
    } else if (isMe(d.creator) && d.proceeds > 0n && (ph === 0 || sold)) {
      big = verb("Empty the till", "dropWithdraw: pays your share of this collection's proceeds now and the platform fee to the treasury", async () => sendAs("DropFacet", "dropWithdraw", [id], { label: "Withdraw drop proceeds" }), { icon: "💰", big: true, kind: "gold", fn: "DropFacet.dropWithdraw", step: "f-drop", xp: 25, sound: "cashout", done: "Proceeds withdrawn", fly: { icon: "🪙", to: "#hud-send", count: 10 } });
    } else if (isMe(d.creator) && ph === 0 && !sold) {
      big = verb("Open the doors", "dropSetPhase(2): your collection is Closed; open it to everyone so packs can be opened (only the creator may)", async () => sendAs("DropAdminFacet", "dropSetPhase", [id, 2], { label: "Sale phase: Open to all" }), { icon: "🎉", big: true, fn: "DropAdminFacet.dropSetPhase", step: "f-drop", xp: 15, sound: "unlock", done: "Doors open", after: () => chat(PEPE, "Doors open! Everyone in!") });
    }
    const open = (ph === 1 || ph === 2) && !sold;
    return h(
      "div.station-actions",
      big,
      open ? verb("Pepe mints 2", "Pepe calls dropMint for two from his own account. He buys every launch.", () => mintAs(PEPE, 2n), { icon: "🐸", kind: "ghost", fn: "DropFacet.dropMint", xp: 10, sound: "coins", done: "Pepe minted 2", after: () => chat(PEPE, "Two more for the bag. Floor's going up, fren.") }) : null,
      open ? verb("Paper Hands mints 1", "Paper Hands calls dropMint for one, nervously, from his own account", () => mintAs(PAPER, 1n), { icon: "🧻", kind: "ghost", fn: "DropFacet.dropMint", xp: 10, sound: "coins", done: "Paper Hands minted 1", after: () => chat(PAPER, "Just one. I'll probably sell it to the pawn shop tomorrow.") }) : null,
    );
  });
  qtyIn.addEventListener("input", () => bar.redraw());

  const quote = live(async () => {
    const id = await pick();
    if (id === null) return null;
    const d = await view("DropViewFacet", "dropAt", [id]);
    const q = await view("DropViewFacet", "dropQuote", [id, st.qty]);
    return h("p.pl-drop-quote", { "data-tip": "dropQuote: what this pack costs now" }, `🎟️ A pack of ${st.qty}: ${q ? fmtCur(q, d.payToken, 4) : "free"}`);
  });

  return station({
    icon: "🖼️",
    title: "The gallery wall",
    desc: "Pick a collection, then open a pack: dropMint pays the mint price from your ledger and hangs your new cards on the wall.",
    wide: true,
    glow: true,
    children: [strip, head, h("div.pl-drop-stage", wallEl, h("div.pl-drop-curtain", { "aria-hidden": "true" }, h("i"), h("i"))), h("div.row.pl-drop-buy", h("label.field", "Pack size", qtyIn), presets(qtyIn, [["1", "1"], ["3", "3"], ["5", "5"]])), quote, st.chat, bar],
  });
}

/** Where a card sits when no one holds it: the Valley's vaults, by their escrow accounts. */
async function escrowPlaces() {
  const [pool, loan, club] = await Promise.all([tryView("NftPoolViewFacet", "nftPoolConfig"), tryView("NftLoanViewFacet", "nftLoanConfig"), tryView("PremiumViewFacet", "premiumEscrow")]);
  const m = new Map();
  if (pool?.escrow) m.set(pool.escrow.toLowerCase(), "🏪 Pawn Shop shelf");
  if (loan?.escrow) m.set(loan.escrow.toLowerCase(), "🏦 pledged at the Bank");
  if (club) m.set(String(club).toLowerCase(), "🍸 Premium Club vault");
  return m;
}

async function mintAs(i, qty) {
  const id = await need();
  if (qty < 1n || qty > 50n) throw refuse("A pack holds 1 to 50.");
  const from = C.accounts[i];
  const d = await view("DropViewFacet", "dropAt", [id]);
  const q = await view("DropViewFacet", "dropQuote", [id, qty]);
  const pf = await proofFor(id, from);
  let value = 0n;
  if (d.payToken === TOKEN.ETH) value = await ethShortfall(q, from);
  else if (q) await ensureSend(q, from);
  return sendAs("DropFacet", "dropMint", [id, qty, pf.allowed, pf.proof, q], { from, value, label: `${nm(i)} mints ${qty} ${d.symbol}` });
}

/** The pack opening: each new card flips over, one after another. */
async function packOpen(r, wallEl) {
  const e = eventOf(r, "DropMinted");
  if (!e) return;
  const d = await view("DropViewFacet", "dropAt", [e.id]);
  flash("rgba(255,179,64,.32)", 320);
  shake(wallEl.closest(".pl-drop-stage") ?? wallEl, 6, 320);
  burst(wallEl, { kind: "magic", count: 40 });
  const n = Number(e.quantity);
  for (let k = 0; k < Math.min(n, 5); k++) {
    const serial = e.firstSerial + BigInt(k);
    const tid = dropToken(e.id, serial);
    const src = await cardSrc(tid);
    const first = serial === 1n;
    const last = serial === d.maxSupply;
    await reveal({
      title: `${d.name} #${serial}`,
      subtitle: `${d.symbol} · ${serial} of ${d.maxSupply}`,
      icon: src ? `<img class="pl-drop-revealimg" src="${src}" alt="">` : "🖼️",
      rarity: first ? "legendary" : last ? "epic" : "rare",
      note: first ? "First edition: serial #1" : last ? "The last one: sold out!" : d.revealed ? "Revealed" : "A mystery card until the Big Reveal",
    });
  }
  if (n > 5) floatText(wallEl, `+${n - 5} more on the wall`, { kind: "info", big: true });
  if (e.paid) floatText(wallEl, `− ${fmtCur(e.paid, d.payToken, 2)}`, { kind: "loss" });
  chat(PEPE, n > 1 ? `A ${n}-pack! Respect.` : "Nice pull. Now the floor has to hold.");
}

/** A closer look at one card: its royalty and its token URI. */
async function inspect(id, serial, tid) {
  const [d, roy, uri, src] = await Promise.all([view("DropViewFacet", "dropAt", [id]), view("DropViewFacet", "dropRoyaltyInfo", [tid, 10n ** 18n]), view("DropViewFacet", "dropTokenURI", [tid]), cardSrc(tid)]);
  await reveal({
    title: `${d.name} #${serial}`,
    subtitle: uri.startsWith("data:") ? "On-chain card (dropTokenURI)" : `dropTokenURI: ${uri.length > 42 ? uri.slice(0, 41) + "…" : uri}`,
    icon: src ? `<img class="pl-drop-revealimg" src="${src}" alt="">` : "🖼️",
    rarity: d.revealed ? "epic" : "rare",
    note: `On a 1 ETH sale, ${fmtAmount(roy.amount, 18, 3)} ETH royalty goes to ${who(roy.receiver)}`,
  });
}

// --- the launch stage --------------------------------------------------------------------------------
/** The launch form, shared by the launch stage and the gallery wall's "Launch" button. */
function launchForm() {
  return {
    name: h("input", { value: "Send Tomatoes", maxlength: 40, "aria-label": "Collection name", "data-tip": "The collection's name" }),
    symbol: h("input", { value: "TOM", maxlength: 10, "aria-label": "Symbol", "data-tip": "A short symbol" }),
    supply: h("input", { type: "number", min: 1, step: 1, value: "100", "aria-label": "How many", "data-tip": "How many can ever be minted (1 to 100,000)" }),
    price: h("input", { type: "number", min: 0, step: "any", value: "100000", "aria-label": "Price each", "data-tip": "Price per NFT, in the currency picked (SEND at most 1,000,000,000; ETH at most 100)" }),
    cap: h("input", { type: "number", min: 0, step: 1, value: "5", "aria-label": "Most per player", "data-tip": "How many one account may mint (0 = no limit)" }),
    royalty: h("input", { type: "number", min: 0, max: 10, step: "any", value: "5", "aria-label": "Royalty in percent", "data-tip": "The creator's royalty on resales, in percent (at most 10%)" }),
  };
}
function launchFromForm() {
  const f = st.form;
  if (!f.name.value.trim() || !f.symbol.value.trim()) throw refuse("Give it a name and a symbol on the launch stage.");
  const cfg = [f.name.value.trim(), f.symbol.value.trim(), whole(f.supply, "How many"), st.pay, wei(f.price, "price"), whole(f.cap, "Most per player"), bps(f.royalty, "Royalty", 1000), "", "", ZERO32, st.opens];
  return sendAs("DropFacet", "dropCreate", [cfg], { label: `Launch ${f.name.value.trim()}` });
}
async function afterLaunch(r) {
  const e = eventOf(r, "DropCreated");
  if (!e) return;
  st.sel = e.id;
  refreshAll();
  flash("rgba(198,240,0,.3)", 360);
  await reveal({ title: e.name, subtitle: `Collection #${e.id} is on the wall`, icon: "🖼️", rarity: "epic", note: `${e.maxSupply} to mint · you are its creator` });
  chat(PEPE, `${e.name}? I'm in. Saving me a spot at the front.`);
}
function launchStage() {
  const f = st.form;
  const payRow = h("div.row");
  const drawPay = () =>
    clear(
      payRow,
      [
        [TOKEN.SEND, "🪙 SEND"],
        [TOKEN.ETH, "Ξ ETH"],
      ].map(([v, l]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.pay === v), "data-tip": `Price the mint in ${l.slice(2)}`, onclick: () => ((st.pay = v), (f.price.value = v === TOKEN.ETH ? ethText(0.01) : "100000"), drawPay()) }, l)),
      [
        [2, "🎉 Opens to all"],
        [0, "🚪 Opens closed"],
      ].map(([v, l]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.opens === v), "data-tip": v === 2 ? "Public from the first block: anyone may mint" : "Closed: set a guest list, price or placeholder first, then open it", onclick: () => ((st.opens = v), drawPay()) }, l)),
    );
  drawPay();
  return station({
    icon: "🚀",
    title: "The launch stage",
    desc: "Anyone may launch a collection and become its creator. The platform fee in force now is fixed into it, paid to the treasury when the creator withdraws.",
    children: [h("div.pl-drop-form", h("label.field", "Name", f.name), h("label.field", "Symbol", f.symbol), h("label.field", "How many", f.supply), h("label.field", "Price each", f.price), h("label.field", "Most per player", f.cap), h("label.field", "Royalty (%)", f.royalty)), presets(f.supply, [["10", "10"], ["100", "100"], ["1,000", "1000"]]), payRow],
    actions: [verb("Launch collection", "dropCreate: launches a new collection with you as its creator (name, symbol, supply, SEND or ETH price, per-player limit, royalty, opening phase)", () => launchFromForm(), { icon: "🚀", kind: "ghost", fn: "DropFacet.dropCreate", xp: 40, sound: "launch", fx: "confetti", done: "Collection launched", after: afterLaunch })],
  });
}

// --- the sale desk (creator) ----------------------------------------------------------------------------
/** Marks a station whose verbs sit in a compact grid (desks with many levers). */
const tools = (el) => (el.classList.add("pl-drop-tools"), el);
function creatorTip(what) {
  return `${what} Only the collection's creator may; anyone else is refused (DropNotCreator).`;
}
function saleDesk() {
  const price = h("input", { type: "number", min: 0, step: "any", value: "50000", "aria-label": "New price", "data-tip": "The new mint price, in the collection's currency" });
  const cap = h("input", { type: "number", min: 0, step: 1, value: "3", "aria-label": "New wallet cap", "data-tip": "The new per-wallet cap (0 = none)" });
  const each = h("input", { type: "number", min: 1, step: 1, value: String(st.each), "aria-label": "Mints per guest", "data-tip": "How many each guest may mint in the guests-only phase" });
  each.addEventListener("input", () => Number(each.value) >= 1 && (st.each = BigInt(Math.floor(Number(each.value)))));
  const guests = h("div.pl-drop-guests", { role: "group", "aria-label": "Guest list" });
  const drawGuests = () =>
    clear(
      guests,
      CAST.map((c, i) => h("button.cast-chip", { type: "button", role: "checkbox", "aria-checked": String(st.guests.has(i)), "data-tip": `${st.guests.has(i) ? "Take" : "Put"} ${c.name()} ${st.guests.has(i) ? "off" : "on"} the guest list`, onclick: () => (st.guests.has(i) ? st.guests.delete(i) : st.guests.add(i), drawGuests()) }, h("span", c.emoji), h("small", c.name()))),
    );
  drawGuests();
  const status = live(async () => {
    const id = await pick();
    if (id === null) return h("p.dim", "Launch a collection to run its sale.");
    const d = await view("DropViewFacet", "dropAt", [id]);
    const saved = allowOf(id);
    const list = d.merkleRoot === ZERO32 ? "no guest list" : saved ? `guest list: ${saved.entries.map((e) => who(e.addr)).join(", ")}` : "a guest list set elsewhere";
    return h("div.stack", h("p.dim", isMe(d.creator) ? `You created ${d.name}. Price, cap and guest list change only while it is Closed.` : `${d.name} belongs to ${who(d.creator)}: only they can work this desk.`), h("small.mute", { "data-tip": "dropAt: the merkle root on chain; the list itself is kept in your save" }, `📜 ${list}`));
  });
  const phase = (p, label, icon, extra) =>
    verb(label, creatorTip(`dropSetPhase(${p}): ${extra}`), async () => sendAs("DropAdminFacet", "dropSetPhase", [await need(), p], { label: `Sale phase: ${PHASE[p]}` }), { icon, kind: p === 2 ? "primary" : "ghost", fn: "DropAdminFacet.dropSetPhase", xp: 15, sound: p === 0 ? "close" : "unlock", done: `Phase: ${PHASE[p]}`, after: () => chat(PEPE, p === 2 ? "Doors open! Everyone in!" : p === 1 ? "Guest list only. Check your proofs." : "Doors shut. Time to tweak.") });
  return tools(station({
    icon: "🎛️",
    title: "The sale desk",
    desc: "The creator opens and closes the doors, sets the price and cap, and writes a guest list for an allowlist round.",
    children: [status, h("div.pl-drop-form", h("label.field", "New price", price), h("label.field", "Most per player", cap), h("label.field", "Mints per guest", each)), guests],
    actions: [
      phase(0, "Close the doors", "🚪", "closes the sale; while closed you can change the price, cap and guest list, and withdraw"),
      phase(1, "Guests only", "📜", "only guests on the merkle allowlist may mint (it needs a root first)"),
      phase(2, "Open to all", "🎉", "anyone may mint"),
      verb("Set price", creatorTip("dropSetMintPrice: a new price, while Closed (never back to 0 after a mint)."), async () => sendAs("DropAdminFacet", "dropSetMintPrice", [await need(), wei(price, "price")], { label: "Set the mint price" }), { icon: "🏷️", kind: "ghost", fn: "DropAdminFacet.dropSetMintPrice", xp: 10, done: "Price set" }),
      verb("Set wallet cap", creatorTip("dropSetMaxPerWallet: a new per-wallet cap, while Closed."), async () => sendAs("DropAdminFacet", "dropSetMaxPerWallet", [await need(), whole(cap, "Wallet cap")], { label: "Set the wallet cap" }), { icon: "🧮", kind: "ghost", fn: "DropAdminFacet.dropSetMaxPerWallet", xp: 10, done: "Cap set" }),
      verb("Write the guest list", creatorTip("dropSetMerkleRoot: builds a merkle tree from dropAllowlistLeaf for every guest ticked and sets its root, while Closed."), async () => {
        const id = await need();
        const entries = [...st.guests].sort().map((i) => ({ addr: C.accounts[i], amount: String(st.each) }));
        if (!entries.length) throw refuse("Tick at least one guest.");
        const leaves = await Promise.all(entries.map((e) => view("DropViewFacet", "dropAllowlistLeaf", [id, e.addr, BigInt(e.amount)])));
        const { root } = merkle(leaves);
        const r = await sendAs("DropAdminFacet", "dropSetMerkleRoot", [id, root], { label: "Write the guest list" });
        setAllow(id, { root, entries });
        return r;
      }, { icon: "📜", kind: "gold", fn: "DropAdminFacet.dropSetMerkleRoot", xp: 25, sound: "magic", fx: "magic", done: "Guest list written" }),
    ],
  }));
}

// --- the curtain: placeholder and reveal (creator) ------------------------------------------------------
function curtain() {
  const ph = h("input", { value: "ipfs://farms/placeholder.json", "aria-label": "Placeholder URI", "data-tip": "Pre-reveal metadata for every token, until frozen or revealed" });
  const rev = h("input", { value: "ipfs://farms-tomatoes/", "aria-label": "Reveal URI", "data-tip": "After the reveal each token's URI is this plus its serial" });
  const curi = h("input", { value: "ipfs://farms/collection.json", "aria-label": "Collection URI", "data-tip": "Collection-level metadata (ERC-7572 contractURI), changeable any time" });
  const status = live(async () => {
    const id = await pick();
    if (id === null) return null;
    const d = await view("DropViewFacet", "dropAt", [id]);
    return rewards([
      { icon: d.revealed ? "✨" : "🎭", text: d.revealed ? `Revealed: ${d.revealURI}<serial>` : "Not revealed yet", kind: d.revealed ? "green" : "" },
      { icon: "🖼️", text: d.placeholderURI ? `Placeholder ${d.placeholderFrozen ? "(frozen)" : ""}: ${d.placeholderURI}` : "Placeholder: the on-chain mystery card", kind: d.placeholderFrozen ? "ice" : "" },
    ]);
  });
  return tools(station({
    icon: "🎭",
    title: "The curtain",
    desc: "Until the reveal, every card is a mystery. The creator can hang a placeholder, freeze it, and then pull the curtain once, for good.",
    children: [status, h("label.field", "Reveal URI", rev), h("div.pl-drop-form", h("label.field", "Placeholder URI", ph), h("label.field", "Collection URI", curi))],
    actions: [
      verb("Pull the curtain", creatorTip("dropReveal: one shot. Every token's URI becomes the reveal URI plus its serial, and the gallery shows each card's revealed art."), async () => sendAs("DropAdminFacet", "dropReveal", [await need(), rev.value.trim()], { label: "The Big Reveal" }), {
        icon: "✨", kind: "gold", fn: "DropAdminFacet.dropReveal", xp: 40, sound: "levelup", done: "The Big Reveal",
        after: async () => {
          const stg = document.querySelector(".pl-drop-stage");
          stg?.classList.add("is-revealing");
          flash("rgba(255,226,122,.45)", 420);
          burst(stg, { kind: "stars", count: 70 });
          setTimeout(() => stg?.classList.remove("is-revealing"), 1800);
          chat(PEPE, "THE ART! Look at it! Diamond hands were right.");
          await Story.say([{ who: PEPE, text: "The curtain is up! Every card now points at its revealed metadata, forever: dropReveal is one-shot." }]);
        },
      }),
      verb("Hang placeholder", creatorTip("dropSetPlaceholderURI: the metadata every token shows until frozen or revealed."), async () => sendAs("DropAdminFacet", "dropSetPlaceholderURI", [await need(), ph.value.trim()], { label: "Hang a placeholder" }), { icon: "🖼️", kind: "ghost", fn: "DropAdminFacet.dropSetPlaceholderURI", xp: 10, done: "Placeholder hung" }),
      verb("Freeze placeholder", creatorTip("dropFreezePlaceholder: the placeholder can never change again (needs one set)."), async () => sendAs("DropAdminFacet", "dropFreezePlaceholder", [await need()], { label: "Freeze the placeholder" }), { icon: "🧊", kind: "ghost", fn: "DropAdminFacet.dropFreezePlaceholder", xp: 10, done: "Placeholder frozen" }),
      verb("Set collection URI", creatorTip("dropSetContractURI: collection-level metadata, any time."), async () => sendAs("DropAdminFacet", "dropSetContractURI", [await need(), curi.value.trim()], { label: "Set the collection URI" }), { icon: "📇", kind: "ghost", fn: "DropAdminFacet.dropSetContractURI", xp: 10, done: "Collection URI set" }),
    ],
  }));
}

// --- the till: proceeds, hand-over, cancel (creator) --------------------------------------------------
function till() {
  let to = meIdx() === 1 ? 4 : 1;
  const picker = castPicker({ value: to, skip: [meIdx()], onPick: (i) => (to = i), label: "Hand the collection to" });
  const purse = live(async () => {
    const id = await pick();
    if (id === null) return h("p.dim", "No collection, no proceeds.");
    const [d, wp] = await Promise.all([view("DropViewFacet", "dropAt", [id]), view("DropViewFacet", "dropWithdrawPreview", [id])]);
    const open = Number(d.phase) !== 0 && d.minted < d.maxSupply && Number(d.phase) !== 3;
    return h(
      "div.stack",
      h("div.pl-drop-purse", stat({ label: "Creator's share", value: fmtCur(wp.creatorAmount, d.payToken, 2), icon: "💰", kind: "gold", tip: "dropWithdrawPreview: what the creator receives now" }), stat({ label: "Treasury's fee", value: fmtCur(wp.platformAmount, d.payToken, 2), icon: "🏛️", tip: "The platform fee fixed at launch, paid to the treasury" })),
      h("small.mute", `Paid out so far: ${fmtCur(d.paidToCreator, d.payToken, 2)} to the creator, ${fmtCur(d.paidToPlatform, d.payToken, 2)} to the treasury.${open ? " The till opens once the sale is Closed or sold out." : ""}`),
      d.pendingCreator !== ZERO ? h("p.pl-drop-hint", `🤝 Hand-over pending to ${who(d.pendingCreator)}: they must accept.`) : null,
    );
  });
  const acceptAs = (i) => async () => sendAs("DropFacet", "dropAcceptCreator", [await need()], { from: C.accounts[i], label: `${nm(i)} accepts a collection` });
  return tools(station({
    icon: "💰",
    title: "The till",
    desc: "The creator's proceeds wait here until the sale is Closed or sold out. The platform fee goes to the treasury in the same withdrawal.",
    children: [purse, picker],
    actions: [
      verb("Empty the till", creatorTip("dropWithdraw: pays the creator's share now and the platform fee to the treasury (while Closed or sold out)."), async () => sendAs("DropFacet", "dropWithdraw", [await need()], { label: "Withdraw drop proceeds" }), {
        icon: "💰", kind: "gold", fn: "DropFacet.dropWithdraw", xp: 25, sound: "cashout", done: "Proceeds withdrawn", fly: { icon: "🪙", to: "#hud-send", count: 10 },
        after: (r) => {
          const e = eventOf(r, "DropWithdrawn");
          if (e) floatText(document.querySelector("#hud-send") ?? document.body, `+ proceeds`, { kind: "gain", big: true });
        },
      }),
      verb("Hand it over", creatorTip("dropTransferCreator: nominates the character picked as the new creator; they must accept."), async () => sendAs("DropFacet", "dropTransferCreator", [await need(), C.accounts[to]], { label: "Hand over a collection" }), { icon: "🤝", kind: "ghost", fn: "DropFacet.dropTransferCreator", xp: 10, done: "Hand-over offered" }),
      verb("They accept", "The character picked calls dropAcceptCreator from their own account: they become the creator, with the proceeds and royalties (only the nominee may)", () => acceptAs(to)(), { icon: "✍️", kind: "ghost", fn: "DropFacet.dropAcceptCreator", xp: 10, done: "Hand-over accepted" }),
      verb("Accept it myself", "dropAcceptCreator from your account: works when a collection was handed to you", () => acceptAs(meIdx())(), { icon: "🙋", kind: "ghost", fn: "DropFacet.dropAcceptCreator", xp: 10, done: "You are the creator" }),
      verb("Cancel the sale", creatorTip("dropCancel: cancels the collection, only before its first mint."), async () => sendAs("DropFacet", "dropCancel", [await need()], { label: "Cancel a collection" }), { icon: "⛔", kind: "danger", fn: "DropFacet.dropCancel", xp: 10, sound: "error", done: "Sale canceled" }),
    ],
  }));
}

// --- the curator's desk (owner) ------------------------------------------------------------------------
function curator() {
  const fee = h("input", { type: "number", min: 0, max: 10, step: "any", value: "5", "aria-label": "Platform fee in percent", "data-tip": "Platform fee for collections launched from now on, in percent (at most 10%)" });
  const books = live(async () => {
    const [c, esc] = await Promise.all([view("DropViewFacet", "dropConfig"), view("DropViewFacet", "dropEscrow")]);
    return h(
      "div.stack",
      h("div.pl-drop-purse", stat({ label: "Platform fee", value: pct(c.platformFeeBps), icon: "🏛️", tip: `dropConfig: at most ${pct(c.maxPlatformFeeBps)}` }), stat({ label: "Escrow holds", value: `${fmtAmount(esc.escrowedSend, 18, 0)} SEND`, icon: "🔐", kind: "ice", tip: `dropEscrow: plus ${fmtCur(esc.escrowedEth, TOKEN.ETH, 4)}, held by ${who(esc.account)}` })),
      h("small.mute", { "data-tip": "dropConfig: the gallery's fixed limits" }, `Limits: ${c.maxSupply} per collection, ${c.maxMintPerTx} per mint, price at most ${fmtAmount(c.maxMintPriceEth, 18, 0)} ETH or ${fmtAmount(c.maxMintPriceSend, 18, 0)} SEND, royalty at most ${pct(c.maxRoyaltyBps)}.`),
    );
  });
  return station({
    icon: "🏛️",
    title: "The curator's desk",
    desc: "The diamond's owner sets the platform fee new collections are launched with. Collections already on the wall keep theirs.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused by the diamond" }],
    children: [books, h("label.field", "Platform fee (%)", fee)],
    actions: [verb("Set the platform fee", "dropSetPlatformFee: the fee for collections launched from now on. Only the diamond's owner may; anyone else is refused (NotContractOwner).", () => sendAs("DropAdminFacet", "dropSetPlatformFee", [bps(fee, "Platform fee", 1000)], { label: "Set the platform fee" }), { icon: "🏛️", kind: "ghost", fn: "DropAdminFacet.dropSetPlatformFee", xp: 10, done: "Platform fee set" })],
  });
}

// --- the collector's book ----------------------------------------------------------------------------
function book() {
  const body = live(async () => {
    const [mineC, mineM] = await Promise.all([view("DropViewFacet", "dropCollectionsOf", [me()]), view("DropViewFacet", "dropMintsOf", [me()])]);
    const id = await pick();
    const [curi, t] = await Promise.all([id === null ? "" : view("DropViewFacet", "dropContractURI", [id]), now()]);
    const d = id === null ? null : await view("DropViewFacet", "dropAt", [id]);
    return h(
      "div.stack",
      rewards([
        { icon: "🚀", text: `You launched ${mineC.length}${mineC.length ? ` (#${[...mineC].join(", #")})` : ""}`, kind: mineC.length ? "green" : "" },
        { icon: "📦", text: `${mineM.length} pack${mineM.length === 1 ? "" : "s"} opened`, kind: mineM.length ? "ice" : "" },
      ]),
      d ? h("small.mute", { "data-tip": "dropContractURI: the collection's own metadata" }, `📇 ${d.name}'s collection URI: ${curi || "(none)"}`) : null,
      d ? h("small.mute", { "data-tip": "dropAt.createdAt, against the chain's clock" }, `🕰️ ${d.name} launched ${ago(t - Number(d.createdAt))} ago (chain time)`) : null,
    );
  });
  return station({ icon: "📒", title: "The collector's book", desc: "What you launched (dropCollectionsOf) and every pack you opened (dropMintsOf).", children: [body] });
}
