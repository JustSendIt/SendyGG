/**
 * The whole server half over real HTTP and WebSockets: SendRH's own sessions on the stub chain (a
 * wallet signs in, as in game/sendrh/test), createMeta() with a stub Anthropic client, the world
 * socket through `ws`, the meta routes, and the NPCs' Server-Sent Events.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Wallet } from "ethers";
import WebSocket from "ws";
import { fixedAbi } from "../../sendrh/abi.mjs";
import { createNet, serve } from "../../sendrh/index.mjs";
import { STUB_ABI, stubChain } from "../../sendrh/test/stub-chain.mjs";
import { createMeta } from "../index.mjs";
import { sse, stubClient, tmpDir } from "./helpers.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

async function rig() {
  const stub = stubChain();
  const dir = tmpDir("wire-");
  const n = createNet({ adapter: stub.adapter, abi: fixedAbi(STUB_ABI), dir: path.join(dir, "rh"), log: () => {} });
  const client = stubClient([{ text: ["Sender! ", "Welcome to the Launchpad!"] }]);
  const logs = [];
  const meta = createMeta({ rh: { net: () => n }, root: ROOT, log: (...a) => logs.push(a.join(" ")), clientFactory: () => client, autoTick: false });
  await meta.shared.ready;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (await meta.handle(req, res, url, "local")) return;
    await serve(n, req, res, url);
  });
  server.on("upgrade", (req, socket, head) => meta.upgrade(req, socket, head, "local"));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}`;

  function browser() {
    const jar = new Map();
    const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    async function call(method, p, body, raw = false) {
      const headers = {};
      if (jar.size) headers.cookie = cookie();
      if (body !== undefined) headers["content-type"] = "application/json";
      const res = await fetch(origin + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(";");
        const [k, v] = pair.split("=");
        if (v) jar.set(k, v);
        else jar.delete(k);
      }
      if (raw) return res;
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    }
    const b = { jar, get: (p) => call("GET", p), post: (p, x = {}) => call("POST", p, x), del: (p) => call("DELETE", p), raw: (p, x) => call("POST", p, x, true) };
    b.signIn = async (wallet) => {
      const { body } = await b.post("/api/rh/auth/nonce", { address: wallet.address });
      return b.post("/api/rh/auth/wallet", { address: wallet.address, signature: await wallet.signMessage(body.message) });
    };
    /** A world socket with this browser's cookie; resolves once welcomed. */
    b.world = (region = "town") =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`${origin.replace("http", "ws")}/api/rh/world?net=local`, { headers: jar.size ? { cookie: cookie() } : {} });
        ws.got = [];
        ws.wait = (t, pred = () => true) =>
          new Promise((ok, no) => {
            const have = ws.got.find((m) => m.t === t && pred(m));
            if (have) return ok(have);
            const timer = setTimeout(() => no(new Error(`no ${t}`)), 15000); // 15 s, not 3: a busy machine took longer to welcome a socket, and a deploy was refused for it (2026-12-08)
            ws.on("message", function on(d) {
              const m = JSON.parse(d.toString());
              if (m.t === t && pred(m)) {
                clearTimeout(timer);
                ws.off("message", on);
                ok(m);
              }
            });
          });
        ws.on("message", (d) => ws.got.push(JSON.parse(d.toString())));
        ws.on("open", () => ws.send(JSON.stringify({ t: "hello", v: 1, region, p: [0, 0, 0], ry: 0 })));
        ws.on("error", reject);
        ws.wait("welcome").then(() => resolve(ws), reject);
      });
    return b;
  }

  return {
    stub,
    n,
    meta,
    client,
    logs,
    browser,
    async close() {
      await meta.stopAll();
      await new Promise((r) => server.close(r));
      server.closeAllConnections?.();
      await n.keeper.stop();
      await n.duties.stop();
      await n.indexer.stop();
      n.db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("wire: signed-in Send IDs and a guest share the world; chat, emotes and looks flow; the meta routes keep progress", async () => {
  const r = await rig();
  const sockets = [];
  try {
    const aliceW = Wallet.createRandom();
    const bobW = Wallet.createRandom();
    r.stub.signUp(aliceW.address, "alice");
    r.stub.signUp(bobW.address, "bob");
    r.stub.st.points.set(1, 250n);
    const alice = r.browser();
    const bob = r.browser();
    const guest = r.browser();
    assert.equal((await alice.signIn(aliceW)).body.account, 1);
    assert.equal((await bob.signIn(bobW)).body.account, 2);

    const a = await alice.world();
    sockets.push(a);
    const hi = a.got.find((m) => m.t === "welcome");
    assert.equal(hi.you.account, 1);
    assert.equal(hi.you.name, "@alice");
    assert.equal(hi.you.power, undefined, "no on-chain points on the card");
    assert.equal(hi.you.lv?.level >= 1, true, "the Sendy Universe level, the server's (xp.mjs)");
    assert.deepEqual(hi.you.loadout, {}, "no season module on this chain: an empty loadout");
    assert.equal(hi.you.guest, false);
    const b = await bob.world();
    sockets.push(b);
    const join = await a.wait("join");
    assert.equal(join.account, 2);
    const g = await guest.world();
    sockets.push(g);
    assert.equal(g.got.find((m) => m.t === "welcome").you.guest, true);
    assert.deepEqual(g.got.find((m) => m.t === "welcome").players.map((p) => p.account).sort(), [1, 2]);

    a.send(JSON.stringify({ t: "chat", text: "gm from alice, see https://x.example" }));
    assert.equal((await b.wait("chat")).text, "gm from alice, see [link]");
    assert.equal((await g.wait("chat")).name, "@alice");
    g.send(JSON.stringify({ t: "chat", text: "can I talk?" }));
    assert.equal((await g.wait("err")).code, "guest");
    b.send(JSON.stringify({ t: "emote", e: "wave" }));
    assert.equal((await a.wait("emote")).e, "wave");
    // an aura switched off (L, public/js/meta/aura.js): the others in the instance hear it, a newcomer's card says so
    b.send(JSON.stringify({ t: "aura", on: false }));
    assert.deepEqual(await a.wait("aura"), { t: "aura", id: join.id, on: false });
    const g2 = await r.browser().world();
    sockets.push(g2);
    const bobCard = g2.got.find((m) => m.t === "welcome").players.find((p) => p.account === 2);
    assert.equal(bobCard.aura, false, "a newcomer draws Bob's aura off");
    assert.equal("aura" in g2.got.find((m) => m.t === "welcome").players.find((p) => p.account === 1), false, "on: nothing on the card");
    a.send(JSON.stringify({ t: "ping", at: 42 }));
    assert.equal((await a.wait("pong")).at, 42);

    // the meta routes: colours show up in the instance at once
    const colors = await alice.post("/api/rh/meta/colors", { primary: "#FF2BD6", secondary: "#1f1238", accent: "#00e5ff" });
    assert.equal(colors.body.colors.primary, "#ff2bd6");
    assert.equal((await b.wait("look", (m) => m.colors?.primary === "#ff2bd6")).id, hi.you.id);
    assert.equal((await alice.post("/api/rh/meta/colors", { primary: "red", secondary: "#000000", accent: "#000000" })).status, 400);

    // a Send ID's bop or find counts only where the world socket saw it walk to (itemspots.mjs): Alice has only just
    // arrived, in the middle of town, so the real socket's word gets her nothing yet
    const half = r.meta.half("local");
    const early = await alice.post("/api/rh/meta/block", { blockId: "block.town.1" });
    assert.deepEqual([early.status, early.body.notHere], [403, true]);
    // (the walk is world.test's and itemspots.test's: from here the world says she stands by each one as she takes it)
    const seen = half.world.whereIs;
    let stood = null;
    half.world.whereIs = (account) => stood ?? seen(account);
    const standBy = async (id) => {
      const it = half.items.items.get(id), at = await half.itemSpots.baseOf(it, it.region);
      stood = { region: it.region, p: [at.x, 0, at.z], settled: true };
    };
    await standBy("block.town.1");
    const block = await alice.post("/api/rh/meta/block", { blockId: "block.town.1" });
    assert.ok([1, 2, 3, 5].includes(block.body.shards));
    assert.equal(block.body.saved, true);
    const again = await alice.post("/api/rh/meta/block", { blockId: "block.town.1" });
    assert.equal(again.status, 409);
    assert.ok(again.body.backAt > Date.now());
    assert.equal((await guest.post("/api/rh/meta/block", { blockId: "block.town.1" })).body.saved, false, "a guest's roll is not saved");
    assert.equal((await alice.post("/api/rh/meta/block", { blockId: "nope" })).status, 404);
    await standBy("shard.town.01");
    assert.equal((await alice.post("/api/rh/meta/shard", { shardId: "shard.town.01" })).body.total, block.body.shards + 1);
    assert.equal((await alice.post("/api/rh/meta/shard", { shardId: "shard.town.01" })).status, 409, "once ever");
    // every placed shard of a region: a star
    const forge = r.meta.half("local").items.shardsByRegion.get("forge");
    let star;
    for (const id of forge) {
      await standBy(id);
      star = (await alice.post("/api/rh/meta/shard", { shardId: id })).body.star ?? star;
    }
    assert.equal(star, "shards:forge");
    half.world.whereIs = seen;

    const enc = (await alice.post("/api/rh/meta/encounter", { region: "valley" })).body;
    assert.ok(enc.encounter && enc.maxHp > 0 && enc.species);
    assert.equal((await alice.post("/api/rh/meta/catch", { encounter: enc.encounter, hp: enc.maxHp + 1 })).status, 400);
    assert.equal((await bob.post("/api/rh/meta/catch", { encounter: enc.encounter, hp: 1 })).status, 400, "someone else's encounter");
    const caught = await alice.post("/api/rh/meta/catch", { encounter: enc.encounter, hp: 1 });
    assert.equal(caught.status, 200);
    assert.equal(typeof caught.body.caught, "boolean");
    assert.equal((await alice.post("/api/rh/meta/catch", { encounter: enc.encounter, hp: 1 })).status, 409, "single use");
    assert.equal((await alice.post("/api/rh/meta/encounter", { region: "moon" })).status, 400);

    // the world saved alice's place when she left
    a.send(JSON.stringify({ t: "mv", p: [1, 0, 1], ry: 0, a: 1 }));
    await new Promise((ok) => setTimeout(ok, 50));
    a.close();
    await b.wait("leave");
    const me = await alice.get("/api/rh/meta/me");
    assert.equal(me.status, 200);
    assert.equal(me.body.last.region, "town");
    assert.deepEqual(me.body.last.p, [1, 0, 1]);
    assert.ok(me.body.starList.includes("shards:forge"));
    assert.equal(me.body.colors.primary, "#ff2bd6");
    assert.equal((await guest.get("/api/rh/meta/me")).status, 401);
    // the same spot on its own, for a reload (world.js settleSaved): a Send ID's, never a guest's
    const last = await alice.get("/api/rh/meta/last");
    assert.equal(last.status, 200);
    assert.deepEqual(last.body.last, me.body.last);
    assert.equal((await guest.get("/api/rh/meta/last")).status, 401);
    // a page that comes and goes without moving off where it said hello (a reload waiting to put her back) keeps it
    const again2 = await alice.world("town");
    sockets.push(again2);
    again2.send(JSON.stringify({ t: "mv", p: [0, 0, 0], ry: 0, a: 1 }));
    await new Promise((ok) => setTimeout(ok, 50));
    again2.close();
    await new Promise((ok) => setTimeout(ok, 100));
    assert.deepEqual((await alice.get("/api/rh/meta/last")).body.last.p, [1, 0, 1]);
  } finally {
    for (const s of sockets) s.terminate();
    await r.close();
  }
});

test("wire: the NPCs stream Server-Sent Events; guests get the offline brain; memory and lessons are guarded", async () => {
  const r = await rig();
  try {
    const w = Wallet.createRandom();
    r.stub.signUp(w.address, "carol");
    const carol = r.browser();
    await carol.signIn(w);
    const roster = await carol.get("/api/rh/npc");
    assert.equal(roster.body.brain, "claude");
    assert.equal(roster.body.npcs.length, 22);
    const land = await carol.get("/api/rh/npc?land=citadel");
    assert.ok(land.body.npcs.length > 0 && land.body.npcs.every((n) => n.home.land === "citadel" && n.dress && n.barks.length), "a land asks for its own cast");

    const res = await carol.raw("/api/rh/npc/sendy/talk", { text: "hello!" });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /^text\/event-stream/);
    const events = await sse(res);
    assert.deepEqual(events, [{ d: "Sender! " }, { d: "Welcome to the Launchpad!" }, { done: true, mood: "happy", brain: "claude" }]);
    assert.equal(r.client.calls.length, 1);

    const guest = r.browser();
    const gev = await sse(await guest.raw("/api/rh/npc/sendy/talk", { text: "how do I get a Send ID?" }));
    assert.equal(gev.at(-1).brain, "offline");
    assert.match(gev.filter((e) => e.d).map((e) => e.d).join(""), /guidebook version/);
    assert.equal(r.client.calls.length, 1, "no model call for a guest");

    assert.equal((await carol.post("/api/rh/npc/sendy/talk", { text: "" })).status, 400);
    assert.equal((await carol.post("/api/rh/npc/sendy/talk", { text: "x".repeat(501) })).status, 400);
    assert.equal((await carol.post("/api/rh/npc/nobody/talk", { text: "hi" })).status, 404);

    r.meta.half("local").memory.addNote("sendy", 1, "Likes warp rings.");
    assert.deepEqual((await carol.get("/api/rh/npc/sendy/memory")).body.notes.map((n) => n.text), ["Likes warp rings."]);
    assert.equal((await carol.del("/api/rh/npc/sendy/memory")).body.forgot, 1);
    assert.equal((await guest.get("/api/rh/npc/sendy/memory")).status, 401);
    assert.equal((await carol.get("/api/rh/npc/sendy/lessons")).status, 403, "not a moderator");

    const modW = Wallet.createRandom();
    r.stub.signUp(modW.address, "mod");
    r.stub.st.moderators.add(modW.address.toLowerCase());
    const mod = r.browser();
    await mod.signIn(modW);
    r.meta.half("local").memory.addLesson("sendy", "Players love warp rings.", 1);
    const lessons = await mod.get("/api/rh/npc/sendy/lessons");
    assert.equal(lessons.status, 200);
    assert.equal(lessons.body.lessons[0].text, "Players love warp rings.");
    assert.equal((await mod.del(`/api/rh/npc/sendy/lessons/${lessons.body.lessons[0].id}`)).body.ok, true);
    assert.equal((await mod.get("/api/rh/npc/sendy/lessons")).body.lessons.length, 0);
    // the review screen's read (social/lessons.js): every NPC's lessons for a moderator; anyone else hears
    // "not allowed" with a 200, so the client knows to hide the button without a refusal in the console
    r.meta.half("local").memory.addLesson("wizard", "Players picture facets as the pages of a spellbook.", 1);
    const all = await mod.get("/api/rh/npc/lessons");
    assert.equal(all.body.allowed, true);
    assert.equal(all.body.npcs.length, roster.body.npcs.length + land.body.npcs.length, "every NPC's, the Sendlands' too");
    assert.deepEqual(all.body.npcs.find((n) => n.id === "wizard").lessons.map((l) => [l.text, l.by, l.status]), [["Players picture facets as the pages of a spellbook.", 1, "pending"]]);
    // a lesson reaches no prompt until the owner or a moderator approves it: POST on the lesson, for them alone
    const wiz = all.body.npcs.find((n) => n.id === "wizard").lessons[0].id;
    assert.deepEqual(r.meta.half("local").memory.lessonsFor("wizard", "facets"), []);
    assert.equal((await carol.post(`/api/rh/npc/wizard/lessons/${wiz}`, {})).status, 403, "not a moderator");
    assert.equal((await guest.post(`/api/rh/npc/wizard/lessons/${wiz}`, {})).status, 401);
    assert.equal((await mod.post("/api/rh/npc/wizard/lessons/99999", {})).status, 404);
    assert.deepEqual((await mod.post(`/api/rh/npc/wizard/lessons/${wiz}`, {})).body, { ok: true, status: "approved" });
    assert.equal((await mod.get("/api/rh/npc/wizard/lessons")).body.lessons[0].status, "approved");
    assert.deepEqual(r.meta.half("local").memory.lessonsFor("wizard", "facets").map((l) => l.text), ["Players picture facets as the pages of a spellbook."]);
    assert.ok(r.logs.some((l) => new RegExp(`npc wizard: lesson ${wiz} approved by Send ID #`).test(l)), "who approved it is logged (never its words)");
    assert.deepEqual((await carol.get("/api/rh/npc/lessons")).body, { allowed: false });
    assert.deepEqual((await guest.get("/api/rh/npc/lessons")).body, { allowed: false });
    assert.equal((await mod.post("/api/rh/npc/lessons", {})).status, 405);
    assert.ok(!r.logs.some((l) => /hello!|Send ID\?/.test(l)), "what players say is never logged");
  } finally {
    await r.close();
  }
});

test("wire: friends (Send IDs that follow each other) see each other in the world, wave across regions and join each other's instance", async () => {
  const r = await rig();
  const sockets = [];
  try {
    const [aW, bW, cW] = [Wallet.createRandom(), Wallet.createRandom(), Wallet.createRandom()];
    r.stub.signUp(aW.address, "ana");
    r.stub.signUp(bW.address, "bo");
    r.stub.signUp(cW.address, "cy");
    const ana = r.browser();
    const bo = r.browser();
    const cy = r.browser();
    assert.equal((await ana.signIn(aW)).body.account, 1);
    assert.equal((await bo.signIn(bW)).body.account, 2);
    assert.equal((await cy.signIn(cW)).body.account, 3);
    for (const pair of ["1>2", "2>1", "3>1"]) r.stub.st.follows.add(pair); // ana and bo are friends; cy follows ana, not back
    const a = await ana.world("town");
    const b = await bo.world("forge");
    const c = await cy.world("valley");
    sockets.push(a, b, c);
    const seen = await ana.post("/api/rh/meta/friends", { accounts: [2, 3, 99, 1, "x"] });
    assert.equal(seen.status, 200);
    assert.deepEqual(seen.body.online.map((o) => [o.account, o.region, o.name, o.room]), [[2, "forge", "@bo", true]], "a friend in the world; a one-way follower and anyone offline left out alike");
    assert.deepEqual((await cy.post("/api/rh/meta/friends", { accounts: [1] })).body.online, [], "a one-way follow sees nothing");
    assert.equal((await r.browser().post("/api/rh/meta/friends", { accounts: [1] })).status, 401, "friends need a Send ID");
    assert.equal((await ana.post("/api/rh/meta/friends", { accounts: "2" })).status, 400);
    // a wave across regions, and none from a one-way follower
    a.send(JSON.stringify({ t: "wave", to: 2 }));
    assert.deepEqual(await b.wait("wave"), { t: "wave", from: 1, name: "@ana", region: "town" });
    assert.equal((await a.wait("waved")).name, "@bo");
    c.send(JSON.stringify({ t: "wave", to: 1 }));
    assert.equal((await c.wait("err")).code, "wave");
    // joining: bo asks for ana's instance in town and arrives beside her
    b.send(JSON.stringify({ t: "region", region: "town", with: 1 }));
    const hi = await b.wait("welcome", (m) => m.region === "town");
    assert.ok(hi.players.some((p) => p.account === 1));
    assert.equal((await a.wait("join", (m) => m.account === 2)).name, "@bo");
  } finally {
    for (const s of sockets) s.terminate();
    await r.close();
  }
});
