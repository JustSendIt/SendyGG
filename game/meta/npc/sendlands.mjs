/**
 * Sendy Universe: what the NPCs know about the Sendlands, the land of game/meta/citadel.mjs, and the cast that lives
 * there (npcs.json, `home.land` "citadel": its keepers, traders, guild tutors, gate wardens, folk and travellers).
 * Built at every server start from the land's own sources, so the NPCs learn each change to it with no hand edits:
 *
 *   - the catalogue (game/public/meta/citadel-catalogue.json, written from game/tools/citadel-lore.mjs): the regions
 *     and their virtues, the skills and their lessons, the shops, the quests and the daily loops;
 *   - the land's shape (public/realm/citadel/geo.js: ANCHORS, GATES, the villages, trading posts, ruins, watchtowers,
 *     lairs, waystones and paths) and its rooms (rooms.js: every building's inside and the stations of its daily loop),
 *     for where everything is.
 *
 *   LAND_HOME                     the land id a Sendlands NPC's home names ("citadel")
 *   landPlaces(cat)               { id: { id, name, regionName, blurb } }: the Citadel's buildings and guilds, Barter
 *                                 Row, the gates, the regions, and out in the land the villages, the trading posts,
 *                                 every region's ruin, watchtower and lair, each with where it is from the Send Flame
 *   landGuide(cat, npcs)          the Sendlands guide (markdown): one source of the knowledge every NPC shares, and the
 *                                 land cast's offline index
 *   questStatus(citadel, a, now)  where a hero stands in the land's quests, the daily loops included (the NPCs'
 *                                 quest_status tool; citadel is createCitadel()'s object)
 *   questWords(status)            the same in a few sentences (the offline brain)
 *   heroWhere(citadel, a)         the region the citadel module last saw a hero in (the NPCs' data block)
 *
 * The land's words are kept honest as the lore keeps them: no price talk, nothing that reads as a promise of value.
 */
import { ANCHORS, GATES, LAIRS, LAND, PATHS, SITES, SITE_BY_ID, TOWN, polar, regionAt } from "../../public/realm/citadel/geo.js";
import * as Q from "../../public/realm/citadel/quests.js";
import { DRILLS, POST_NAMES, ROOMS, STATIONS } from "../../public/realm/citadel/rooms.js";
import { levelOf } from "../../public/realm/citadel/skills.js";
import { utcDay } from "../../sendrh/util.mjs";

export const LAND_HOME = "citadel";
const [CX, CY] = LAND.center;

/* ---------- where things are ---------- */
const POINTS = ["north", "north-north-east", "north-east", "east-north-east", "east", "east-south-east", "south-east", "south-south-east", "south", "south-south-west", "south-west", "west-south-west", "west", "west-north-west", "north-west", "north-north-west"];
/** The compass point from the Send Flame to (x, y) (north is -y, as geo.js draws it). */
export function bearing(x, y) {
  const deg = (Math.atan2(x - CX, -(y - CY)) * 180) / Math.PI;
  return POINTS[Math.round(((deg + 360) % 360) / 22.5) % 16];
}
/** "west-north-west of the Send Flame, about 95 m out" (or "beside the Send Flame"; "about 2.4 km out" past a kilometre). */
export function whereFromFlame(x, y) {
  const d = Math.hypot(x - CX, y - CY);
  return d < 12 ? "beside the Send Flame, in the middle of the plaza" : `${bearing(x, y)} of the Send Flame, about ${d < 1000 ? `${Math.round(d / 5) * 5} m` : `${(d / 1000).toFixed(1)} km`} out`;
}
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const lower = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s);
const list = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const regionWord = (id) => Q.regionName(id);

