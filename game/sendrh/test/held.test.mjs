/**
 * Finding #1 of the security review: the practice chain's built-in accounts come from a published test mnemonic,
 * so anyone can sign as them. accounts[0] deployed the world (the diamond's owner and @send until the claim) and is a
 * moderator from the seed. On the public game no role may ever come from such a wallet (refuseWallet): not the
 * picture review, not a picture or word takedown, not the moderator flag, whatever session or link carries it.
 * (The sign-in refusal itself is sessions.test.mjs's; these cover what still holds when a session or a link
 * was made before it, or a held wallet sits behind an account.)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Wallet } from "ethers";
import { mediaLimits } from "../media.mjs";
import { harness } from "./harness.mjs";
import { distinctImage, rgbaPng } from "./picture-kit.mjs";

const HELD = new Set(); // the addresses the game itself holds (server.mjs refuseWallet: CFG.public && accounts.includes)
const setup = (o = {}) => harness({ refuseWallet: (a) => HELD.has(String(a).toLowerCase()), net: { mediaOpts: { inline: true, limits: { ...mediaLimits({}), ...o } } } });
let shade = 0;
const picture = () => rgbaPng(distinctImage(120, 80, 100 + ++shade));
const upload = (c, body) => c.raw("POST", "/api/rh/media?use=post", body, { "content-type": "image/png" });
async function member(h, name) {
  const w = Wallet.createRandom();
  const account = h.stub.signUp(w.address, name);
  const c = h.client({ visitor: true });
  await h.walletSignIn(c, w);
  return { w, c, account };
}
async function postWith(h, who, media, text = "hi") {
  const put = await who.c.post("/api/rh/content", { kind: "post", text, space: "0" });
  assert.equal((await who.c.post("/api/rh/relay", { data: h.stub.postData(put.body, 0n, media) })).status, 200);
  await h.n.indexer.tick();
  return put.body;
}
/** A session made with the deployer's wallet before the sign-in refusal existed (it is refused now). */
async function oldSession(h, deployer) {
  HELD.delete(deployer.address.toLowerCase());
  const c = h.client({ visitor: true });
  assert.equal((await h.walletSignIn(c, deployer)).status, 200);
  HELD.add(deployer.address.toLowerCase());
  return c;
}

