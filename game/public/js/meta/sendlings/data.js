// Sendlings in the 3D world: the pure part (no three.js, no page), which the node tests import.
//
// A Sendling's look on the wire (the world card's `sendling`, UNIVERSE.md's player card):
//   { id, name, level, tint, eyeShape, eyeColour, worn: [16 ledger ids] } | null
// ids are uint256: numbers, decimal or 0x strings, or bigints all read the same here.
//
// The wardrobe's sixteen slots (WARDROBE.md, wardrobeWornOf's order): 0 body, 1 face, 2 eyes, 3 head, 4 left hand,
// 5 right hand, 6 back, 7 trail, 8 pet, 9 Vehicle wrap (the backdrop's slot before: every backdrop is a wrap now, worn on
// whatever the Sendling rides, never on it), 10 feet (shoes, since 2026-12-04: each shoe rides its leg, avatar.js
// onLimbs), and five spare (11–15) for kinds to come. A piece is a wardrobe
// copy's ledger id (makeId(KIND_ITEM, 1 << 200 | type)) or a Season Hall item's (makeId(KIND_SEASON, itemId)), which
// fit head, face, back and trail. A type's slots are a mask: a piece fills every slot of it (a two-handed toy both
// hands) and reads in each; an either-hand item fills the one hand it was put in.

export const SLOTS = 16;
/** How many slots have names (the rest are spare). */
export const NAMED_SLOTS = 11;
export const SLOT_NAMES = ["body", "face", "eyes", "head", "left hand", "right hand", "back", "trail", "pet", "vehicle wrap", "feet", "spare 11", "spare 12", "spare 13", "spare 14", "spare 15"];
export const SLOT_ICON = ["👕", "😺", "🕶️", "🎩", "🫲", "🫱", "🎒", "✨", "🐾", "🛞", "👟", "➕", "➕", "➕", "➕", "➕"];
/** The avatar's attachment points (avatar.js `attach` keys) and the Sendling rig's empty each one is (TRAITS.md). */
export const ATTACH_EMPTY = { head: "Attach_Head", face: "Attach_Face", back: "Attach_Back", hand: "Attach_Hand_R", handL: "Attach_Hand_L", body: "Attach_Body", pet: "Attach_Pet", backdrop: "Attach_Backdrop" };
/** Each slot's attachment point on the avatar (avatar.js `attach` keys); the trail is particles, not a model, the
 *  Vehicle wrap skins the ride (wrap.js), shoes hang at the body and ride the legs, and the spare slots have none yet. */
export const SLOT_ATTACH = ["body", "face", "face", "head", "handL", "hand", "back", null, "pet", null, "body", null, null, null, null, null];
/** The catalogue's and the wardrobe manifest's slot names, by slot (WARDROBE.md): a type's `slots` uses these. */
export const SLOT_KEYS = ["body", "face", "eyes", "head", "handLeft", "handRight", "back", "trail", "pet", "wrap", "feet", "slot11", "slot12", "slot13", "slot14", "slot15"];
/** Season Hall's slots (its idx 0 head, 1 face, 2 back, 3 trail) in the wardrobe's, and back. Its face items are
 *  eyewear: on a Sendling they go in the eyes slot (2), never the face (1), which is for face pieces (WARDROBE.md "Eyes
 *  and face", 2026-12-02). */
export const SEASON_TO_SLOT = [3, 2, 6, 7];
export const SEASON_SLOTS = { head: 3, face: 2, back: 6, trail: 7 };
/** The wardrobe manifest's `slot` names (models/wardrobe/manifest.json) → the slots an item may be put on at. */
export const FIT_SLOTS = { body: [0], face: [1], eyes: [2], head: [3], handLeft: [4], hand: [4, 5], back: [6], trail: [7], pet: [8], wrap: [9], feet: [10] };
/** The slots of a mask, in order (bit i = slot i). */
export const maskSlots = (mask) => Array.from({ length: SLOTS }, (_, i) => i).filter((i) => (Number(mask) >> i) & 1);
/** A slot mask from slot names (SLOT_KEYS), e.g. a manifest item's `slots`. */
export const maskOf = (names = []) => names.reduce((m, n) => (SLOT_KEYS.includes(n) ? m | (1 << SLOT_KEYS.indexOf(n)) : m), 0);
/**
 * Where a manifest item is put on, and what it fills: { at: [the slots to offer it at], fills: [its slots] | null }.
 * A multi-slot item (`slots`: a two-handed toy) is put on once and fills them all; an either-hand item ("hand") goes
 * in either hand, one at a time; anything else in its own slot.
 */