/** What each of the Citadel's anchors is for (their names and spots are geo.js's). */
const WHAT = {
  flame: "the heart of the Citadel: the Send Flame burns under a crown on four columns in the middle of the plaza, and the way home to Sendy Universe stands beside it",
  vault: "where you bank your pack (what you carry becomes yours on the chain, safe for good: worn equals banked) and withdraw it again. The Vault Keeper serves inside",
  exchange: "where Citadel items are traded for practice SEND on the open exchange. The Exchange Clerk serves inside, and rings the closing bell",
  council: "where the Council hears how loud the Noise is in every region and hands out sealed writs. The Council Herald reads the reports inside",
  tavern: "a fire that mends what the road takes, cooking at the hearth, and the work board for the daily hunts. The Tavern Keeper runs it",
  legends: "a hall spanning the north avenue: its board names the land's top heroes, and the Steward of Legends runs the trial under it",
  garden: "a hedge ring with four ways in, the Sage's pavilion, herb beds and breathing stones. The Sage teaches Spirit here, keeps the daily practices and starts every hero on the Path of the Flame",
  shrine: "six pillars round the stone where the fallen wake, whole. The Shrine Keeper tends its candles",
  provisioner: "the Provisioner's stall on Barter Row: rations and tonics",
  toolwright: "the Toolwright's stall on Barter Row: pickaxes, sickles, rods, abacuses, lenses, signets, spanners and breath charms",
  armourer: "the Armorer's stall on Barter Row: blades, staves, aegises, helms, plate and treads",
  curio: "the Curio Trader's stall on Barter Row: every skill's materials, and one fair trade a day for the Market Day practice",
  forge: "the forgers' guild hall, where tools, gear and supplies are crafted at the bench. The Forging Guild's master works inside",
};

/** Anchors that are another's place: the Spirit tutor is the Sage in the garden, the forgers' guild is the Forge. */
export const PLACE_OF = { tutor_spirit: "garden", tutor_forging: "forge" };
/** The place id of a Sendlands NPC's home: its anchor; the plaza's Flame for a town round; a trading post's keeper its
 *  post; a merchant's, scout's, traveller's or villager's region. */
export const homePlace = (home) => (home?.anchor ? PLACE_OF[home.anchor] ?? home.anchor : home?.walk ? "flame" : home?.room && /^post-/.test(home.room) ? home.room : home?.region ?? null);

/* ---------- out in the land: the villages, the trading posts, the ruins, the watchtowers, the lairs ---------- */
/** Each trading post's own name (the posts' rooms are named by region; two are in the Dunes). */
export { POST_NAMES }; // (rooms.js names the posts: their rooms and the brain say the same)
/** Each region's boss (the catalogue's boss monster): its lair's name. */
const bossOf = (cat, region) => cat.monsters?.find((m) => m.boss && m.region === region)?.name ?? null;
/** The villages a village's paths lead to, and the road it joins (geo.js PATHS). */
function pathsFrom(id) {
  const to = [], road = [];
  for (const P of PATHS) {
    const other = P.from === id ? P.to : P.to === id ? P.from : null;
    if (!other) continue;
    if (SITE_BY_ID.get(other)) to.push(SITE_BY_ID.get(other).name ?? other);
    else road.push({ northroad: "the north road", eastroad: "the east road", southroad: "the south road", westroad: "the west road", circuit: "the Circuit", rimroad: "the rim road" }[other] ?? other);
  }
  return { to, road };
}

