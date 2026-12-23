// Season Hall (Send Town, the hub): Sendy's Universe seasons, played (contracts/seasons/SEASONS.md).
//   The season pass      first in view: the season, its week and your XP; then one strip of tabs. ⭐ For you: what is ready
//                        to claim (newest first), what comes next (by the XP it asks) and your latest claims. Then each
//                        of the 13 weeks and the crowns, one press away. Its foot claims everything that is ready
//   Your items           every item you hold and where it is (a wallet, or your Send ID's vault): move it to your
//                        wallet, sell it at the Marketplace, or send it to a friend
//   Your look            four slots: wear any item you hold, claimed or bought, or take it off (what the 3D world shows)
//   Challenges           each reads a real view of the realm for you: met ones first, one press claims its season XP, once a season
//   The board            the season's top 25, live, and your own standing
//   Crowns and the pot   once a season ends, its top 25 claim their crown and their share of the SEND pot
//   The archive          any season's facts, any item by id, anyone's items and look, the rules, the challenges, the pot
//   👑 Owner's desk      the calendar, the item curve, challenges, the pot; and the diamond's own credit hook
// Season XP is every XP award (the points module credits it by self-call) plus challenges. Each claim
// mints one ledger item (kind 9) to the claiming wallet, the Send ID's first linked wallet when relayed, or its
// vault when it has no wallet; it trades like any ledger item and whoever holds one may wear it. Each Send ID
// claims each item once. The pot is real SEND, the owner's.
import { C, NET, getAddress, iface, makeId, parseUnits, rpc } from "../../chain.js";
import { G, me, sendAs, view } from "../../game.js";
import { players } from "../../house.js";
import { P } from "../../state.js";
import { clear, h } from "../../ui.js";
import { fmtSend, isOwner, now, refuse, eventOf } from "../../screens/kit.js";
import { burst, floatText, reveal } from "../../engine/juice.js";
import { reducedMotion } from "../../engine/loop.js";
import { keepPlace } from "../../engine/placekit.js";
import { countdown, grid, meter, rewards, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { RH, onRh, rhAct, rhJoined, rhSignedIn } from "../../sendrh/rh.js";
import { rhPictures, withRhFace } from "../../sendrh/face.js";
import { LOCATIONS, placeOf } from "../../engine/locations.js";
import { chipBtn, dateOf, fold, isAddr, live, needJoin, rhAvatars, rhBar, rhNames, rhNow, resolveAccount, sameAddr, short, timeOf } from "./idoffice.js";
import { fmtN as int } from "../../engine/fmt.js";
import { num as n } from "../../helpers.js";

const DAY = 86400;
const WEEKS = 13;
// the crowns: week 13's idx 255 gold (#1), 254 silver (#2–3), 253 bronze (#4–10), 252 laurel (#11–25)
const CROWN_MIN = 252;
const isCrownIdx = (idx) => idx >= CROWN_MIN;
const crownTierOf = (idx) => 256 - idx;
const SLOTS = ["head", "face", "back", "trail"]; // Season Hall's own items: the Send ID's look (seasonEquip)
const SLOT_LABEL = ["head", "eyes", "back", "trail"]; // (its face items are eyewear: a Sendling wears them in its eyes slot)
const SLOT_ICON = ["🎩", "🕶️", "🎒", "✨"];
// idx 4–9: a Sendling wardrobe piece each week (LibSeasonWardrobe: seasonPieces names the wardrobe type it mints); idx
// 10: a pair of shoes each week (module shoeSlot: seasonShoes names it, seasonClaimShoes claims it)
const PIECES = ["body", "face", "left hand", "right hand", "pet", "vehicle wrap", "feet"];
const PIECE_ICON = ["👕", "🥸", "🤚", "✋", "🐾", "🛞", "👟"];
const SHOES = 10;
const slotName = (idx) => (idx < 4 ? SLOT_LABEL[idx] : PIECES[idx - 4]) ?? "item";
const RARITY = ["", "common", "uncommon", "rare", "epic", "legendary"];
const CROWNS = { 1: ["🥇", "Gold Crown"], 2: ["🥈", "Silver Crown"], 3: ["🥉", "Bronze Crown"], 4: ["🌿", "Laurel Crown"] };
const REGION_ICON = { forge: "💎", kingdom: "🏰", valley: "🌾", frontier: "🤠", town: "🏙️", world: "🌊" };
/** Where each challenge is done (the seed's keys, and a season catalogue's own): the "Go →" next to it. */
const GO = { bank: "ledger", hero: "hero", gem: "quest", lp: "amm", vesend: "staking", vault: "lockVault", restake: "restaking", avatar: "idoffice", post: "wall", checkin: "power", ghost: "ghosts", ghosts10: "ghosts", community: "halls", call: "calls", squad: "squads", level: "power", sergeant: "power" };
// challenge modes (LibSeasons): the Send ID (else the wallet), a second argument, follow the result's offset
const ARG_ACCOUNT = 1;
const ARG_EXTRA = 2;
const READ_DEREF = 4;

export const hasSeasons = () => Boolean(P.world?.modules?.season);
/** Season items' ledger kind (LibLedger.KIND_SEASON): a claim mints one token of `makeId(9, itemId)`. */
export const KIND_SEASON = 9;
export const ledgerIdOf = (id) => makeId(KIND_SEASON, BigInt(id));
/** The Marketplace's hand-off: "Sell" leaves the item's ledger id here, and the Marketplace picks it. */
export const bazaarOffer = { id: null };
export const itemId = (season, week, idx) => (Number(season) << 16) | (Number(week) << 8) | Number(idx);
export const splitId = (id) => ({ season: Number(BigInt(id) >> 16n), week: Number((BigInt(id) >> 8n) & 0xffn), idx: Number(BigInt(id) & 0xffn) });
/** Season XP an item needs under a season's rules: the chain's own curve (LibSeasons.xpNeeded). */
export const xpNeed = (r, week, idx) => {
  const w = week - 1;
  return Math.floor((n(r.dayXp) * (n(r.firstDays100) + n(r.weekDays100) * w + n(r.weekSqDays100) * w * w + n(r.idxDays100) * idx)) / 100);
};
const dayOf = (t) => new Date(Number(t) * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const rarityOf = (week) => RARITY[Math.min(5, Math.floor((week - 1) / 3) + 1)];
/** A challenge's number: SEND-sized minimums (over 10^12) read as SEND, everything else as a count. */
const amt = (v, min) => (n(min) > 1e12 ? fmtSend(v, 0) : int(v));
// --- the catalogue: names and art live off-chain, in public/meta/seasons/<n>.json, by item id -----------------
// meta/seasons/index.json lists the seasons that have one, so a season still without its catalogue fetches nothing.
let catalogIndex = null;
const catalogs = new Map();
export async function catalog(season) {
  catalogIndex ??= fetch("meta/seasons/index.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  if (!catalogs.has(season)) catalogs.set(season, catalogIndex.then((ix) => (ix.seasons?.[String(season)] ? fetch(`meta/seasons/${season}.json`).then((r) => (r.ok ? r.json() : null)) : null)).catch(() => null));
  return catalogs.get(season);
}
/** An item's catalogue entry, or a plain stand-in when the season has no catalogue yet. */
export function itemInfo(cat, id) {
  const { week, idx } = splitId(id);
  const e = cat?.items?.[String(id)];
  if (isCrownIdx(idx)) {
    const [icon, name] = CROWNS[crownTierOf(idx)] ?? ["👑", "Season crown"];
    return { name: e?.name ?? name, key: e?.key ?? null, slot: 0, icon: e?.icon ?? null, emoji: icon, rarity: "legendary", level: e?.level ?? 155 - 5 * crownTierOf(idx), description: e?.description ?? "A crown for the season's top 25." };
  }
  return { name: e?.name ?? `Week ${week} ${slotName(idx)}`, key: e?.key ?? null, slot: idx, icon: e?.icon ?? null, emoji: (idx < 4 ? SLOT_ICON[idx] : PIECE_ICON[idx - 4]) ?? "✨", rarity: e?.rarity ?? rarityOf(week), level: e?.level ?? 10 * week + idx, description: e?.description ?? "" };
}
// --- Season Hall's wardrobe pieces: the wardrobe catalogue's names and pictures (models/wardrobe/manifest.json) ---
let wardrobeItems = null;
const wardrobeDrawn = () => (wardrobeItems ??= fetch("models/wardrobe/manifest.json").then((r) => (r.ok ? r.json() : {})).then((m) => m.items ?? {}).catch(() => ({})));
/** A week's wardrobe piece (item idx 4–9, wardrobe type `typeId`) as itemInfo gives an item: its own name and picture. */
async function pieceInfo(id, typeId) {
  const { week, idx } = splitId(id);
  const w = (await wardrobeDrawn())[String(typeId)];
  const base = itemInfo(null, id);
  return { ...base, name: w?.name ?? base.name, src: w?.icon ?? null, typeId, piece: true, description: `A wardrobe piece for your Sendling's ${slotName(idx)}: claim it here, wear it at the Fitting Room in Sendling Gardens. Week ${week}.` };
}

/**
 * The item icons the asset manifest lists (models/meta/manifest.json, items[key].icon: UNIVERSE.md §3), read
 * once: an icon is only asked for once the characters' factory has drawn it, so a world without the art
 * shows the slot's emoji and fetches nothing.
 */
let manifestItems = null;
const shownIcons = new Map(); // an item's picture, once it has loaded on this page: key or address → address
const itemsDrawn = () => (manifestItems ??= fetch("models/meta/manifest.json").then((r) => (r.ok ? r.json() : {})).then((m) => m.items ?? {}).catch(() => ({})));
/** The 128 px icon the manifest lists for an item (`items[info.key].icon`), or null while it isn't drawn. */
export const manifestIcon = async (info) => (info?.key ? ((await itemsDrawn())[info.key]?.icon ?? null) : null);
/**
 * The item's icon: its 128 px picture once it's drawn, else its slot's emoji. The picture goes into the page at
 * once, unseen over the emoji, and takes its place when it has loaded: a lazy image loads only once it is laid
 * out near the screen, and one kept out of the page never did on narrow screens (phones showed only emoji).
 */
export function icon(info, size = 44) {
  // (a picture this page has shown already goes straight in: a redraw never flashes the emoji first)
  const known = shownIcons.get(info.src ?? info.key);
  if (known) return h("span.pl-season-ico", { "aria-hidden": "true" }, h("img", { src: known, alt: "", width: size, height: size }));
  const span = h("span.pl-season-ico", { "aria-hidden": "true" }, info.emoji);
  (info.src ? Promise.resolve(info.src) : manifestIcon(info)).then((src) => {
    if (!src) return;
    const img = h("img", { src, alt: "", width: size, height: size, loading: "lazy", decoding: "async" });
    span.style.position = "relative";
    img.style.cssText = "position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);opacity:0;pointer-events:none";
    img.addEventListener("load", () => {
      shownIcons.set(info.src ?? info.key, src);
      img.style.cssText = "";
      span.style.position = "";
      span.replaceChildren(img);
    });
    span.append(img);
  });
  return span;
}

// --- reads ------------------------------------------------------------------------------------------------------
/** One view per argument list, as JSON-RPC batches of at most 50 (falls back to one call each). */
async function viewMany(contract, fn, argsList) {
  const ai = iface(contract);
  const out = [];
  for (let at = 0; at < argsList.length; at += 50) {
    const part = argsList.slice(at, at + 50);
    const body = part.map((args, i) => ({ jsonrpc: "2.0", id: i + 1, method: "eth_call", params: [{ from: me(), to: G.diamond, data: ai.encodeFunctionData(fn, args) }, NET.testnet ? "latest" : "pending"] }));
    try {
      const res = await (await fetch(NET.rpcPath, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
      if (!Array.isArray(res)) throw new Error("no batch");
      const byId = new Map(res.map((r) => [r.id, r]));
      out.push(...part.map((_, i) => {
        const r = byId.get(i + 1);
        if (!r || r.error) throw new Error(r?.error?.message ?? "missing answer");
        return ai.decodeFunctionResult(fn, r.result)[0];
      }));
    } catch {
      out.push(...(await Promise.all(part.map((args) => view(contract, fn, args)))));
    }
  }
  return out;
}

/** The seasons that may hold items now: the running one and up to eleven before it, newest first. */
const seasonsUpTo = (cur) => Array.from({ length: Math.min(cur, 12) }, (_, i) => cur - i).filter((k) => k > 0);

/** Every item a Send ID holds or claimed (seasonHoldingsOf, season by season), with its catalogue entry. */
async function holdingsOf(account, cur) {
  const rows = (await Promise.all(seasonsUpTo(cur).map((k) => view("SeasonsViewFacet", "seasonHoldingsOf", [BigInt(account), BigInt(k)])))).flat();
  return Promise.all(rows.map(async (r) => ({ id: n(r.itemId), lid: BigInt(r.ledgerId), inVault: BigInt(r.inVault), inWallets: BigInt(r.inWallets), wallet: r.wallet, claimed: r.claimed, info: itemInfo(await catalog(splitId(r.itemId).season), r.itemId) })));
}

/** The wallet a vault item goes to: the one playing now when it is linked to the Send ID, else its first. */
async function linkedWallet() {
  const ws = await view("RhAccountsViewFacet", "rhAccountWallets", [BigInt(RH.account)]);
  return ws.find((w) => sameAddr(w, me())) ?? ws[0] ?? null;
}

/** A friend's wallet from what the player typed: an address as it is; a Send ID or @handle, its first linked wallet. */
async function friendWallet(input) {
  const s = String(input ?? "").trim();
  if (!s) throw refuse("Who to? Type a wallet address, an @handle or a Send ID.");
  if (isAddr(s)) return getAddress(s);
  const id = await resolveAccount(s);
  if (!id) throw refuse(`No Send ID answers to “${s}”.`);
  const ws = await view("RhAccountsViewFacet", "rhAccountWallets", [BigInt(id)]);
  if (!ws.length) throw refuse(`Send ID #${id} has no wallet linked yet, so there is nowhere to send it.`);
  return ws[0];
}

/** Refuses unless the wallet playing now holds the item (selling and sending are that wallet's own moves). */
async function needInHand(it) {
  const mine = await view("LedgerFacet", "balanceOf", [me(), it.lid]);
  if (mine > 0n) return mine;
  if (it.inVault > 0n) throw refuse(`${it.info.name} is in your Send ID's vault: move it to your wallet first.`);
  if (it.inWallets > 0n) throw refuse(`${it.info.name} is in your other wallet ${short(it.wallet)}: play as that wallet to sell or send it.`);
  throw refuse(`You don't hold ${it.info.name} any more.`);
}

/** The season right now, its facts and the player's state in it (one read of each). */
async function seasonState(season) {
  const [s, w, start, end] = await view("SeasonsViewFacet", "seasonNow");
  const current = n(s);
  const shown = season ?? current;
  const out = { current, week: n(w), start: n(start), end: n(end), season: shown, t: await now() };
  if (!shown) return out;
  out.info = await view("SeasonsViewFacet", "seasonInfo", [BigInt(shown)]);
  out.rules = out.info.rules;
  out.cat = await catalog(shown);
  // its wardrobe pieces, week by week (an older Season Hall has none: its weeks stop at idx 3)
  const pieces = await view("SeasonsViewFacet", "seasonPieces", [BigInt(shown)]).catch(() => null);
  out.pieces = pieces ? await Promise.all([...pieces].map((row, w) => Promise.all([...row].map((t, k) => (n(t) ? pieceInfo(itemId(shown, w + 1, 4 + k), n(t)) : null))))) : null;
  // its shoes, a pair a week (a world without the shoe slot has none)
  const shoes = await view("ShoeSlotViewFacet", "seasonShoes", [BigInt(shown)]).catch(() => null);
  out.shoes = shoes ? await Promise.all([...shoes].map((t, w) => (n(t) ? pieceInfo(itemId(shown, w + 1, SHOES), n(t)) : null))) : null;
  if (RH.account) {
    const id = BigInt(RH.account);
    const [xp, owned, standing, shod] = await Promise.all([
      view("SeasonsViewFacet", "seasonXp", [BigInt(shown), id]),
      view("SeasonsViewFacet", "seasonItemsOf", [id, BigInt(shown)]),
      view("SeasonsViewFacet", "seasonStandingOf", [BigInt(shown), id]),
      out.shoes ? view("ShoeSlotViewFacet", "seasonShoesClaimed", [id, BigInt(shown)]).catch(() => 0n) : 0n,
    ]);
    out.xp = n(xp);
    out.owned = new Set([...owned].map((x) => n(x)));
    for (let w = 1; w <= WEEKS; w++) if ((BigInt(shod) >> BigInt(w - 1)) & 1n) out.owned.add(itemId(shown, w, SHOES));
    out.standing = standing;
  } else {
    out.xp = 0;
    out.owned = new Set();
  }
  return out;
}

/** Each item of a season with its state for the player: owned (claimed) | claimable | short | soon | closed. */
function itemsOf(st) {
  const r = st.rules;
  const per = n(r.itemsPerWeek);
  const start = n(st.info.start);
  const closes = n(st.info.claimsCloseAt);
  const list = [];
  for (let week = 1; week <= WEEKS; week++) {
    for (let idx = 0; idx < per; idx++) {
      const id = itemId(st.season, week, idx);
      // idx 4–9: the wardrobe piece the week names, if any (none named: no such item)
      const piece = idx >= 4 ? (st.pieces?.[week - 1]?.[idx - 4] ?? null) : null;
      if (idx >= 4 && !piece) continue;
      const opens = start + (week - 1) * 7 * DAY;
      const need = xpNeed(r, week, idx);
      const state = st.owned.has(id) ? "owned" : st.t >= closes ? "closed" : st.t < opens ? "soon" : st.xp >= need ? "claimable" : "short";
      list.push({ id, week, idx, opens, need, state, info: piece ?? itemInfo(st.cat, id) });
    }
    // the week's shoes (idx 10), if it names a pair
    const pair = st.shoes?.[week - 1];
    if (pair) {
      const id = itemId(st.season, week, SHOES);
      const opens = start + (week - 1) * 7 * DAY;
      const need = xpNeed(r, week, SHOES);
      const state = st.owned.has(id) ? "owned" : st.t >= closes ? "closed" : st.t < opens ? "soon" : st.xp >= need ? "claimable" : "short";
      list.push({ id, week, idx: SHOES, opens, need, state, info: pair });
    }
  }
  return list;
}

export default {
  hostWho: "sendy",
  host: () => (rhJoined() ? "Season Hall! Every bit of XP you earn counts as season XP too. Claim this week's items, then go win the challenges." : "Seasons need a Send ID: get one at the ID Office, then everything you do in Sendy Universe counts here."),
  intro: [
    { who: "sendy", text: "Welcome to Season Hall, right in the heart of town. A season runs 90 days, thirteen weeks, and then the next one starts on its own." },
    { who: "sendy", text: "Every XP you earn anywhere also counts as season XP, and the challenges board pays XP for things you do all over Sendy Universe." },
    { act: "point", text: "Each week up to eleven items open: hats, eyewear, back gear and trails, plus a wardrobe piece for each of your Sendling's other slots: body, face (masks, beards, paint and more: never eyewear), both hands, pet and Vehicle wrap, and a pair of shoes. The later the week, the better the item. Each Send ID claims each item once, and what you claim is yours: wear it, keep it, send it to a friend or sell it at the Marketplace." },
  ],

  async ready() {
    if (!hasSeasons() || !RH.account) return null;
    const st = await seasonState().catch(() => null);
    if (!st?.season) return null;
    const claimable = itemsOf(st).filter((i) => i.state === "claimable").length;
    if (claimable) return { count: claimable, text: claimable === 1 ? "A season item is ready to claim" : `${claimable} season items are ready to claim` };
    return null;
  },

  play(root, ctx) {
    useCss("css/play/idoffice.css");
    useCss("css/play/season.css");
    const cleanups = [];
    if (!hasSeasons()) {
      root.append(h("p.dim", "This world's diamond has no Season Hall module."));
      return;
    }
    const pick = { season: null }; // the season the pass, the board and the crowns show (null: the one running now)
    const F = {}; // what the stations tell the pass's foot: a crown or pot share waiting, challenges met
    const s = {
      pass: passStation(ctx, pick, F),
      challenges: challengeStation(ctx, F),
      stash: stashStation(ctx),
      look: lookStation(ctx),
      board: boardStation(ctx, pick),
      crowns: crownStation(ctx, pick, F),
      archive: archiveStation(),
    };
    s.pass.classList?.add("pl-season-pass");
    F.stations = s;
    root.append(
      signInBar(ctx, cleanups),
      seasonPicker(pick, () => G.refreshers.forEach((fn) => fn())),
      grid(...Object.values(s)),
      fold("👑 Owner's desk", isOwner() ? "you hold the crown: the calendar, the curve, challenges and the pot" : "only the diamond's owner may pull these; anyone may look", "Season Hall's owner-only levers. Anyone may try; the contract refuses everyone but the diamond's owner.", genesisDesk(), rulesDesk(), challengeDesk(), potDesk(), creditHook()),
    );
    cleanups.push(onRh(() => F.redraw?.()));
    return () => cleanups.forEach((f) => f());
  },
};

/** The Send ID bar (idoffice.js rhBar), only while it has something to ask: signed in, the pass gets its room. */
function signInBar(ctx, cleanups) {
  const el = rhBar(ctx, cleanups);
  const fit = () => (el.hidden = rhSignedIn());
  fit();
  cleanups.push(onRh(fit));
  return el;
}

/** Chips to look at an earlier season (its items stay claimable 14 days after it ends; crowns and the pot after it). */
function seasonPicker(pick, redraw) {
  const el = live(async () => {
    const [s] = await view("SeasonsViewFacet", "seasonNow");
    const cur = n(s);
    el.hidden = cur <= 1; // (the first season: nothing to pick between)
    if (cur <= 1) return [];
    const chips = [];
    for (let k = Math.max(1, cur - 5); k <= cur; k++) {
      const on = (pick.season ?? cur) === k;
      chips.push(h("button.chip.btnlike", { type: "button", "aria-pressed": String(on), "data-tip": k === cur ? `Season ${k}: the one running now` : `Season ${k}: its items, board, crowns and pot`, onclick: () => { pick.season = k === cur ? null : k; redraw(); } }, k === cur ? `▶ Season ${k} (now)` : `Season ${k}`));
    }
    return h("div.pl-season-picker", h("small.dim", "Show:"), chips);
  });
  el.hidden = true;
  return el;
}

// --- the season pass ---------------------------------------------------------------------------------------------
const YOU = "you"; // the pass's first tab; the others are the weeks, 1 to 13, and the crowns
const CROWN = "crown";
const LIST = 5; // the rows a "For you" list shows before its "Show all"
const CLAIM_MAX = 20; // the claims one press of "Claim all" sends (the relay takes 30 moves in ten minutes: game/sendrh/glue.mjs)

/** What a Send ID claimed in a season, newest claim first: the chain's claim events, else the latest weeks first. */
async function claimsNewestFirst(owned) {
  const late = [...owned].sort((a, b) => b - a);
  if (late.length < 2) return late;
  try {
    const ai = iface("SeasonsFacet");
    const kinds = ["SeasonItemClaimed", "SeasonPieceDelivered"].map((e) => ai.getEvent(e)?.topicHash).filter(Boolean);
    const from = "0x" + (NET.testnet ? n(C.manifest?.startBlock) : 0).toString(16);
    const logs = await rpc("eth_getLogs", [{ address: G.diamond, fromBlock: from, toBlock: "latest", topics: [kinds, "0x" + BigInt(RH.account).toString(16).padStart(64, "0")] }]);
    const order = [...new Set(logs.map((l) => Number(BigInt(l.topics[2]))).reverse())].filter((id) => owned.has(id));
    return [...order, ...late.filter((id) => !order.includes(id))];
  } catch {
    return late;
  }
}

/** Claims one item of the pass: checks it first in plain words, then sends it (relayed when signed in, no pop-up). */
async function sendClaim(season, it) {
  if (!rhJoined()) throw refuse("Join first: season items are claimed by a Send ID.");
  const id = BigInt(it.id);
  const me_ = BigInt(RH.account);
  const shoes = it.idx === SHOES;
  const [xp, had, item] = await Promise.all([
    view("SeasonsViewFacet", "seasonXp", [BigInt(season), me_]),
    shoes ? view("ShoeSlotViewFacet", "seasonShoesClaimed", [me_, BigInt(season)]).then((bits) => Boolean((BigInt(bits) >> BigInt(it.week - 1)) & 1n)) : view("SeasonsViewFacet", "seasonClaimed", [me_, id]),
    shoes ? null : view("SeasonsViewFacet", "seasonItem", [id]),
  ]);
  const opens = item ? n(item[6]) : it.opens;
  const need = item ? n(item[7]) : it.need;
  if (had) throw refuse(`Your Send ID claimed ${it.info.name} already: each claims each item once.`);
  if ((await now()) < opens) throw refuse(`Week ${it.week} opens ${timeOf(opens)}.`);
  if (n(xp) < need) throw refuse(`${it.info.name} needs ${int(need)} season XP; you have ${int(xp)}. Earn XP anywhere, or win a challenge.`);
  return shoes ? rhAct("ShoeSlotFacet", "seasonClaimShoes", [id], { label: `👟 ${it.info.name}` }) : rhAct("SeasonsFacet", "seasonClaimItem", [id], { label: `🎁 ${it.info.name}` });
}
const CLAIM_FNS = ["SeasonsFacet.seasonClaimItem", "ShoeSlotFacet.seasonClaimShoes"];
const wearHint = (it) => (it.idx === SHOES || it.info.piece ? "Put it on your Sendling in its wardrobe." : "Wear it under Your look, or sell it at the Marketplace.");
const partOf = (it) => (isCrownIdx(it.idx) ? "crown" : slotName(it.idx));
const openWardrobe = () => import("../../meta/sendlings/index.js").then((m) => m.openSendling("dress"));

/**
 * The pass, first in view at Season Hall: the season and your XP, one strip of tabs, and what the chosen tab holds.
 * It opens on ⭐ For you (ready to claim, up next, latest claims); each week is one press away, the running one marked.
 * Nothing here scrolls inside anything else, and the 15 s tick repaints only when something changed.
 */
function passStation(ctx, pick, F) {
  const top = h("div.pl-season-top");
  const strip = h("div.pl-season-strip", { role: "tablist", "aria-label": "The season pass: yours, then week by week", onkeydown: walk });
  const panel = h("div.pl-season-panel", { id: "pl-season-panel", role: "tabpanel" });
  const box = h("div.pl-season-box", top, strip, panel);
  const lead = h("div.station-actions.pl-season-lead"); // (the station's own foot: placekit.js keeps it in view)
  const opened = new Set(); // the "For you" lists shown whole
  let st = null;
  let items = [];
  let claims = [];
  let sel = null;
  let seen = "";
  let led = null;
  let claiming = false;

  // the reads: this part of the page is empty unless a read fails (then it says so, above what was on show)
  const probe = live(async () => {
    await rhNow();
    const next = await seasonState(pick.season);
    const won = next.season && next.owned.size ? await claimsNewestFirst(next.owned) : [];
    if (claiming) return []; // (a run of claims paints once, at its end)
    st = next;
    items = st.season ? itemsOf(st) : [];
    claims = won;
    const sig = JSON.stringify([st.season, st.current, st.week, st.xp, claims, n(st.standing?.rank), Boolean(st.standing?.crownClaimed), RH.account, rhSignedIn(), items.map((i) => i.state).join()]);
    if (sig !== seen) {
      seen = sig;
      paint();
    }
    return [];
  });
  const redraw = () => probe.redraw();
  F.redraw = redraw;
  F.lead = () => paintLead();

  function paint() {
    const back = keepPlace(box);
    if (!st.season) {
      clear(top, h("div.stack", h("p.pl-season-big", "The first season hasn't started yet."), h("div.row", countdown(st.start, { prefix: "Season 1 starts in", ready: "🏁 Season 1 is on!", tip: "seasonNow(): before genesis it answers season 0 and genesis as its start", onReady: redraw }))));
      clear(strip);
      clear(panel);
      strip.hidden = true;
      return paintLead();
    }
    strip.hidden = false;
    const first = sel == null;
    if (first || (sel === YOU && !rhJoined())) sel = rhJoined() ? YOU : st.season === st.current ? st.week : 1;
    paintTop();
    paintStrip();
    paintPanel();
    paintLead();
    if (first) setTimeout(centre, 60);
    back?.();
  }

  // the season, its clock and your XP
  function paintTop() {
    const on = st.season === st.current;
    const end = n(st.info.end);
    const closes = n(st.info.claimsCloseAt);
    const ahead = items.filter((i) => i.state !== "owned" && i.need > st.xp).sort((a, b) => a.need - b.need)[0];
    const rank = n(st.standing?.rank);
    const mine = items.filter((i) => i.state === "owned").length;
    clear(
      top,
      h(
        "div.pl-season-when",
        h("div.pl-season-title.display", { "data-tip": "seasonNow(): the season running now and its week (1 to 13)" }, `Season ${st.season}${st.cat?.name ? `: ${st.cat.name}` : ""}`),
        h(
          "div.row",
          on ? h("span.chip.gold", { "data-tip": "seasonInfo(...).week" }, `Week ${st.week} of ${WEEKS}`) : h("span.chip", st.t >= end ? "Ended" : "Not started"),
          on && st.week < WEEKS ? countdown(n(st.info.start) + st.week * 7 * DAY, { prefix: `Week ${st.week + 1} in`, ready: "A new week is open!", tip: `Week ${st.week + 1} opens its items then`, onReady: redraw }) : null,
          on ? h("span.pl-season-ends", countdown(end, { prefix: "Season ends in", ready: "Season over", tip: "90 days after it started; the next season starts at once", onReady: redraw })) : null,
          st.t >= end && st.t < closes ? h("b.pl-season-warn", `⏳ Its items stay claimable until ${timeOf(closes)}`) : null,
        ),
      ),
      rhJoined()
        ? h(
            "div.pl-season-mine",
            h("div.pl-season-xp", { "data-tip": "Every XP you earn anywhere is season XP too" }, h("b.display", int(st.xp)), h("small", " season XP"), h("span.pl-season-facts", `🎁 ${mine} of ${items.length}`, rank ? ` · 🏆 #${rank}` : "")),
            ahead ? meter({ label: `Next: ${ahead.info.name}`, value: st.xp, max: Math.max(1, ahead.need), kind: "xp", text: `${int(ahead.need - st.xp)} XP to go`, tip: `${ahead.info.name} (week ${ahead.week}) asks ${int(ahead.need)} season XP` }) : h("p.good", "✨ Your XP reaches every item of this season."),
          )
        : needJoin(ctx, "Season XP", { big: true }),
    );
  }

  // the tabs: yours, the 13 weeks, the crowns
  function paintStrip() {
    const tab = (id, big, small, cls, tip, ready = 0) =>
      h(
        `button.pl-season-tab${cls}`,
        { type: "button", role: "tab", id: `pl-season-tab-${id}`, "data-tab": String(id), "aria-selected": String(id === sel), "aria-controls": "pl-season-panel", tabindex: id === sel ? "0" : "-1", "data-tip": tip, onclick: () => select(id) },
        h("b", big),
        h("small", small),
        ready ? h("i.pl-season-count", { "aria-label": `${ready} ready to claim` }, String(ready)) : null,
      );
    const tabs = [];
    if (rhJoined()) tabs.push(tab(YOU, "⭐", "For you", ".is-you", "What's ready to claim, what comes next and your latest claims", items.filter((i) => i.state === "claimable").length));
    for (let w = 1; w <= WEEKS; w++) {
      const its = items.filter((i) => i.week === w);
      const opens = n(st.info.start) + (w - 1) * 7 * DAY;
      const mine = its.filter((i) => i.state === "owned").length;
      const ready = its.filter((i) => i.state === "claimable").length;
      const running = st.season === st.current && st.week === w;
      const soon = st.t < opens;
      const whole = its.length > 0 && mine === its.length;
      const small = running ? "Now" : soon ? dayOf(opens) : whole ? "✓" : rhJoined() ? `${mine}/${its.length}` : "Open";
      tabs.push(tab(w, String(w), small, `.r-${rarityOf(w)}${running ? ".is-now" : ""}${soon ? ".is-soon" : ""}${whole ? ".is-whole" : ""}`, `Week ${w}${running ? ", open now" : soon ? `, opens ${timeOf(opens)}` : ""}: ${its.length} ${rarityOf(w)} items${mine ? `, ${mine} claimed` : ""}`, ready));
    }
    tabs.push(tab(CROWN, "👑", "Top 25", ".r-legendary", "The season's top 25 each claim a crown when it ends"));
    clear(strip, tabs);
  }
  function centre() {
    const b = [...strip.children].find((x) => x.dataset?.tab === String(sel));
    if (b) strip.scrollLeft = b.offsetLeft - (strip.clientWidth - b.offsetWidth) / 2;
  }
  function select(id, focus = false) {
    sel = id;
    for (const b of strip.children) {
      const on = b.dataset.tab === String(id);
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus({ preventScroll: true });
    }
    centre();
    paintPanel();
  }
  function walk(e) {
    const ids = [...strip.children].map((b) => b.dataset.tab);
    const i = ids.indexOf(String(sel));
    const to = e.key === "ArrowRight" ? (i + 1) % ids.length : e.key === "ArrowLeft" ? (i - 1 + ids.length) % ids.length : e.key === "Home" ? 0 : e.key === "End" ? ids.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    select(/^\d+$/.test(ids[to]) ? Number(ids[to]) : ids[to], true);
  }

  function paintPanel() {
    panel.setAttribute("aria-labelledby", `pl-season-tab-${sel}`);
    clear(panel, sel === YOU ? yours() : sel === CROWN ? crowns() : week(sel));
  }

  // ⭐ For you: ready (newest week first), up next (the XP you are nearest to, then what opens next), latest claims
  function yours() {
    const ready = items.filter((i) => i.state === "claimable").sort((a, b) => b.week - a.week || a.idx - b.idx);
    const short = items.filter((i) => i.state === "short").sort((a, b) => a.need - b.need);
    const soon = items.filter((i) => i.state === "soon").sort((a, b) => a.opens - b.opens || a.need - b.need);
    const late = Math.min(soon.length, Math.max(2, LIST - short.length));
    const next = [...short.slice(0, LIST - late), ...soon.slice(0, late)];
    const byId = new Map(items.map((i) => [i.id, i]));
    const got = claims.map((id) => byId.get(id) ?? { id, ...splitId(id), state: "owned", info: itemInfo(st.cat, id) });
    const on = st.season === st.current;
    return h(
      "div.pl-season-lists",
      list("ready", "🎁 Ready to claim", ready, (i) => row(i, claimVerb(i)), next[0]?.state === "short" ? `Nothing to claim right now. ${int(next[0].need - st.xp)} XP more gets you ${next[0].info.name}.` : "Nothing to claim right now."),
      list("next", "⏭️ Up next", next, (i) => (i.state === "short" ? row(i, h("span.pl-season-togo", h("b", int(i.need - st.xp)), " XP to go"), bar(i)) : row(i, countdown(i.opens, { prefix: "Opens in", ready: "Open!", tip: `Week ${i.week} opens ${timeOf(i.opens)}`, onReady: redraw }), h("small", st.xp >= i.need ? "✓ You have the XP" : `Asks ${int(i.need)} XP`))), st.t >= n(st.info.end) ? "This season is over." : "Nothing left: this season is all yours.", on && st.week < WEEKS ? chipBtn(`See week ${st.week + 1} →`, `Everything week ${st.week + 1} opens`, () => select(st.week + 1)) : null),
      list("got", "✅ Latest claims", got, (i) => row(i, null), "Your claims will show here, newest first.", got.length ? chipBtn("👕 Open my wardrobe", "My Sendling → 👕 Wardrobe: wear what you claimed", openWardrobe) : null),
    );
  }
  function list(key, title, rows, draw, empty, foot = null) {
    const whole = opened.has(key);
    const shown = whole ? rows : rows.slice(0, LIST);
    const more = rows.length > LIST ? chipBtn(whole ? "Show fewer" : `Show all ${rows.length}`, whole ? "Back to the first few" : "Every one of them, here", () => (whole ? opened.delete(key) : opened.add(key), paintPanel())) : null;
    return h(`section.pl-season-list.is-${key}`, { "aria-label": title.replace(/^\S+\s/, "") }, h("h4", title, key !== "next" && rows.length ? h("span.chip", { class: key === "ready" ? "gold" : "" }, String(rows.length)) : null), rows.length ? h("ul", shown.map(draw)) : h("p.dim", { "data-front": "" }, empty), more || foot ? h("div.row", more, foot) : null);
  }
  const row = (it, tail, under = null) => h(`li.pl-season-li.r-${it.info.rarity}.is-${it.state}`, { "data-tip": tipOf(it) }, icon(it.info, 44), h("div.pl-season-lt", h("b", it.info.name), h("small", `Week ${it.week} · ${partOf(it)}`), under), tail);
  const bar = (it) => h("span.pl-season-bar", h("i", { style: { width: `${Math.min(100, (100 * st.xp) / Math.max(1, it.need))}%` } }));
  const tipOf = (it) => `${it.info.name}: level ${it.info.level} ${it.info.rarity}, ${partOf(it)}. ${it.info.description} Item #${it.id}.`;

  // one week: all its items
  function week(w) {
    const its = items.filter((i) => i.week === w);
    const opens = n(st.info.start) + (w - 1) * 7 * DAY;
    const rar = rarityOf(w);
    return [
      h(
        "div.pl-season-ph",
        h("h4", `Week ${w}`),
        h(`span.chip.pl-season-rar.r-${rar}`, rar),
        st.t < opens ? countdown(opens, { prefix: "Opens in", ready: "Open!", tip: `Week ${w} opens ${timeOf(opens)} (seasonItem(id).releasedAt)`, onReady: redraw }) : st.season === st.current && st.week === w ? h("span.chip.green", "Open now") : null,
      ),
      its.length ? h("div.pl-season-row", its.map(card)) : h("p.dim", "This week has no items."),
    ];
  }
  function card(it) {
    const { info } = it;
    const foot =
      it.state === "owned" ? h("span.chip.green", { "data-tip": "Your Send ID claimed it (once per item); Your items says where it is now" }, "✓ Claimed")
      : it.state === "closed" ? h("span.chip", { "data-tip": "Claims close 14 days after the season ends" }, "Closed")
      : it.state === "claimable" ? claimVerb(it)
      : it.state === "soon" ? h("span.pl-season-togo", st.xp >= it.need && rhJoined() ? "✓ You have the XP" : "🔒 Not open yet")
      : h("span.pl-season-short", bar(it), h("small", `${int(it.need - st.xp)} XP to go`));
    // (the XP it asks, seasonItem(id).xpNeeded, on every card)
    return h(`div.pl-season-item.r-${info.rarity}.is-${it.state}`, { "data-tip": tipOf(it) }, icon(info, 56), h("b.pl-season-name", info.name), h("small.pl-season-lv", partOf(it), " · ", h("span", `${int(it.need)} XP`)), foot);
  }
  function crowns() {
    const sd = st.standing;
    return [
      h("div.pl-season-ph", h("h4", "The crowns"), sd?.crownClaimed ? h("span.chip.green", `✓ You hold its ${CROWNS[n(sd.crownTier)]?.[1] ?? "crown"}`) : n(sd?.rank) ? h("span.chip.gold", `You're #${n(sd.rank)} now`) : null),
      h("p.dim", "When the season ends, its top 25 players each claim a crown. Only real players win."),
      h("ul.pl-season-crowns", [["1", "#1"], ["2", "#2 and #3"], ["3", "#4 to #10"], ["4", "#11 to #25"]].map(([t, who]) => h("li.pl-season-li.r-legendary", h("span.pl-season-ico", { "aria-hidden": "true" }, CROWNS[t][0]), h("div.pl-season-lt", h("b", CROWNS[t][1]), h("small", who))))),
      h("div.row", chipBtn("🏆 See the board", "The season's top 25, live", () => show("board")), chipBtn("👑 Crowns and the pot", "Where the top 25 claim them when the season ends", () => show("crowns"))),
    ];
  }

  // the claims
  const claimVerb = (it) =>
    verb("Claim", `${it.idx === SHOES ? "seasonClaimShoes" : "seasonClaimItem"}(${it.id}): ${it.info.name}, level ${it.info.level}. Its week is open and your season XP (${int(st.xp)}) reaches its ${int(it.need)}. Mints one to your wallet (relayed when you're signed in, no pop-up: your Send ID's first linked wallet, or its vault if it has none). Each Send ID claims each item once.`, () => sendClaim(st.season, it), {
      kind: "gold", fn: it.idx === SHOES ? CLAIM_FNS[1] : CLAIM_FNS[0], xp: 20, sound: "coins", win: true, done: `${it.info.name} claimed`,
      after: async (r, b) => {
        burst(b, { kind: "confetti", count: 34 });
        await unveil([{ it, r }]);
        redraw();
      },
    });
  async function unveil(got, left = 0, busy = false) {
    const best = [...got].sort((a, b) => RARITY.indexOf(b.it.info.rarity) - RARITY.indexOf(a.it.info.rarity))[0].it;
    const rarity = best.info.rarity === "uncommon" ? "rare" : best.info.rarity;
    if (got.length > 1) {
      const names = got.slice(0, 3).map((g) => g.it.info.name).join(", ");
      return reveal({ title: `${got.length} items claimed`, subtitle: got.length > 3 ? `${names} and ${got.length - 3} more` : names, icon: "🎁", rarity, note: left ? `${left} more to claim${busy ? ": press again in a few minutes" : ""}.` : "Wear them from your wardrobe, keep them, or sell them at the Marketplace." });
    }
    const { it, r } = got[0];
    const where = eventOf(r, "SeasonItemDelivered")?.to ?? eventOf(r, "SeasonPieceDelivered")?.to;
    return reveal({ title: it.info.name, subtitle: `Level ${it.info.level} · ${it.info.rarity} · ${partOf(it)}`, icon: it.info.emoji, rarity, note: `${where ? `It's in ${sameAddr(where, me()) ? "your wallet" : short(where)}. ` : ""}${wearHint(it)}` });
  }

  // the foot: the one main thing to do here, always in view
  const show = (to) => F.stations?.[to]?.scrollIntoView?.({ inline: "start", block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
  const jump = (label, tip, to) => h("button.btn.btn-primary", { type: "button", "data-main": "", "data-tip": tip, onclick: () => show(to) }, label);
  function paintLead() {
    const ready = st?.season && rhJoined() ? items.filter((i) => i.state === "claimable").sort((a, b) => b.week - a.week || a.idx - b.idx) : [];
    // (before the first read lands it already points at the challenges, so the page stays on the pass while it loads)
    const say = (st && !st.season) || !rhJoined() ? "" : ready.length ? `claim ${rhSignedIn()} ${ready.map((i) => i.id)}` : F.crownReady || F.potReady ? "crowns" : F.met ? `met ${F.met}` : "earn";
    if (say === led) return;
    led = say;
    clear(
      lead,
      ready.length ? claimAllVerb(ready)
      : say === "crowns" ? jump("👑 Claim your season reward", "Your crown or your share of the pot is waiting", "crowns")
      : F.met && say ? jump(F.met === 1 ? "🧭 A challenge is ready: claim its XP" : `🧭 ${F.met} challenges are ready: claim their XP`, "Takes you to the challenges you've met", "challenges")
      : say ? jump("🧭 Earn season XP", "Takes you to the season's challenges: each pays season XP once", "challenges")
      : null,
      say === "earn" ? chipBtn("⚡ Daily check-in →", "Walks to the Send Power Tower: the daily check-in pays XP, and every XP is season XP too", () => ctx.go("power")) : null,
    );
  }
  function claimAllVerb(ready) {
    // signed in, each claim is relayed with no pop-up; else each is a signature of the wallet's own: one a press
    const go = rhSignedIn() ? ready.slice(0, CLAIM_MAX) : ready.slice(0, 1);
    const label = go.length === 1 ? `Claim ${go[0].info.name}` : go.length === ready.length ? `Claim all ${go.length}` : `Claim ${go.length} of ${ready.length}`;
    let busy = false;
    const b = verb(label, `${go.length > 1 ? `Claims ${go.length} items one after another, the newest weeks first, with no pop-ups` : `Claims ${go[0].info.name}`}${go.length > 1 && go.length < ready.length ? `; press again for the rest (${CLAIM_MAX} at a time)` : ""}. Each Send ID claims each item once.`, async () => {
      const words = b.querySelector(".verb-label");
      const got = [];
      busy = false;
      claiming = true;
      try {
        for (const it of go) {
          if (go.length > 1) words.textContent = `Claiming ${got.length + 1} of ${go.length}…`;
          got.push({ it, r: await sendClaim(st.season, it) });
        }
      } catch (e) {
        // (the relay takes so many moves in ten minutes: what went through is kept and shown, the rest waits)
        busy = /slow down|at most \d+/i.test(e.message);
        if (!got.length) throw busy ? refuse("That's a lot of moves in a row. Claim the rest in a few minutes.") : e;
      } finally {
        claiming = false;
        words.textContent = label;
        if (!got.length) redraw();
      }
      return got;
    }, {
      icon: "🎁", kind: "primary", big: true, fn: CLAIM_FNS, step: "rh-season", xp: 20, sound: "coins", win: true, done: go.length === 1 ? `${go[0].info.name} claimed` : "Season items claimed",
      after: async (got, btn) => {
        burst(btn, { kind: "confetti", count: 44 });
        await unveil(got, ready.length - got.length, busy);
        redraw();
      },
    });
    return b;
  }

  paintLead();
  return station({
    icon: "🎟️",
    title: "The season pass",
    desc: "Every XP you earn is season XP. New items open each week, and what you claim is yours to wear, send or sell.",
    wide: true,
    children: [probe, box, lead],
  });
}

// --- your items ------------------------------------------------------------------------------------------------
function stashStation(ctx) {
  const toIn = h("input", { type: "text", placeholder: "0x… wallet, @handle or Send ID", autocomplete: "off", "aria-label": "Send to", "data-tip": "Who gets it: a wallet address, or a Send ID / @handle (its first linked wallet)" });
  const body = live(async () => {
    await rhNow();
    if (!rhJoined()) return needJoin(ctx, "Season items");
    const [s] = await view("SeasonsViewFacet", "seasonNow");
    const held = (await holdingsOf(RH.account, n(s))).filter((it) => it.inVault + it.inWallets > 0n);
    if (!held.length) return h("p.dim", "You hold no season items yet. Claim one on the season pass, or buy one at the Marketplace.");
    const wallets = await view("RhAccountsViewFacet", "rhAccountWallets", [BigInt(RH.account)]);
    const tiles = held.map((it) => {
      const where = [];
      if (it.inWallets > 0n) where.push(h("span.chip.green", { "data-tip": `seasonHoldingsOf: ${it.inWallets} across your linked wallets; the first holding one is ${it.wallet}` }, `👛 ${sameAddr(it.wallet, me()) ? "your wallet" : short(it.wallet)}${it.inWallets > 1n ? ` ×${it.inWallets}` : ""}`));
      if (it.inVault > 0n) where.push(h("span.chip.gold", { "data-tip": "seasonHoldingsOf(...).inVault: your Send ID's vault, where claims land while it has no wallet (seasonVaultOf)" }, `🔐 vault${it.inVault > 1n ? ` ×${it.inVault}` : ""}`));
      if (!it.claimed) where.push(h("span.chip", { "data-tip": "seasonClaimed is false: you got this one from someone else" }, "bought"));
      return h(
        `div.pl-season-item.r-${it.info.rarity}.is-owned`,
        { "data-tip": `${it.info.name}: level ${it.info.level} ${it.info.rarity}. Ledger id ${it.lid}.` },
        icon(it.info),
        h("b.pl-season-name", it.info.name),
        h("small.pl-season-lv", `Season ${splitId(it.id).season} · ${isCrownIdx(splitId(it.id).idx) ? "crown" : slotName(splitId(it.id).idx)}`),
        h("div.row", where),
        h(
          "div.row",
          it.inVault > 0n
            ? verb("To my wallet", `seasonWithdrawItem(${it.id}, ${it.inVault}, wallet): moves it from your Send ID's vault to ${wallets.length ? "your linked wallet" : "a wallet linked to your Send ID (link one at the ID Office first)"}. Only your own Send ID's moves can, and only to its own wallets. Relayed when you're signed in.`, async () => {
                const w = await linkedWallet();
                if (!w) throw refuse("Your Send ID has no wallet yet: link one at the ID Office, then move your items to it.");
                return rhAct("SeasonsFacet", "seasonWithdrawItem", [BigInt(it.id), it.inVault, w], { label: `👛 ${it.info.name} to my wallet` });
              }, { icon: "👛", kind: "gold", fn: "SeasonsFacet.seasonWithdrawItem", xp: 8, done: "In your wallet", fx: "sparks", after: () => body.redraw() })
            : null,
          verb("Sell", `Opens the Send Marketplace with ${it.info.name} picked: you set the price (SEND by default) and it goes out as a lot (bazaarListLot). Your wallet signs the listing, so the item must be in the wallet you're playing as.`, async () => {
            await needInHand(it);
            bazaarOffer.id = it.lid;
            ctx.go("market");
            return true;
          }, { icon: "🛍️", kind: "primary", done: "To the Marketplace" }),
          verb("Send", `LedgerFacet.transfer(to, ${it.lid}, 1): sends one ${it.info.name} to the wallet above, or to that Send ID's first linked wallet. A plain ledger transfer: no fee. Whoever holds it may wear it; it leaves your look.`, async () => {
            await needInHand(it);
            const to = await friendWallet(toIn.value);
            if (sameAddr(to, me())) throw refuse("That's your own wallet.");
            return sendAs("LedgerFacet", "transfer", [to, it.lid, 1n], { label: `🎁 ${it.info.name} to ${short(to)}` });
          }, { icon: "🎁", kind: "ghost", fn: "LedgerFacet.transfer", xp: 8, sound: "swap", done: "Sent", after: () => body.redraw() }),
        ),
      );
    });
    return h("div.stack", h("label.field", "Send one to a friend: who to?", toIn), h("div.pl-season-row.pl-season-stash", tiles));
  });
  return station({
    icon: "🎒",
    title: "Your items",
    desc: "The season items you hold, and where each one is. Sell one, or send it to a friend.",
    wide: true,
    children: [body],
  });
}

// --- your look ---------------------------------------------------------------------------------------------------
function lookStation(ctx) {
  const body = live(async () => {
    await rhNow();
    if (!rhJoined()) return needJoin(ctx, "Wearing season items");
    const [s] = await view("SeasonsViewFacet", "seasonNow");
    const id = BigInt(RH.account);
    const lo = await view("SeasonsViewFacet", "seasonLoadout", [id]);
    const worn = [lo.head, lo.face, lo.back, lo.trail].map(n);
    // everything held now, claimed or bought, in every season so far
    const held = (await holdingsOf(RH.account, n(s))).filter((it) => it.inVault + it.inWallets > 0n);
    const infoOf = async (x) => itemInfo(await catalog(splitId(x).season), x);
    const slots = await Promise.all(SLOTS.map(async (name, slot) => {
      const x = worn[slot];
      const info = x ? await infoOf(x) : null;
      const mine = held.filter((o) => o.info.slot === slot);
      const pickBox = h("select", { "aria-label": `Wear in the ${name} slot`, "data-tip": `Pick an item for your ${name} slot` }, mine.length ? null : h("option", { value: "" }, "nothing held yet"));
      for (const o of mine) pickBox.append(h("option", { value: String(o.id), selected: o.id === x }, `${o.info.name} (S${splitId(o.id).season}${o.claimed ? "" : ", bought"})`));
      return h(
        "div.pl-season-slot",
        h("div.pl-season-slothead", h("span", SLOT_ICON[slot]), h("b", name)),
        info ? h("div.pl-season-worn", icon(info, 40), h("span", info.name)) : h("p.dim", "Empty"),
        h("label.field", pickBox),
        h(
          "div.row",
          verb("Wear", `seasonEquip(${slot}, id): puts the picked item in your ${name} slot; one item per slot, any item your Send ID holds (in a linked wallet or its vault), claimed or bought. The 3D world shows it on your Sendling until you let it go. Relayed when you're signed in.`, () => {
            if (!pickBox.value) throw refuse(`You hold no ${name} item yet: claim one on the season pass, or buy one at the Marketplace.`);
            return rhAct("SeasonsFacet", "seasonEquip", [slot, BigInt(pickBox.value)], { label: `👕 Wear (${name})` });
          }, { icon: "👕", kind: "primary", fn: "SeasonsFacet.seasonEquip", xp: 5, done: "Worn", fx: "sparks", after: () => body.redraw() }),
          x
            ? verb("Take off", `seasonEquip(${slot}, 0): empties your ${name} slot.`, () => rhAct("SeasonsFacet", "seasonEquip", [slot, 0n], { label: `Take off (${name})` }), { icon: "🧺", kind: "ghost", fn: "SeasonsFacet.seasonEquip", done: "Taken off", after: () => body.redraw() })
            : null,
        ),
      );
    }));
    return h("div.pl-season-slots", slots);
  });
  return station({
    icon: "🪞",
    title: "Your look",
    desc: "Season items your Send ID wears. They show in the slots your Sendling leaves empty; to dress the Sendling itself, open the wardrobe.",
    wide: true,
    children: [h("p.row", chipBtn("👕 Open my wardrobe", "My Sendling → 👕 Wardrobe: every slot in one place, these Season items among them", openWardrobe)), body],
  });
}

// --- challenges --------------------------------------------------------------------------------------------------
/**
 * The catalogue's words for one of a season's own challenges (meta/seasons/<n>.json `challenges`), matched by
 * everything the chain holds but the argument (a pool's or a treasure's id differs from world to world): the
 * view, mode, word, week, XP and minimum. A challenge the owner changed matches nothing and reads plainly.
 */
function ownSpecOf(cat, c, hit) {
  if (!hit || !Array.isArray(cat?.challenges)) return null;
  const fn = `${hit.contract}.${hit.signature.replace(/\(.*$/, "")}`;
  return cat.challenges.find((x) => x.fn === fn && n(x.mode) === n(c.mode) && n(x.word) === n(c.word) && n(x.week) === n(c.week) && n(x.xp) === n(c.xp) && String(x.min) === String(c.min)) ?? null;
}
/**
 * The standing challenge's words from the world's seed, while the chain still holds that challenge. "Fly Rocket Run" was
 * swapped in place for a check-in when Rocket Run retired (2026-12-13, lib/seeds/rocket.ts), and a world seeded before
 * then still words the old one.
 */
const SWAPPED = [{ key: "checkin", region: "town", title: "Check in at the Send Power Tower", fn: "RhPointsViewFacet.rhCheckInState" }];
function standingSpecOf(i, hit) {
  const seeded = P.world?.seeds?.season?.challenges?.[i];
  const fn = hit ? `${hit.contract}.${hit.signature.replace(/\(.*$/, "")}` : null;
  return !seeded || !fn || seeded.fn === fn ? seeded : (SWAPPED.find((x) => x.fn === fn) ?? null);
}
/** What a challenge is, in words: the seed's own title for the standing set, the catalogue's for a season's own, else its view and minimum. */
function describe(c, i, own, cat = null) {
  const hit = C.selectors.get(c.selector);
  const seed = !own ? standingSpecOf(i, hit) : ownSpecOf(cat, c, hit);
  const fn = hit ? hit.signature.replace(/\(.*$/, "") : String(c.selector);
  const mod = hit && C.world?.modules.find((m) => m.facets.includes(hit.contract));
  const place = seed ? (GO[seed.key] ?? null) : mod ? placeOf(mod.id) : null;
  return {
    title: seed?.title ?? `${fn} ≥ ${amt(c.min, c.min)}`,
    region: seed?.region ?? LOCATIONS[place]?.region ?? null,
    place,
    // how the progress reads: "flag" is met or not (a worn item's id, a party's id, a check-in's time)
    show: seed?.show ?? (seed?.key === "checkin" ? "flag" : null),
    how: `${hit?.contract ?? "the diamond"}.${fn}(${n(c.mode) & ARG_ACCOUNT ? "your Send ID" : "your wallet"}${n(c.mode) & ARG_EXTRA ? `, ${String(c.arg).length > 12 ? "#" + String(c.arg).slice(0, 6) + "…" : String(c.arg)}` : ""})${n(c.mode) & READ_DEREF ? ` → word ${n(c.word)} after the offset` : n(c.word) ? ` → word ${n(c.word)}` : ""} ≥ ${amt(c.min, c.min)}`,
  };
}

function challengeStation(ctx, F) {
  const body = live(async () => {
    await rhNow();
    const [s, w] = await view("SeasonsViewFacet", "seasonNow");
    const season = n(s);
    if (!season) return h("p.dim", "Challenges open when season 1 starts.");
    if (!rhJoined()) return needJoin(ctx, "Season challenges");
    const [list, own] = await view("SeasonsViewFacet", "seasonChallenges", [BigInt(season)]);
    if (!list.length) return h("p.dim", "This season has no challenges.");
    const cat = own ? await catalog(season) : null;
    const states = await viewMany("SeasonsViewFacet", "seasonChallengeCheck", list.map((_, i) => [BigInt(season), BigInt(i), BigInt(RH.account), me()]));
    const done = states.filter((x) => x.done).length;
    F.met = states.filter((v) => !v.done && v.open && v.met).length;
    F.lead?.(); // (the pass's foot says so)
    const far = (v) => (v.done ? 3 : !v.open ? 2 : v.met ? -1 : 1 - Math.min(1, n(v.value) / Math.max(1, n(v.min)))); // met, then the nearest to it, then not open yet, then done
    const order = list.map((_, i) => i).sort((a, b) => far(states[a]) - far(states[b]) || n(list[a].week) - n(list[b].week) || a - b);
    const rows = order.map((i) => {
      const c = list[i];
      const d = describe(c, i, own, cat);
      const v = states[i];
      const cls = v.done ? "is-done" : !v.open ? "is-soon" : v.met ? "is-met" : "is-open";
      const flag = d.show === "flag";
      const progress = !v.answered ? 0 : flag ? Number(v.met) : Math.min(n(v.value), n(v.min));
      const fmt = (x) => amt(x, v.min);
      return h(
        `div.pl-season-ch.${cls}`,
        { "data-tip": `seasonChallenges(${season})[${i}]: ${d.how}, from week ${n(c.week)}. It reads your ${n(c.mode) & ARG_ACCOUNT ? "Send ID" : "wallet"}.` },
        h("span.pl-season-chreg", { "aria-hidden": "true" }, REGION_ICON[d.region] ?? "✨"),
        h(
          "div.pl-season-cht",
          h("b", d.title),
          v.done ? null : !v.open ? h("div.row", countdown(n(v.opensAt), { prefix: "Opens in", ready: "Open!", tip: `Opens in week ${n(c.week)}`, onReady: () => body.redraw() })) : meter({ label: v.answered ? "Your progress" : "Not answering yet", value: progress, max: flag ? 1 : Math.max(1, n(v.min)), kind: v.met ? "green" : "gold", text: !v.answered ? "—" : v.met ? "Done" : flag || n(v.min) <= 1 ? "Not yet" : `${fmt(v.value)} / ${fmt(v.min)}`, tip: "seasonChallengeCheck: where you are right now" }),
        ),
        h(
          "div.pl-season-chgo",
          // (met: the claim; not yet: what it pays and the way there. This list reads the chain again every 15 s)
          v.done ? h("span.chip.green", { "data-tip": "seasonChallengeDone: claimed this season" }, "✓ Done") : v.met && v.open ? claimChallengeVerb(season, i, c, d, v, () => body.redraw()) : h("span.chip.gold", { "data-tip": "Season XP it pays, once per Send ID per season" }, `+${int(c.xp)} XP`),
          !v.done && !(v.met && v.open) && d.place && LOCATIONS[d.place] ? chipBtn(`${LOCATIONS[d.place].emoji} Go →`, `Walks to ${LOCATIONS[d.place].name}, where this challenge is won`, () => ctx.go(d.place)) : null,
        ),
      );
    });
    return h("div.stack", h("div.row", F.met ? h("span.chip.gold", `${F.met} ready to claim`) : null, h("span.chip.green", `${done} of ${list.length} done`)), h("div.pl-season-chs", rows));
  });
  return station({
    icon: "🧭",
    title: "Challenges",
    desc: "Do these anywhere in Sendy Universe, then claim them here. Each pays season XP once a season.",
    wide: true,
    children: [body],
  });
}

function claimChallengeVerb(season, i, c, d, v, redraw) {
  const byId = n(c.mode) & ARG_ACCOUNT;
  return verb(`Claim +${int(c.xp)} XP`, `seasonChallengeCheck, then seasonClaimChallenge(${season}, ${i}): reads ${d.how} by staticcall and, when it holds, pays ${int(c.xp)} season XP once this season. ${byId ? "Reads your Send ID: relayed when you're signed in." : "Reads your wallet, so your wallet signs it (never relayed)."}`, async () => {
    if (!rhJoined()) throw refuse("Join first: season XP belongs to a Send ID.");
    const x = await view("SeasonsViewFacet", "seasonChallengeCheck", [BigInt(season), BigInt(i), BigInt(RH.account), me()]);
    if (x.done) throw refuse("You claimed this one already this season.");
    if (!x.open) throw refuse(`It opens in week ${n(c.week)}, ${timeOf(x.opensAt)}.`);
    if (!x.met) throw refuse(x.answered ? `Not yet: “${d.title}” reads ${amt(x.value, x.min)} for you and needs ${amt(x.min, x.min)}.${d.place && LOCATIONS[d.place] ? ` ${LOCATIONS[d.place].name} is where it's done.` : ""}` : `Not yet: the view doesn't answer for you yet (${d.how}).`);
    if (byId) return rhAct("SeasonsFacet", "seasonClaimChallenge", [BigInt(season), BigInt(i)], { label: `🧭 ${d.title}` });
    const mine = n(await view("RhAccountsViewFacet", "rhAccountOf", [me()]));
    if (mine !== RH.account) throw refuse("This challenge reads your wallet: claim it from a wallet linked to your Send ID.");
    return sendAs("SeasonsFacet", "seasonClaimChallenge", [BigInt(season), BigInt(i)], { label: `🧭 ${d.title}` });
  }, {
    kind: "gold", fn: "SeasonsFacet.seasonClaimChallenge", xp: 15, sound: "coins", done: "Challenge claimed",
    after: (r, b) => {
      const e = eventOf(r, "SeasonChallengeClaimed");
      floatText(b, `+${int(e?.xp ?? c.xp)} season XP`, { kind: "xp", big: true });
      burst(b, { kind: "stars", count: 26 });
      redraw();
    },
  });
}

// --- the board ---------------------------------------------------------------------------------------------------
function boardStation(ctx, pick) {
  const body = live(async () => {
    await rhNow();
    const [s] = await view("SeasonsViewFacet", "seasonNow");
    const season = pick.season ?? n(s);
    if (!season) return h("p.dim", "The board opens with season 1.");
    // players only: the chain passes over the house's Send IDs, the game's own accounts (SeasonsViewFacet.seasonBoard), and
    // its ranks are what the crowns and the pot go by. One the page's list alone knows (house.js) isn't shown either
    const board = players([...(await view("SeasonsViewFacet", "seasonBoard", [BigInt(season)]))], C.manifest, { idOf: (p) => n(p.account) });
    if (!board.length) return h("p.dim", "Nobody has season XP yet. The first XP earned this season puts its earner on the board.");
    const ids = board.map((p) => n(p.account));
    const [names, avs, pics] = await Promise.all([rhNames(ids), rhAvatars(ids), rhPictures(ids)]);
    return h(
      "div.pl-season-board",
      board.map((p) => {
        const r = n(p.rank);
        const tier = r === 1 ? 1 : r <= 3 ? 2 : r <= 10 ? 3 : 4;
        return h(
          `div.pl-season-place${n(p.account) === RH.account ? ".is-me" : ""}`,
          { "data-tip": `#${r}: ${int(p.xp)} season XP, reached ${timeOf(p.reachedAt)} (ties go to whoever got there first)` },
          h("b.pl-season-rank", `#${r}`),
          withRhFace(h("span.pl-season-av", { "aria-hidden": "true" }, avs.get(n(p.account)) ?? "🚀"), pics.get(n(p.account))), // their SendRH.com picture (sendrh/face.js)
          h("span.pl-season-who", names.get(n(p.account)) ?? `Send ID #${n(p.account)}`),
          h("span.pl-season-crowntag", { "data-tip": `Finishing here earns the ${CROWNS[tier][1]}` }, CROWNS[tier][0]),
          h("b.pl-season-pts", int(p.xp)),
        );
      }),
    );
  });
  return station({
    icon: "🏆",
    title: "The board",
    desc: "The season's top 25 players by season XP, live. When it ends, these places earn the crowns and the pot. Only real players win: the game's own accounts never take a place.",
    children: [body],
  });
}

// --- crowns and the pot ------------------------------------------------------------------------------------------
/** The season the crowns and the pot are about: the one picked, else the last that ended, else the one running. */
async function crownSeason(pick) {
  if (pick.season) return pick.season;
  const [s] = await view("SeasonsViewFacet", "seasonNow");
  return n(s) > 1 ? n(s) - 1 : n(s);
}

function crownStation(ctx, pick, F) {
  const body = live(async () => {
    await rhNow();
    const season = await crownSeason(pick);
    F.crownReady = F.potReady = false;
    if (!season) return h("p.dim", "Crowns and the pot come at the end of season 1.");
    const [info, pot, t] = await Promise.all([view("SeasonsViewFacet", "seasonInfo", [BigInt(season)]), view("SeasonsViewFacet", "seasonPot", [BigInt(season)]), now()]);
    const ended = t >= n(info.end);
    const potOpen = ended && !pot.swept && t < n(pot.claimClosesAt);
    const sd = RH.account ? await view("SeasonsViewFacet", "seasonStandingOf", [BigInt(season), BigInt(RH.account)]) : null;
    const tier = n(sd?.crownTier);
    F.crownReady = Boolean(ended && sd && n(sd.rank) && !sd.crownClaimed);
    F.potReady = Boolean(potOpen && sd && n(sd.rank) && !sd.potClaimed && n(sd.potShare) > 0);
    F.crown.hidden = !F.crownReady;
    F.pot.hidden = !F.potReady;
    F.lead?.();
    return h(
      "div.stack",
      h("div.row", h("span.chip.gold", `Season ${season}`), ended ? h("span.chip", "Ended") : countdown(n(info.end), { prefix: "Ends in", ready: "Season over", tip: "Crowns and the pot open when the season ends", onReady: () => body.redraw() })),
      h(
        "div.pl-season-stats",
        stat({ label: "The pot", value: fmtSend(pot.funded, 0), icon: "🪙", kind: "gold", tip: "seasonPot(season).funded: SEND the owner put in from their ledger" }),
        stat({ label: "Claimed", value: fmtSend(pot.claimed, 0), icon: "📤", tip: "seasonPot(season).claimed" }),
        stat({ label: pot.swept ? "Swept to the treasury" : "Unclaimed", value: fmtSend(pot.swept ? n(pot.funded) - n(pot.claimed) : pot.unclaimed, 0), icon: pot.swept ? "🏛️" : "⏳", tip: "Unclaimed SEND goes back to the treasury 60 days after the season ends" }),
      ),
      ended && !pot.swept ? h("p.dim", potOpen ? "Pot claims close " : "Pot claims closed ", h("b", timeOf(pot.claimClosesAt)), ".") : null,
      !sd ? needJoin(ctx, "Crowns and the pot") : n(sd.rank)
        ? rewards([
            { icon: CROWNS[tier]?.[0] ?? "👑", text: `#${n(sd.rank)}${ended ? " (final)" : " now"}: the ${CROWNS[tier]?.[1] ?? "crown"} (level ${int(sd.crownLevel)})`, kind: "gold" },
            { icon: "🪙", text: `${fmtSend(sd.potShare, 0)} pot share${sd.potClaimed ? " (claimed)" : ""}`, kind: n(sd.potShare) ? "green" : "" },
            sd.crownClaimed ? { icon: "✅", text: "Crown claimed", kind: "green" } : null,
          ])
        : h("p.dim", `Not in season ${season}'s top 25${ended ? "." : " yet: there's still time."}`),
    );
  });
  F.crown = verb("Claim my crown", "seasonClaimCrown(season): after the season ends, its top 25 each claim one crown, its tier by final rank: the Gold Crown for #1, Silver for #2–3, Bronze for #4–10, Laurel for #11–25 (four items, idx 255 down to 252 of week 13). Minted to your wallet like any season item, worn on the head. Relayed when you're signed in.", async () => {
    if (!rhJoined()) throw refuse("Join first.");
    const season = await crownSeason(pick);
    const [info, sd, t] = await Promise.all([view("SeasonsViewFacet", "seasonInfo", [BigInt(season)]), view("SeasonsViewFacet", "seasonStandingOf", [BigInt(season), BigInt(RH.account)]), now()]);
    if (t < n(info.end)) throw refuse(`Season ${season} ends ${timeOf(info.end)}: crowns wait for the final board.`);
    if (!n(sd.rank)) throw refuse(`You didn't finish in season ${season}'s top 25.`);
    if (sd.crownClaimed) throw refuse("You hold this season's crown already.");
    return rhAct("SeasonsFacet", "seasonClaimCrown", [BigInt(season)], { label: "👑 Claim my crown" });
  }, {
    icon: "👑", kind: "gold", fn: "SeasonsFacet.seasonClaimCrown", xp: 30, win: true, sound: "coins", done: "Crown claimed",
    after: async (r) => {
      const e = eventOf(r, "SeasonCrownClaimed");
      const [emoji, name] = CROWNS[n(e?.tier)] ?? ["👑", "Crown"];
      await reveal({ title: name, subtitle: `Rank #${n(e?.rank)} · level ${int(e?.level)}`, icon: emoji, rarity: "legendary", note: "Wear it under Your look: it goes on the head. It's a ledger item like any other, yours to keep or trade." });
    },
  });
  F.pot = verb("Claim my pot share", "seasonClaimPot(season): after the season ends, each of its top 25 claims a share of the SEND pot by rank (20% for #1 down to 1.6% each for #11–25), within 60 days, into your ledger. It moves SEND, so your own wallet signs it: never relayed.", async () => {
    if (!rhJoined()) throw refuse("Join first.");
    const season = await crownSeason(pick);
    const [pot, sd, t] = await Promise.all([view("SeasonsViewFacet", "seasonPot", [BigInt(season)]), view("SeasonsViewFacet", "seasonStandingOf", [BigInt(season), BigInt(RH.account)]), now()]);
    if (t < n(pot.claimOpensAt)) throw refuse(`Season ${season} ends ${timeOf(pot.claimOpensAt)}: the pot waits for the final board.`);
    if (pot.swept || t >= n(pot.claimClosesAt)) throw refuse("This pot's claims closed 60 days after the season ended.");
    if (!n(sd.rank)) throw refuse(`You didn't finish in season ${season}'s top 25.`);
    if (sd.potClaimed) throw refuse("You claimed your share already.");
    if (n(await view("RhAccountsViewFacet", "rhAccountOf", [me()])) !== RH.account) throw refuse("The pot pays the wallet that claims it: claim from a wallet linked to your Send ID.");
    return sendAs("SeasonsFacet", "seasonClaimPot", [BigInt(season)], { label: "🪙 Claim my pot share" });
  }, { icon: "🪙", kind: "primary", fn: "SeasonsFacet.seasonClaimPot", xp: 20, win: (r) => n(eventOf(r, "SeasonPotClaimed")?.amount) > 0, sound: "coins", fly: { icon: "🪙", to: "#hud-send" }, done: "Pot share claimed", float: (r) => `+${fmtSend(eventOf(r, "SeasonPotClaimed")?.amount ?? 0n, 0)}` });
  return station({
    icon: "👑",
    title: "Crowns and the pot",
    desc: "When a season ends, its top 25 each claim a crown, and a share of the season's SEND pot if one was funded.",
    children: [body],
    actions: [
      F.crown,
      F.pot,
    ],
  });
}

// --- the archive -------------------------------------------------------------------------------------------------
function archiveStation() {
  const seasonIn = h("input", { type: "number", min: 1, step: 1, value: "1", "aria-label": "Season", "data-tip": "A season number" });
  const itemIn = h("input", { type: "text", value: "65792", autocomplete: "off", "aria-label": "Item id", "data-tip": "An item id: season × 65536 + week × 256 + idx (Season 1, week 1, head is 65792)" });
  const whoIn = h("input", { type: "text", placeholder: "@handle or Send ID (you if empty)", autocomplete: "off", "aria-label": "Whose", "data-tip": "Whose items, XP or look" });
  const out = h("div");
  const season = () => {
    const v = Math.floor(Number(seasonIn.value));
    if (!(v >= 1)) throw refuse("Seasons start at 1.");
    return BigInt(v);
  };
  const who = async () => {
    const id = whoIn.value.trim() ? await resolveAccount(whoIn.value) : RH.account;
    if (!id) throw refuse("Whose? Join first, or name a member.");
    return BigInt(id);
  };
  const rules = live(async () => {
    const r = await view("SeasonsViewFacet", "seasonRules");
    return rewards([
      { icon: "📅", text: `${Math.round(n(r.seasonLength) / DAY)}-day seasons of ${int(r.weekCount)} weeks from ${dateOf(r.genesis)}` },
      { icon: "🎁", text: `${int(r.rules.itemsPerWeek)} items a week; claims ${Math.round(n(r.claimGrace) / DAY)} days past the end` },
      { icon: "📈", text: `curve: ${int(r.rules.dayXp)} XP a day × (${n(r.rules.firstDays100) / 100} + ${n(r.rules.weekDays100) / 100}·(w−1) + ${n(r.rules.weekSqDays100) / 100}·(w−1)² + ${n(r.rules.idxDays100) / 100}·idx) days` },
      { icon: "🪙", text: `pot: top ${int(r.boardSize)} share it (#1 ${n(r.potWeights[0]) / 100}%), ${Math.round(n(r.potWindow) / DAY)} days to claim` },
    ]);
  });
  const show = (title, obj) => clear(out, h("div.pl-season-out", h("b", title), h("pre", JSON.stringify(obj, (k, v) => (typeof v === "bigint" ? v.toString() : v), 1).slice(0, 1400))));
  const plain = (r) => (r && typeof r.toObject === "function" ? r.toObject(true) : Array.isArray(r) ? r.map(plain) : r);
  return station({
    icon: "📚",
    title: "The archive",
    desc: "Every season's facts on the chain: any season's calendar and rules, any item by id, anyone's claims, holdings, XP and look.",
    children: [rules, h("div.row", h("label.field", "Season", seasonIn), h("label.field", "Item id", itemIn), h("label.field", "Whose", whoIn)), out],
    actions: [
      verb("Season facts", "seasonNow() and seasonInfo(season): start, end, week, claim windows, rules, challenges, board size and pot. Free reads.", async () => show(`Season ${seasonIn.value}`, { now: plain(await view("SeasonsViewFacet", "seasonNow")), ...plain(await view("SeasonsViewFacet", "seasonInfo", [season()])) }), { icon: "📅", kind: "ghost", fn: "SeasonsViewFacet.seasonInfo", done: "Read" }),
      verb("Item by id", "seasonItem(id): its season, week, idx, level, rarity, slot, release time and the XP it needs; seasonLedgerId(id), the ledger id its tokens carry (kind 9). Free reads.", async () => {
        const id = BigInt(String(itemIn.value).trim() || "0");
        const [r, lid] = await Promise.all([view("SeasonsViewFacet", "seasonItem", [id]), view("SeasonsViewFacet", "seasonLedgerId", [id])]);
        const info = itemInfo(await catalog(Number(r[0])), id);
        show(`${info.name} (#${id})`, { season: r[0], week: r[1], idx: r[2], level: r[3], rarity: RARITY[n(r[4])], slot: slotName(n(r[5])), releasedAt: timeOf(r[6]), xpNeeded: r[7], ledgerId: lid, inCirculation: await view("LedgerFacet", "totalSupply", [lid]) });
      }, { icon: "🔎", kind: "ghost", fn: ["SeasonsViewFacet.seasonItem", "SeasonsViewFacet.seasonLedgerId"], done: "Read" }),
      verb("Whose is it?", "seasonOwns(account, id), seasonClaimed(account, id) and seasonXp(season, account): does that Send ID hold one now, did it claim it, and its season XP. Free reads.", async () => {
        const [id, acct] = [BigInt(String(itemIn.value).trim() || "0"), await who()];
        const [owns, claimed, xp] = await Promise.all([view("SeasonsViewFacet", "seasonOwns", [acct, id]), view("SeasonsViewFacet", "seasonClaimed", [acct, id]), view("SeasonsViewFacet", "seasonXp", [season(), acct])]);
        show(`Send ID #${acct}`, { holdsOne: owns, claimedIt: claimed, item: String(id), seasonXp: xp });
      }, { icon: "🪪", kind: "ghost", fn: ["SeasonsViewFacet.seasonOwns", "SeasonsViewFacet.seasonClaimed", "SeasonsViewFacet.seasonXp"], done: "Read" }),
      verb("Their items and look", "seasonItemsOf(account, season) (what it claimed), seasonHoldingsOf(account, season) (what it holds, and where), seasonVaultOf(account) (where claims land while it has no wallet), seasonLoadout(account), and seasonItemsHeldBy(wallet, season) for the wallet you're playing as. Free reads.", async () => {
        const acct = await who();
        const [ids, rows, lo, vault, hand] = await Promise.all([view("SeasonsViewFacet", "seasonItemsOf", [acct, season()]), view("SeasonsViewFacet", "seasonHoldingsOf", [acct, season()]), view("SeasonsViewFacet", "seasonLoadout", [acct]), view("SeasonsViewFacet", "seasonVaultOf", [acct]), view("SeasonsViewFacet", "seasonItemsHeldBy", [me(), season()])]);
        show(`Send ID #${acct}`, { claimed: [...ids].map(String), holds: rows.filter((r) => r.inVault + r.inWallets > 0n).map((r) => ({ item: String(r.itemId), vault: r.inVault, wallets: r.inWallets })), wearing: plain(lo), vault, inYourWallet: hand[0].length });
      }, { icon: "🎒", kind: "ghost", fn: ["SeasonsViewFacet.seasonItemsOf", "SeasonsViewFacet.seasonHoldingsOf", "SeasonsViewFacet.seasonVaultOf", "SeasonsViewFacet.seasonLoadout", "SeasonsViewFacet.seasonItemsHeldBy"], done: "Read" }),
      verb("Their place and challenges", "seasonStandingOf(season, account): its place on the board, crown and pot share; seasonChallenges(season) and seasonChallengeDone(season, i, account): which challenges it claimed. Free reads.", async () => {
        const acct = await who();
        const [sd, [list]] = await Promise.all([view("SeasonsViewFacet", "seasonStandingOf", [season(), acct]), view("SeasonsViewFacet", "seasonChallenges", [season()])]);
        const did = await viewMany("SeasonsViewFacet", "seasonChallengeDone", list.map((_, i) => [season(), BigInt(i), acct]));
        show(`Send ID #${acct}`, { place: plain(sd), challengesDone: did.filter(Boolean).length, of: list.length });
      }, { icon: "🧭", kind: "ghost", fn: ["SeasonsViewFacet.seasonStandingOf", "SeasonsViewFacet.seasonChallenges", "SeasonsViewFacet.seasonChallengeDone"], done: "Read" }),
      verb("The pot", "seasonPot(season): what was funded, claimed and swept, and when its claims open and close. Free read.", async () => show(`Season ${seasonIn.value}'s pot`, plain(await view("SeasonsViewFacet", "seasonPot", [season()]))), { icon: "🪙", kind: "ghost", fn: "SeasonsViewFacet.seasonPot", done: "Read" }),
      verb("The board's looks", "seasonLoadouts(accounts): every look on the season's board in one call, as the 3D world reads them: head, face, back and trail item ids per account (0 = empty). Free read.", async () => {
        const board = await view("SeasonsViewFacet", "seasonBoard", [season()]);
        const looks = await view("SeasonsViewFacet", "seasonLoadouts", [board.map((p) => p.account)]);
        show(`${looks.length} looks`, looks.map((l, i) => ({ account: String(board[i].account), head: String(l[0]), face: String(l[1]), back: String(l[2]), trail: String(l[3]) })));
      }, { icon: "👥", kind: "ghost", fn: ["SeasonsViewFacet.seasonLoadouts", "SeasonsViewFacet.seasonBoard"], done: "Read" }),
      verb("The rules", "seasonRules(): the calendar, the curve running now, every scheduled change, the pot's weights, its escrow and the treasury. Free read.", async () => show("Rules", plain(await view("SeasonsViewFacet", "seasonRules"))), { icon: "📜", kind: "ghost", fn: "SeasonsViewFacet.seasonRules", done: "Read" }),
    ],
  });
}

// --- 👑 the owner's desk -----------------------------------------------------------------------------------------
const ownerTag = { text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused by the contract (NotContractOwner)" };

function genesisDesk() {
  const at = h("input", { type: "datetime-local", "aria-label": "Season 1 starts", "data-tip": "When season 1 starts (your local time)" });
  const body = live(async () => {
    const r = await view("SeasonsViewFacet", "seasonRules");
    const t = await now();
    if (!at.value) at.value = new Date((Math.max(t, n(r.genesis)) + DAY) * 1000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    return h("p.dim", t >= n(r.genesis) ? `Season 1 started ${timeOf(r.genesis)}: the calendar is fixed for good, so the chain refuses a move.` : `Season 1 starts ${timeOf(r.genesis)}. Until then the owner may move it.`);
  });
  return station({
    icon: "📅",
    title: "The calendar",
    desc: "seasonSetGenesis moves season 1's start, only while it hasn't started. After that, seasons roll every 90 days for good.",
    tags: [ownerTag],
    children: [body, h("label.field", "Season 1 starts", at)],
    actions: [verb("Move season 1", "seasonSetGenesis(timestamp): only the diamond's owner, only before season 1 starts, never into the past.", () => {
      const ts = Math.floor(new Date(at.value).getTime() / 1000);
      if (!(ts > 0)) throw refuse("Pick a date and time.");
      return sendAs("SeasonsAdminFacet", "seasonSetGenesis", [BigInt(ts)], { label: "📅 Move season 1" });
    }, { icon: "📅", kind: "ghost", fn: "SeasonsAdminFacet.seasonSetGenesis", xp: 8, done: "Genesis moved" })],
  });
}

function rulesDesk() {
  const num = (label, tip, v = "") => h("input", { type: "number", min: 0, step: 1, value: v, "aria-label": label, "data-tip": tip });
  const from = num("From season", "The season the rules apply from: the one running now (re-tunes it at once) or a later one");
  const per = num("Items per week", "1 to 4: idx 0 head, 1 face, 2 back, 3 trail");
  const day = num("XP a day", "Season XP a daily-active player earns in a day: the curve's unit");
  const first = num("Week 1, days ×100", "Week 1's first item, in hundredths of a day of play");
  const wk = num("Per week, days ×100", "Added for each week after the first");
  const sq = num("Per week², days ×100", "Added × (week − 1)²: the curve rises faster late in the season");
  const ix = num("Per item, days ×100", "Added for each item after the first within a week");
  const preview = h("small.dim");
  const draw = () => {
    const r = { itemsPerWeek: per.value, dayXp: day.value, firstDays100: first.value, weekDays100: wk.value, weekSqDays100: sq.value, idxDays100: ix.value };
    preview.textContent = `Week 1 item 1: ${int(xpNeed(r, 1, 0))} XP · week 7 item 1: ${int(xpNeed(r, 7, 0))} XP · week 13 item ${Math.max(1, n(per.value))}: ${int(xpNeed(r, 13, Math.max(0, n(per.value) - 1)))} XP`;
  };
  for (const i of [per, day, first, wk, sq, ix]) i.addEventListener("input", draw);
  const body = live(async () => {
    const r = await view("SeasonsViewFacet", "seasonRules");
    if (!day.value) {
      from.value = String(n(r.season));
      per.value = String(n(r.rules.itemsPerWeek));
      day.value = String(n(r.rules.dayXp));
      first.value = String(n(r.rules.firstDays100));
      wk.value = String(n(r.rules.weekDays100));
      sq.value = String(n(r.rules.weekSqDays100));
      ix.value = String(n(r.rules.idxDays100));
      draw();
    }
    return h("p.dim", `Season ${n(r.season)} plays the rules scheduled from season ${n(r.rulesFrom)}; changes scheduled from seasons ${[...r.scheduled].map(String).join(", ")}.`);
  });
  return station({
    icon: "📈",
    title: "The item curve",
    desc: "seasonSetRules re-tunes the XP each item needs, counted in days of daily play times dayXp, from the season running now or a later one. When XP pays more (or less) a day, change dayXp and the shape stays.",
    tags: [ownerTag],
    children: [body, h("div.pl-season-form", h("label.field", "From season", from), h("label.field", "Items a week", per), h("label.field", "XP a day", day), h("label.field", "Week 1 (days×100)", first), h("label.field", "Per week (×100)", wk), h("label.field", "Per week² (×100)", sq), h("label.field", "Per item (×100)", ix)), preview],
    actions: [verb("Set the rules", "seasonSetRules(fromSeason, rules): only the diamond's owner; never before the latest change already scheduled.", () => {
      const v = (i) => Math.max(0, Math.floor(Number(i.value) || 0));
      return sendAs("SeasonsAdminFacet", "seasonSetRules", [BigInt(v(from)), { itemsPerWeek: v(per), dayXp: v(day), firstDays100: v(first), weekDays100: v(wk), weekSqDays100: v(sq), idxDays100: v(ix) }], { label: "📈 Set the season rules" });
    }, { icon: "📈", kind: "ghost", fn: "SeasonsAdminFacet.seasonSetRules", xp: 8, done: "Rules set" })],
  });
}

function challengeDesk() {
  const seasonIn = h("input", { type: "number", min: 1, step: 1, value: "", "aria-label": "Season", "data-tip": "The season whose own challenges to set (one that hasn't ended)" });
  const text = h("textarea.pl-season-ta", { rows: 7, spellcheck: "false", "aria-label": "Challenges (JSON)", "data-tip": "One challenge per line: [selector, mode, word, week, xp, arg, min]. mode bits: 1 = the Send ID (else the wallet), 2 = pass arg too, 4 = follow the result's offset" });
  const body = live(async () => {
    const [s] = await view("SeasonsViewFacet", "seasonNow");
    if (!seasonIn.value) seasonIn.value = String(Math.max(1, n(s)));
    if (!text.value) {
      const [list] = await view("SeasonsViewFacet", "seasonChallenges", [BigInt(Math.max(1, n(s)))]);
      text.value = "[\n" + list.map((c) => "  " + JSON.stringify([c.selector, n(c.mode), n(c.word), n(c.week), n(c.xp), String(c.arg), String(c.min)])).join(",\n") + "\n]";
    }
    return h("small.dim", "A challenge names a view of the diamond. Anything that reverts, answers too little or tries to write reads as not met.");
  });
  const parse = () => {
    let rows;
    try {
      rows = JSON.parse(text.value || "[]");
    } catch {
      throw refuse("That isn't valid JSON: one [selector, mode, word, week, xp, arg, min] per challenge.");
    }
    if (!Array.isArray(rows)) throw refuse("A list of challenges, please.");
    return rows.map((r) => ({ selector: r[0], mode: n(r[1]), word: n(r[2]), week: n(r[3]), xp: n(r[4]), arg: BigInt(r[5] ?? 0), min: BigInt(r[6] ?? 0) }));
  };
  return station({
    icon: "🧭",
    title: "Challenges",
    desc: "seasonSetChallenges gives one season its own list (an empty list hands it back to the standing set); seasonSetStandingChallenges sets what every other season plays. At most 32 each.",
    tags: [ownerTag],
    children: [body, h("label.field", "Season", seasonIn), h("label.field", "Challenges", text)],
    actions: [
      verb("Set this season's", "seasonSetChallenges(season, list): only the diamond's owner, for a season that hasn't ended. Claims of a challenge kept as it was stay claimed.", () => sendAs("SeasonsAdminFacet", "seasonSetChallenges", [BigInt(Math.max(1, Math.floor(Number(seasonIn.value) || 1))), parse()], { label: "🧭 Set a season's challenges" }), { icon: "🧭", kind: "ghost", fn: "SeasonsAdminFacet.seasonSetChallenges", xp: 8, done: "Challenges set" }),
      verb("Set the standing set", "seasonSetStandingChallenges(list): only the diamond's owner. Every season without its own list plays these.", () => sendAs("SeasonsAdminFacet", "seasonSetStandingChallenges", [parse()], { label: "🧭 Set the standing challenges" }), { icon: "📌", kind: "ghost", fn: "SeasonsAdminFacet.seasonSetStandingChallenges", xp: 8, done: "Standing set" }),
    ],
  });
}

function potDesk() {
  const seasonIn = h("input", { type: "number", min: 1, step: 1, value: "", "aria-label": "Season", "data-tip": "The season whose pot to fund or sweep" });
  const amt = h("input", { type: "text", value: "100000", inputmode: "decimal", autocomplete: "off", "aria-label": "SEND", "data-tip": "Whole SEND from the owner's ledger balance" });
  const body = live(async () => {
    const [s] = await view("SeasonsViewFacet", "seasonNow");
    if (!seasonIn.value) seasonIn.value = String(Math.max(1, n(s)));
    const p = await view("SeasonsViewFacet", "seasonPot", [BigInt(Math.max(1, Math.floor(Number(seasonIn.value) || 1)))]);
    return h("p.dim", `Season ${seasonIn.value}'s pot: ${fmtSend(p.funded, 0)} funded, ${fmtSend(p.claimed, 0)} claimed${p.swept ? ", swept" : ""}. Sweeping opens ${timeOf(p.claimClosesAt)}.`);
  });
  const sn = () => BigInt(Math.max(1, Math.floor(Number(seasonIn.value) || 1)));
  return station({
    icon: "🪙",
    title: "The season pot",
    desc: "seasonFundPot adds the owner's ledger SEND to a season's pot before it ends; its top 25 players share it after. seasonSweepPot sends what's left to the treasury 60 days after the end. seasonPlace puts the board right after you mark one of the game's own accounts: it leaves, and the next players take the places.",
    tags: [ownerTag],
    children: [body, h("div.row", h("label.field", "Season", seasonIn), h("label.field", "SEND", amt))],
    actions: [
      verb("Fund the pot", "seasonFundPot(season, amount): only the diamond's owner, from their ledger SEND, before the season ends.", () => {
        let wei;
        try {
          wei = parseUnits(String(amt.value || "0").trim(), 18);
        } catch {
          throw refuse(`"${amt.value}" is not an amount`);
        }
        if (wei <= 0n) throw refuse("Fund at least some SEND.");
        return sendAs("SeasonsAdminFacet", "seasonFundPot", [sn(), wei], { label: "🪙 Fund the season pot" });
      }, { icon: "🪙", kind: "gold", fn: "SeasonsAdminFacet.seasonFundPot", xp: 8, done: "Pot funded", fx: "coins" }),
      verb("Sweep the pot", "seasonSweepPot(season): only the diamond's owner, 60 days after the season ends; what wasn't claimed goes to the treasury.", () => sendAs("SeasonsAdminFacet", "seasonSweepPot", [sn()], { label: "🧹 Sweep the season pot" }), { icon: "🧹", kind: "ghost", fn: "SeasonsAdminFacet.seasonSweepPot", xp: 8, done: "Pot swept" }),
      verb("Put the board right", "seasonPlace(season, Send IDs): the game's own accounts leave the season's board and the next players take their places, by the season XP already earned. Anyone may; each update of the game does it too.", async () => {
        const count = n(await view("RhAccountsViewFacet", "rhAccountCount"));
        const ids = Array.from({ length: Math.min(256, count) }, (_, i) => BigInt(i + 1));
        return sendAs("SeasonsFacet", "seasonPlace", [sn(), ids], { label: "🏆 Put the season's board right" });
      }, { icon: "🏆", kind: "ghost", fn: "SeasonsFacet.seasonPlace", done: "Board checked", after: () => body.redraw() }),
    ],
  });
}

/** The points module's hook: shown so anyone can see it can't be called from outside. */
function creditHook() {
  return station({
    icon: "🔗",
    title: "The credit hook",
    desc: "seasonCredit is how XP becomes season XP: the points module calls it on the diamond itself with every award. Nobody else can, the owner included, and the relay can never carry it.",
    children: [h("p.dim", "Try it: the chain refuses (SeasonOnlyDiamond), because only the diamond may credit season XP.")],
    actions: [verb("Credit myself 1,000 XP", "seasonCredit(account, 1000): only the diamond itself may call it (LibRhPoints.award's self-call). Watch the refusal.", () => sendAs("SeasonsFacet", "seasonCredit", [BigInt(RH.account || 1), 1000n], { label: "🔗 seasonCredit from outside" }), { icon: "🔗", kind: "danger", fn: "SeasonsFacet.seasonCredit", expectRevert: true, revertText: "Only the diamond credits season XP", done: "Refused, as it should be" })],
  });
}

