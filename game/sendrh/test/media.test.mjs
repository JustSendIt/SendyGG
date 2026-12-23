/**
 * Pictures on the server (media.mjs, the /api/rh/media routes): who may upload, images only, the caps, the
 * new file encrypted at rest with nothing of the upload's metadata, the review gate (nobody else sees a
 * picture before the owner approves it), rejections and takedowns, confirmation by the uploader's own
 * on-chain item only, private walls, profile pictures, the safe headers, and pruning.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { Wallet, keccak256 } from "ethers";
import { mediaLimits } from "../media.mjs";
import { migrateSave } from "../atrest.mjs";
import { fieldKid } from "../keyring.mjs";
import { harness } from "./harness.mjs";
import { distinctImage, pngChunk, rgbaPng } from "./picture-kit.mjs";

const ZERO = "0x" + "00".repeat(32);
const DAY = 86_400_000;
const limits = (o = {}) => ({ ...mediaLimits({}), ...o });
const setup = (o = {}, { inline = true } = {}) => harness({ net: { mediaOpts: { inline, limits: limits(o) } } });

/** A signed-in account, as a visitor through the tunnel (never this machine's own page). */
async function member(h, name) {
  const w = Wallet.createRandom();
  const account = h.stub.signUp(w.address, name);
  const c = h.client({ visitor: true });
  await h.walletSignIn(c, w);
  return { w, c, account };
}
/** @send: a member whose wallet is the diamond's owner. */
async function theOwner(h) {
  const o = await member(h, "send");
  h.stub.st.diamondOwner = o.w.address;
  return o;
}
let shade = 0;
/** A fresh picture each time (a different colour cast), as image/png. */
const picture = (o = {}) => rgbaPng(tinted(o), o.png ?? {});
/** A different picture each time (in shape, not only colour: a turned-down picture's near copies are refused too). */
const tinted = (o) => distinctImage(o.w ?? 120, o.h ?? 80, ++shade);
const upload = (c, body, use = "post", type = "image/png") => c.raw("POST", `/api/rh/media?use=${use}`, body, { "content-type": type });
/** A post carrying the picture (and words), relayed for its author, then read by the indexer. */
async function postWith(h, who, media, { text = "look at this", space = 0n } = {}) {
  const put = await who.c.post("/api/rh/content", { kind: "post", text, space: space.toString() });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  const r = await who.c.post("/api/rh/relay", { data: h.stub.postData(put.body, space, media) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await h.n.indexer.tick();
  return h.stub.st.posts.length;
}
const profileData = (h, avatarImg) => h.stub.iface.encodeFunctionData("rhSetProfile", [[ZERO, ZERO, ZERO, ZERO, avatarImg, ZERO, ZERO]]);

test("media: uploads need a session and a Send ID, PNG on the wire only, a size cap; the stored file is new, encrypted, and its hash is keccak256(salt || bytes)", async () => {
  const h = await harness({ net: { mediaOpts: { limits: limits({ maxBytes: 200_000 }) } } }); // the worker thread, as the server runs it
  try {
    const png = rgbaPng(tinted({}), { before: [pngChunk("tEXt", Buffer.from("GPS\0GPSLatitude 51.5007 home")), pngChunk("eXIf", Buffer.from("Exif\0\0MM Canon serial 42"))] });
    assert.equal((await upload(h.client({ visitor: true }), png)).status, 401, "signed out");
    const stranger = h.client({ visitor: true });
    await h.walletSignIn(stranger, Wallet.createRandom());
    assert.equal((await upload(stranger, png)).status, 403, "no Send ID");
    const a = await member(h, "ann");
    assert.equal((await upload(a.c, png, "post", "image/jpeg")).status, 415, "only image/png on the wire");
    assert.equal((await upload(a.c, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'))).status, 415, "an SVG named a PNG is still not a PNG");
    assert.equal((await upload(a.c, Buffer.from("<html><script>alert(1)</script></html>"))).status, 415);
    assert.equal((await upload(a.c, Buffer.alloc(300_000, 1))).status, 413, "past the size cap");
    assert.equal((await upload(a.c, png, "banner")).status, 400, "a use the store doesn't know");
    const up = await upload(a.c, png);
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.match(up.body.hash, /^0x[0-9a-f]{64}$/);
    assert.equal(up.body.status, "pending");
    assert.equal(up.body.type, "image/jpeg");
    // the file at rest: AES-GCM under its own key, nothing of the picture or its metadata readable
    const file = path.join(h.dir, "rh", "media", `${up.body.hash}.bin`);
    const raw = readFileSync(file);
    assert.ok(!raw.subarray(28, 31).equals(Buffer.from([0xff, 0xd8, 0xff])), "not the JPEG itself");
    for (const s of ["GPS", "Exif", "Canon", "JFIF", "/9j/"]) assert.ok(!raw.includes(Buffer.from(s)), `"${s}" is not in the file at rest`);
    const row = h.n.db.prepare("SELECT salt, fkey, digest FROM media WHERE hash = ?").get(up.body.hash);
    assert.match(row.salt, /^v2:/, "the salt is encrypted");
    assert.match(row.fkey, /^v2:/, "the file's own key is kept wrapped by the keyring");
    assert.match(row.digest, /^[0-9a-f]{64}$/, "the pixels are a blind index only");
    // the uploader reads it back: a JPEG with none of the upload's metadata, and the hash checks
    const got = await a.c.raw("GET", `/api/rh/media/${up.body.hash}`);
    assert.equal(got.status, 200);
    assert.equal(got.headers.get("content-type"), "image/jpeg");
    for (const s of ["GPS", "Exif", "Canon"]) assert.ok(!got.buf.includes(Buffer.from(s)), `"${s}" is gone from the picture`);
    const salt = h.n.keys.open(row.salt);
    assert.equal(keccak256(Buffer.concat([Buffer.from(salt.slice(2), "hex"), got.buf])).toLowerCase(), up.body.hash);
    // the same picture again from the same uploader, not yet posted: the same upload, not a second copy
    const again = await upload(a.c, png);
    assert.equal(again.body.hash, up.body.hash);
    assert.equal(h.n.db.prepare("SELECT COUNT(*) AS n FROM media").get().n, 1);
  } finally {
    await h.close();
  }
});

test("media: nobody else sees a picture until the owner approves it; then it is served with its own safe headers", async () => {
  const h = await setup();
  try {
    const owner = await theOwner(h);
    const a = await member(h, "ann");
    const b = await member(h, "bo");
    const up = (await upload(a.c, picture())).body;
    const post = await postWith(h, a, up.hash);
    assert.ok(h.n.db.prepare("SELECT confirmed_at FROM media WHERE hash = ?").get(up.hash).confirmed_at, "her post carried it");
    // waiting: only she and the owner see it
    assert.equal((await b.c.raw("GET", `/api/rh/media/${up.hash}`)).status, 404);
    assert.equal((await h.client({ visitor: true }).raw("GET", `/api/rh/media/${up.hash}`)).status, 404, "signed out");
    const bInfo = (await b.c.get(`/api/rh/media?hashes=${up.hash}`)).body.items[up.hash];
    assert.equal(bInfo.status, "pending");
    assert.equal(bInfo.url, undefined, "no address to load it from");
    const mine = await a.c.raw("GET", `/api/rh/media/${up.hash}`);
    assert.equal(mine.status, 200);
    assert.equal(mine.headers.get("cache-control"), "private, no-store");
    assert.equal((await a.c.get(`/api/rh/media?hashes=${up.hash}`)).body.items[up.hash].status, "pending");
    // the review desk: the owner's alone
    assert.deepEqual((await b.c.get("/api/rh/media/review")).body, { reviewer: false, items: [] });
    assert.equal((await h.client({ visitor: true }).get("/api/rh/media/review")).status, 401);
    assert.equal((await b.c.post("/api/rh/media/review", { hash: up.hash, decision: "approve" })).status, 403);
    const q = (await owner.c.get("/api/rh/media/review")).body;
    assert.equal(q.reviewer, true);
    assert.deepEqual(q.items.map((i) => [i.hash, i.author, i.ref]), [[up.hash, a.account, `post:${post}`]]);
    assert.equal((await owner.c.raw("GET", `/api/rh/media/${up.hash}`)).status, 200, "the owner can look at it first");
    // the owner was told once, however many wait
    await upload(a.c, picture());
    await new Promise((r) => setTimeout(r, 30));
    const told = (await owner.c.get("/api/rh/notifications")).body.items.filter((n) => n.href === "/u/review");
    assert.equal(told.length, 1);
    assert.match(told[0].text, /waiting for your review/);
    // approved: everyone who can read the post sees it
    assert.equal((await owner.c.post("/api/rh/media/review", { hash: up.hash, decision: "approve" })).status, 200);
    assert.equal((await owner.c.post("/api/rh/media/review", { hash: up.hash, decision: "reject" })).status, 409, "decided once");
    const seen = await b.c.raw("GET", `/api/rh/media/${up.hash}`);
    assert.equal(seen.status, 200);
    assert.equal(seen.headers.get("content-type"), "image/jpeg");
    assert.equal(seen.headers.get("x-content-type-options"), "nosniff");
    assert.equal(seen.headers.get("content-security-policy"), "default-src 'none'; sandbox");
    assert.equal(seen.headers.get("cache-control"), "private, no-cache", "every view asks again: a takedown holds at once");
    assert.equal(seen.headers.get("cross-origin-resource-policy"), "same-origin");
    assert.match(seen.headers.get("content-disposition"), /^inline/);
    assert.ok(seen.buf.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])));
    const etag = seen.headers.get("etag");
    assert.equal((await b.c.raw("GET", `/api/rh/media/${up.hash}`, undefined, { "if-none-match": etag })).status, 304);
    assert.equal((await h.client({ visitor: true }).raw("GET", `/api/rh/media/${up.hash}`)).status, 200, "a public post's picture: signed out too");
    const info = (await b.c.get(`/api/rh/media?hashes=${up.hash}`)).body.items[up.hash];
    assert.deepEqual([info.status, info.author, info.use, info.url], ["approved", a.account, "post", `/api/rh/media/${up.hash}`]);
    assert.match((await a.c.get("/api/rh/notifications")).body.items[0].text, /was approved/);
    // an upload nobody posted yet stays its uploader's, approved or not
    const lone = (await upload(a.c, picture())).body;
    await owner.c.post("/api/rh/media/review", { hash: lone.hash, decision: "approve" });
    assert.equal((await b.c.raw("GET", `/api/rh/media/${lone.hash}`)).status, 404);
    assert.equal((await b.c.get(`/api/rh/media?hashes=${lone.hash}`)).body.items[lone.hash], null);
    // the owner's own pictures need no review
    const own = (await upload(owner.c, picture())).body;
    assert.equal(own.status, "approved");
  } finally {
    await h.close();
  }
});

test("media: a rejection deletes the file and refuses the same pixels again; takedowns; the uploader's delete", async () => {
  const h = await setup();
  try {
    const owner = await theOwner(h);
    const a = await member(h, "ann");
    const b = await member(h, "bo");
    const mod = await member(h, "mo");
    h.stub.st.moderators.add(mod.w.address.toLowerCase());
    const png = picture();
    const x = (await upload(a.c, png)).body;
    await postWith(h, a, x.hash);
    assert.equal((await owner.c.post("/api/rh/media/review", { hash: x.hash, decision: "reject", reason: 9 })).status, 400, "a reason from the list");
    assert.equal((await owner.c.post("/api/rh/media/review", { hash: x.hash, decision: "reject", reason: 4 })).status, 200);
    assert.ok(!existsSync(h.n.media.fileOf(x.hash)), "the file is deleted at once");
    assert.equal(h.n.db.prepare("SELECT salt FROM media WHERE hash = ?").get(x.hash).salt, null);
    const xi = (await a.c.get(`/api/rh/media?hashes=${x.hash}`)).body.items[x.hash];
    assert.deepEqual([xi.status, xi.reason, xi.url], ["rejected", "illegal or NSFW", undefined]);
    assert.equal((await a.c.raw("GET", `/api/rh/media/${x.hash}`)).status, 404);
    assert.equal((await b.c.get(`/api/rh/media?hashes=${x.hash}`)).body.items[x.hash].status, "removed");
    assert.match((await a.c.get("/api/rh/notifications")).body.items[0].text, /wasn't approved \(illegal or NSFW\)/);
    const paused = await upload(a.c, png);
    assert.equal(paused.status, 429, "a pause after a turned-down picture");
    assert.match(paused.body.error, /turned down/);
    h.advance(61 * 60_000);
    const again = await upload(a.c, png);
    assert.equal(again.status, 403, "the same pixels can't come back");
    assert.match(again.body.error, /turned down before/);
    const other = await upload(b.c, png);
    assert.equal(other.status, 403, "not from someone else either");
    // a moderator takes an approved picture down; a member can't
    const y = (await upload(a.c, picture())).body;
    await postWith(h, a, y.hash);
    await owner.c.post("/api/rh/media/review", { hash: y.hash, decision: "approve" });
    assert.equal((await b.c.raw("GET", `/api/rh/media/${y.hash}`)).status, 200);
    assert.equal((await b.c.del(`/api/rh/media/${y.hash}`)).status, 404, "not hers to delete: 404, as for one that isn't there");
    assert.equal((await mod.c.del(`/api/rh/media/${y.hash}`)).body.by, "moderator");
    assert.equal((await b.c.raw("GET", `/api/rh/media/${y.hash}`)).status, 404);
    assert.ok(!existsSync(h.n.media.fileOf(y.hash)));
    assert.match((await a.c.get("/api/rh/notifications")).body.items[0].text, /took down your picture/);
    // her own: never posted, gone outright; posted, a tombstone
    assert.equal((await upload(a.c, picture())).status, 429, "a takedown pauses its uploader too");
    h.advance(61 * 60_000);
    const z = (await upload(a.c, picture())).body;
    assert.equal((await a.c.del(`/api/rh/media/${z.hash}`)).body.by, "author");
    assert.equal(h.n.db.prepare("SELECT COUNT(*) AS n FROM media WHERE hash = ?").get(z.hash).n, 0);
    const w = (await upload(a.c, picture())).body;
    await postWith(h, a, w.hash);
    await owner.c.post("/api/rh/media/review", { hash: w.hash, decision: "approve" });
    await a.c.del(`/api/rh/media/${w.hash}`);
    assert.equal((await b.c.get(`/api/rh/media?hashes=${w.hash}`)).body.items[w.hash].status, "deleted");
    assert.equal((await b.c.raw("GET", `/api/rh/media/${w.hash}`)).status, 404);
  } finally {
    await h.close();
  }
});

test("media: caps: per Send ID a UTC day, for everyone a day, pictures waiting, the burst; switched off", async () => {
  const h = await setup({ perDay: 2, globalDay: 3, waiting: 5 });
  try {
    const a = await member(h, "ann");
    const b = await member(h, "bo");
    const c = await member(h, "cy");
    assert.equal((await upload(a.c, picture())).status, 200);
    assert.equal((await upload(a.c, picture())).status, 200);
    const third = await upload(a.c, picture());
    assert.equal(third.status, 429);
    assert.match(third.body.error, /2 pictures today/);
    assert.equal((await upload(b.c, picture())).status, 200);
    const full = await upload(c.c, picture());
    assert.equal(full.status, 429);
    assert.match(full.body.error, /full for today/);
    h.advance(DAY);
    assert.equal((await upload(a.c, picture())).status, 200, "a new UTC day");
  } finally {
    await h.close();
  }
  const w = await setup({ waiting: 1 });
  try {
    const owner = await theOwner(w);
    const a = await member(w, "ann");
    assert.equal((await upload(a.c, picture())).status, 200);
    const more = await upload(a.c, picture());
    assert.equal(more.status, 429);
    assert.match(more.body.error, /waiting for review/);
    for (let i = 0; i < 3; i++) assert.equal((await upload(owner.c, picture())).body.status, "approved", "the owner's own never wait");
    // the burst: at most 6 in 10 minutes for one Send ID
    const b = await member(w, "bo");
    const big = await setup({ waiting: 50, perDay: 50 });
    try {
      const x = await member(big, "xi");
      let last;
      for (let i = 0; i < 7; i++) last = await upload(x.c, picture());
      assert.equal(last.status, 429);
      assert.match(last.body.error, /6 pictures in 10 minutes/);
    } finally {
      await big.close();
    }
    assert.ok(b.account);
  } finally {
    await w.close();
  }
  const off = await setup({ on: false });
  try {
    const a = await member(off, "ann");
    const r = await upload(a.c, picture());
    assert.equal(r.status, 403);
    assert.match(r.body.error, /switched off/);
  } finally {
    await off.close();
  }
});

test("media: only its uploader's own item carries a picture; private walls; profile pictures replace each other; deletes, re-reads and pruning", async () => {
  const h = await setup({ pendingMs: 30 * 60_000 });
  try {
    const owner = await theOwner(h);
    const a = await member(h, "ann");
    const b = await member(h, "bo");
    const d = await member(h, "di");
    // someone else's post carrying her picture's hash confirms nothing
    const x = (await upload(a.c, picture())).body;
    await postWith(h, b, x.hash);
    assert.equal(h.n.db.prepare("SELECT confirmed_at FROM media WHERE hash = ?").get(x.hash).confirmed_at, null);
    await owner.c.post("/api/rh/media/review", { hash: x.hash, decision: "approve" });
    assert.equal((await d.c.raw("GET", `/api/rh/media/${x.hash}`)).status, 404, "still nobody's post but hers can show it");
    // a private wall: its members only
    const space = (2n << 248n) | 5n;
    h.stub.st.privateSpaces.add(space.toString());
    h.stub.st.members.set(space.toString(), new Set([a.account, d.account]));
    const y = (await upload(a.c, picture())).body;
    await postWith(h, a, y.hash, { space });
    await owner.c.post("/api/rh/media/review", { hash: y.hash, decision: "approve" });
    assert.equal(h.n.db.prepare("SELECT private FROM media WHERE hash = ?").get(y.hash).private, 1);
    assert.equal((await d.c.raw("GET", `/api/rh/media/${y.hash}`)).status, 200, "a member");
    assert.equal((await d.c.raw("GET", `/api/rh/media/${y.hash}`)).headers.get("cache-control"), "private, no-store");
    assert.equal((await b.c.raw("GET", `/api/rh/media/${y.hash}`)).status, 404, "not a member");
    assert.equal((await b.c.get(`/api/rh/media?hashes=${y.hash}`)).body.items[y.hash], null, "and nothing says it exists");
    // a picture-only post: the content hash is the picture's own, no words
    const p = (await upload(a.c, picture())).body;
    await a.c.post("/api/rh/relay", { data: h.stub.iface.encodeFunctionData("rhSocialPost", [p.hash, 0, p.hash, 0, false, []]) });
    await h.n.indexer.tick();
    assert.equal(h.n.db.prepare("SELECT ref FROM media WHERE hash = ?").get(p.hash).ref, `post:${h.stub.st.posts.length}`);
    // her post deleted: its picture goes (and a takedown likewise)
    h.stub.emitLog("RhPostDeleted", [h.stub.st.posts.length, a.account]);
    await h.n.indexer.tick();
    assert.equal(h.n.db.prepare("SELECT status FROM media WHERE hash = ?").get(p.hash).status, "deleted");
    assert.ok(!existsSync(h.n.media.fileOf(p.hash)));
    // profile pictures: confirmed by her own rhSetProfile, the old one goes when a new one takes its place
    const av1 = (await upload(a.c, picture({ w: 300, h: 200 }), "avatar")).body;
    assert.deepEqual([av1.width, av1.height], [200, 200], "the centre square");
    const asPost = await postWith(h, a, av1.hash);
    assert.ok(asPost);
    assert.equal(h.n.db.prepare("SELECT confirmed_at FROM media WHERE hash = ?").get(av1.hash).confirmed_at, null, "a profile picture's upload is never a post's");
    await a.c.post("/api/rh/relay", { data: profileData(h, av1.hash) });
    await h.n.indexer.tick();
    assert.equal(h.n.db.prepare("SELECT ref FROM media WHERE hash = ?").get(av1.hash).ref, `profile:${a.account}:avatarImg`);
    await owner.c.post("/api/rh/media/review", { hash: av1.hash, decision: "approve" });
    assert.equal((await b.c.get(`/api/rh/media?hashes=${av1.hash}`)).body.items[av1.hash].use, "avatar");
    const av2 = (await upload(a.c, picture(), "avatar")).body;
    await a.c.post("/api/rh/relay", { data: profileData(h, av2.hash) });
    await h.n.indexer.tick();
    assert.equal(h.n.db.prepare("SELECT status FROM media WHERE hash = ?").get(av1.hash).status, "deleted", "replaced");
    assert.ok(!existsSync(h.n.media.fileOf(av1.hash)));
    // the logs read again from the start: the picture a later event put there stays
    h.n.db.meta.set("cursor:local", "");
    await h.n.indexer.tick();
    const live = h.n.db.prepare("SELECT status, gone_at FROM media WHERE hash = ?").get(av2.hash);
    assert.deepEqual([live.status, live.gone_at], ["pending", null]);
    // cleared: the profile picture goes
    await a.c.post("/api/rh/relay", { data: profileData(h, ZERO) });
    await h.n.indexer.tick();
    assert.equal(h.n.db.prepare("SELECT status FROM media WHERE hash = ?").get(av2.hash).status, "deleted");
    // never posted within the window: pruned, row and file
    const lone = (await upload(d.c, picture())).body;
    h.advance(31 * 60_000);
    h.n.media.prune();
    assert.equal(h.n.db.prepare("SELECT COUNT(*) AS n FROM media WHERE hash = ?").get(lone.hash).n, 0);
    assert.ok(!existsSync(h.n.media.fileOf(lone.hash)));
    assert.ok(h.n.db.prepare("SELECT COUNT(*) AS n FROM media WHERE hash = ?").get(y.hash).n, "a posted one stays");
  } finally {
    await h.close();
  }
});

test("media: the diamond changing hands (a claim of @send): the new owner reviews within seconds, the old one stops", async () => {
  const h = await setup();
  try {
    const a = await member(h, "ann");
    const first = await theOwner(h);
    const x = (await upload(a.c, picture())).body; // reads owner() now: the first owner
    assert.equal((await first.c.get("/api/rh/media/review")).body.reviewer, true);
    const next = await member(h, "send2");
    assert.equal((await next.c.get("/api/rh/media/review")).body.reviewer, false);
    h.stub.st.diamondOwner = next.w.address; // transferOwnership + acceptOwnership
    h.advance(11_000);
    assert.equal((await next.c.get("/api/rh/media/review")).body.reviewer, true, "asked again after a few seconds");
    assert.equal((await next.c.post("/api/rh/media/review", { hash: x.hash, decision: "approve" })).status, 200);
    h.advance(61_000);
    assert.equal((await first.c.get("/api/rh/media/review")).body.reviewer, false, "the old owner's minute is over");
  } finally {
    await h.close();
  }
});

test("media: SEND_RH_MEDIA_REVIEWERS=moderators lets a moderator review; this machine's own page reviews without a session", async () => {
  const h = await setup({ reviewers: "moderators" });
  try {
    const a = await member(h, "ann");
    const mod = await member(h, "mo");
    h.stub.st.moderators.add(mod.w.address.toLowerCase());
    const x = (await upload(a.c, picture())).body;
    assert.equal((await mod.c.get("/api/rh/media/review")).body.reviewer, true);
    assert.equal((await mod.c.post("/api/rh/media/review", { hash: x.hash, decision: "approve" })).status, 200);
    // the machine's own page (a loopback request with no proxy header) is the owner's
    const local = h.client();
    assert.equal((await local.get("/api/rh/media/review")).body.reviewer, true);
    const y = (await upload(a.c, picture())).body;
    assert.equal((await local.post("/api/rh/media/review", { hash: y.hash, decision: "reject", reason: 1 })).status, 200);
  } finally {
    await h.close();
  }
  const o = await setup();
  try {
    const a = await member(o, "ann");
    const mod = await member(o, "mo");
    o.stub.st.moderators.add(mod.w.address.toLowerCase());
    const x = (await upload(a.c, picture())).body;
    assert.equal((await mod.c.get("/api/rh/media/review")).body.reviewer, false, "by default the owner alone reviews");
    assert.equal((await mod.c.post("/api/rh/media/review", { hash: x.hash, decision: "approve" })).status, 403);
  } finally {
    await o.close();
  }
});


// --- the security review's findings, as regressions (#2, #3, #5, #6) ----------------------------------------------

test("media (#2): a 304 is answered from the row, recent pictures come from memory, a takedown drops them, and each address has a byte budget", async () => {
  const h = await setup();
  try {
    const owner = await theOwner(h);
    const a = await member(h, "ann");
    const b = await member(h, "bo");
    const up = (await upload(a.c, picture({ w: 300, h: 200 }))).body;
    await postWith(h, a, up.hash);
    await owner.c.post("/api/rh/media/review", { hash: up.hash, decision: "approve" });
    const first = await b.c.raw("GET", `/api/rh/media/${up.hash}`);
    assert.equal(first.status, 200);
    const etag = first.headers.get("etag");
    // the file gone from the disk: a 304 never needed it, and a 200 comes from the memory cache
    rmSync(h.n.media.fileOf(up.hash));
    assert.equal((await b.c.raw("GET", `/api/rh/media/${up.hash}`, undefined, { "if-none-match": etag })).status, 304);
    const again = await b.c.raw("GET", `/api/rh/media/${up.hash}`);
    assert.equal(again.status, 200);
    assert.ok(again.buf.equals(first.buf));
    assert.equal(h.n.media.cacheSize().pictures, 1);
    // a takedown drops it from memory at once
    const mod = await member(h, "mo");
    h.stub.st.moderators.add(mod.w.address.toLowerCase());
    await mod.c.del(`/api/rh/media/${up.hash}`);
    assert.equal(h.n.media.cacheSize().pictures, 0);
    assert.equal((await b.c.raw("GET", `/api/rh/media/${up.hash}`, undefined, { "if-none-match": etag })).status, 404, "a 304 still checks the picture may be seen");
  } finally {
    await h.close();
  }
  // the byte budget: two pictures' worth a minute from one address, then 429 (304s spend nothing)
  const t = await setup({ bytesPerMin: 1 });
  try {
    const owner = await theOwner(t);
    const a = await member(t, "ann");
    const up = (await upload(a.c, picture())).body;
    await postWith(t, a, up.hash);
    await owner.c.post("/api/rh/media/review", { hash: up.hash, decision: "approve" });
    t.n.media.limits.bytesPerMin = up.bytes * 2 + 10;
    const viewer = t.client({ visitor: true });
    const r1 = await viewer.raw("GET", `/api/rh/media/${up.hash}`);
    assert.equal(r1.status, 200);
    assert.equal((await viewer.raw("GET", `/api/rh/media/${up.hash}`)).status, 200);
    assert.equal((await viewer.raw("GET", `/api/rh/media/${up.hash}`)).status, 429);
    assert.equal((await viewer.raw("GET", `/api/rh/media/${up.hash}`, undefined, { "if-none-match": r1.headers.get("etag") })).status, 304);
    t.advance(61_000);
    assert.equal((await viewer.raw("GET", `/api/rh/media/${up.hash}`)).status, 200, "a new minute");
  } finally {
    await t.close();
  }
});

test("media (#3): a key rotation rewraps each picture's key and never rewrites its file", async () => {
  const h = await setup();
  try {
    const a = await member(h, "ann");
    const up = (await upload(a.c, picture())).body;
    const file = h.n.media.fileOf(up.hash);
    const before = readFileSync(file);
    const kid0 = fieldKid(h.n.db.prepare("SELECT fkey FROM media WHERE hash = ?").get(up.hash).fkey);
    h.n.keys.rotateData();
    migrateSave(h.dir, h.n.keys);
    const row = h.n.db.prepare("SELECT fkey FROM media WHERE hash = ?").get(up.hash);
    assert.notEqual(fieldKid(row.fkey), kid0);
    assert.equal(fieldKid(row.fkey), h.n.keys.current, "the wrapped key moved to the new data key");
    assert.ok(readFileSync(file).equals(before), "the picture's file is untouched");
    assert.equal((await a.c.raw("GET", `/api/rh/media/${up.hash}`)).status, 200, "and it still opens");
  } finally {
    await h.close();
  }
});

test("media (#3): a posted picture nobody reviews within the review window is taken off (expired, not refused); per-address and new-account caps", async () => {
  const h = await setup({ reviewMs: DAY });
  try {
    const a = await member(h, "ann");
    const png = picture();
    const up = (await upload(a.c, png)).body;
    await postWith(h, a, up.hash);
    h.advance(DAY + 1);
    h.n.media.prune();
    const row = h.n.db.prepare("SELECT status, gone_at, fkey FROM media WHERE hash = ?").get(up.hash);
    assert.deepEqual([row.status, !!row.gone_at, row.fkey], ["expired", true, null]);
    assert.ok(!existsSync(h.n.media.fileOf(up.hash)));
    assert.match((await a.c.get("/api/rh/notifications")).body.items[0].text, /Nobody reviewed your picture/);
    assert.equal((await upload(a.c, png)).status, 200, "an expired picture isn't refused: it may come again");
  } finally {
    await h.close();
  }
  const p = await setup({ perAddressDay: 2 });
  try {
    const a = await member(p, "ann");
    const b = await member(p, "bo");
    assert.equal((await upload(a.c, picture())).status, 200);
    assert.equal((await upload(b.c, picture())).status, 200);
    const third = await upload(b.c, picture());
    assert.equal(third.status, 429, "every account on one connection shares it");
    assert.match(third.body.error, /this network/);
  } finally {
    await p.close();
  }
  const n = await setup({ perDay: 10, newPerDay: 2 });
  try {
    const young = await member(n, "newbie");
    n.stub.st.created.set(young.account, Math.floor(Date.now() / 1000) - 60); // a minute old
    assert.equal((await upload(young.c, picture())).status, 200);
    assert.equal((await upload(young.c, picture())).status, 200);
    const third = await upload(young.c, picture());
    assert.equal(third.status, 429);
    assert.match(third.body.error, /less than a day old/);
    const old = await member(n, "oldtimer");
    for (let i = 0; i < 3; i++) assert.equal((await upload(old.c, picture())).status, 200, "an older Send ID has the full allowance");
  } finally {
    await n.close();
  }
});

test("media (#5): parallel uploads never overshoot a cap, in the worker as the server runs it", async () => {
  const h = await setup({ perDay: 2, waiting: 2 }, { inline: false });
  try {
    const a = await member(h, "racer");
    const rs = await Promise.all(Array.from({ length: 6 }, () => upload(a.c, picture({ w: 200, h: 150 }))));
    assert.equal(rs.filter((r) => r.status === 200).length, 2);
    assert.equal(h.n.db.prepare("SELECT COUNT(*) AS n FROM media WHERE author = ?").get(a.account).n, 2);
    assert.equal(h.n.db.prepare("SELECT n FROM media_usage WHERE account = ?").get(a.account).n, 2);
  } finally {
    await h.close();
  }
  const g = await setup({ globalDay: 2 }, { inline: false });
  try {
    const ms = [await member(g, "a1"), await member(g, "a2"), await member(g, "a3"), await member(g, "a4")];
    const rs = await Promise.all(ms.flatMap((m) => [upload(m.c, picture({ w: 200, h: 150 })), upload(m.c, picture({ w: 200, h: 150 }))]));
    assert.equal(rs.filter((r) => r.status === 200).length, 2);
    assert.equal(g.n.db.prepare("SELECT COUNT(*) AS n FROM media").get().n, 2);
  } finally {
    await g.close();
  }
});

test("media (#6): a near copy of a turned-down picture is refused too; a different picture isn't", async () => {
  const h = await setup();
  try {
    const owner = await theOwner(h);
    const a = await member(h, "ann");
    const img = distinctImage(160, 120, 4242);
    const up = (await upload(a.c, rgbaPng(img))).body;
    await owner.c.post("/api/rh/media/review", { hash: up.hash, decision: "reject", reason: 4 });
    h.advance(61 * 60_000); // past the pause after a turned-down picture
    const nudged = { ...img, rgba: Uint8Array.from(img.rgba) };
    nudged.rgba[0] ^= 1; // the review's proof: one value changed by 1
    assert.equal((await upload(a.c, rgbaPng(nudged))).status, 403);
    const brighter = { ...img, rgba: img.rgba.map((v, i) => (i % 4 === 3 ? v : Math.min(255, v + 12))) };
    assert.equal((await upload(a.c, rgbaPng(brighter))).status, 403, "brighter, still the same picture");
    const b = await member(h, "bo");
    assert.equal((await upload(b.c, rgbaPng(nudged))).status, 403, "from anyone");
    assert.equal((await upload(a.c, rgbaPng(distinctImage(160, 120, 777)))).status, 200, "another picture is fine");
  } finally {
    await h.close();
  }
});