/** The Sendlands' places for the NPCs: id -> { id, name, regionName, blurb (what and where), more (inside, its daily loop) }. */
export function landPlaces(cat) {
  const out = {};
  const room = (anchor) => ROOMS.find((r) => r.anchor === anchor && !r.open) ?? null;
  const daily = (roomId) => cat.quests.filter((q) => q.kind === "daily" && q.steps.some((s) => s.type === "work" && STATIONS.some((st) => st.room === roomId && (s.station === st.kind || s.station === st.id))));
  const add = (id, name, x, y, what) => (out[id] = { id, name, regionName: "the Citadel", x, y, blurb: `${cap(what)}. ${cap(whereFromFlame(x, y))}.` });
  for (const [id, a] of Object.entries(ANCHORS)) {
    if (PLACE_OF[id]) continue; // (the Sage teaches Spirit in the garden; the Forge is the forgers' guild)
    const [x, y] = a.at;
    if (WHAT[id]) add(id, a.name, x, y, WHAT[id]);
    else if (a.tutor) {
      const s = cat.skills.find((k) => k.id === a.tutor);
      add(id, `The ${a.name}`, x, y, `the ${a.name}'s booth on the ring street: ${s.name} (${lower(s.summary.replace(/\.$/, "").replace(/\. (\w)/g, (m, c) => `: ${c.toLowerCase()}`))})`);
      const r = room(id);
      if (r) out[id].more = `Its workshop is under the booth (go in by the glowing door): the drill there is "${DRILLS[a.tutor]}", and the guild's master serves inside.`;
    } else if (/^warden_/.test(id)) {
      const g = GATES.find((k) => `warden_${k.id}` === id), past = regionAfterGate(g, cat);
      add(id, `The ${a.name}`, x, y, `the ${g.id} gate in the Citadel's walls, its warden just inside: past it lies ${regionWord(past.id)} (Glitches of level ${past.levels[0]} to ${past.levels[1]}), and past the walls your pack is at risk`);
    }
    const r = WHAT[id] ? room(id) : null;
    if (r) {
      const sts = STATIONS.filter((st) => st.room === r.id).map((st) => lower(st.name));
      out[id].more = [`Its hall is a pocket under the building, through the glowing door: inside are ${list(sts)}.`, ...daily(r.id).map((q) => `Its daily loop is ${q.name}: ${q.intro}`)].join(" ");
    }
  }
  out.barter = { id: "barter", name: "Barter Row", regionName: "the Citadel", x: CX + 12 * TOWN, y: CY, blurb: `The covered market street down the Citadel's east avenue, four stalls under striped awnings: the Provisioner, the Toolwright, the Armorer and the Curio Trader. Sparks for Sparks, Vault items only, and no change: what you give must be worth at least what you take. ${cap(whereFromFlame(CX + 12 * TOWN, CY))}.` };
  const outside = (id, name, region, x, y, kind, what) => (out[id] = { id, name, regionName: regionWord(region), x, y, kind, blurb: `${cap(what)}. ${cap(whereFromFlame(x, y))}.` });
  for (const v of SITES.villages) {
    const { to, road } = pathsFrom(v.id);
    outside(v.id, v.name ?? v.id, v.region, v.x, v.y, "village", `a village of ${regionWord(v.region)} round a square, its well and its waystone${road.length || to.length ? `; paths to ${list([...road, ...to])}` : ""}`);
  }
  for (const p of SITES.posts) outside(p.id, POST_NAMES[p.id] ?? `The ${regionWord(p.region)} Trading Post`, p.region, p.x, p.y, "post", `a trading post of ${regionWord(p.region)} (Trading, tier ${p.tier}): its keeper serves in the caravans' cellar under it (sort the cargo, load the caravan, see it out)`);
  for (const r of SITES.ruins ?? []) outside(r.id, r.name, r.region, r.x, r.y, "ruin", `a ruin in ${regionWord(r.region)}, a relic still glowing on its altar`);
  for (const t of SITES.towers ?? []) outside(t.id, t.name, t.region, t.x, t.y, "tower", `the watchtower of ${regionWord(t.region)}, seen from far off`);
  for (const [region, id] of Object.entries(LAIRS)) {
    const c = id && SITE_BY_ID.get(id), boss = bossOf(cat, region);
    if (c) outside(`${region}-lair`, boss ? `${boss}'s Lair` : `The ${regionWord(region)} Lair`, region, c.x, c.y, "lair", `${regionWord(region)}'s farthest camp, where ${boss ?? "its boss"} walks out when the Noise reaches 100`);
  }
  for (const r of cat.regions) {
    if (r.id === "citadel") continue;
    const mid = r.from == null ? 0 : ((r.from + ((r.to - r.from + 360) % 360) / 2) % 360);
    const ring = ["", "the first ring round the walls", "the second ring", "the outer rim"][r.ring] ?? "";
    out[r.id] = { id: r.id, name: r.name, regionName: r.name, isRegion: true, blurb: `${cap(ring)}, ${POINTS[Math.round(mid / 22.5) % 16]} of the Citadel. Its virtue is ${r.virtue}: "${r.line}" Glitches of level ${r.levels[0]} to ${r.levels[1]}${r.pvp ? "; heroes may fight heroes here, so bank before you go" : ""}. Skills worked there: ${list(r.skills.map((k) => cat.skills.find((s) => s.id === k)?.name ?? k))}.` };
  }
  return out;
}
function regionAfterGate(g, cat) {
  const id = regionAt(...polar(g.dir, LAND.wallR + 40));
  return cat.regions.find((r) => r.id === id) ?? { id, levels: [1, 1] };
}

