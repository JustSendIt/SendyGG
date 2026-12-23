// T22 of the a00ccec check (the owner's decision 10: "For the Sequencer verb the gate now always refuses once the owner
// names Sendy: hide it, or let it run as the read-only preflight it is, with honest copy"). The Sequencer Beacon
// (game/public/js/game/play/sequencer.js) runs as written in node (the client harness of game/meta/test, over a stand-in
// DOM and a stand-in chain), so a test presses the verbs a player would and reads what the page sends.
import { test } from "node:test";
import assert from "node:assert/strict";
import { H, clientUrl, find, h, clear, live, real, realUrl, refuse, station, stub, textOf, verb, verbsIn } from "../../meta/test/client-harness.mjs";

const A = (n) => "0x" + n.toString(16).padStart(40, "0");
const DIAMOND = A(0xd1);
const ME = A(0xbeef);
const ACCOUNTS = [ME, ...[1, 2, 3, 4, 5, 6, 7].map((i) => A(0xca00 + i))]; // C.accounts on a visitor's page: the visitor, then the cast
const SENDY = ACCOUNTS[1];
const RUGGER = ACCOUNTS[2];
const NAMES = ["You", "Sendy", "Rugger", "Paper Hands", "Dave", "Farmer Send", "Merlina", "Pepe"];

const NET = { testnet: false, visitor: true };
const chain = { attesters: new Set(), down: false, owner: null, sent: [], dryRuns: [] };
const lc = (a) => String(a).toLowerCase();
const VIEWS = {
  sequencerStatus: () => ({ down: chain.down, ok: !chain.down, readyAt: 0n, round: 1n, changedAt: 0n, gracePeriod: 3600n, attesterCount: BigInt(chain.attesters.size) }),
  sequencerIsAttester: ([a]) => chain.attesters.has(lc(a)),
  sequencerAttesters: () => [...chain.attesters],
  sequencerIsUp: () => [!chain.down, chain.down ? 1n : 0n, 0n],
  sequencerConfig: () => ({ minGracePeriod: 60n, maxGracePeriod: 86400n, defaultGracePeriod: 3600n, maxAttesters: 16n }),
  sequencerHistory: () => [],
  sequencerLatestRoundData: () => [1n, 0n, 0n, 0n, 1n],
};

real("game/play/sequencer.js");
stub("chain.js", {
  C: { accounts: ACCOUNTS },
  NET,
  // the page's read-only call (eth_call from the given account): a dry run, the beacon's answer without a transaction
  call: async (to, contract, fn, args, from) => {
    chain.dryRuns.push({ to, contract, fn, args, from: lc(from) });
    // the beacon's own refusals, as chain.js call() throws them (a TxError: the decoded error, and that the call reverted)
    const no = (name) => Object.assign(new Error(name), { preflight: true, revert: true, decoded: { name, args: [], text: name } });
    if (fn === "sequencerPost" && !chain.attesters.has(lc(from))) throw no("SequencerNotAttester");
    if (fn === "sequencerPost" && args[0] === chain.down) throw no("SequencerSameStatus");
  },
  timeTravel: async () => {},
  // what game.js act() (loaded as written below, V20) takes from chain.js
  TxError: class TxError extends Error {
    constructor(decoded, extra = {}) {
      super(decoded.text);
      this.decoded = decoded;
      Object.assign(this, extra);
    }
  },
  onTx: () => () => {},
});
stub("game.js", {
  CAST: NAMES.map((n) => ({ name: () => n, emoji: "🙂" })),
  G: { diamond: DIAMOND },
  me: () => ME,
  sendAs: async (contract, fn, args, o = {}) => (chain.sent.push({ contract, fn, args, from: lc(o.from ?? ME) }), { hash: "0x01", logs: [] }),
  view: async (contract, fn, args = []) => {
    if (!VIEWS[fn]) throw new Error(`no stand-in view ${contract}.${fn}`);
    return VIEWS[fn](args);
  },
});
const shown = { toasts: [], xp: 0 }; // what game.js act() showed and awarded (V20)
stub("state.js", { P: { days: {} }, today: () => "2026-11-24", gainXP: (n) => (shown.xp += n), master: () => {}, track: () => {}, save: () => {} });
stub("ui.js", { h, clear, toast: (text) => shown.toasts.push(typeof text === "string" ? text : textOf(text)) });
stub("sfx.js", { SFX: { play: () => {} } });
stub("screens/kit.js", { live, refuse, isOwner: () => chain.owner !== null && lc(ME) === lc(chain.owner), span: (n) => `${n}s`, eventOf: () => null });
stub("screens/farms/common.js", { hasModule: () => true, now: async () => 1_800_000_000, tryView: async () => null });
stub("engine/ui-game.js", { verb, station, grid: (...xs) => h("div.grid", ...xs), castPicker: () => h("div.picker"), countdown: () => h("span"), presets: () => h("div"), rewards: () => h("div"), say: (who, text) => h("p.say", text), stat: () => h("div.stat"), useCss: () => {} });
const place = (await import(clientUrl("game/play/sequencer.js"))).default;