test("held wallets: before the claim, the deployer (owner + @send) reviews nothing, sees no one's pending picture, and can't sign in", async () => {
  const h = await setup();
  try {
    const deployer = Wallet.createRandom();
    h.stub.signUp(deployer.address, "send");
    h.stub.st.diamondOwner = deployer.address;
    HELD.add(deployer.address.toLowerCase());
    const victim = await member(h, "vic");
    const up = (await upload(victim.c, picture())).body;
    await postWith(h, victim, up.hash);
    // a fresh sign-in is refused outright (the hotfix)
    const fresh = h.client({ visitor: true });
    assert.equal((await fresh.post("/api/rh/auth/nonce", { address: deployer.address, purpose: "signin" })).status, 403);
    // a session made before the refusal is over: signed out, so nothing at all
    const atk = await oldSession(h, deployer);
    assert.equal((await atk.get("/api/rh/me")).body.signedIn, false);
    assert.equal((await atk.get("/api/rh/media/review")).status, 401);
    assert.equal((await atk.raw("GET", `/api/rh/media/${up.hash}`)).status, 404, "someone else's pending picture");
    assert.equal((await atk.post("/api/rh/media/review", { hash: up.hash, decision: "approve" })).status, 401);
    assert.equal((await upload(atk, picture())).status, 401);
    // the same wallet linked behind someone's account grants that session nothing either
    const mallory = await member(h, "mallory");
    h.stub.st.wallets.set(mallory.account, [mallory.w.address.toLowerCase(), deployer.address.toLowerCase()]);
    assert.deepEqual((await mallory.c.get("/api/rh/media/review")).body, { reviewer: false, items: [] });
    assert.equal((await mallory.c.raw("GET", `/api/rh/media/${up.hash}`)).status, 404);
    assert.equal((await upload(mallory.c, picture())).body.status, "pending", "its own upload waits like anyone's");
    // and the owner's review bell is never sent to a held wallet's Send ID
    assert.equal(h.n.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE href = '/u/review'").get().n, 0);
  } finally {
    HELD.clear();
    await h.close();
  }
});

test("held wallets: after the claim, the deployer's seed moderator role takes nothing down, through its own session or linked behind an account", async () => {
  const h = await setup();
  try {
    const owner = await member(h, "send");
    h.stub.st.diamondOwner = owner.w.address;
    const deployer = Wallet.createRandom();
    h.stub.st.moderators.add(deployer.address.toLowerCase()); // lib/seeds/sendrh.ts:67-68
    HELD.add(deployer.address.toLowerCase());
    const victim = await member(h, "vic");
    const png = picture();
    const up = (await upload(victim.c, png)).body;
    const words = await postWith(h, victim, up.hash, "my words");
    assert.equal((await owner.c.post("/api/rh/media/review", { hash: up.hash, decision: "approve" })).body.status, "approved");
    // the deployer's wallet linked behind a Send ID (a vouched link needs only that wallet's own signature)
    const mallory = await member(h, "mallory");
    h.stub.st.wallets.set(mallory.account, [mallory.w.address.toLowerCase(), deployer.address.toLowerCase()]);
    assert.equal((await mallory.c.del(`/api/rh/media/${up.hash}`)).status, 404, "no picture takedown");
    assert.equal((await mallory.c.del(`/api/rh/content/${words.hash}`)).status, 404, "no word takedown (index.mjs's older route)");
    assert.equal((await mallory.c.get("/api/rh/me")).body.moderator, false);
    // its own (old) session, behind a Send ID of its own: over
    h.stub.signUp(deployer.address, "deployer");
    const atk = await oldSession(h, deployer);
    assert.equal((await atk.del(`/api/rh/media/${up.hash}`)).status, 401);
    assert.equal((await atk.del(`/api/rh/content/${words.hash}`)).status, 401);
    // untouched, and the victim may still upload those pixels again
    assert.equal((await victim.c.raw("GET", `/api/rh/media/${up.hash}`)).status, 200);
    assert.equal((await h.client({ visitor: true }).raw("GET", `/api/rh/media/${up.hash}`)).status, 200);
    // a real moderator still can
    const mod = await member(h, "mo");
    h.stub.st.moderators.add(mod.w.address.toLowerCase());
    assert.equal((await mod.c.del(`/api/rh/media/${up.hash}`)).body.by, "moderator");
  } finally {
    HELD.clear();
    await h.close();
  }
});

test("held wallets: SEND_RH_MEDIA_REVIEWERS=moderators never makes the deployer a reviewer", async () => {
  const h = await setup({ reviewers: "moderators" });
  try {
    const owner = await member(h, "send");
    h.stub.st.diamondOwner = owner.w.address;
    const deployer = Wallet.createRandom();
    h.stub.st.moderators.add(deployer.address.toLowerCase());
    HELD.add(deployer.address.toLowerCase());
    const victim = await member(h, "vic");
    const up = (await upload(victim.c, picture())).body;
    await postWith(h, victim, up.hash);
    const mallory = await member(h, "mallory");
    h.stub.st.wallets.set(mallory.account, [mallory.w.address.toLowerCase(), deployer.address.toLowerCase()]);
    assert.equal((await mallory.c.get("/api/rh/media/review")).body.reviewer, false);
    assert.equal((await mallory.c.raw("GET", `/api/rh/media/${up.hash}`)).status, 404);
    assert.equal((await mallory.c.post("/api/rh/media/review", { hash: up.hash, decision: "approve" })).status, 403);
    // without the rule (this machine's own game, not public) the same wallet is the moderator it was seeded as
    HELD.clear();
    const local = h.client({ visitor: true });
    await h.walletSignIn(local, deployer);
    assert.equal((await local.get("/api/rh/media/review")).body.reviewer, true);
  } finally {
    HELD.clear();
    await h.close();
  }
});

// R1 of the c0b2dc9 check (the owner's decision: "treat this as one class"): a visitor with an email account could
// fetch the RhLink typed data for a cast wallet, sign it with the published key and have the operator link it
// (rhVouchLink). Every door that carries a signature or names a wallet to link refuses the game's own wallets now.
test("held wallets (R1, round 6): the email account's link doors never take a game wallet or a consent one signed, nor unlink one; its own second wallet still links; the relay never carries a signed call; a held invite signer opens nothing", async () => {
  const h = await setup();
  try {
    const st = h.stub.st;
    const cast = Wallet.createRandom(); // stands in for cast member 1: its key is the published mnemonic's
    HELD.add(cast.address.toLowerCase());
    const c = h.client({ visitor: true });
    const reg = await c.post("/api/rh/auth/register", { email: "eve@x.io", username: "eve", password: "a long password", adult: true, terms: true });
    assert.equal(reg.status, 200, JSON.stringify(reg.body));
    const account = reg.body.account;
    // the typed data for a game wallet is never handed out
    const td0 = await c.get(`/api/rh/account/link?wallet=${cast.address}`);
    assert.equal(td0.status, 403);
    assert.equal(td0.body.heldWallet, true);
    // a consent the attacker signed offline with the published key: refused before the operator sends anything
    const own = Wallet.createRandom(); // the visitor's own second wallet
    const td = (await c.get(`/api/rh/account/link?wallet=${own.address}`)).body;
    const deadline = BigInt(td.message.deadline);
    const castMsg = { account: BigInt(account), wallet: cast.address, nonce: 0n, deadline };
    const castSig = await cast.signTypedData(td.domain, td.types, castMsg);
    const sent = st.broadcast.length;
    const est = st.estimates;
    let r = await c.post("/api/rh/account/link", { wallet: cast.address, deadline: String(deadline), signature: castSig });
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(r.body.heldWallet, true);
    // a consent naming the visitor's own wallet but signed by a published key: the signer is what counts
    const forged = await cast.signTypedData(td.domain, td.types, { ...castMsg, wallet: own.address });
    r = await c.post("/api/rh/account/link", { wallet: own.address, deadline: String(deadline), signature: forged });
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(r.body.heldSigner, true);
    assert.match(r.body.error, /published/);
    // the offer door (the wallet would accept itself): refused for a game wallet
    r = await c.post("/api/rh/account/offer", { wallet: cast.address });
    assert.equal(r.status, 403);
    // round 6 (decision 3 on V6): the unlink door too: a game wallet linked before the rule stays where it is
    r = await c.post("/api/rh/account/unlink", { wallet: cast.address });
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(r.body.heldWallet, true);
    assert.match(r.body.error, /stays in the Send ID that holds it/);
    assert.deepEqual(st.unlinked ?? [], []);
    assert.deepEqual([st.broadcast.length, st.estimates], [sent, est], "nothing estimated, nothing sent");
    assert.deepEqual(st.linked ?? [], []);
    // the visitor's own second wallet links as before
    const sig = await own.signTypedData(td.domain, td.types, td.message);
    r = await c.post("/api/rh/account/link", { wallet: own.address, deadline: td.message.deadline, signature: sig });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(st.linked, [{ account, wallet: own.address }]);
    // the relay: a call carrying a wallet's signature, or linking one, is never relayed, whatever the chain's list says
    const w = await member(h, "relayer");
    const sel = (fn) => h.stub.iface.getFunction(fn).selector;
    for (const fn of ["rhLinkWallet", "rhVouchLink", "rhVouch", "rhVouchOffer"]) st.relayable.add(sel(fn)); // the owner's mistake
    const calls = [
      h.stub.iface.encodeFunctionData("rhLinkWallet", [{ wallet: cast.address, deadline, signature: castSig }]),
      h.stub.iface.encodeFunctionData("rhVouchLink", [w.account, { wallet: cast.address, deadline, signature: castSig }]),
      h.stub.iface.encodeFunctionData("rhVouch", ["sneaky", 3, "0x", { wallet: cast.address, deadline, signature: castSig }]),
      h.stub.iface.encodeFunctionData("rhVouchOffer", [w.account, cast.address]),
    ];
    for (const data of calls) {
      const before = st.estimates;
      const rr = await w.c.post("/api/rh/relay", { data });
      assert.equal(rr.status, 403, data.slice(0, 10));
      assert.equal(rr.body.signed, true);
      assert.equal(st.estimates, before, "not even a preflight");
    }
    // sign-in as a game wallet: refused (sessions.test.mjs has the rest)
    assert.equal((await h.client({ visitor: true }).post("/api/rh/auth/nonce", { address: cast.address, purpose: "signin" })).status, 403);
    // an invite code someone registered at a game wallet's address: its published key's RhInvite opens no account
    st.inviteGate = true;
    st.codes.add(cast.address.toLowerCase());
    const invite = await cast.signTypedData(td.domain, { RhInvite: [{ name: "redeemer", type: "address" }] }, { redeemer: h.stub.operator });
    r = await h.client({ visitor: true }).post("/api/rh/auth/register", { email: "mal@x.io", username: "mallory2", password: "a long password", adult: true, terms: true, invite });
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.ok(st.codes.has(cast.address.toLowerCase()), "the code was not spent");
  } finally {
    HELD.clear();
    await h.close();
  }
});