/* ---------- the guide ---------- */
const stepWords = (s, cat) => {
  if (s.type !== "work") return lower(Q.stepText(s, cat));
  const st = STATIONS.find((x) => s.station === x.kind || s.station === x.id);
  if (!st) return s.station;
  if (s.distinct) return lower(Q.stepText(s, cat));
  return `${lower(st.verb)} at ${lower(st.name)}${s.n > 1 ? ` (${s.n} times)` : ""}`;
};
const rewardWords = (q, cat) => Q.rewardText(q, cat).join(", ");
const giverName = (g) => Q.giverSpot(g)?.name ?? g;
/** A giver's name inside a sentence: "the Sage", "the Curio Trader", "the Dune Caravan". */
const theName = (g) => (/^the /i.test(g) ? `the${g.slice(3)}` : `the ${g}`);

/** The Sendlands guide: the land as its people know it (markdown; `###` sections make the offline index's chunks). */
export function landGuide(cat, npcs = []) {
  const places = landPlaces(cat);
  const out = [];
  out.push(`# The Sendlands: a land of Sendy Universe

The Sendlands is an open land beside Sendy Universe's islands, 8.8 km across: walk through the portal beside the Send Flame to go home to the Universe. Its centre is the Citadel, the only safe place; round it lie twelve regions in three rings, each with its own Glitches, its own Noise and its own virtue. Your hero is your Kingdom Realm hero, and every skill here teaches a real crypto idea by doing it.

### The land's rules
Inside the Citadel's walls you are safe. Past them, falling drops your pack (what you carry and haven't banked): it stays yours for ten minutes where you fell, then anyone may gather it, and after an hour it is gone. You wake whole at the Shrine of Return. Banked items and worn gear are always safe: bank at the Vault, and remember that worn equals banked (gear counts only while it's held on-chain). Heroes may fight heroes only on the outer rim. Each region's Noise rises 4 an hour and falls with every Glitch cleared, every shrine purified and every beacon lit; at 100 its boss walks the land. Every point of XP and every item comes from a server-checked act: Proof of Play. Sparks are the land's value unit: barter needs the Sparks you give to be at least the Sparks you take.

### Getting started: what do I do here?
New here? Find the Sage in the garden west of the Send Flame: look for the ! over a head. The Sage starts The Flame Within, the first chapter of the Path of the Flame. Keys: J opens your quests, K your skills and talents, B your pack and the Vault, G to build (a campfire, a shrine, a bridge, a sign), E to use, talk or work, and the Menu's Sendlands section holds all of them. Every building's keeper has a daily loop you work with your own hands inside it; the Sage keeps the daily practices. A ! over a head is a quest to take; a ? is your quest waiting on them.

### Keys and the Menu in the Sendlands
J quests, K skills and talents, B pack and Vault, G build, E use or talk. The Menu (always on screen, or Tab or Esc) has the Sendlands' own section: Skills, Quests, Pack and Vault, the Vault, Barter Row, the Exchange, the Hall of Legends, Daily practices, Build, and the way back to Sendy Universe.`);

  out.push("## The Citadel's buildings");
  for (const p of Object.values(places)) if (!p.isRegion && !p.kind && !/^warden_/.test(p.id) && !/^tutor_/.test(p.id)) out.push(`### ${p.name}\n${p.blurb}${p.more ? ` ${p.more}` : ""}`);
  out.push("## The gates");
  for (const p of Object.values(places)) if (/^warden_/.test(p.id)) out.push(`### ${p.name}\n${p.blurb} A Gate Warden stands there and will tell you what waits outside.`);

  out.push("## The daily loops and practices\nEach comes back at midnight (UTC). Take it from its giver, then work it.");
  for (const q of cat.quests.filter((k) => k.kind === "daily")) out.push(`### ${q.name} (a daily, from ${theName(giverName(q.giver))})\n${q.name}, a daily loop: ${q.intro} Steps: ${q.steps.map((s) => stepWords(s, cat)).join("; then ")}. Pays ${rewardWords(q, cat)}.`);

  out.push("## The guilds and their lessons\nTwelve guilds keep booths on the ring street, each with a workshop under it; the Forge is the forgers' guild, and the Sage teaches Spirit in the garden.");
  for (const s of cat.skills) {
    const a = s.id === "spirit" ? ANCHORS.garden : ANCHORS[`tutor_${s.id}`], who = s.id === "spirit" ? "The Sage" : a.name;
    const where = s.id === "spirit" ? "in the Sage's Garden" : s.id === "forging" ? "at the Forge" : `at its booth (${whereFromFlame(...a.at)}), its workshop under it, where the drill is "${DRILLS[s.id]}"`;
    const lessons = (cat.lessons[s.id] ?? []).map((l) => `"${l.title}": ${l.text}`).join(" ");
    out.push(`### ${s.name} (taught by ${who})\n${s.summary}${s.tool ? ` Its tool is the ${s.tool}.` : ""} Learn it ${where}. Lessons: ${lessons}`);
  }

  out.push("## The regions");
  for (const p of Object.values(places)) if (p.isRegion) out.push(`### ${p.name}\n${p.blurb}`);

  const cost = (cat.rules?.waystone?.cost ?? []).map(([key, n]) => `${n} ${cat.items?.find?.((i) => i.key === key)?.name ?? key}`).join(" and ");
  out.push(`## Waystones and paths\nEvery region has a waystone, and every village has one in its square: ${SITES.waystones.length - 1} out in the land, and the Citadel's by the Send Flame. Stand at one and press E to light it; from any waystone you've lit you can travel to any other you've lit${cost ? `, for ${cost}` : ""}. Paths of trodden earth join every village to the nearest road and to its neighbors; the gate roads run straight out from the Citadel's four gates, the Circuit rings the first ring, and the rim road (broken in places) the second.`);
  out.push("## The villages\nThree in every region of the first two rings, two in every rim region: cottages and a hall round a paved square, a well in the middle, a waystone at the square's edge, and a named villager who knows the country round it.");
  for (const p of Object.values(places)) if (p.kind === "village") out.push(`### ${p.name}\n${p.blurb}`);
  out.push("## The trading posts");
  for (const p of Object.values(places)) if (p.kind === "post") out.push(`### ${p.name}\n${p.blurb}`);
  out.push("## Ruins, watchtowers and lairs\nEvery region has a ruin (what's left of an old building) and a watchtower (a stone tower with a lookout and a lantern, a landmark to steer by); every region's farthest camp is its boss's lair, ringed with the boss's own work.");
  for (const p of Object.values(places)) if (p.kind === "ruin" || p.kind === "tower" || p.kind === "lair") out.push(`### ${p.name}\n${p.blurb}`);

  out.push("## The Path of the Flame\nThe land's main story, chapter by chapter, each from its giver:");
  const main = cat.quests.filter((q) => q.kind === "main");
  out.push(main.map((q, i) => `${i + 1}. ${q.name}, from ${giverName(q.giver)} (${regionWord(q.region)}, level ${q.level}): ${q.intro ?? ""}`).join("\n"));

  const cast = npcs.filter((n) => n.home?.land === LAND_HOME);
  if (cast.length) { // (a section a region: each one small enough for the offline index to find its folk in)
    out.push("## Who's who in the Sendlands");
    for (const r of [{ id: "citadel" }, ...cat.regions.filter((x) => x.id !== "citadel")]) {
      const here = cast.filter((n) => (n.home.region ?? "citadel") === r.id);
      if (here.length) out.push(`### Who's who: ${regionWord(r.id)}\n${here.map((n) => `- ${n.name}, ${n.title}. ${n.blurb}`).join("\n")}`);
    }
  }
  return out.join("\n\n");
}