/** Opens the place and draws a station's live parts; its verbs. */
async function open(title) {
  chain.sent.length = 0;
  chain.dryRuns.length = 0;
  const root = h("div");
  place.play(root, {});
  const s = H.stations.filter((x) => x.opts.title === title).at(-1); // this opening's
  for (const body of find(s, (e) => typeof e.redraw === "function")) await body.redraw();
  return { s, verbs: verbsIn(s), chat: () => textOf(root.querySelector("div.pl-sequencer-chat")) };
}

test("the Sequencer Beacon (T22): on the shared worlds a named Sendy's post is a dry run that sends nothing, with copy that says so", async () => {
  chain.attesters = new Set([lc(SENDY)]);
  for (const [net, down] of [[{ testnet: false, visitor: true }, false], [{ testnet: true, visitor: false }, true]]) {
    Object.assign(NET, net);
    chain.down = down;
    const { verbs, chat } = await open("The radio crew");
    const v = verbs.find((b) => /Sendy/.test(b.label));
    assert.equal(v.label, down ? "Would Sendy's all-clear count?" : "Would Sendy's outage count?", JSON.stringify(net));
    assert.match(v.tip, /only asked: a free dry run of sequencerPost that sends nothing/);
    assert.match(v.tip, /the cast never posts the beacon for a visitor/);
    assert.ok(!v.o.fn && !v.o.expectRevert, "no Codex credit for a post that never happened, and no refusal to stage");
    assert.equal(await v.run(), true);
    assert.deepEqual(chain.dryRuns, [{ to: DIAMOND, contract: "SequencerFacet", fn: "sequencerPost", args: [!down], from: lc(SENDY) }], "the beacon is asked, from Sendy's account");
    assert.deepEqual(chain.sent, [], "and nothing is sent: the game server would refuse Sendy's post for a visitor");
    assert.match(chat(), /I only ask, never post/);
  }
});

test("the Sequencer Beacon (T22): this machine's own page still has a named Sendy post for real; an un-named Sendy is the refusal demo everywhere", async () => {
  chain.attesters = new Set([lc(SENDY)]);
  chain.down = false;
  Object.assign(NET, { testnet: false, visitor: false });
  let { verbs } = await open("The radio crew");
  let v = verbs.find((b) => /Sendy/.test(b.label));
  assert.equal(v.label, "Sendy calls in an outage");
  await v.run();
  assert.deepEqual(chain.sent, [{ contract: "SequencerFacet", fn: "sequencerPost", args: [true], from: lc(SENDY) }]);
  chain.attesters = new Set();
  for (const net of [{ testnet: false, visitor: true }, { testnet: true, visitor: false }, { testnet: false, visitor: false }]) {
    Object.assign(NET, net);
    ({ verbs } = await open("The radio crew"));
    v = verbs.find((b) => /Sendy/.test(b.label));
    assert.equal(v.label, "Sendy tries to post");
    assert.equal(v.o.expectRevert, true, "the page's own preflight read shows the beacon refusing him (never sent)");
    assert.equal(/even a named Sendy only asks the beacon/.test(v.tip), net.testnet || net.visitor, JSON.stringify(net));
  }
});

