/**
 * The content store: the hash check, the site's limits per kind, private spaces,
 * confirmation from on-chain events, moderator delete, and pruning.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Wallet, keccak256 } from "ethers";
import { contentHash, PENDING_TTL, READ_CACHE_MS } from "../content.mjs";
import { harness } from "./harness.mjs";

const ZERO = "0x" + "00".repeat(32);

/** A signed-in account: a wallet the stub chain knows. */
async function member(h, name) {
  const w = Wallet.createRandom();
  const account = h.stub.signUp(w.address, name);
  const c = h.client();
  await h.walletSignIn(c, w);
  return { w, c, account };
}
/** Puts words on-chain the way the game does: store them, relay the post, let the indexer see it. */
async function postOnChain(h, who, text, space = 0n) {
  const put = await who.c.post("/api/rh/content", { kind: "post", text, space: space.toString() });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  const r = await who.c.post("/api/rh/relay", { data: h.stub.postData(put.body, space) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await h.n.indexer.tick();
  return put.body;
}

test("content: the hash is keccak256(salt || utf8(text)) and the server checks a client's", async () => {
  const h = await harness();
  try {
    const a = await member(h, "ann");
    const r = await a.c.post("/api/rh/content", { kind: "post", text: "  gm, Send Town 🚀  " });
    assert.equal(r.status, 200);
    assert.match(r.body.salt, /^0x[0-9a-f]{64}$/);
    const bytes = Buffer.from("gm, Send Town 🚀", "utf8");
    assert.equal(r.body.hash, keccak256(Buffer.concat([Buffer.from(r.body.salt.slice(2), "hex"), bytes])).toLowerCase(), "trimmed, then salt || utf8");
    assert.equal(r.body.bytes, bytes.length);
    // a client may bring its own salt and say which hash it expects
    const salt = "0x" + "11".repeat(32);
    const ok = await a.c.post("/api/rh/content", { kind: "comment", text: "nice", salt, hash: contentHash(salt, "nice") });
    assert.equal(ok.status, 200);
    const wrong = await a.c.post("/api/rh/content", { kind: "comment", text: "nicer", salt: "0x" + "22".repeat(32), hash: contentHash(salt, "nicer") });
    assert.equal(wrong.status, 400);
    // the same words with the same salt are one hash: stored once
    assert.equal((await a.c.post("/api/rh/content", { kind: "comment", text: "nice", salt })).status, 409);
    // served words carry what a reader needs to check them
    const got = await a.c.get(`/api/rh/content/${r.body.hash}`);
    assert.equal(contentHash(got.body.salt, got.body.text), r.body.hash);
    // signed out, or without an on-chain account: no storing
    assert.equal((await h.client().post("/api/rh/content", { kind: "post", text: "hi" })).status, 401);
    const stranger = h.client();
    await h.walletSignIn(stranger, Wallet.createRandom());
    assert.equal((await stranger.post("/api/rh/content", { kind: "post", text: "hi" })).status, 403);
  } finally {
    await h.close();
  }
});

test("content: the site's limits per kind (UTF-16 units; code points for Sent It comments)", async () => {
  const h = await harness();
  try {
    const a = await member(h, "ben");
    const put = (b) => a.c.post("/api/rh/content", b);
    assert.equal((await put({ kind: "post", text: "x".repeat(500) })).status, 200);
    assert.equal((await put({ kind: "post", text: "x".repeat(501) })).status, 400);
    assert.equal((await put({ kind: "comment", text: "y".repeat(300) })).status, 200);
    assert.equal((await put({ kind: "comment", text: "y".repeat(301) })).status, 400);
    // 150 rockets are 300 UTF-16 units (a comment's limit) but 150 code points
    assert.equal((await put({ kind: "comment", text: "🚀".repeat(151) })).status, 400);
    assert.equal((await put({ kind: "hopcomment", text: "🚀".repeat(300) })).status, 200, "Sent It comments count code points");
    assert.equal((await put({ kind: "hopcomment", text: "🚀".repeat(301) })).status, 400);
    assert.equal((await put({ kind: "callnote", text: "z".repeat(280) })).status, 200);
    assert.equal((await put({ kind: "callnote", text: "z".repeat(281) })).status, 400);
    assert.equal((await put({ kind: "bio", text: "b".repeat(200) })).status, 200);
    assert.equal((await put({ kind: "bio", text: "b".repeat(201) })).status, 400);
    assert.equal((await put({ kind: "squadbio", text: "s".repeat(281) })).status, 400);
    assert.equal((await put({ kind: "proposal", title: "abc", body: "too short a title" })).status, 400);
    assert.equal((await put({ kind: "proposal", title: "A fair title", body: "p".repeat(2001) })).status, 400);
    const prop = await put({ kind: "proposal", title: "Burn the jar", body: "Because." });
    assert.equal(prop.status, 200);
    const got = await a.c.get(`/api/rh/content/${prop.body.hash}`);
    assert.equal(got.body.title, "Burn the jar");
    assert.equal(got.body.body, "Because.");
    assert.equal((await put({ kind: "post", text: "   " })).status, 400, "empty after trim");
    assert.equal((await put({ kind: "poem", text: "hi" })).status, 400);
    assert.equal((await put({ kind: "post", text: "broken \ud800 half" })).status, 400);
    assert.equal((await put({ kind: "bio", text: "hi", space: "5" })).status, 400, "a bio has no space");
  } finally {
    await h.close();
  }
});

test("content: confirmed by the chain, served to all; unconfirmed only to the author; pruned when never sent", async () => {
  const h = await harness();
  try {
    const a = await member(h, "cat");
    const posted = await postOnChain(h, a, "on-chain words");
    const anon = h.client();
    const seen = await anon.get(`/api/rh/content/${posted.hash}`);
    assert.equal(seen.status, 200);
    assert.equal(seen.body.text, "on-chain words");
    assert.equal(seen.body.confirmed.event, "RhPostCreated");
    // never sent: only its author sees it, and it is pruned after the limit
    const draft = (await a.c.post("/api/rh/content", { kind: "post", text: "a draft" })).body;
    assert.equal((await anon.get(`/api/rh/content/${draft.hash}`)).status, 404);
    assert.equal((await a.c.get(`/api/rh/content/${draft.hash}`)).status, 200);
    h.advance(PENDING_TTL + 1000);
    assert.equal(h.n.content.prune(), 1);
    assert.equal((await a.c.get(`/api/rh/content/${draft.hash}`)).status, 404);
    assert.equal((await anon.get(`/api/rh/content/${posted.hash}`)).status, 200, "confirmed words stay");
    // someone else carrying the hash does not confirm it for the uploader
    const b = await member(h, "dan");
    const theirs = (await b.c.post("/api/rh/content", { kind: "post", text: "mine" })).body;
    await a.c.post("/api/rh/relay", { data: h.stub.postData(theirs) });
    await h.n.indexer.tick();
    assert.equal((await anon.get(`/api/rh/content/${theirs.hash}`)).status, 404);
    // batch reads
    const many = await anon.get(`/api/rh/content?hashes=${posted.hash},${theirs.hash}`);
    assert.equal(many.body.items[posted.hash].text, "on-chain words");
    assert.equal(many.body.items[theirs.hash], null);
  } finally {
    await h.close();
  }
});

test("content: a private space's words reach only members the chain lists (404 to anyone else)", async () => {
  const h = await harness();
  try {
    const squad = ((2n << 248n) | 7n).toString(); // RH_SPACE_KIND_SQUAD, squad 7
    h.stub.st.privateSpaces.add(squad);
    const m = await member(h, "eve");
    const m2 = await member(h, "fox");
    const out = await member(h, "gil");
    h.stub.st.members.set(squad, new Set([m.account, m2.account]));
    assert.equal((await out.c.post("/api/rh/content", { kind: "post", text: "let me in", space: squad })).status, 404, "a non-member cannot store words there");
    const posted = await postOnChain(h, m, "members only", BigInt(squad));
    assert.equal(posted.private, true);
    assert.equal((await m2.c.get(`/api/rh/content/${posted.hash}`)).status, 200, "another member reads it");
    assert.equal((await out.c.get(`/api/rh/content/${posted.hash}`)).status, 404, "a non-member gets 404, not 403");
    assert.equal((await h.client().get(`/api/rh/content/${posted.hash}`)).status, 404);
    assert.equal((await out.c.get(`/api/rh/content?hashes=${posted.hash}`)).body.items[posted.hash], null);
    // leaving the squad (on-chain) ends reading, once the chain's answer is asked again (it is reused for
    // READ_CACHE_MS); the author always sees their own
    h.stub.st.members.set(squad, new Set([m2.account]));
    assert.equal((await m.c.get(`/api/rh/content/${posted.hash}`)).status, 200);
    h.stub.st.members.set(squad, new Set());
    h.advance(READ_CACHE_MS + 1);
    assert.equal((await m2.c.get(`/api/rh/content/${posted.hash}`)).status, 404);
  } finally {
    await h.close();
  }
});

test("content: a moderator truly deletes words (the author is told); authors delete their own, never a call note", async () => {
  const h = await harness();
  try {
    const a = await member(h, "hal");
    const b = await member(h, "ivy");
    const mod = await member(h, "mod");
    h.stub.st.moderators.add(mod.w.address.toLowerCase());
    assert.equal((await mod.c.get("/api/rh/me")).body.moderator, true);
    const posted = await postOnChain(h, a, "something rude");
    assert.equal((await b.c.del(`/api/rh/content/${posted.hash}`)).status, 404, "not yours, not a moderator");
    const del = await mod.c.del(`/api/rh/content/${posted.hash}`);
    assert.equal(del.status, 200);
    assert.equal(del.body.by, "moderator");
    const gone = await h.client().get(`/api/rh/content/${posted.hash}`);
    assert.equal(gone.status, 410);
    assert.equal(gone.body.deleted, true);
    const row = h.n.db.prepare("SELECT text, salt FROM content WHERE hash = ?").get(posted.hash);
    assert.equal(row.text, null);
    assert.equal(row.salt, null);
    assert.ok((await a.c.get("/api/rh/notifications")).body.items.some((n) => n.icon === "🧹"), "the author is told");
    // the words cannot come back under the same hash
    assert.equal((await a.c.post("/api/rh/content", { kind: "post", text: "something rude", salt: posted.salt })).status, 409);
    // an author deletes their own; a confirmed call note is permanent
    const mine = await postOnChain(h, b, "oops");
    assert.equal((await b.c.del(`/api/rh/content/${mine.hash}`)).body.by, "author");
    const note = (await b.c.post("/api/rh/content", { kind: "callnote", text: "📣 Called $SEND" })).body;
    await b.c.post("/api/rh/relay", { data: h.stub.postData(note) });
    await h.n.indexer.tick();
    assert.equal((await b.c.del(`/api/rh/content/${note.hash}`)).status, 403);
    assert.equal((await mod.c.del(`/api/rh/content/${note.hash}`)).status, 200, "a moderator still can");
  } finally {
    await h.close();
  }
});

test("content: a declared byte length the words do not have is no confirmation; an author's delete and a takedown drop the words", async () => {
  const h = await harness();
  try {
    const a = await member(h, "jay");
    const put = (await a.c.post("/api/rh/content", { kind: "post", text: "héllo" })).body; // 6 UTF-8 bytes
    assert.equal(put.bytes, 6);
    await a.c.post("/api/rh/relay", { data: h.stub.postData({ ...put, bytes: 5 }) });
    await h.n.indexer.tick();
    assert.equal((await h.client().get(`/api/rh/content/${put.hash}`)).status, 404, "len 5 declared for 6 bytes: not shown");
    const good = await postOnChain(h, a, "kept for now");
    const other = await postOnChain(h, a, "rude words");
    assert.equal((await h.client().get(`/api/rh/content/${good.hash}`)).status, 200);
    const postId = (hash) => h.stub.st.posts.findIndex((p) => p.hash === hash) + 1;
    h.stub.emitLog("RhPostDeleted", [postId(good.hash), a.account]);
    h.stub.emitLog("RhPostHidden", [postId(other.hash), a.account, h.stub.owner, 2]);
    await h.n.indexer.tick();
    const gone = await h.client().get(`/api/rh/content/${good.hash}`);
    assert.equal(gone.status, 410);
    assert.equal(gone.body.by, "author");
    const hidden = await h.client().get(`/api/rh/content/${other.hash}`);
    assert.equal(hidden.status, 410);
    assert.equal(hidden.body.by, "moderator");
    assert.equal(h.n.db.prepare("SELECT text FROM content WHERE hash = ?").get(other.hash).text, null);
  } finally {
    await h.close();
  }
});

// --- the security review (2026-10-28) -----------------------------------------------------------------

test("content: another account's item carrying the same hash never confirms, drops or opens anyone's words (review F1)", async () => {
  const h = await harness();
  try {
    const victim = await member(h, "vic");
    const attacker = await member(h, "mal");
    const anon = h.client();
    const words = await postOnChain(h, victim, "my precious words");
    assert.equal((await anon.get(`/api/rh/content/${words.hash}`)).body.confirmed.ref, "post:1", "the row keeps the item it became");
    // the attacker re-posts the victim's public hash and length (relayed), then deletes its own copy
    assert.equal((await attacker.c.post("/api/rh/relay", { data: h.stub.postData({ hash: words.hash, bytes: words.bytes }) })).status, 200);
    const copy = h.stub.st.posts.length;
    assert.equal(h.stub.st.posts[copy - 1].author, attacker.account);
    h.stub.emitLog("RhPostDeleted", [BigInt(copy), BigInt(attacker.account)]);
    await h.n.indexer.tick();
    let got = await anon.get(`/api/rh/content/${words.hash}`);
    assert.equal(got.status, 200, "the author's delete of its own copy leaves the victim's words");
    assert.equal(got.body.text, "my precious words");
    // a moderator hiding the attacker's copy does not touch them either
    h.stub.emitLog("RhPostHidden", [BigInt(copy), BigInt(attacker.account), h.stub.owner, 1]);
    await h.n.indexer.tick();
    assert.equal((await anon.get(`/api/rh/content/${words.hash}`)).status, 200, "a takedown of the copy is the copy's");
    // an event naming the victim's post with the wrong author changes nothing
    h.stub.emitLog("RhPostDeleted", [1n, BigInt(attacker.account)]);
    await h.n.indexer.tick();
    assert.equal((await anon.get(`/api/rh/content/${words.hash}`)).status, 200, "the event's author must be the item's");
    // the victim's own delete still drops them
    h.stub.emitLog("RhPostDeleted", [1n, BigInt(victim.account)]);
    await h.n.indexer.tick();
    got = await anon.get(`/api/rh/content/${words.hash}`);
    assert.equal(got.status, 410);
    assert.equal(got.body.by, "author");

    // a moderator's takedown of the victim's own post still drops its words
    const second = await postOnChain(h, victim, "second words");
    h.stub.emitLog("RhPostHidden", [BigInt(h.stub.st.posts.findIndex((p) => p.hash === second.hash) + 1), BigInt(victim.account), h.stub.owner, 2]);
    await h.n.indexer.tick();
    assert.equal((await anon.get(`/api/rh/content/${second.hash}`)).body.by, "moderator");

    // pending words: an attacker who learns a hash (front-running the author's own transaction) cannot confirm them
    const pending = (await victim.c.post("/api/rh/content", { kind: "post", text: "not on-chain yet" })).body;
    await attacker.c.post("/api/rh/relay", { data: h.stub.postData(pending) });
    await h.n.indexer.tick();
    assert.equal((await anon.get(`/api/rh/content/${pending.hash}`)).status, 404, "the attacker's event confirms nothing of the victim's");
    await victim.c.post("/api/rh/relay", { data: h.stub.postData(pending) });
    await h.n.indexer.tick();
    got = await anon.get(`/api/rh/content/${pending.hash}`);
    assert.equal(got.status, 200, "the author's own event does");
    assert.equal(got.body.confirmed.ref, `post:${h.stub.st.posts.length}`);
  } finally {
    await h.close();
  }
});

test("content: a held proposal draft opens only by its own proposal's event (review F1c)", async () => {
  const h = await harness();
  try {
    const victim = await member(h, "drafter");
    const attacker = await member(h, "peeker");
    const anon = h.client();
    const put = await victim.c.post("/api/rh/content", { kind: "proposal", title: "Secret plan", body: "Not before it opens", space: ((1n << 248n) | 7n).toString() });
    assert.equal(put.status, 200);
    h.stub.emitLog("RhProposalCreated", [1n, 7n, BigInt(victim.account), put.body.hash]);
    await h.n.indexer.tick();
    assert.equal((await anon.get(`/api/rh/content/${put.body.hash}`)).status, 404, "a draft is the author's only");
    assert.equal((await victim.c.get(`/api/rh/content/${put.body.hash}`)).body.held, true);
    // the attacker drafts its own proposal with the victim's public textHash and opens it at once
    h.stub.emitLog("RhProposalCreated", [2n, 9n, BigInt(attacker.account), put.body.hash]);
    h.stub.emitLog("RhProposalOpened", [2n, 1n, 1n, 1n, 0n]);
    await h.n.indexer.tick();
    assert.equal((await anon.get(`/api/rh/content/${put.body.hash}`)).status, 404, "opening the copy opens nothing of the victim's");
    // and withdrawing the copy drops nothing
    h.stub.emitLog("RhProposalWithdrawn", [2n]);
    await h.n.indexer.tick();
    assert.equal((await victim.c.get(`/api/rh/content/${put.body.hash}`)).status, 200);
    // the victim's own proposal opening does open it
    h.stub.emitLog("RhProposalOpened", [1n, 1n, 1n, 1n, 0n]);
    await h.n.indexer.tick();
    const open = await anon.get(`/api/rh/content/${put.body.hash}`);
    assert.equal(open.status, 200);
    assert.equal(open.body.title, "Secret plan");
  } finally {
    await h.close();
  }
});

test("content: the bell quotes words only as their own author's", async () => {
  const h = await harness();
  try {
    const a = await member(h, "quoted");
    const b = await member(h, "copier");
    const words = await postOnChain(h, a, "my own words");
    const theirs = await postOnChain(h, b, "b's post");
    const bPost = BigInt(h.stub.st.posts.findIndex((p) => p.hash === theirs.hash) + 1);
    // a comment by `a` quoting its own words is quoted; one by an account carrying a's hash is not
    h.stub.emitLog("RhCommentCreated", [1n, bPost, BigInt(a.account), BigInt(b.account), words.hash, words.bytes, []]);
    await h.n.indexer.tick();
    const c = await member(h, "third");
    h.stub.emitLog("RhCommentCreated", [2n, bPost, BigInt(c.account), BigInt(b.account), words.hash, words.bytes, []]);
    await h.n.indexer.tick();
    const texts = (await b.c.get("/api/rh/notifications")).body.items.map((n) => n.text);
    assert.ok(texts.some((t) => /commented on your post: “my own words”/.test(t)), JSON.stringify(texts));
    assert.equal(texts.filter((t) => /my own words/.test(t)).length, 1, "the copier's comment is not shown with a's words");
  } finally {
    await h.close();
  }
});

test("content: a moderator's reason confirms only from that moderator's own wallet", async () => {
  const h = await harness();
  try {
    const mod = await member(h, "modr");
    const other = await member(h, "notmod");
    const target = await member(h, "target");
    const reason = (await mod.c.post("/api/rh/content", { kind: "reason", text: "Spam: same link 40 times" })).body;
    // another wallet striking with the moderator's reason hash confirms nothing
    h.stub.emitLog("RhStruck", [BigInt(target.account), 1, 1, 0n, reason.hash, false, other.w.address]);
    await h.n.indexer.tick();
    assert.equal((await h.client().get(`/api/rh/content/${reason.hash}`)).status, 404);
    // a post event carrying it does not either: reasons ride in strikes and restrictions only
    h.stub.emitLog("RhPostCreated", [99n, BigInt(mod.account), 0n, 1, 0, reason.hash, reason.bytes, "0x" + "00".repeat(32), 0n, []]);
    await h.n.indexer.tick();
    assert.equal((await h.client().get(`/api/rh/content/${reason.hash}`)).status, 404);
    h.stub.emitLog("RhStruck", [BigInt(target.account), 1, 1, 0n, reason.hash, false, mod.w.address]);
    await h.n.indexer.tick();
    const got = await h.client().get(`/api/rh/content/${reason.hash}`);
    assert.equal(got.status, 200);
    assert.match(got.body.confirmed.ref, new RegExp(`^reason:${target.account}:`));
  } finally {
    await h.close();
  }
});

test("content: words confirmed before rows kept a ref get their own author's ref, never a copy's", async () => {
  const h = await harness();
  try {
    const victim = await member(h, "old");
    const attacker = await member(h, "oldcopy");
    const words = await postOnChain(h, victim, "words from an older store");
    await attacker.c.post("/api/rh/relay", { data: h.stub.postData({ hash: words.hash, bytes: words.bytes }) });
    await h.n.indexer.tick();
    // as an older server left it: confirmed, no ref
    h.n.db.prepare("UPDATE content SET ref = NULL WHERE hash = ?").run(words.hash);
    const { createContent } = await import("../content.mjs");
    createContent({ db: h.n.db, chain: h.n.chain, limit: h.n.limit, clock: h.clock });
    assert.equal(h.n.db.prepare("SELECT ref FROM content WHERE hash = ?").get(words.hash).ref, "post:1");
    h.stub.emitLog("RhPostDeleted", [2n, BigInt(attacker.account)]);
    await h.n.indexer.tick();
    assert.equal((await h.client().get(`/api/rh/content/${words.hash}`)).status, 200);
  } finally {
    await h.close();
  }
});

test("content: words deleted before they reach the chain go outright; pruning takes every unconfirmed row (review F6)", async () => {
  const h = await harness();
  try {
    const a = await member(h, "filler");
    for (let i = 0; i < 5; i++) {
      const p = await a.c.post("/api/rh/content", { kind: "post", text: `junk ${i}` });
      assert.equal((await a.c.del(`/api/rh/content/${p.body.hash}`)).status, 200);
    }
    assert.equal(h.n.db.prepare("SELECT COUNT(*) AS n FROM content WHERE author = ?").get(a.account).n, 0, "no tombstones for words nothing on-chain names");
    // a confirmed post deleted by its author keeps its tombstone (the same words cannot come back)
    const kept = await postOnChain(h, a, "on-chain then deleted");
    assert.equal((await a.c.del(`/api/rh/content/${kept.hash}`)).status, 200);
    assert.equal((await a.c.post("/api/rh/content", { kind: "post", text: "on-chain then deleted", salt: kept.salt })).status, 409);
    // a row an older server left (unconfirmed, author-deleted) is pruned too
    h.n.db.prepare("INSERT INTO content (hash, kind, space, author, bytes, created_at, deleted_at, deleted_by) VALUES (?, 'post', '0', ?, 1, ?, ?, 'author')").run("0x" + "ab".repeat(32), a.account, h.clock(), h.clock());
    h.advance(PENDING_TTL + 1000);
    assert.equal(h.n.content.prune(), 1);
    assert.equal(h.n.db.prepare("SELECT COUNT(*) AS n FROM content WHERE author = ?").get(a.account).n, 1, "only the confirmed tombstone is left");
  } finally {
    await h.close();
  }
});

test("content: the cast's words are for this machine only, and rate-limited (review F7)", async () => {
  const h = await harness();
  try {
    const { isLocal } = await import("../util.mjs");
    const req = (remoteAddress, headers = {}) => ({ socket: { remoteAddress }, headers });
    assert.equal(isLocal(req("127.0.0.1")), true);
    assert.equal(isLocal(req("::1")), true);
    assert.equal(isLocal(req("::ffff:127.0.0.1")), true);
    assert.equal(isLocal(req("192.168.1.20")), false, "another machine");
    assert.equal(isLocal(req("::ffff:10.0.0.4")), false);
    assert.equal(isLocal(req("127.0.0.1", { "x-forwarded-for": "203.0.113.9" })), false, "relayed by a proxy on this machine");
    assert.equal(isLocal(req("127.0.0.1", { "cf-connecting-ip": "203.0.113.9" })), false, "a Cloudflare tunnel");
    assert.equal(isLocal(req("127.0.0.1", { forwarded: "for=203.0.113.9" })), false);

    const cast = Wallet.createRandom();
    h.stub.signUp(cast.address, "Sendy");
    const orig = h.stub.adapter.world;
    h.stub.adapter.world = async () => ({ ...(await orig()), cast: [cast.address] });
    const res = await fetch(`${h.origin}/api/rh/cast/content`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" },
      body: JSON.stringify({ cast: cast.address, kind: "post", text: "words put in Sendy's mouth" }),
    });
    assert.equal(res.status, 403, "through a tunnel: refused");
    assert.equal(h.n.db.prepare("SELECT COUNT(*) AS n FROM content").get().n, 0);
    // the game page on this machine writes them, under a fresh random salt
    const ok = await h.client().post("/api/rh/cast/content", { cast: cast.address, kind: "post", text: "gm Send Town!" });
    assert.equal(ok.status, 200);
    assert.notEqual(ok.body.salt, keccak256(Buffer.from("send-town/cast/gm Send Town!")).toLowerCase());
    // and every cast member together is held to a rate
    for (let i = 0; i < 600; i++) h.n.limit("castwords", 600, 60 * 60_000);
    assert.equal((await h.client().post("/api/rh/cast/content", { cast: cast.address, kind: "comment", text: "one more" })).status, 429);
  } finally {
    await h.close();
  }
});

test("content: a founder's invite post is a real ANNOUNCE post: its sentence is rendered, and /api/rh/invites no longer repeats it", async () => {
  const h = await harness();
  try {
    const { inviteHash } = await import("../glue.mjs");
    const founder = await member(h, "founder");
    const token = Wallet.createRandom().address;
    h.stub.st.symbols.set(token.toLowerCase(), "FROG");
    const cid = 11n;
    const wall = ((1n << 248n) | cid).toString();
    h.stub.emitLog("RhCommunityStarted", [cid, token, BigInt(founder.account), 1, 10n ** 18n, 0]);
    h.stub.emitLog("RhPostCreated", [40n, BigInt(founder.account), BigInt(wall), 4, 0, inviteHash(cid, 1), 0, ZERO, cid, []]);
    h.stub.emitLog("RhCommunityInvite", [cid, BigInt(founder.account), 1]);
    // a community whose post never went up (rhSocial paused): only its event is left
    h.stub.emitLog("RhCommunityInvite", [12n, BigInt(founder.account), 1]);
    await h.n.indexer.tick();
    const got = await h.client().get(`/api/rh/content/${inviteHash(cid, 1)}`);
    assert.equal(got.status, 200);
    assert.equal(got.body.text, "🏘️ Started a community for $FROG. It needs 10 holders to go live — if you hold $FROG, come and join.");
    assert.deepEqual([got.body.template, got.body.community, got.body.inviteKind, got.body.author, got.body.confirmed.ref], ["cinvite", "11", 1, founder.account, "post:40"]);
    assert.equal(got.body.salt, undefined, "no stored words: the template hash is the check");
    // going live
    h.stub.emitLog("RhPostCreated", [41n, BigInt(founder.account), BigInt(wall), 4, 0, inviteHash(cid, 2), 0, ZERO, cid, []]);
    await h.n.indexer.tick();
    const live = await h.client().get(`/api/rh/content?hashes=${inviteHash(cid, 2)}`);
    assert.equal(live.body.items[inviteHash(cid, 2)].text, "🎉 The $FROG community is LIVE. Come say something — hold $FROG and you are in.");
    // a post that only looks like one (not the template's hash, or not ANNOUNCE) is not rendered
    h.stub.emitLog("RhPostCreated", [42n, BigInt(founder.account), BigInt(wall), 1, 0, inviteHash(cid, 1).replace(/.$/, "0"), 0, ZERO, cid, []]);
    await h.n.indexer.tick();
    assert.equal((await h.client().get(`/api/rh/content/${inviteHash(cid, 1).replace(/.$/, "0")}`)).status, 404);
    const inv = (await h.client().get("/api/rh/invites")).body.invites;
    assert.deepEqual(inv.map((i) => i.community), ["12"], "only the invite with no post of its own");
  } finally {
    await h.close();
  }
});
