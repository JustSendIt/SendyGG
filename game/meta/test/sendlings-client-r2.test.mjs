// Round 2 of the f4d8199 check (the client's half): each test names its #k. Imported as a namespace, so a helper the
// old code lacks fails its own test (not the whole file), and the fail-before runs show the behaviour, not a missing name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as D from "../../public/js/meta/sendlings/data.js";

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public");
const src = (...p) => readFileSync(path.join(PUBLIC, "js", ...p), "utf8");
const { sendlingIdOf } = D;

// #31 of the f4d8199 check: a block-list of invisible and lookalike characters always missed one (U+00AD, Hangul
// fillers, tag characters, fullwidth ＠, √ for a check mark). The contract takes an allow-list now, and the plate the
// same: printable ASCII only, no leading @, no "sendrh" in any case; anything else reads "Sendling #N".
test("names (#31): the plate shows a name only when it passes the contract's allow-list; a spoof reads as its number", () => {
  for (const ok of ["Rocket Pup", "a", "Pip-2", "Mr. T's #1 (v2)!", "x".repeat(25), "send rh", "~tilde~"]) assert.equal(D.validSendlingName?.(ok), true, ok);
  const spoofs = [
    "\u00AD@send", // a soft hyphen before a handle
    "√ send\u00ADrh.com #1", // a check-mark lookalike, and a soft hyphen inside "sendrh"
    "Rock\u00ADet Pup", // looks like "Rocket Pup"
    "\u3164pup", "pup\u115F", "\uFFA0x", // Hangul fillers
    "x\u{E0041}", // a tag character
    "\uFF20send", "\uFE6Bsend", // fullwidth and small at-signs
    "pup \u{1F5F8}", "\u034Fx", "x\uFE0F", "x\u180E", "a\u2028b",
    "@send", "SendRH fan", "my sENDrh", "café", "", " pad", "pad ", "x".repeat(26), 'say "hi"', "back\\slash", "tab\there",
  ];
  for (const bad of spoofs) {
    assert.equal(D.validSendlingName?.(bad), false, JSON.stringify(bad));
    assert.equal(D.plateName(bad), "", JSON.stringify(bad));
  }
  assert.equal(D.sendlingPlate({ id: sendlingIdOf(7).toString(), name: "Rock\u00ADet Pup", level: 3 }), "🧸 Sendling #7 Lv 3");
  // the naming screens check the same rule before a move is sent
  const hatch = src("game", "play", "sendling.js");
  const sheet = src("meta", "sendlings", "panel.js");
  assert.match(hatch, /if \(!validSendlingName\(name\)\) throw refuse/);
  assert.match(sheet, /if \(!validSendlingName\(name\)\) return say/);
  // the owner's (or a moderator's) desk lifts a cleared name's block by its key, as LibSendling.nameKey makes it
  assert.match(hatch, /"SendlingAdminFacet", "sendlingAdminLiftName", \[nameKeyOf\(name\)\]/);
  assert.match(hatch, /const nameKeyOf = \(name\) => keccak256\(toUtf8Bytes\(String\(name\)\.replace\(\/\[A-Z\]\/g/);
});

// #9 of the f4d8199 check: "Give up" sat beside "Take out" with the practice $SEND pre-filled and no confirm, so one
// slip forfeited a pocket's whole, perfectly withdrawable balance.
test("pocket forfeit (#9): offered only when taking all of it out fails, picked from the pocket, confirmed by address and amount", () => {
  assert.equal(D.forfeitAllowed?.({ ok: true, sent: 100n }, 100n), false, "a token that comes out whole is taken out, never given up");
  assert.equal(D.forfeitAllowed?.({ ok: true, sent: 105n }, 100n), false, "a fee-on-top token that comes out is still taken out");
  assert.equal(D.forfeitAllowed?.({ ok: false, sent: 0n }, 100n), true, "a withdrawal that reverts (paused, blocklisted)");
  assert.equal(D.forfeitAllowed?.({ ok: true, sent: 0n }, 100n), true, "a token that moves nothing");
  assert.equal(D.forfeitAllowed?.({ ok: true, sent: 99n }, 100n), true, "a token that keeps a residue");
  const token = "0x1234567890abcdef1234567890ABCDEF12345678";
  const w = D.forfeitWords?.({ token, amount: "12.5", base: 12_500_000n, symbol: "ODD" });
  assert.ok(w, "forfeitWords exists");
  const all = w.title + " " + w.lines.join(" ");
  for (const part of [token, "12.5 ODD", "12500000", "can't be undone"]) assert.ok(all.includes(part), part);
  const hud = src("meta", "sendlings", "hud.js");
  const page = src("game", "play", "pocket.js");
  assert.doesNotMatch(hud, /pocketForfeit\(id, S\.token/, "the HUD's forfeit never takes the token box's (pre-filled) token");
  assert.match(hud, /await c\.pocketWithdrawDryRun\(id, r\.token, r\.amount\)/);
  assert.match(hud, /if \(!forfeitAllowed\(dry, r\.amount\)\) throw/);
  assert.match(hud, /if \(armed\) \{[\s\S]{0,80}c\.pocketForfeit\(id, r\.token/, "a second press, armed with the amount, gives it up");
  const give = page.slice(page.indexOf('"Give it up"'), page.indexOf('"How much of this token?"'));
  assert.doesNotMatch(give, /\btoken\(\)/, "the page's forfeit never reads the Token box");
  assert.match(give, /call\(G\.diamond, PK, "sendlingPocketWithdraw", \[sl\.id, t, have\], me\(\)\)/, "a dry run of the whole balance");
  assert.match(give, /await mustConfirm\(\{ \.\.\.forfeitWords\(/);
  assert.match(src("meta", "sendlings", "chain.js"), /export async function pocketWithdrawDryRun\(id, token, amount\)/);
});

// #24: the sweep takes a rebasing token's growth, so "a Sendling's share is never touched" was untrue.
test("pocket copy (#24): the About page and the owner's desk say rebasing tokens are the depositor's risk", () => {
  const about = src("engine", "about-content.js");
  const page = src("game", "play", "pocket.js");
  for (const [name, text] of [["about-content.js", about], ["pocket.js", page]]) {
    assert.ok(!/share is never touched/.test(text), `${name} still says a Sendling's share is never touched`);
    assert.ok(/Rebasing tokens are the depositor's own risk/.test(text), `${name} says rebasing tokens are the depositor's risk`);
  }
});

/** The draw functions passed to live() in a file: each `live(async … => {` body, by brace matching. */
function liveBodies(text) {
  const out = [];
  for (const m of text.matchAll(/\blive\(async[^{]*\{/g)) {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < text.length && depth; i++) depth += text[i] === "{" ? 1 : text[i] === "}" ? -1 : 0;
    out.push(text.slice(m.index, i));
  }
  return out;
}

// #19 + #21 of the f4d8199 check: the Fitting Room's "Your wardrobe" still sent one LedgerFacet.balanceOf per held
// type on every 15-second tick (the vault split), so a collector's open tab used up the whole RPC budget.
test("Fitting Room (#19, #21): the vault split comes from the one holdings read; no live() draw reads per held type", () => {
  const w = src("game", "play", "wardrobe.js");
  assert.match(w, /inVault: BigInt\(x\.inVault \?\? 0\)/, "holdingsOf keeps wardrobeHoldingsOf's inVault");
  const bodies = liveBodies(w);
  assert.ok(bodies.length >= 6, `the Fitting Room's live() draws (${bodies.length})`);
  for (const b of bodies) {
    const head = b.slice(0, 60).replace(/\s+/g, " ");
    assert.ok(!/viewMany\(/.test(b), `a live() draw batches a read per item: ${head}`);
    assert.ok(!/\[vault, x\.t\.ledgerId\]/.test(b), `a live() draw reads the vault's balance of each held type: ${head}`);
    assert.ok(!/\b(?:held|types|catalogue)\.map\([^\n]*\bview\(/.test(b), `a live() draw reads once per held or catalogue type: ${head}`);
  }
  assert.match(src("meta", "sendlings", "chain.js"), /inVault: big\(x\.inVault \?\? 0\)/);
});

// #20: "Count my items" got the cached promise, so its wardrobeHoldingsOf never ran inside the verb and its Codex
// credit was almost never given.
test("Fitting Room (#20): Count my items reads the holdings again, inside the verb", () => {
  const w = src("game", "play", "wardrobe.js");
  assert.match(w, /function holdingsOf\(account, \{ fresh = false \} = \{\}\) \{\s*const key = String\(account\);\s*if \(!fresh && held\.p/);
  const count = w.slice(w.indexOf('verb("Count my items"'), w.indexOf('verb("Count my items"') + 600);
  assert.match(count, /holdingsOf\(RH\.account, \{ fresh: true \}\)/);
});

// #25: the Rent hint promised a free loan is "live at once"; every loan is an offer the borrower takes.
test("lending desk (#25): the Rent hint says a free loan waits for the borrower to take it", () => {
  const w = src("game", "play", "wardrobe.js");
  assert.ok(!/live at once/.test(w), "no 'live at once'");
  assert.match(w, /0 = free; they take it from their lending desk/);
});

// #58: wardrobeLoansOf lists only live loans, so a borrower found an offer only through the bell.
test("lending desk (#58): offers made to you show under Offered to you, found from WardrobeLent's borrower topic", () => {
  const w = src("game", "play", "wardrobe.js");
  assert.match(w, /topics: \[ev\.topicHash, null, null, topic\]/, "WardrobeLent's third indexed field is the borrower");
  assert.match(w, /loans\.filter\(\(l\) => n\(l\.state\) === 1 && BigInt\(l\.borrower\) === BigInt\(account\)\)/, "only offers still open, to you");
  assert.match(w, /h\("b", "Offered to you"\)/);
  assert.match(w, /offered\.map\(\(l\) => h\("div\.row", loanRow\(l, "in", redraw\), take\(l, redraw\)\)\)/, "Take, and Turn down (loanRow's offered branch)");
  assert.match(w, /"WardrobeLendFacet", "wardrobeTakeFreeLoan", \[l\.id\]/);
  assert.match(w, /"WardrobeLendFacet", "wardrobeAcceptLoan", \[l\.id, l\.rent\]/);
  // the event's shape the page decodes: borrower indexed third
  const lib = readFileSync(path.join(PUBLIC, "..", "..", "contracts", "sendlings", "libraries", "LibWardrobe.sol"), "utf8");
  assert.match(lib, /event WardrobeLent\(\s*uint256 indexed loanId,\s*uint256 indexed lender,\s*uint256 indexed borrower,/);
});

// F: changing what a Sendling keeps now drops its Shine place for the season (one outfit, one place at a time).
test("Rally copy (F): the Fitting Room, the Slots HUD and the Rally say a kept-outfit change takes it off the Shine board", () => {
  const w = src("game", "play", "wardrobe.js");
  assert.match(w, /SHINE_HOLD_HINT = "Changing what a Sendling keeps/);
  assert.equal((w.match(/SHINE_HOLD_HINT/g) ?? []).length >= 3, true, "the mirror and the saved looks show it");
  assert.match(src("meta", "sendlings", "hud.js"), /takes it off this season's Shine board until the new outfit has stayed a week/);
  const r = src("game", "play", "rally.js");
  assert.match(r, /changing what it keeps takes its Shine place off this season's board at once/);
  assert.match(r, /A sent-off Sendling's places drop at once/);
});

// #28 of the f4d8199 check: a walletless refund leaves the build's Spring Core and Blueprint in the vault, but the
// Tinkering station offered only Pellets, the Spark and eggs, so the Core and Blueprint were stuck out of sight.
test("workshop vault (#28): the Spring Core and Blueprint of every build refunded to the vault are offered too", () => {
  const w = src("game", "play", "workshop.js");
  const ids = readFileSync(path.join(PUBLIC, "..", "..", "contracts", "sendlings", "libraries", "LibSendlingIds.sol"), "utf8");
  assert.match(ids, /CORE_BASE = 0x100; \/\/ Spring Core: CORE_BASE \| slot << 4 \| tier/);
  assert.match(ids, /BLUEPRINT_BASE = 0x10000;/);
  assert.match(w, /export const coreId = \(slot, tier\) => workshopId\(0x100 \| \(Number\(slot\) << 4\) \| Number\(tier\)\);/);
  assert.match(w, /export const blueprintId = \(typeId\) => workshopId\(0x10000 \| Number\(typeId\)\);/);
  assert.match(w, /export const CORE_SLOTS = \[0, 1, 2, 3, 4, 6, 7\];/, "the left hand (5) shares the hand's Core");
  const box = w.slice(w.indexOf("function vaultCandidates("), w.indexOf("function vaultBox("));
  assert.match(box, /getEvent\("WorkshopBuildRefunded"\)/);
  assert.match(box, /topics: \[ev\.topicHash, null, "0x" \+ BigInt\(account\)\.toString\(16\)\.padStart\(64, "0"\), "0x" \+ String\(vault\)/, "refunds to this Send ID's vault");
  assert.match(box, /"WorkshopViewFacet", "workshopIdsOf", \[t\]/);
  assert.match(box, /\[BigInt\(r\.core \?\? r\[2\]\), BigInt\(r\.blueprint \?\? r\[4\]\)\]/);
  const lib = readFileSync(path.join(PUBLIC, "..", "..", "contracts", "sendlings", "libraries", "LibWorkshop.sol"), "utf8");
  assert.match(lib, /event WorkshopBuildRefunded\(uint256 indexed buildId, uint256 indexed account, address indexed to, uint256 typeId\)/);
});

// #59: raising a sold-out egg prize's cap at the Loom never put it back in its pool, so eggs still never hatched it.
test("Loom (#59): a cap raise on a sold-out Capsule Egg prize restocks it in the same press", () => {
  const l = src("game", "play", "loom.js");
  const cap = l.slice(l.indexOf('verb("Set the cap"'), l.indexOf('verb("Pin the art"'));
  assert.match(cap, /await restockIfSoldOut\(id\)/);
  assert.match(cap, /"WorkshopEggFacet\.workshopRestock"/, "the verb names the restock it may send");
  const fn = l.slice(l.indexOf("async function restockIfSoldOut("), l.indexOf("function priceDesk("));
  assert.match(fn, /view\("WorkshopViewFacet", "workshopType", \[typeId\]\)/);
  assert.match(fn, /if \(!t\?\.set \|\| !t\.eggPrize \|\| !t\.soldOut\) return;/);
  assert.match(fn, /sendAs\("WorkshopEggFacet", "workshopRestock", \[typeId\]/);
});

// #34 of the f4d8199 check: your own move's onTx cleared the pill's box list while a scan was running, and the scan
// then wrote its pre-move list back, fresh-stamped, for ten minutes. #33: the Hatchery re-scanned every serial on every
// 15-second tick, and a slow scan overlapped the next.
test("box lists (#33, #34): one scan at a time, kept until your own move; a scan a move overtook never writes", async () => {
  assert.equal(typeof D.scanCache, "function", "data.js has scanCache");
  let now = 0;
  const cache = D.scanCache(600_000, () => now);
  let scans = 0;
  let release;
  const slow = () => new Promise((r) => ((release = r), scans++));
  // two draws while a scan runs share it
  const a = cache.get("7", slow);
  const b = cache.get("7", slow);
  assert.equal(scans, 1, "no overlapping scan");
  release(["box-1"]);
  assert.deepEqual(await a, ["box-1"]);
  assert.deepEqual(await b, ["box-1"]);
  assert.deepEqual(await cache.get("7", () => (scans++, ["never"])), ["box-1"], "kept: a redraw reads no scan");
  assert.equal(scans, 1);
  // a scan is running when your own move lands: its older answer is dropped
  now = 700_000; // the list is old, so the 60 s refresh starts a scan
  const stale = cache.get("7", slow);
  cache.bump(); // onTx: the box was given away mid-scan
  release(["box-1"]); // the scan read its pages before the move
  await stale;
  assert.deepEqual(await cache.get("7", () => (scans++, [])), [], "the next read scans again: the pre-move list was never kept");
  assert.equal(scans, 3);
  assert.deepEqual(await cache.get("8", () => (scans++, ["other"])), ["other"], "another Send ID reads its own");
  // the pill and the Hatchery use it, bumped by your own moves and a new Send ID
  const idx = src("meta", "sendlings", "index.js");
  assert.ok(!/S\.boxIds/.test(idx), "no unguarded S.boxIds write");
  assert.match(idx, /const boxIds = scanCache\(BOX_IDS_MS\);/);
  assert.match(idx, /onRh\(onNewAccount\(\(\) => RH\.account, \(\) => \(boxIds\.bump\(\), refresh\(\)\)\)\)/, "a new Send ID only (R38 of the c0b2dc9 check)");
  assert.match(idx, /boxIds\.bump\(\); \/\/ a box may have come or gone/);
  const hatch = src("game", "play", "sendling.js");
  assert.match(hatch, /const heldIds = scanCache\(HELD_IDS_MS\);\s*onTx\(\(t\) => t\?\.status && heldIds\.bump\(\)\);\s*onRh\(onNewAccount\(\(\) => RH\.account, \(\) => heldIds\.bump\(\)\)\);/);
  const mine = hatch.slice(hatch.indexOf("function mineStation("), hatch.indexOf("// --- one Sendling"));
  assert.match(mine, /await Promise\.all\(\[myIds\(RH\.account\), /, "the Hatchery reads the kept list");
  assert.ok(!/\bidsOf\(RH\.account\)/.test(mine), "never a fresh scan per draw");
});

// #45 of the f4d8199 check: "What goes with it" called every opened box "its ten choices show", though a box whose
// opening lapsed gives only its lowest-Shine choice: a buyer paid for a pick of ten and got one.
test("travels (#45): an opened box that lapsed reads as one forced Sendling; a box being opened takes no offer", () => {
  assert.equal(D.stageText?.(3, 255), "an opened Toy Box (its ten choices show)");
  assert.equal(D.stageText?.(3, 6), "an opened Toy Box that gives one Sendling only: #7 (lowest Shine)");
  assert.equal(D.stageText?.(3, 0n), "an opened Toy Box that gives one Sendling only: #1 (lowest Shine)", "forced as the chain hands it (a bigint)");
  assert.match(D.stageText?.(2) ?? "", /no offer can be made on it until it settles/);
  assert.equal(D.stageText?.(4, 3), "an adopted Sendling", "forced means nothing past the box");
  const t = src("game", "play", "travels.js");
  assert.match(t, /const forced = stage === 3 \? Number\(\(await view\("SendlingViewFacet", "sendlingInfo", \[id\]\)\)\.forced \?\? 255\) : 255;/);
  assert.match(t, /stageText\(stage, forced\)/);
});

// #46: "Anyone's Sendling → What goes with it" asked sendlingKeptShineOf of a box too, which reverts, so the whole
// verb failed for exactly the ids whose stage it promised to show. And the travel hash is now (readable, hash, fuel).
test("What goes with it (#46): a box or a sent-off id shows its stage and travel hash; kept Shine only for a Sendling", () => {
  const s = src("game", "play", "sendling.js");
  const v = s.slice(s.indexOf('verb("What goes with it"'), s.indexOf('verb("Whose Sendling is active?"'));
  assert.match(v, /const \[stage, \[readable, hash, fuel\]\] = await Promise\.all\(\[view\("SendlingViewFacet", "sendlingStageOf", \[id\]\), view\("SendlingViewFacet", "sendlingTravelHashOf", \[id\]\)\]\);/);
  assert.match(v, /const kept = n\(stage\) === ADOPTED \? await view\("SendlingViewFacet", "sendlingKeptShineOf", \[id\]\) : null;/);
  assert.ok(!/Promise\.all\(\[[^\]]*sendlingKeptShineOf/.test(v), "kept Shine is never read alongside for any id");
  assert.ok(!/which an NFT loan offer on it pins/.test(s), "no claim the old unpinned loan offers pin it");
  assert.match(v, /Fuel .*\(not in the hash\)/);
});

// #50 of the f4d8199 check: "Pin its pocket" was off by default, and a pin was read from the chain at signing, not
// from what the bidder had been shown: an emptied pocket (or another Sendling's, after the Item id changed) got pinned.
test("Make an offer (#50): pins are what the bidder was shown; a change since stops the bid; a full pocket is pinned by default", () => {
  const o = src("game", "play", "offers.js");
  const make = o.slice(o.indexOf("function makeOffer("), o.indexOf("// --- bids for your items"));
  assert.match(make, /token\.addEventListener\("input", \(\) => \(\(shown = null\), goes\.replaceChildren\(\)\)\)/, "a new Item id clears what was shown");
  assert.match(make, /if \(snap\.tokens && snap\.pocket\) pinPocket\.checked = true;/, "a Sendling with something in its pocket gets its pocket pinned");
  assert.match(make, /if \(\(pinOutfit\.checked \|\| pinPocket\.checked\) && \(!shown \|\| shown\.id !== id\)\) throw refuse/);
  assert.match(make, /if \(hash !== shown\.outfit\) throw refuse\("Its outfit changed since you looked/);
  assert.match(make, /c\.outfitHash = shown\.outfit;/);
  assert.match(make, /if \(hash !== shown\.pocket\) throw refuse\("Its pocket changed since you looked/);
  assert.match(make, /c\.pocketHash = shown\.pocket;/);
  assert.ok(!/c\.(outfitHash|pocketHash) = hash;/.test(make), "never the hash read at signing");
  assert.match(make, /if \(!shown \|\| shown\.id !== id\) \{\s*await look\(id\);\s*throw refuse/, "a Sendling bid shows what goes with it first");
  assert.match(make, /Pins as shown: outfit/, "what will be pinned is on screen");
  assert.match(make, /=== 2\) throw refuse\("A Toy Box being opened takes no offer/);
});

// #51 of the f4d8199 check: the copy said the lister always gets the Sendling back between renters; a full-period
// relist keeps it in escrow, and only the lister's own switch (rentalSetAutoRelist) stops it. A reserved listing is never
// relisted at all now (it comes back to the lister).
test("rental copy (#51): auto-relist keeps the Sendling in escrow until the lister stops it; a reserved listing never relists", () => {
  const r = src("game", "play", "rental.js");
  assert.ok(!/its lister gets it back between renters/.test(r), "no promise of a gap between renters");
  assert.match(r, /stays in the rental escrow: it comes home only when you stop relisting \(Stop relisting, rentalSetAutoRelist\)/);
  assert.match(r, /A listing reserved for one Send ID or a squad is never relisted: it comes back to you\./);
  assert.match(r, /if \(t\.autoRelist && isReserved\(t\)\) throw refuse\(/, "the form says so before listing");
  assert.match(r, /if \(!isReserved\(v\.terms\)\) acts\.push\(verb\(on \? "Stop relisting"/, "no relist switch on a reserved listing");
  assert.match(src("engine", "about-content.js"), /stays in the rental escrow between renters until you stop relisting/);
});

// #40 and #8 of the f4d8199 check: a lender could not commit to the Sendling it priced (the pin was taken when the
// offer landed), and the client must never read a pin off NftLoanOffer (the live struct has none). A world whose NFT
// loan facet predates the pinned offer gets no Sendling offers from the page.
test("NFT loans (#40, #8): a Sendling offer commits to the hash and Fuel floor the lender was shown; pins only via nftLoanOfferPin", () => {
  const bank = src("game", "play", "nftLoan.js");
  const farms = src("screens", "farms", "nft.js");
  assert.match(bank, /sendAs\("NftLoanFacet", "nftLoanCreateOfferPinned", \[st\.col, st\.pin\.id, p, st\.apr, st\.days \* BigInt\(DAY\), expiry, st\.pin\.hash, st\.pin\.fuel\]/);
  assert.match(bank, /const \[readable, hash, fuel\] = await view\("SendlingViewFacet", "sendlingTravelHashOf", \[id\], undefined, at\);/, "the hash and Fuel shown are the ones sent (read at the look's one block: T17 of a00ccec)");
  assert.match(bank, /serialIn\.addEventListener\("input", \(\) => \(\(st\.pin = null\)/, "another Sendling typed forgets the shown pin");
  assert.match(bank, /if \(!\(await pinnable\(\)\)\) throw refuse\("This world's NFT loans predate pinned Sendling offers/);
  assert.match(bank, /const keys = \(await whitelisted\(\)\)\.filter\(\(k\) => pins \|\| !isSendlingId\(k\)\);/, "no Sendling chip without the pinned offer");
  assert.match(bank, /const keys = \(await whitelisted\(\)\)\.filter\(\(k\) => !isSendlingId\(k\)\); \/\/ a Sendling offer names one Sendling/, "Dave never offers on Sendlings");
  assert.match(bank, /if \(!isSendlingId\(o\.collection\) \|\| !\(await pinnable\(\)\)\) return null;\s*try \{\s*const \[pin, minFuel\] = await call\(G\.diamond, "NftLoanFacet", "nftLoanOfferPin"/);
  assert.match(farms, /if \(r\[1\]\[k\] && !isSendlingId\(key\)\) out\.push/, "the farms screen makes no Sendling offer");
  assert.match(farms, /if \(!isSendlingId\(collection\)\) return "";\s*try \{\s*const \[pin, minFuel\] = await view\("NftLoanFacet", "nftLoanOfferPin", \[offerId\]\)/);
  for (const [name, text] of [["nftLoan.js", bank], ["nft.js", farms]]) assert.ok(!/\b(?:o|sel|offer|lastOffer|first)\.pin\b/.test(text), `${name} reads a pin off the offer struct`);
});

// Every client module round 2 touched parses as a module (a source-reading test above can pass on a file the browser
// would refuse to load at all).
test("round 2's client modules parse", async () => {
  const { spawnSync } = await import("node:child_process");
  const files = [
    ["meta", "sendlings", "data.js"], ["meta", "sendlings", "hud.js"], ["meta", "sendlings", "chain.js"], ["meta", "sendlings", "index.js"], ["meta", "sendlings", "panel.js"],
    ["game", "play", "pocket.js"], ["game", "play", "wardrobe.js"], ["game", "play", "workshop.js"], ["game", "play", "loom.js"], ["game", "play", "sendling.js"],
    ["game", "play", "travels.js"], ["game", "play", "offers.js"], ["game", "play", "rental.js"], ["game", "play", "rally.js"], ["game", "play", "nftLoan.js"],
    ["screens", "farms", "nft.js"], ["engine", "about-content.js"],
  ];
  for (const f of files) {
    const r = spawnSync(process.execPath, ["--check", path.join(PUBLIC, "js", ...f)], { encoding: "utf8" });
    assert.equal(r.status, 0, `${f.join("/")}: ${r.stderr.split("\n").slice(0, 6).join(" ")}`);
  }
});

// #35 of the f4d8199 check (the client's half): on an idle Robinhood Chain nothing renews the latest block's
// l1BlockNumber, so the opening panel waited "for the chain to move…" for ever. After 20 s it asks the server for a block
// (POST /api/rh/nudge, rate-limited there) and reads the clock again.
test("opening panel (#35): on a parent-chain clock a box that waits asks the server for a block", () => {
  const panel = src("meta", "sendlings", "panel.js");
  const wait = panel.slice(panel.indexOf("function waitEl("), panel.indexOf("// --- 🧸 Your Sendlings"));
  assert.match(wait, /if \(!ready && clk\.parent && waited >= 20_000 && Date\.now\(\) - w\.nudgedAt >= 20_000 && rhSignedIn\(\)\) \{\s*w\.nudgedAt = Date\.now\(\);\s*await rhNudge\(\);/);
  assert.match(panel, /import \{[^}]*\brhNudge\b[^}]*\} from "\.\.\/\.\.\/sendrh\/rh\.js";/);
});