test("the Sequencer Beacon (T22): the owner still runs the place on a shared world, from their own wallet", async () => {
  Object.assign(NET, { testnet: false, visitor: true });
  chain.owner = ME;
  chain.attesters = new Set();
  chain.down = false;
  // the mast: the owner names themselves, then posts the outage and the all-clear from their own account
  let { verbs } = await open("The mast");
  let v = verbs.find((b) => b.label === "Join the radio crew");
  await v.run();
  assert.deepEqual(chain.sent, [{ contract: "SequencerFacet", fn: "sequencerSetAttester", args: [ME, true], from: lc(ME) }]);
  chain.attesters.add(lc(ME));
  ({ verbs } = await open("The mast"));
  await verbs.find((b) => b.label === "Post an outage").run();
  assert.deepEqual(chain.sent, [{ contract: "SequencerFacet", fn: "sequencerPost", args: [true], from: lc(ME) }]);
  chain.down = true;
  ({ verbs } = await open("The mast"));
  await verbs.find((b) => b.label === "Post: the sequencer is back").run();
  assert.deepEqual(chain.sent, [{ contract: "SequencerFacet", fn: "sequencerPost", args: [false], from: lc(ME) }]);
  // the Owner's desk names the picked cast member (Sendy) from the owner's own account
  ({ verbs } = await open("The station chief's desk"));
  await verbs.find((b) => b.label === "Name or retire").run();
  assert.deepEqual(chain.sent, [{ contract: "SequencerFacet", fn: "sequencerSetAttester", args: [SENDY, true], from: lc(ME) }]);
  chain.owner = null;
});