export function placesOf(item) {
  if (item?.slots?.length > 1) {
    const all = maskSlots(maskOf(item.slots));
    return { at: [all[0]], fills: all };
  }
  return { at: FIT_SLOTS[item?.slot] ?? [], fills: null };
}
/** An on-chain type's slots (`wardrobeType`: `slots` mask, `eitherHand`) → the slots it may be put on at. */
export const typeSlots = (mask, eitherHand) => (eitherHand ? [4, 5] : maskSlots(mask).slice(0, 1));

export const KIND_ITEM = 4n;
export const KIND_DROP = 6n;
export const KIND_SEASON = 9n;
const LOW248 = (1n << 248n) - 1n;
const LOW200 = (1n << 200n) - 1n;
const SENDLING_COLLECTION = 7_777_777n;

/** A uint256 from anything the chain or the wire hands over (0n for nothing or junk). */
export function big(v) {
  if (typeof v === "bigint") return v;
  if (v == null || v === "") return 0n;
  try {
    return BigInt(typeof v === "number" ? Math.trunc(v) : String(v));
  } catch {
    return 0n;
  }
}

export const wardrobeLedgerId = (typeId) => (KIND_ITEM << 248n) | (1n << 200n) | big(typeId);
export const seasonLedgerId = (itemId) => (KIND_SEASON << 248n) | big(itemId);
export const sendlingIdOf = (serial) => (KIND_DROP << 248n) | (SENDLING_COLLECTION << 64n) | big(serial);
export const serialOf = (id) => Number(big(id) & 0xffffffffffffffffn);
export const isSendlingId = (id) => {
  const v = big(id);
  return v >> 248n === KIND_DROP && (v & LOW248) >> 64n === SENDLING_COLLECTION;
};

/** What a worn piece is: { kind: "wardrobe", typeId } | { kind: "season", itemId } | null (empty or unknown). */
export function pieceOf(ledgerId) {
  const v = big(ledgerId);
  if (!v) return null;
  const kind = v >> 248n;
  if (kind === KIND_SEASON) return { kind: "season", itemId: Number(v & LOW248) };
  if (kind === KIND_ITEM && (v & LOW248) >> 200n === 1n) return { kind: "wardrobe", typeId: Number(v & LOW200) };
  return null;
}

/** The band a 0..99 trait falls in (a value outside clamps to the nearest end), from sendling-looks.json's bands. */
export function bandOf(bands, value) {
  const n = Number(value);
  const v = Math.max(0, Math.min(99, Math.round(Number.isFinite(n) ? n : 50)));
  return bands.find((b) => v >= b.min && v <= b.max) ?? bands[bands.length - 1];
}

/** A tint pack's three colours, from sendling-looks.json ({ primary, secondary, accent }), or null for no such pack. */
export function packColors(looks, tint) {
  const p = looks?.tintPacks?.find((x) => x.id === Number(tint));
  return p ? { primary: p.Tint_Primary, secondary: p.Tint_Secondary, accent: p.Tint_Accent } : null;
}

const clampTrait = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(99, Math.round(n))) : 50;
};

/**
 * A Sendling look from the wire or the chain, made safe to draw: { id: bigint, name, level, tint, eyeShape, eyeColour,
 * worn: bigint[16], element, gear, style }, or null for none (null, a missing field, id 0, or something that isn't an
 * object). A card from an older server (ten ids) reads its six spare slots empty, and one without an element none.
 */
export function normalizeSendling(s) {
  if (!s || typeof s !== "object") return null;
  const id = big(s.id);
  if (!id) return null;
  const worn = Array.from({ length: SLOTS }, (_, i) => big(Array.isArray(s.worn) ? s.worn[i] : 0));
  const tint = Number(s.tint);
  return {
    id,
    name: String(s.name ?? "").slice(0, 40) || `Sendling #${serialOf(id)}`,
    level: Math.max(1, Math.min(99, Math.trunc(Number(s.level) || 1))),
    tint: Number.isInteger(tint) && tint >= 0 && tint < 13 ? tint : 0,
    eyeShape: clampTrait(s.eyeShape),
    eyeColour: clampTrait(s.eyeColour),
    worn,
    ...elementLook(s),
  };
}

