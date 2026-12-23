// The World Kit's two showcases (public/meta/kit/robinhood.json, arbitrum.json; game/KIT.md): each passes the kit's
// sanitiser unchanged (nothing over a limit, nothing dropped), links only to its platform's official sites, says on
// its banner and first sign that it's unofficial and not affiliated, and has a quest whose every step is at a real
// piece or character, with the action the step asks for, on ground you can walk to from the spawn.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hostOf, normalise } from "../../public/js/kit/format.js";
import { kitLayout } from "../../public/js/kit/layout.js";
import { ROOM_REFS, sizeOf } from "../../public/js/kit/catalogue.js";
import { loadShowcases } from "../kitworlds.mjs";
import { OFFICIAL } from "../../public/js/kit/official.js";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "kit");
const raw = (slug) => JSON.parse(readFileSync(path.join(DIR, `${slug}.json`), "utf8"));
const COMPANY = { robinhood: "Robinhood Markets, Inc.", arbitrum: "Offchain Labs, the Arbitrum Foundation or the ArbitrumDAO" };

/** Every string in `a` is the same in `b` (the sanitiser cut nothing short and dropped nothing). */
function sameStrings(a, b, at = "") {
  if (typeof a === "string") return assert.equal(b, a, `${at} changed`);
  if (Array.isArray(a)) return a.forEach((x, i) => sameStrings(x, b?.[i], `${at}[${i}]`));
  if (a && typeof a === "object") for (const k of Object.keys(a)) sameStrings(a[k], b?.[k], `${at}.${k}`);
}

