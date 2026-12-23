// V30 (round 6): the Moderators' Lodge's "Take the @handle away" sent rhAdminClearHandles([id], [key]) and said "✅ Name
// taken away" whatever the chain did. The facet skips an entry without reverting when the account is protected (a
// moderator's or the owner's, for anyone but the owner) or when its handle is no longer the key (renamed since the read,
// which came from an 8-second cache), so the moderator was told an @handle was gone that was still there. The verb now
// reads the account fresh, refuses a protected one before the move, and is done only when the receipt holds the clear's
// RhHandleSet for that account. The page runs as written (client-harness.mjs) over a stand-in chain.
import assert from "node:assert/strict";
import { test } from "node:test";
import { H, clear, h, live, real, refuse, station, stub, verb } from "./client-harness.mjs";

const ME = "0x" + "a1".repeat(20);
const OWNER = "0x" + "0e".repeat(20);
const MOD_WALLET = "0x" + "b2".repeat(20);
const PLAYER_WALLET = "0x" + "c3".repeat(20);
const G = { owner: OWNER, refreshers: new Set(), diamond: "0x" + "d".repeat(40) };
const world = { me: ME, accounts: new Map(), mods: new Set([ME, MOD_WALLET]), sent: [], reads: [], skip: false };
const account = (id, handle, wallets) => world.accounts.set(id, { id: BigInt(id), handle, wallets, primary: wallets[0], flags: 3n });

async function view(facet, fn, args = []) {
  if (fn === "rhIsModerator") return world.mods.has(String(args[0]).toLowerCase());
  if (fn === "rhAccountStanding") return { readOnly: false, strikes: 0n, reason: "0x" + "0".repeat(64), probation: false };
  if (fn === "rhAccountOf") return 0n;
  throw new Error(`stand-in chain: no ${facet}.${fn}`);
}
/** The facet's rule: each entry is cleared only if its handle is still the key and, for anyone but the owner, it isn't protected. */
async function sendAs(facet, fn, args) {
  world.sent.push({ facet, fn, args });
  const logs = [];
  if (fn === "rhAdminClearHandles") {
    const byOwner = world.me === OWNER;
    for (const [k, idB] of args[0].entries()) {
      const a = world.accounts.get(Number(idB));
      const key = "0x" + Buffer.from(String(a.handle).toLowerCase()).toString("hex").padEnd(64, "0");
      const prot = a.wallets.some((w) => w === OWNER || world.mods.has(w));
      if (world.skip || key !== args[1][k] || (!byOwner && prot)) continue;
      a.handle = "";
      logs.push({ name: "RhHandleSet", args: { account: idB, key: "0x" + "0".repeat(64), display: "0x" + "0".repeat(64) } });
    }
  }
  return { status: 1, logs };
}
let pick = 0;
stub("*", { h, clear, live, verb, station, refuse, grid: (...xs) => h("div.grid", ...xs), useCss: () => {}, rewards: () => h("div.rewards"), countdown: () => h("span.countdown"), meter: () => h("span.meter"), say: () => h("p") });
stub("chain.js", { C: { accounts: [], manifest: {} } });
stub("game.js", { view, sendAs, G, me: () => world.me, CAST: [], depositSend: async () => ({}), walletSend: async () => ({}) });
stub("state.js", { P: { world: { modules: {} } } });
stub("screens/kit.js", { refuse, now: async () => 0, TOKEN: { SEND: 1n } });
stub("sendrh/rh.js", { RH: { account: 0, session: {} }, onRh: () => () => {}, rhJoined: () => false, rhRead: async () => null, rhSignedIn: () => false, rhWrite: async () => ({}) });
stub("game/play/wall.js", { tokenList: () => [] });
stub("game/play/idoffice.js", {
  REASONS: [["spam", "Spam"]],
  live,
  hasRh: () => true,
  rhBar: () => h("div.bar"),
  rhNow: async () => {},
  chipBtn: () => h("button.chip"),
  needJoin: () => h("p"),
  nameFrom: (a, id) => (a?.handle ? `@${a.handle}` : `Send ID #${id}`),
  rhName: async (id) => `Send ID #${id}`,
  rhNames: async (ids) => new Map(ids.map((i) => [Number(i), `Send ID #${i}`])),
  resolveAccount: async () => pick,
  forgetAccount: () => {},
  rhAccountView: async (id, fresh = false) => (world.reads.push({ id: Number(id), fresh }), structuredClone(world.accounts.get(Number(id)))),
  reasonText: async () => "",
  tagReason: () => "0x" + "0".repeat(64),
  dateOf: () => "",
  fmtS: (v) => String(v),
  utcDay: () => 0,
});
real("game/play/lodge.js");
const lodge = (await import("../../public/js/game/play/lodge.js")).default;
lodge.play(h("main"), { go() {} });
const take = H.verbs.filter((v) => v.label === "Take the @handle away").at(-1);
const reset = () => {
  world.sent.length = 0;
  world.reads.length = 0;
  world.skip = false;
  world.me = ME;
};

test("take the @handle away (V30): done only when the receipt shows the clear; a skipped clear is refused in plain words", async () => {
  assert.ok(take, "the bench has the verb");
  // a player's @pepe: cleared, and the receipt says so
  reset();
  account(12, "pepe", [PLAYER_WALLET]);
  pick = 12;
  const r = await take.run();
  assert.deepEqual(world.sent.map((s) => s.fn), ["rhAdminClearHandles"]);
  assert.equal(r.logs[0].name, "RhHandleSet");
  assert.deepEqual(world.reads, [{ id: 12, fresh: true }], "the account read fresh, never from the 8-second cache");
  // the chain skips it (renamed since the read, as the facet sees it): mined, but nothing was taken away, and the verb says so
  reset();
  account(13, "moon", [PLAYER_WALLET]);
  pick = 13;
  world.skip = true;
  await assert.rejects(take.run(), /@moon was left alone: the chain skipped it \(a moderator's or the owner's account, or it was renamed since you looked\), so nothing was taken away/);
  assert.equal(world.sent.length, 1, "the move was sent; its receipt has no RhHandleSet");
});

test("take the @handle away (V30): a moderator's or the owner's account is refused before the move for a moderator; the owner may", async () => {
  reset();
  account(20, "dave", [MOD_WALLET]);
  pick = 20;
  await assert.rejects(take.run(), /@dave is a moderator's or the owner's account: only the diamond's owner takes its @handle away/);
  assert.equal(world.sent.length, 0, "no move the chain would skip");
  account(21, "boss", [OWNER]);
  pick = 21;
  await assert.rejects(take.run(), /@boss is a moderator's or the owner's account/);
  assert.equal(world.sent.length, 0);
  // the diamond's owner clears a protected account's @handle: the chain does, and the receipt says so
  world.me = OWNER;
  pick = 20;
  const r = await take.run();
  assert.equal(r.logs.length, 1);
  assert.equal(world.accounts.get(20).handle, "");
});