/** A look's element gear (elementgear.js): { element 0–5 or null (none, or an older server), gear 0–9, style 0/1 }. */
function elementLook(s) {
  const e = Number(s.element);
  if (s.element === null || s.element === undefined || !Number.isInteger(e) || e < 0 || e > 5) return { element: null, gear: 0, style: 0 };
  const g = Number(s.gear);
  return { element: e, gear: Number.isInteger(g) ? Math.max(0, Math.min(9, g)) : 0, style: Number(s.style) === 1 ? 1 : 0 };
}

/**
 * The Season Hall loadout to draw with a Sendling: the Season items the Sendling wears in head, face, back and trail,
 * and, where it wears nothing at all, the Send ID's own Season Hall look (which keeps working as it is). A slot the
 * Sendling fills with a wardrobe piece shows that piece only.
 */
export function seasonLoadoutWith(sendling, loadout = {}) {
  const s = sendling && Array.isArray(sendling.worn) ? sendling : null;
  const out = {};
  for (const [name, slot] of Object.entries(SEASON_SLOTS)) {
    const p = s ? pieceOf(s.worn[slot]) : null;
    out[name] = p?.kind === "season" ? p.itemId : p ? 0 : Number(loadout?.[name] ?? 0) || 0;
  }
  return out;
}

/**
 * The wardrobe pieces to hang: [{ slot, typeId, attach }] (Season pieces, empty and spare slots left out). A piece
 * that fills several slots (`multiOf(typeId)` gives its slots, from the wardrobe manifest's `slots`) hangs once, at
 * the last of them (a two-handed toy in the right hand, the hand its model is made for).
 */
export function wardrobePieces(worn = [], multiOf = () => null) {
  const out = [];
  for (let slot = 0; slot < SLOTS; slot++) {
    const p = pieceOf(worn[slot]);
    if (p?.kind !== "wardrobe" || !SLOT_ATTACH[slot]) continue;
    const multi = multiOf(p.typeId);
    if (multi?.length > 1 && multi[multi.length - 1] !== slot) continue;
    out.push({ slot, typeId: p.typeId, attach: SLOT_ATTACH[slot] });
  }
  return out;
}

/**
 * The trail a wardrobe piece in the trail slot draws ({ key, week } for social/trails.js), or null: a piece whose manifest
 * entry names a `trail` style (a map find: the Falling Leaves). Richer by tier, as Season Hall's are by week.
 */
export function wardrobeTrailOf(worn = [], man = null) {
  const p = pieceOf(worn[SEASON_SLOTS.trail]);
  const it = p?.kind === "wardrobe" ? man?.items?.[String(p.typeId)] : null;
  return it?.trail ? { key: it.trail, week: 1 + 3 * (it.tier ?? 0) } : null;
}

/** A short key that changes whenever anything drawn of a look changes (to skip redrawing the same look). */
export function lookKey(s) {
  const n = normalizeSendling(s);
  return n ? `${n.id}:${n.tint}:${n.eyeShape}:${n.eyeColour}:${n.worn.join(",")}` : "none";
}

/** The Sendling's part of a nameplate: "🧸 Pip Lv 7" (empty without one); a name the rule refuses reads "Sendling #N". */
export function sendlingPlate(s) {
  const n = normalizeSendling(s);
  return n ? `🧸 ${plateName(n.name) || `Sendling #${serialOf(n.id)}`} Lv ${n.level}` : "";
}

/**
 * Every item of a paged view: `page(from)` answers [items, next] and it reads on until `next` is 0 (S22 of the 78d93b3
 * audit: a cap of 20 pages of sendlingIdsOf hid every box minted past serial 20,000). It stops if a page doesn't move on.
 */
export async function allPages(page, first = 1n) {
  const out = [];
  const seen = new Set();
  for (let from = BigInt(first); from !== 0n && !seen.has(from); ) {
    seen.add(from);
    const [items, next] = await page(from);
    out.push(...[...items].map((x) => BigInt(x)));
    from = BigInt(next ?? 0);
  }
  return out;
}

/**
 * A list read by a slow scan (every serial, sendlingIdsOf's pages), kept `ms` for one key (a Send ID), and dropped at
 * once by bump() (your own move landed, a new Send ID). A scan that a bump overtook never writes its answer (#34 of the
 * f4d8199 check: a move that landed mid-scan was lost under the scan's older list for ten minutes), and callers that ask
 * while a scan runs share it (#33: no overlapping scans). get(key, scan) → Promise<list>.
 */
