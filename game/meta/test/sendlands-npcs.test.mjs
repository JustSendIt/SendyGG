// The Sendlands' cast as Universe NPCs (game/meta/npcs.json home.land "citadel"): every home is a real place in the land
// (land.js npcPost: a room's keeper inside its room, on its floor; the rest on walkable ground), every realm NPC spot
// has its NPC (so the realm's E and their chat meet), the static figures they replace are gone, and their brain knows
// where a hero stands in the land's quests (npc/sendlands.mjs questStatus, the quest_status tool) and answers the common
// questions offline ("what do I do here?", "where's the forge?", "what's next?").
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCitadel } from "../citadel.mjs";
import { NPC, createNpcBrain, createNpcShared } from "../npc/brain.mjs";
import { buildCorpus } from "../npc/corpus.mjs";
import { createMemory } from "../npc/memory.mjs";
import { LAND_HOME, heroWhere, homePlace, landPlaces, questStatus, questWords } from "../npc/sendlands.mjs";
import { ANCHORS, LAIRS, PATHS, SITES, SITE_BY_ID, roadAt } from "../../public/realm/citadel/geo.js";
import { NAMED_FOLK, landArea, npcPost, walkAt } from "../../public/realm/citadel/land.js";
import * as Q from "../../public/realm/citadel/quests.js";
import { ROOMS, ROOM_BY_ID, roomAt } from "../../public/realm/citadel/rooms.js";
import { utcDay } from "../../sendrh/util.mjs";
import { clockAt, fakeFacts, store, stubClient } from "./helpers.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const NPCS = JSON.parse(readFileSync(path.join(ROOT, "game", "meta", "npcs.json"), "utf8")).npcs;
const CAST = NPCS.filter((n) => n.home.land);
const CAT = JSON.parse(readFileSync(path.join(ROOT, "game", "public", "meta", "citadel-catalogue.json"), "utf8"));
const WARDROBE = JSON.parse(readFileSync(path.join(ROOT, "game", "public", "models", "wardrobe", "manifest.json"), "utf8"));
const A = landArea();
const PLACES = landPlaces(CAT);