/* ---------- a hero's quests ---------- */
/**
 * Where a hero stands in the Sendlands' quests: the running ones (each at its step, with its count), the daily loops
 * (done today, running, ready, or what holds them back), the next chapter of the Path of the Flame. Reads the citadel
 * module's own store (its quests and hero rows) and its catalogue; a daily from an earlier UTC day counts as not started.
 */
export function questStatus(citadel, account, now = Date.now()) {
  if (!citadel?.q?.quests || !citadel.catalogue) return { available: false, note: "The Sendlands' quest book can't be read on this server right now." };
  if (!account) return { available: true, signedIn: false, note: "Guests' quests aren't kept: with a Send ID they are." };
  const cat = citadel.catalogue, byKey = new Map(cat.quests.map((q) => [q.key, q]));
  const quests = {};
  for (const r of citadel.q.quests.all(account)) {
    const q = byKey.get(r.quest);
    if (!q) continue;
    let s;
    try {
      s = JSON.parse(r.state);
    } catch {
      continue;
    }
    if (q.kind === "daily" && s.day !== utcDay(now)) continue; // (yesterday's daily: not started today; citadel.mjs keeps the day as the server's utcDay)
    quests[q.key] = s;
  }
  const h = citadel.hero(account) ?? { xp: {} };
  const levels = Object.fromEntries(cat.skills.map((s) => [s.id, levelOf(h.xp?.[s.id] ?? 0, cat.xp)]));
  const stepOf = (q, st) => {
    const s = q.steps[st.step];
    return s ? { now: Q.stepText(s, cat), count: s.n > 1 ? `${Q.countOf(st)}/${s.n}` : null, of: `step ${st.step + 1} of ${q.steps.length}` } : null;
  };
  const running = cat.quests
    .filter((q) => Q.isActive(q, quests[q.key]))
    .map((q) => ({ name: q.name, kind: q.kind, giver: giverName(q.giver), region: regionWord(q.region), ...stepOf(q, quests[q.key]) }));
  const dailies = cat.quests
    .filter((q) => q.kind === "daily")
    .map((q) => {
      const st = quests[q.key], why = Q.cantStart(q, quests, levels, now);
      const state = st?.done ? "done today" : st ? "running" : why ? lower(why) : "ready to take";
      return { name: q.name, giver: giverName(q.giver), state, ...(st && !st.done ? stepOf(q, st) : {}) };
    });
  const main = cat.quests.filter((q) => q.kind === "main");
  const nextQ = main.find((q) => !quests[q.key]?.done) ?? null;
  const next = nextQ
    ? { name: nextQ.name, chapter: main.indexOf(nextQ) + 1, giver: giverName(nextQ.giver), level: nextQ.level, region: regionWord(nextQ.region), state: quests[nextQ.key] ? "running" : lower(Q.cantStart(nextQ, quests, levels, now) ?? "ready to take") }
    : null;
  const done = cat.quests.filter((q) => q.kind !== "daily" && quests[q.key]?.done).length;
  return { available: true, signedIn: true, heroLevel: Q.heroLevel(levels), running, dailies, nextOnThePath: next, questsDone: done, questsInAll: cat.quests.filter((q) => q.kind !== "daily").length };
}

