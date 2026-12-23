// House Send IDs (round 5, the owner's decision on U14; game/PUBLIC.md "House Send IDs").
//
// The practice chain's own accounts come from Hardhat's published test mnemonic (the deployer #0, the cast #1-7, #8,
// the SendRH operator #9, #10-19). On the public game each holds a Send ID of its own (game/published.mjs), and nobody
// plays them: they are the house's. ONE list says which Send IDs those are, the save's world.json `published` record
// (game/published.mjs writes it; the server serves it with the world, GET /api/world, the page's C.manifest), and every
// reader goes through this module, the server's (gate/handle-watch.mjs) and the page's alike, so they can't disagree:
//
//   - a house Send ID is a published account's OWN one: a wallet account whose only wallet, and primary, is that
//     account; the owner's @send never is (its founding wallet is the deployer's until the claim), nor a visitor's
//     Send ID a published wallet was linked into before the rule (U12: recorded as not the house's, loudly);
//   - the lists of players leave them out: the XP boards (Biggest Sender, the Hall of Fame, the Universe levels), Season Hall's
//     board, the ID Office's newest list, the Frens Plaza's suggestions (the Rally's boards list Sendlings, not Send
//     IDs); on the chain the points module keeps them off its boards and its settle passes them over
//     (RhPointsFacet.rhSetHouse);
//   - the cast stay where the cast is the content: their own places, their posts and replies, the Plaza's Who to follow
//     (after the players), the realm ranking; only the lists of players drop them;
//   - the owner's marks rule (V25, round 6): a published account's Send ID whose mark the owner took off (the Owner's
//     desk, rhSetHouse(ids, false)) is listed again (`published.houseOff`), and any other Send ID the owner marked is left
//     out (`published.houseOn`), as the chain's boards and settle treat them. Both come from the chain's RhHouseSet events
//     (game/published.mjs houseMarks), and the server never marks an unmarked one again. `house` stays the published
//     accounts' own Send IDs (the name reconciler, gate/handle-watch.mjs, goes by it); the page's lists go by `listed`.
//
// Pure functions of the manifest: no imports, so node (the server, the tests) loads it as it is.

/** RhPointsFacet's house bit in RhAccount.flags (next to adult 1, terms 2, invited 4, no-relay 8). */
export const RH_FLAG_HOUSE = 16;
/** A wallet account (LibRhAccounts RH_KIND_WALLET). */
export const RH_KIND_WALLET = 1;
/** The owner's handle (gate/owner.mjs OWNER_HANDLE): @send is the owner's, never the house's. */
const OWNER_HANDLE = "send";

const lc = (a) => String(a ?? "").toLowerCase();

/**
 * Is Send ID `account` (rhAccount(id) as the view returns it) published account `address`'s own house one?
 * → { house: true } or { house: false, why, warn } (warn: a published wallet inside a Send ID that isn't its own: U12).
 * `founder` (S2 of round 6's review): the wallet that founded it (its RhAccountCreated `wallet`, game/published.mjs
 * founderOf), or null when that can't be read: a Send ID counts as the house's only if that published wallet founded it
 * (or the server's own join made it: `joined`). A visitor's Send ID that a published wallet was linked into and that was
 * then whittled down to that wallet alone, as its primary, is still the visitor's. Without the option (undefined), the
 * founder isn't asked (the page's own callers).
 */
export function judgeHouse(address, account, { founder, joined = false } = {}) {
  const a = lc(address);
  const wallets = [...(account?.wallets ?? [])].map(lc);
  const id = Number(account?.id ?? 0);
  if (!id) return { house: false, why: "no Send ID yet" };
  if (lc(account.handle) === OWNER_HANDLE) return { house: false, why: `@send (Send ID #${id}), the owner's` };
  if (Number(account.kind) !== RH_KIND_WALLET) return { house: false, warn: true, why: `Send ID #${id} is an email account, not a wallet account of its own` };
  if (wallets.length !== 1 || wallets[0] !== a || lc(account.primary) !== a) {
    return { house: false, warn: true, why: `a wallet of Send ID #${id} (wallets ${wallets.join(", ") || "none"}, primary ${lc(account.primary) || "none"}), not a Send ID of its own` };
  }
  if (founder !== undefined && !joined && lc(founder) !== a) {
    return { house: false, warn: true, why: founder ? `in Send ID #${id}, which ${lc(founder)} founded (its only wallet now, but not a Send ID of its own)` : `in Send ID #${id}, whose founding wallet can't be read (counted as not its own)` };
  }
  return { house: true };
}

const ids = (xs) => (Array.isArray(xs) ? xs.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0) : []);
const sorted = (xs) => [...new Set(xs)].sort((p, q) => p - q);