for (const slug of Object.keys(OFFICIAL)) {
  test(`kit showcase ${slug}: the sanitiser keeps it whole; every link is on ${slug}'s official sites; it says it's unofficial`, () => {
    const r = raw(slug);
    const { doc, problems } = normalise(r);
    assert.deepEqual(problems, []);
    sameStrings(r, doc);
    assert.equal(doc.slug, slug);
    assert.equal(doc.objects.length, r.objects.length);
    assert.equal(doc.npcs.length, r.npcs.length);
    assert.equal(doc.loop.steps.length, r.loop.steps.length);
    const links = doc.objects.filter((o) => o.act?.type === "link").map((o) => o.act.url);
    assert.ok(links.length >= 8, `${links.length} links`);
    for (const u of links) assert.ok(OFFICIAL[slug].includes(new URL(u).hostname.replace(/^www\./, "")), `${u} isn't on ${OFFICIAL[slug]}`);
    assert.ok(doc.banner.startsWith(`Unofficial fan world made with the Sendy World Kit. This world is not affiliated with, endorsed by, or officially connected with ${COMPANY[slug]}`), doc.banner);
    assert.match(doc.objects.find((o) => o.id === "readme").act.text, /not affiliated with, endorsed by, or officially connected with/);
    assert.doesNotMatch(JSON.stringify(r), /\bHood Chain|official world|endorsed by Robinhood|partner of/i, "nothing that claims to be official ('Hood Chain' is barred by Robinhood Chain's guidelines)");
    assert.ok(loadShowcases(DIR).has(slug), "the server serves it");
  });

  test(`kit showcase ${slug}: a quest whose every step is at a real piece with the action it asks for, on ground reachable from the spawn`, () => {
    const { doc } = normalise(raw(slug));
    const L = kitLayout(doc);
    assert.equal(L.bridges.length, doc.bridges.length, "every bridge spans its water");
    // every island joined to the spawn's: by the kit's bridges, or a drawbridge whose two ends stand on two islands
    const links = L.bridges.map((b) => [b.from, b.to]);
    for (const o of doc.objects.filter((x) => x.ref === "drawbridge")) {
      const a = (o.ry * Math.PI) / 180, half = 6 * o.s - 0.8;
      const end = (k) => L.islandAt(o.x + Math.sin(a) * k * half, o.z + Math.cos(a) * k * half);
      if (end(1) && end(-1) && end(1) !== end(-1)) links.push([end(1), end(-1)]);
    }
    const reach = new Set([L.islandAt(doc.spawn.x, doc.spawn.z)]);
    for (let k = 0; k < 5; k++) for (const [x, y] of links) if (reach.has(x) || reach.has(y)) reach.add(x).add(y);
    assert.deepEqual([...reach].sort(), [...L.regionIds].sort());
    const things = new Map([...doc.objects.map((o) => [o.id, o]), ...doc.npcs.map((n) => [n.id, { ...n, npc: true }])]);
    for (const t of things.values()) if (t.ref !== "drawbridge") assert.ok(L.islandAt(t.x, t.z), `${t.id} stands on an island`); // (a drawbridge spans the water: its ends are what count)
    // no two buildings in each other
    // (a castle's walls run into its towers by design: the free-standing buildings mustn't stand in each other)
    const big = doc.objects.filter((o) => o.kind === "kit" && ["greathall", "chapel", "keep", "fountaintiered", "fountainrill", "well", "hall", "tower", "dome", "pavilion", "castle", ...ROOM_REFS].includes(o.ref));
    for (let i = 0; i < big.length; i++)
      for (let j = i + 1; j < big.length; j++) {
        const a = big[i], b = big[j];
        const ra = (Math.max(...sizeOf("kit", a.ref).slice(0, 2)) * a.s) / 2, rb = (Math.max(...sizeOf("kit", b.ref).slice(0, 2)) * b.s) / 2;
        assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > (ra + rb) * 0.8, `${a.id} and ${b.id} overlap`);
      }
    assert.ok(doc.loop.steps.length >= 10 && doc.loop.intro && doc.loop.done);
    for (const s of doc.loop.steps) {
      const t = things.get(s.target);
      assert.ok(t, `${s.id}: ${s.target}`);
      if (s.do === "talk") assert.ok(t.npc, `${s.id} talks to a character`);
      else assert.equal(t.act?.type, s.do, `${s.id}: ${s.target}'s action is a ${s.do}`);
    }
    for (const n of doc.npcs) assert.ok(n.lines.length >= 2);
    // a medieval castle on one contained land, its fountain, and a different one for each world
    assert.equal(doc.theme.land, "contained");
    for (const ref of ["gatehouse", "curtain", "drawbridge", "roomgate"]) assert.ok(doc.objects.some((o) => o.ref === ref), ref);
    // every place the quest goes is a room of the castle (a character's step: a character standing in one), but the guide who meets you
    const rooms = doc.objects.filter((o) => ROOM_REFS.includes(o.ref));
    const roomAt = (x, z) => rooms.find((o) => Math.abs((x - o.x) * Math.cos((o.ry * Math.PI) / 180) - (z - o.z) * Math.sin((o.ry * Math.PI) / 180)) < 7 && Math.abs((x - o.x) * Math.sin((o.ry * Math.PI) / 180) + (z - o.z) * Math.cos((o.ry * Math.PI) / 180)) < 6);
    for (const s of doc.loop.steps.slice(1)) {
      const t = things.get(s.target);
      assert.ok(t.npc ? roomAt(t.x, t.z) : ROOM_REFS.includes(t.ref), `${s.id} (${s.target}) is in a room`);
    }
    // and nothing that teaches is left out on the open land: every piece with a link or a sign is a room
    for (const o of doc.objects) if (o.act && o.act.type !== "portal") assert.ok(ROOM_REFS.includes(o.ref), `${o.id} teaches outside a room`);
    assert.ok(doc.objects.some((o) => o.ref === (slug === "robinhood" ? "fountaintiered" : "fountainrill")), "its own fountain");
    assert.ok(doc.objects.some((o) => o.ref === (slug === "robinhood" ? "drumtower" : "keep")), slug === "robinhood" ? "a concentric castle's round towers" : "a keep");
    // portals home: the Worlds page and Sendy Universe, and the other showcase
    const to = doc.objects.filter((o) => o.kind === "portal").map((o) => o.act.to);
    for (const w of ["worlds", "world", slug === "robinhood" ? "arbitrumworld" : "robinhoodworld"]) assert.ok(to.includes(w), w);
    assert.ok(hostOf(doc.objects.find((o) => o.id === (slug === "robinhood" ? "castle" : "keep")).act.url));
  });
}