/** Where the citadel module last saw a hero: its region's name ("the Citadel", "Whisperwood"), or null. */
export function heroWhere(citadel, account) {
  const p = account ? citadel?.where?.(account) : null;
  return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? Q.regionName(regionAt(p.x, p.y)) : null;
}

/** questStatus in a few plain sentences, for the offline brain. */
export function questWords(s) {
  if (!s?.available) return s?.note ?? "";
  if (!s.signedIn) return s.note;
  const parts = [];
  if (s.running.length) {
    const r = s.running.slice(0, 3).map((q) => `${q.name} (${lower(q.now)}${q.count ? `, ${q.count}` : ""})`);
    parts.push(`You're on ${list(r)}${s.running.length > 3 ? `, and ${s.running.length - 3} more` : ""}.`);
  } else parts.push("No quest running right now.");
  const ready = s.dailies.filter((d) => d.state === "ready to take"), doneToday = s.dailies.filter((d) => d.state === "done today");
  if (ready.length) parts.push(`Daily loops ready: ${list(ready.slice(0, 4).map((d) => `${d.name} from ${theName(d.giver)}`))}${ready.length > 4 ? `, and ${ready.length - 4} more` : ""}.`);
  if (doneToday.length) parts.push(`Done today: ${list(doneToday.map((d) => d.name))}.`);
  const n = s.nextOnThePath;
  if (n) parts.push(n.state === "running" ? `On the Path of the Flame you're in chapter ${n.chapter}, ${n.name}.` : `Next on the Path of the Flame: chapter ${n.chapter}, ${n.name}, from ${theName(n.giver)} (${n.state}).`);
  else parts.push("You've walked the whole Path of the Flame.");
  return parts.join(" ");
}