test("sendlands cast: ids, homes, looks and words are whole", () => {
  assert.ok(CAST.length >= 30, `${CAST.length} NPCs in the Sendlands`);
  const ids = new Set(NPCS.map((n) => n.id));
  assert.equal(ids.size, NPCS.length, "one id each, across both casts");
  for (const n of CAST) {
    assert.match(n.id, /^[a-z0-9]+$/, `${n.id}: an id the talk route takes`);
    assert.equal(n.home.land, LAND_HOME);
    assert.ok(n.home.region && (n.home.region === "citadel" || CAT.regions.some((r) => r.id === n.home.region)), `${n.id}'s region`);
    for (const k of ["name", "called", "title", "blurb", "look", "voice", "duty"]) assert.ok(typeof n[k] === "string" && n[k].length > 2, `${n.id}.${k}`);
    assert.ok(n.tics.length >= 2 && n.catchphrases.length >= 2 && n.knows.length >= 3, `${n.id}'s voice`);
    assert.ok(n.offline.hello && n.offline.unknown && n.offline.outro && n.offline.decline, `${n.id}'s offline lines`);
    for (const id of n.pointsTo) assert.ok(PLACES[id], `${n.id} points to ${id}, a Sendlands place`);
    assert.ok(PLACES[homePlace(n.home)], `${n.id}'s home is a Sendlands place`);
    for (const c of Object.values(n.dress.colors)) assert.match(c, /^#[0-9a-f]{6}$/i, `${n.id}'s colours`);
    for (const w of n.dress.wear ?? []) assert.ok(["head", "face", "eyes", "body", "hand", "handLeft", "back"].includes(WARDROBE.items[String(w)]?.slot), `${n.id} wears ${w}, a wardrobe piece with a slot`);
    // the words keep the land's rules: no price talk, nothing that reads as a promise; and never the old name
    const words = JSON.stringify([n.blurb, n.duty, n.barks, n.catchphrases]);
    assert.doesNotMatch(words, /Metaverse|price will|will (?:go up|moon|pump)|guaranteed (?:profit|return)|buy now|financial advice/i, `${n.id}'s words`);
  }
});

test("sendlands cast: a room's keeper lives in its room, on its floor; everyone else stands on the land", () => {
  for (const n of CAST) {
    const p = npcPost(n.home, A);
    assert.ok(p, `${n.id}'s home is in the land`);
    if (n.home.room) {
      const room = ROOM_BY_ID.get(n.home.room);
      assert.ok(room && !room.open, `${n.id}: ${n.home.room} is a pocket room`);
      assert.equal(room.keeper?.npc, n.name, `${n.id} is ${room.id}'s keeper`);
      assert.deepEqual([p.x, p.y], room.keeper.at, `${n.id} at its post`);
      assert.equal(p.floor, room.floor, `${n.id} on ${room.id}'s floor (${room.floor})`);
      assert.equal(p.room, room.id);
      for (const [x, y] of [[p.x, p.y], ...p.path]) assert.equal(roomAt(x, y)?.id, room.id, `${n.id}'s round stays in its room`);
      assert.ok(p.path.length >= 2, `${n.id} walks its room's work`);
    } else {
      assert.equal(p.floor, null, `${n.id} stands on the land's ground`);
      for (const [x, y] of [[p.x, p.y], ...p.path]) assert.ok(walkAt(x, y), `${n.id}'s spot ${x}, ${y} is walkable`);
    }
  }
  // every pocket with a keeper has its NPC there, and every keeper and tutor whose building has a room is homed in it
  for (const room of ROOMS.filter((r) => !r.open && r.keeper)) assert.ok(CAST.some((n) => n.home.room === room.id && n.name === room.keeper.npc), `${room.id}'s keeper is an NPC`);
});

test("sendlands cast: whoever faces a serving NPC at its post is within the land's reach to talk to it (one Use: the land's)", () => {
  for (const n of CAST.filter((x) => x.home.anchor || x.home.site)) {
    if (["provisioner", "toolwright", "armourer", "curio"].includes(n.home.anchor)) continue; // (a trader is talked to across its counter, at its anchor)
    const p = npcPost(n.home, A), hx = p.x + Math.sin(p.ry) * 2.4, hy = p.y + Math.cos(p.ry) * 2.4; // (2.4 m in front of it, facing it)
    // the spot index.js offers Talk at, and its reach: a room's keeper serves at its post inside (SERVED), an anchor by its
    // radius (the server's own check: citadel.mjs npcSpots), a merchant at its cart, a camp's scout at its fire (npcReach)
    const m = n.home.site && (SITES.merchants.find((x) => x.id === n.home.site) ?? SITES.camps.find((x) => x.id === n.home.site)), a = ANCHORS[n.home.anchor];
    const [sx, sy, r] = n.home.room ? [p.x, p.y, 2.8] : m ? [m.x, m.y, /-camp-/.test(m.id) ? 4 : 3] : [a.at[0], a.at[1], a.r + 1.5];
    assert.ok(Math.hypot(hx - sx, hy - sy) <= r, `${n.id}: ${Math.hypot(hx - sx, hy - sy).toFixed(2)} m from its spot (reach ${r})`);
  }
});

test("sendlands cast: every NPC spot of the realm has its NPC, every quest giver too, and the static figures are gone", () => {
  // index.js SPOTS: an anchor's npc or tutor (the Spirit tutor is the Sage; the Forge's bench and the Flame aren't people)
  for (const [id, a] of Object.entries(ANCHORS)) {
    if (id === "tutor_spirit" || !(a.npc || a.tutor)) continue;
    const here = CAST.filter((n) => n.home.anchor === id);
    assert.equal(here.length, 1, `${id} has one NPC`);
    if (/^warden_/.test(id)) assert.match(here[0].title, new RegExp(`warden of the ${a.name}$`), `${id}: a warden with a name of its own, of its gate`);
    else if (a.npc) assert.equal(here[0].name, a.npc, `${id}'s NPC goes by the realm's name for it`);
    if (a.tutor) assert.equal(here[0].name, a.name);
  }
  for (const m of SITES.merchants) assert.equal(CAST.filter((n) => n.home.site === m.id).length, 1, `the merchant ${m.id} has its NPC`);
  for (const q of CAT.quests) { // (a camp's quest: its scout, an NPC at the camp's fire)
    const anchor = Q.anchorOf(q.giver);
    assert.ok(CAST.some((n) => (anchor ? n.home.anchor === anchor : n.home.site === q.giver)), `${q.key}'s giver ${q.giver} is an NPC`);
  }
  for (const n of CAST.filter((x) => /-camp-/.test(x.home.site ?? ""))) assert.ok(CAT.quests.some((q) => q.giver === n.home.site), `${n.id}'s camp gives a quest`);
  // the plan has posts for the outdoor ones, and no figures: the town's named walkers and villagers left the crowd
  assert.equal(A.plan.keepers, undefined);
  assert.equal(A.plan.wardens, undefined);
  for (const n of CAST.filter((x) => x.home.anchor && !x.home.room)) assert.ok(A.plan.posts[n.home.anchor], `${n.id}'s post`);
  for (const n of CAST.filter((x) => x.home.walk || x.home.village)) assert.ok(!n.home.anchor && !n.home.site, `${n.id} serves at no spot of the land's: it's talked to on its own`);
  assert.equal(CAST.filter((n) => n.home.walk).length, NAMED_FOLK.town);
  assert.equal(A.plan.folk.length, 16 - NAMED_FOLK.town);
  assert.deepEqual(CAST.filter((n) => n.home.village).map((n) => n.home.village).sort(), [...NAMED_FOLK.villages].sort());
  assert.deepEqual([...NAMED_FOLK.villages].sort(), SITES.villages.map((v) => v.id).sort(), "a named villager in every village");
  for (const v of A.villages) assert.equal(v.folk.length, 3, `${v.id}'s crowd`);
});

test("sendlands cast: the road travellers walk their paths, the trading posts' keepers keep their cellars", () => {
  const travellers = CAST.filter((n) => n.home.path);
  assert.ok(travellers.length >= 4 && travellers.length <= 6, `${travellers.length} travellers`);
  for (const n of travellers) {
    const P = PATHS.find((q) => q.id === n.home.path), p = npcPost(n.home, A);
    assert.ok(P && SITE_BY_ID.get(P.from) && SITE_BY_ID.get(P.to), `${n.id} walks a path between two villages`);
    assert.equal(P.wet.length, 0, `${n.id}'s path fords no river`);
    assert.ok(p.path.length > 10 && p.path.every(([x, y]) => roadAt(x, y) >= P.w), `${n.id}'s round is on its path`);
    const [x0, y0] = p.path[0], far = p.path.reduce((b, [x, y]) => Math.max(b, Math.hypot(x - x0, y - y0)), 0);
    assert.ok(far > 500, `${n.id} goes the length of it (${far.toFixed(0)} m)`);
  }
  // the four posts' keepers, by the names rooms.js gives them, at their posts' cellars
  const POSTS = { "post-1": "Post Keeper Odalie", "post-3": "Post Keeper Brann", "post-5": "Post Keeper Suli", "post-7": "Post Keeper Tamsin" };
  for (const [post, name] of Object.entries(POSTS)) {
    const n = CAST.find((x) => x.name === name);
    assert.ok(n && n.home.room === post && !n.home.anchor, `${name} keeps ${post}'s cellar`);
    assert.equal(homePlace(n.home), post, `${name}'s home is the post`);
  }
  // every camp that gives a quest has its scout, every lair's camp is a place the brain knows
  for (const [region, id] of Object.entries(LAIRS)) assert.ok(PLACES[`${region}-lair`] && SITE_BY_ID.get(id), `${region}'s lair`);
});

/* ---------- the brain: quest_status and the offline answers ---------- */
const corpus = buildCorpus({ root: ROOT, npcs: NPCS });
function setup(script = null) {
  const clock = clockAt();
  const st = store(clock);
  const citadel = createCitadel({ db: st.db, chain: { has: () => false, deployed: async () => false, view: async () => { throw new Error("no chain"); } }, catalogue: CAT, clock });
  const memory = createMemory({ db: st.db, clock });
  const client = script ? stubClient(script) : null;
  const shared = createNpcShared({ corpus, npcs: NPCS, clientFactory: () => client, clock });
  const brain = createNpcBrain({ shared, memory, facts: fakeFacts(), citadel: () => citadel, clock, random: () => 0.5 });
  const day = utcDay(clock()), yesterday = utcDay(clock() - 86400000); // (as citadel.mjs keeps a daily's day)
  const put = (a, key, state) => citadel.q.putQuest.run(a, key, JSON.stringify(state), state.done ? 1 : 0);
  return { clock, st, citadel, client, shared, brain, day, yesterday, put, done: () => (citadel.stop(), st.close()) };
}

test("quest_status: the running quests at their steps, today's dailies, the next chapter; yesterday's daily isn't today's", () => {
  const b = setup();
  try {
    assert.deepEqual(questStatus(b.citadel, 0, b.clock()), { available: true, signedIn: false, note: "Guests' quests aren't kept: with a Send ID they are." });
    assert.equal(questStatus(null, 7).available, false);
    const fresh = questStatus(b.citadel, 7, b.clock());
    assert.deepEqual(fresh.running, []);
    assert.deepEqual(fresh.nextOnThePath, { name: "The Flame Within", chapter: 1, giver: "The Sage", level: 1, region: "the Citadel", state: "ready to take" });
    assert.equal(fresh.dailies.find((d) => d.name === "Vault Run").state, "ready to take");
    assert.equal(fresh.dailies.find((d) => d.name === "Noise Hunt").state, "needs level 5", "what holds a daily back");
    // the Vault Run, its counter worked; Morning Breath done today; yesterday's Forge Day is not today's
    b.put(7, "daily_vault", { step: 1, counts: [1, 0, 0], done: false, at: b.clock(), day: b.day });
    b.put(7, "daily_breath", { step: 1, counts: [1], done: true, at: b.clock(), day: b.day });
    b.put(7, "daily_forge", { step: 2, counts: [3, 5, 0, 0], done: false, at: b.clock() - 86400000, day: b.yesterday });
    b.put(7, "flame", { step: 1, counts: [1, 0, 0], done: false, at: b.clock() });
    const s = questStatus(b.citadel, 7, b.clock());
    assert.deepEqual(s.running.map((q) => [q.name, q.now, q.of]), [
      ["The Flame Within", "Learn: The breath", "step 2 of 3"],
      ["Vault Run", "Turn the lock dial · The Vault", "step 2 of 3"],
    ]);
    const daily = Object.fromEntries(s.dailies.map((d) => [d.name, d.state]));
    assert.equal(daily["Vault Run"], "running");
    assert.equal(daily["Morning Breath"], "done today");
    assert.equal(daily["Forge Day"], "ready to take", "yesterday's daily counts as not started");
    assert.equal(s.nextOnThePath.state, "running");
    const words = questWords(s);
    assert.match(words, /You're on The Flame Within \(learn: The breath\) and Vault Run \(turn the lock dial · The Vault\)\./);
    assert.match(words, /Daily loops ready: Helping Hand from the Sage, Market Day from the Curio Trader, Forge Day from the Forging Guild/);
    assert.match(words, /Done today: Morning Breath\./);
    assert.match(words, /in chapter 1, The Flame Within/);
    // where the citadel saw them
    b.citadel.place(7, ...ANCHORS.vault.at);
    assert.equal(heroWhere(b.citadel, 7), "the Citadel");
  } finally {
    b.done();
  }
});

test("quest_status: the tool every NPC shares reads the hero's quests through the citadel module", async () => {
  const b = setup([{ text: ["Let me look at your book."], stop: "tool_use", tools: [{ id: "q1", name: "quest_status", input: {} }, { id: "q2", name: "quest_status", input: { quest: "x" } }] }, { text: [" You're on the Vault Run."] }]);
  try {
    await b.shared.ready;
    b.put(7, "daily_vault", { step: 1, counts: [1, 0, 0], done: false, at: b.clock(), day: b.day });
    b.citadel.place(7, ...ANCHORS.vault.at);
    const shown = [];
    const r = await b.brain.talk(b.brain.npc("vaultkeeper"), { player: { account: 7, name: "@hero7" }, text: "how's my vault run going?", emit: (d) => shown.push(d), reset: () => {} });
    assert.equal(r.brain, "claude");
    const [first, second] = b.client.calls;
    assert.ok(first.tools.some((t) => t.name === "quest_status" && t.strict && t.input_schema.additionalProperties === false));
    assert.equal(first.system[0].text, corpus.land.knowledge, "a Sendlands NPC reads the land's own knowledge block");
    assert.match(first.system[1].text, /^# You are the Vault Keeper, keeper of the Citadel's Vault/);
    assert.match(first.system[1].text, /You are an NPC in the Sendlands, a land of Sendy Universe/);
    assert.match(first.system[1].text, /Your post is inside The Vault \(the Citadel\), in its hall under the building/);
    assert.match(first.system[1].text, /read quest_status first/);
    assert.match(first.system[2].text, /They are in the Citadel right now/);
    const results = second.messages.at(-1).content;
    const ok = JSON.parse(results.find((x) => x.tool_use_id === "q1").content);
    assert.equal(ok.signedIn, true);
    assert.deepEqual(ok.running.map((q) => q.name), ["Vault Run"]);
    assert.equal(results.find((x) => x.tool_use_id === "q2").is_error, true, "inputs are checked");
    // a Universe NPC has the same six tools and its own knowledge, byte for byte
    await b.brain.talk(b.brain.npc("sendy"), { player: { account: 7, name: "@hero7" }, text: "hi", emit: () => {}, reset: () => {} });
    const u = b.client.calls.at(-1);
    assert.equal(JSON.stringify(u.tools), JSON.stringify(first.tools));
    assert.equal(u.system[0].text, corpus.knowledge);
    assert.ok(NPC.rounds >= 2);
  } finally {
    b.done();
  }
});

test("sendlands offline: what do I do here, where's the forge, what's next, and the land's places only", () => {
  const b = setup();
  try {
    const say = (id, q, player = null) => b.brain.offline(b.brain.npc(id), q, "nokey", player).replace(/\n\n[\s\S]*$/, "");
    assert.match(say("vaultkeeper", "What do I do here?"), /My daily loop is the Vault Run: take a deposit box at the counter/);
    assert.match(say("pip", "what's your job?"), /I run notes between the Citadel's buildings/);
    const forge = say("vaultkeeper", "where's the forge?");
    assert.match(forge, /That's The Forge in the Citadel: The forgers' guild hall/);
    assert.match(forge, /North-north-west of the Send Flame/);
    assert.doesNotMatch(forge, /Forge Peak|Wizard/, "the land's Forge, never the Universe's");
    assert.match(say("wick", "where can I find the Sage?"), /The Sage's Garden/);
    assert.match(say("wick", "where do I bank my pack?"), /Head to The Vault in the Citadel/);
    // a hero's quests: read for a Send ID, the J key for a guest
    b.put(7, "daily_vault", { step: 0, counts: [0, 0, 0], done: false, at: b.clock(), day: b.day });
    assert.match(say("sage", "what's next?", { account: 7 }), /You're on Vault Run \(take a deposit box · The Vault\)\. .*Next on the Path of the Flame: chapter 1, The Flame Within, from the Sage \(ready to take\)\./);
    assert.match(say("sage", "what's next?"), /Press J and your quests are all there/);
    // the Universe's own still answer from the Universe ("where's the forge?" is Forge Peak's there)
    assert.doesNotMatch(say("wizard", "where's the forge?"), /Send Flame|Citadel/);
    // the land past the walls: its villages, posts, ruins, towers and lairs are places too
    assert.match(say("hazel", "where's Thistledown?"), /Thistledown/);
    assert.match(say("dilly", "how do I get to the Meadows Trading Post?"), /Meadows Trading Post/);
  } finally {
    b.done();
  }
});