// U21 of the e099c46 check: the owner can name Rugger too (the desk's picker lists every cast member). Then the beacon
// would take his fake all-clear, and on the shared worlds the gate refuses the cast's post for a visitor: the old verb
// showed that refusal as "The beacon ignores Rugger", under copy saying he isn't an attester, and awarded it as the demo.
test("the Sequencer Beacon (U21): once the owner names Rugger, his fake all-clear on a shared world is a dry run that sends nothing, with copy that says so", async () => {
  chain.attesters = new Set([lc(RUGGER)]);
  for (const [net, down] of [[{ testnet: false, visitor: true }, true], [{ testnet: true, visitor: false }, true], [{ testnet: false, visitor: true }, false]]) {
    Object.assign(NET, net);
    chain.down = down;
    const { verbs, chat } = await open("The radio crew");
    const v = verbs.find((b) => /Rugger/.test(b.label));
    assert.equal(v.label, "Would Rugger's fake all-clear count?", JSON.stringify(net));
    assert.doesNotMatch(v.tip, /isn't an attester/, "the crew list shows him, and so does the copy");
    assert.match(v.tip, /The owner named Rugger an attester, so the beacon would take an all-clear from his account/);
    assert.match(v.tip, /only asked: a free dry run of sequencerPost\(false\) that sends nothing/);
    assert.match(v.tip, /the cast never posts the beacon for a visitor, Rugger included/);
    assert.ok(!v.o.fn && !v.o.expectRevert, "no gate refusal to stage as the beacon's, and no Codex credit for a post that never happened");
    assert.equal(await v.run(), true);
    assert.deepEqual(chain.dryRuns, [{ to: DIAMOND, contract: "SequencerFacet", fn: "sequencerPost", args: [false], from: lc(RUGGER) }], "the beacon is asked, from Rugger's account");
    assert.deepEqual(chain.sent, [], "and nothing is sent");
    assert.match(chat(), down ? /The beacon would take it: the owner put me on the crew/ : /nothing to fake: the beacon refuses a repeated status, even from the crew/);
  }
});

test("the Sequencer Beacon (U21): this machine's own page sends a named Rugger's all-clear and the beacon takes it; un-named he is the refusal demo everywhere", async () => {
  Object.assign(NET, { testnet: false, visitor: false });
  chain.attesters = new Set([lc(RUGGER)]);
  chain.down = true;
  let { verbs } = await open("The radio crew");
  let v = verbs.find((b) => /Rugger/.test(b.label));
  assert.equal(v.label, "Rugger fakes an all-clear");
  assert.ok(!v.o.expectRevert, "the beacon takes it: it is no refusal demo");
  assert.match(v.tip, /The owner named Rugger an attester, so the beacon takes his post/);
  await v.run();
  assert.deepEqual(chain.sent, [{ contract: "SequencerFacet", fn: "sequencerPost", args: [false], from: lc(RUGGER) }]);
  chain.down = false;
  ({ verbs } = await open("The radio crew"));
  v = verbs.find((b) => /Rugger/.test(b.label));
  assert.equal(v.o.expectRevert, true);
  assert.match(v.tip, /on the crew \(the owner named him\), but the beacon already shows the sequencer up: a repeated status is refused/);
  chain.attesters = new Set();
  for (const net of [{ testnet: false, visitor: true }, { testnet: true, visitor: false }, { testnet: false, visitor: false }]) {
    Object.assign(NET, net);
    ({ verbs } = await open("The radio crew"));
    v = verbs.find((b) => /Rugger/.test(b.label));
    assert.equal(v.label, "Rugger fakes an all-clear", JSON.stringify(net));
    assert.equal(v.o.expectRevert, true, "the beacon refuses him (SequencerNotAttester): on a shared world the page's own preflight read");
    assert.match(v.tip, /the beacon refuses: he isn't an attester/);
  }
});

// V20 of the 27fd58f check: the crew's verbs were chosen when the station was drawn (up to 15 s ago, longer while the page
// is busy). The owner names Rugger meanwhile; the stale "isn't an attester" verb then sent a post the gate refuses, and
// act() showed that refusal as the beacon's and awarded it.
test("the Sequencer Beacon (V20): a crew verb drawn before the owner named Rugger (or Sendy) is refused when pressed, sending and asking nothing", async () => {
  Object.assign(NET, { testnet: false, visitor: true });
  chain.attesters = new Set();
  chain.down = true;
  const { verbs } = await open("The radio crew");
  const rugger = verbs.find((b) => /Rugger/.test(b.label));
  const sendy = verbs.find((b) => /Sendy/.test(b.label));
  assert.equal(rugger.label, "Rugger fakes an all-clear");
  assert.equal(sendy.label, "Sendy tries to post");
  chain.attesters = new Set([lc(RUGGER), lc(SENDY)]); // the owner names both on their own page; this one isn't redrawn
  for (const v of [rugger, sendy]) {
    await assert.rejects(v.run(), /The radio crew changed since this was drawn: (Rugger|Sendy) is on the crew now/);
  }
  assert.deepEqual(chain.sent, [], "nothing sent for the stale verbs");
  assert.deepEqual(chain.dryRuns, [], "nor asked");
  // drawn again, the verbs fit: the dry runs
  const again = await open("The radio crew");
  assert.equal(again.verbs.find((b) => /Rugger/.test(b.label)).label, "Would Rugger's fake all-clear count?");
  // and a press that still fits goes on
  chain.attesters = new Set();
  const fresh = await open("The radio crew");
  await fresh.verbs.find((b) => /Rugger/.test(b.label)).run();
  assert.deepEqual(chain.sent, [{ contract: "SequencerFacet", fn: "sequencerPost", args: [false], from: lc(RUGGER) }]);
});

test("act() (V20): a gate's refusal under an expectRevert verb is shown as the gate's and never awarded; the contract's own refusal still is", async () => {
  globalThis.document ??= { documentElement: { classList: { add() {}, remove() {} } }, body: {} }; // act()'s busy mark
  const game = await import(realUrl("game.js"));
  const { TxError } = await import(clientUrl("chain.js"));
  const o = { expectRevert: true, revertText: "The beacon ignores Rugger", xp: 10 };
  // the gate refuses the cast's post for a visitor (CAST_REFUSED): chain.js send() makes it TxError { guard: true }
  shown.toasts.length = 0;
  shown.xp = 0;
  await game.act("Rugger fakes an all-clear", async () => {
    throw new TxError({ name: "CastGuard", args: [], text: "the cast doesn't make that move for visitors (SequencerFacet.sequencerPost)" }, { preflight: true, guard: true });
  }, { ...o });
  assert.equal(shown.toasts.length, 1);
  assert.doesNotMatch(shown.toasts[0], /The beacon ignores Rugger/, "never staged as the contract's refusal");
  assert.match(shown.toasts[0], /^⛔ the cast doesn't make that move/);
  assert.equal(shown.xp, 0, "and never awarded");
  // a sign-in refusal: the sign-in prompt, no award
  shown.toasts.length = 0;
  await game.act("Rugger fakes an all-clear", async () => {
    throw new TxError({ name: "CastGuard", args: [], text: "Sign in so the cast can act for you" }, { preflight: true, guard: true, needSignIn: true });
  }, { ...o });
  assert.match(shown.toasts[0], /🔑 Sign in so the cast can act for you/);
  assert.equal(shown.xp, 0);
  // the contract's own refusal (the page's preflight: SequencerNotAttester) is the verb's point: shown and awarded
  shown.toasts.length = 0;
  await game.act("Rugger fakes an all-clear", async () => {
    throw new TxError({ name: "SequencerNotAttester", args: [], text: "SequencerNotAttester" }, { preflight: true });
  }, { ...o });
  assert.match(shown.toasts[0], /^🛡️ The beacon ignores Rugger: SequencerNotAttester/);
  assert.equal(shown.xp, 10);
});