export function scanCache(ms, clock = () => Date.now()) {
  let gen = 0;
  let val = null;
  let pending = null;
  return {
    bump() {
      gen++;
      val = null;
      pending = null;
    },
    get generation() {
      return gen;
    },
    get(key, scan) {
      if (val && val.key === key && clock() - val.at < ms) return Promise.resolve(val.list);
      if (pending && pending.key === key && pending.gen === gen) return pending.p;
      const g = gen;
      const at = clock();
      const p = (async () => scan())() // the scan starts now: a second caller in the same tick shares it
        .then(
          (list) => {
            if (g === gen) val = { key, at, list };
            if (pending?.p === p) pending = null;
            return list;
          },
          (e) => {
            if (pending?.p === p) pending = null;
            throw e;
          },
        );
      pending = { key, gen: g, p };
      return p;
    },
  };
}

/**
 * An onRh listener that runs `fn` only when the Send ID (`account()`) really changed (R38 of the c0b2dc9 check): rh.js
 * calls its listeners after every refresh of the session, every 10–15 s on a page with the SendRH bar, and a bump on
 * each of those dropped the kept box lists and re-scanned every serial on every tick. (The lists are kept per Send ID,
 * so a new one never reads another's.)
 */
export function onNewAccount(account, fn) {
  let last = String(account() ?? "");
  return () => {
    const now = String(account() ?? "");
    if (now === last) return;
    last = now;
    fn();
  };
}

/**
 * What `block.number` reads inside a contract, from the "latest" block (S23): on an Arbitrum Nitro chain (Robinhood
 * Chain) the parent chain's block (l1BlockNumber), which only time moves, so a transaction sent now lands at that same
 * number; elsewhere the block's own number, and a transaction lands in the next one. { n, parent }.
 */
export function evmBlockOf(block) {
  if (block?.l1BlockNumber !== undefined && block.l1BlockNumber !== null) return { n: Number(BigInt(block.l1BlockNumber)), parent: true };
  return { n: Number(BigInt(block?.number ?? 0)), parent: false };
}
/** Whether a settle sent now lands from `settleFrom` on, by that block clock. */
export const settlesNow = (clock, settleFrom) => (clock.parent ? clock.n : clock.n + 1) >= Number(settleFrom);

/**
 * A name a player may give a Sendling (#31 of the f4d8199 check; LibSendling.validName): 1–25 characters, printable
 * ASCII only (a space to a tilde), no `"` or `\`, no space at either end, no two spaces in a row (a plate shows a run
 * of spaces as one, so "Rocket  Pup" would pass for "Rocket Pup": R28), no leading "@" (a handle), and no "sendrh" in
 * any case (the trusted badge's words). Nothing invisible, direction-changing or lookalike can pass an allow-list.
 */