/**
 * world.json `published`: every published account's Send ID, the house's among them, and those that aren't the
 * house's with why. `list`: [{ address, id, house, why?, warn? }] (game/published.mjs inspect()). `marks`: the owner's
 * marks as the chain's RhHouseSet events leave them (Map Send ID -> its latest mark; game/published.mjs houseMarks), or
 * null: then `houseOff` lists the house's Send IDs whose mark the owner took off and `houseOn` any other Send ID the
 * owner marked (each only when there is one, V25).
 */
export function houseRecord(list, at, marks = null) {
  const notHouse = {};
  for (const x of list) if (x.id && !x.house) notHouse[x.address] = { id: x.id, why: x.why ?? "", ...(x.warn ? { warn: true } : {}) };
  const house = sorted(list.filter((x) => x.id && x.house).map((x) => Number(x.id)));
  const rec = { at, accounts: Object.fromEntries(list.map((x) => [x.address, x.id])), house, notHouse };
  if (marks) {
    const off = sorted(house.filter((id) => marks.get(id) === false));
    const on = sorted([...marks].filter(([id, m]) => m === true && !house.includes(Number(id))).map(([id]) => Number(id)));
    if (off.length) rec.houseOff = off;
    if (on.length) rec.houseOn = on;
  }
  return rec;
}

/**
 * `published` with the owner's move just made on the Owner's desk (rhSetHouse(`list`, `house`)), so the owner's own page
 * lists them as the chain now treats them until the server's next record (a new object: houseOf reads it afresh).
 */
export function withMarks(rec, list, house) {
  if (!rec || !Array.isArray(rec.house)) return rec;
  const own = new Set(ids(rec.house));
  const off = new Set(ids(rec.houseOff));
  const on = new Set(ids(rec.houseOn));
  for (const id of ids(list)) {
    if (own.has(id)) house ? off.delete(id) : off.add(id);
    else house ? on.add(id) : on.delete(id);
  }
  const out = { ...rec };
  delete out.houseOff;
  delete out.houseOn;
  if (off.size) out.houseOff = sorted([...off]);
  if (on.size) out.houseOn = sorted([...on]);
  return out;
}

const memo = new WeakMap();
/**
 * The house of a world manifest: { recorded, house, listed, cast } (Sets of Send IDs). `house`: the published accounts'
 * own Send IDs (the record's `house`); `listed`: the ones the page's lists of players leave out, the house's less those
 * whose mark the owner took off (`houseOff`) plus any other the owner marked (`houseOn`); `cast`: the cast's own Send
 * IDs among the house's. An unrecorded world (no `published.house`: this machine's own game, the testnet, a world before
 * the step) has none.
 */
export function houseOf(manifest) {
  if (!manifest || typeof manifest !== "object") return { recorded: false, house: new Set(), listed: new Set(), cast: new Set() };
  const rec = manifest.published;
  const key = rec && typeof rec === "object" ? rec : manifest;
  const hit = memo.get(key);
  if (hit && hit.cast === manifest.cast) return hit.out;
  const house = new Set(ids(rec?.house));
  const off = new Set(ids(rec?.houseOff));
  const listed = new Set([...[...house].filter((id) => !off.has(id)), ...ids(rec?.houseOn)]);
  const byAddress = new Map(Object.entries(rec?.accounts ?? {}).map(([a, id]) => [lc(a), Number(id)]));
  const cast = new Set((manifest.cast ?? []).map((a) => byAddress.get(lc(a))).filter((id) => house.has(id)));
  const out = { recorded: Array.isArray(rec?.house), house, listed, cast };
  memo.set(key, { cast: manifest.cast, out });
  return out;
}

/**
 * The players among `items` (Send IDs, or rows with `idOf(row)`): the house's (`listed`) left out; `keepCast` keeps the
 * cast's (a list where the cast is the content).
 */
export function players(items, manifest, { idOf = (x) => x, keepCast = false } = {}) {
  const { listed, cast } = houseOf(manifest);
  if (!listed.size) return [...items];
  return [...items].filter((x) => {
    const id = Number(idOf(x));
    return !listed.has(id) || (keepCast && cast.has(id));
  });
}

/**
 * A board's rows without the house's, ranked again as the chain's settle ranks them (RhPointsFacet.rhSettleWeek:
 * by place, ties sharing a rank, the house passed over): rows keep their fields, `rank` becomes the players' rank and
 * `prize(rank)` (when given) the rung that rank wins.
 */
export function boardWithoutHouse(rows, manifest, { idOf = (s) => s.account, scoreOf = (s) => s.score, prize = null } = {}) {
  const kept = players(rows, manifest, { idOf });
  let rank = 0;
  let prev = null;
  return kept.map((s, i) => {
    const sc = scoreOf(s);
    if (i === 0 || String(sc) !== String(prev)) {
      rank = i + 1;
      prev = sc;
    }
    return { ...s, rank, ...(prize ? { prize: prize(rank) } : {}) };
  });
}