export function validSendlingName(name) {
  const s = String(name ?? "");
  if (!s.length || s.length > 25 || !/^[\x20-\x7E]+$/.test(s)) return false;
  if (/["\\]/.test(s) || s[0] === " " || s[s.length - 1] === " " || s.includes("  ") || s[0] === "@") return false;
  return !/sendrh/i.test(s);
}

/**
 * A Sendling's name as a plate shows it (S20, #31): the name when it passes the contract's rule (validSendlingName),
 * else "" (the caller shows "Sendling #N"). The chain refuses such names now; this covers any it took before.
 */
export const plateName = (name) => (validSendlingName(name) ? String(name) : "");

/**
 * Why sendlingNameAvailableFor(name, account, id) said no, in words (its `why`, in sendlingName's order: T16 of the
 * a00ccec check), so a naming preflight says what the chain would refuse. `held`: the Sendling the name is held for now
 * (sendlingNameHeldFor: the one a moderator's clear took it from; 0 once it took the name back, was sent off or the owner
 * released the hold), asked for why 3, 4 and 5: a refusal names the hold when there is one and never promises one that
 * isn't there (V22).
 */
export function nameRefusal(why, name, held = 0n) {
  const q = `“${name}”`;
  switch (Number(why)) {
    case 1:
      return `${q} breaks the name rule.`;
    case 2:
      return `${q} was cleared by the owner and stays blocked: only the owner lifts that block.`;
    case 3:
      return `${q} was cleared by a moderator and stays blocked until the owner or a moderator lifts it${big(held) ? `; then it goes back to Sendling #${serialOf(held)}, the one it was cleared from` : ""}.`;
    case 4:
      return big(held)
        ? `A moderator wallet of your Send ID cleared ${q}: it is held for Sendling #${serialOf(held)}, the one it was cleared from, and your Send ID never takes it for any other Sendling.`
        : `A moderator wallet of your Send ID cleared ${q}: your Send ID never takes it, even once the block is lifted.`;
    case 5:
      return `${q} went back to the Sendling a moderator cleared it from${big(held) ? ` (Sendling #${serialOf(held)})` : ""}: only that Sendling may take it, until the owner releases it.`;
    case 6:
      return `${q} is another Sendling's name.`;
    default:
      return `${q} can't be given to this Sendling now.`;
  }
}

/**
 * May a pocket token be given up (#9 of the f4d8199 check)? Only one that won't come out: a dry run of
 * sendlingPocketWithdraw of the whole balance (`dry`: { ok, sent }) reverted, or sent less than the balance (a token
 * that keeps a residue or moves nothing). A token that comes out is taken out, never forfeited.
 */
export const forfeitAllowed = (dry, balance) => !dry?.ok || big(dry.sent) < big(balance);

/**
 * The confirm before a forfeit: the token by its full address and the exact amount given up (as the token counts it,
 * and in base units), and that it can't be undone. { title, lines }
 */
export function forfeitWords({ token, amount, base, symbol }) {
  return {
    title: `Give up ${amount} ${symbol} for good?`,
    lines: [
      `Token ${token} (${symbol}): its address is what tells it apart; anyone can make a token with any name.`,
      `All of it leaves your Sendling's books: exactly ${amount} ${symbol} (${big(base).toString()} in the token's base units).`,
      "The tokens stay in the pocket contract for the owner's sweep to the treasury. It can't be undone.",
    ],
  };
}

/**
 * A dry run (an eth_call, `read`) of taking all of a pocket token out, as the forfeit's gate needs it (R29 of the c0b2dc9
 * check): { ok: true, sent } when it works, { ok: false, sent: 0n } ONLY when the chain refused it (the read ran and
 * the call reverted: call()'s TxError with `revert`), and a thrown "couldn't check" error for anything else (a gate's
 * limit, a dropped connection), so a read that never ran never opens a forfeit.
 */
export async function withdrawDryRun(read) {
  try {
    return { ok: true, sent: big(await read()) };
  } catch (e) {
    if (e?.revert === true) return { ok: false, sent: 0n };
    throw Object.assign(new Error(`Couldn't check whether that token comes out (${e?.message ?? e}), so it can't be given up now: nothing was given up. Try again in a moment.`), { cause: e, unchecked: true });
  }
}

/**
 * The Slots HUD's armed forfeit (R29): which Sendling, which token and how much (base units) its confirm gives up,
 * and until when. armedFor() hands it back only for exactly that Sendling, token and amount, in time; anything else
 * (another Sendling picked, the balance changed) is not armed.
 */
export const armForfeit = ({ id, token, base, amount, symbol, msg = "", ms, now = Date.now() }) => ({ id: big(id), token: String(token), base: big(base), amount, symbol, msg, until: now + ms });
export const armedFor = (armed, { id, token, base, now = Date.now() }) =>
  armed && now < armed.until && armed.id === big(id) && armed.token.toLowerCase() === String(token ?? "").toLowerCase() && armed.base === big(base) ? armed : null;

/** A Toy Box's or Sendling's stage (sendlingStageOf) in words, as a bidder, buyer or renter should read it. */
export const STAGE_TEXT = ["no such box", "a sealed Toy Box", "a Toy Box being opened (no offer can be made on it until it settles)", "an opened Toy Box (its ten choices show)", "an adopted Sendling", "sent off"];
/**
 * The stage in words, with an opened box's forced choice (sendlingInfo.forced, 255 = none: #45 of the f4d8199 check): a
 * box whose opening lapsed gives one Sendling only, the lowest-Shine of its ten, and must never read as a free pick.
 */
export function stageText(stage, forced = 255) {
  const s = Number(stage);
  if (s === 3 && Number(forced) !== 255) return `an opened Toy Box that gives one Sendling only: #${Number(forced) + 1} (lowest Shine)`;
  return STAGE_TEXT[s] ?? `stage ${s}`;
}

/** "1:02:03" / "4:05" for a wait of `sec` seconds (0 → "now"). */
export function clock(sec) {
  const s = Math.max(0, Math.ceil(Number(sec) || 0));
  if (!s) return "now";
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

/** Shine → a rarity word for tiles (the 2D Sendlings layer's bands). */
export const rarityOfShine = (shine) => (shine >= 520 ? "legendary" : shine >= 470 ? "epic" : shine >= 420 ? "rare" : "common");
