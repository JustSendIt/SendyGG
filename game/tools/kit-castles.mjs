// Lays out the two showcase castles (public/meta/kit/robinhood.json, arbitrum.json): one contained land each, on the
// water, with a castle of the kit's medieval pieces at its heart, walls and towers placed exactly (a ring's walls run
// tower face to tower face), every place its quest goes a room of the castle, the rooms in the quest's order. Each world's words (what a place teaches and
// where it links) are taken from that world's file as it stands, by the place's id, so facts are checked once.
//
//   node game/tools/kit-castles.mjs        writes both files (then: node --test game/meta/test/kit-showcase.test.mjs)
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "meta", "kit");
const read = (slug) => JSON.parse(readFileSync(path.join(DIR, `${slug}.json`), "utf8"));
const r1 = (v) => Math.round(v * 10) / 10;
const deg = (rad) => Math.round((rad * 180) / Math.PI);

/** A ring of round towers and walls (radius R round (cx, cz), n towers, the first at angle a0), gates where asked. */
function ring(out, { id, cx, cz, R, n, a0, gates = {}, short = false, labels = {} }) {
  const towers = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + (i * 2 * Math.PI) / n;
    const x = cx + R * Math.cos(a), z = cz + R * Math.sin(a);
    // a tower's door faces into the ward
    const t = { id: `${id}t${i}`, kind: "kit", ref: "drumtower", x: r1(x), z: r1(z), ry: deg(Math.atan2(-Math.cos(a), -Math.sin(a))), s: 1, ...(labels[i] ?? {}) };
    out.push(t);
    towers.push(t);
  }
  for (let i = 0; i < n; i++) {
    const am = a0 + ((i + 0.5) * 2 * Math.PI) / n;
    const x = cx + R * Math.cos(am) * Math.cos(Math.PI / n), z = cz + R * Math.sin(am) * Math.cos(Math.PI / n);
    // its face out, along the chord between towers i and i + 1
    const ry = deg(Math.atan2(Math.cos(am), Math.sin(am)));
    if (gates[i]) out.push({ id: gates[i].id, kind: "kit", ref: "gatehouse", x: r1(x), z: r1(z), ry, s: gates[i].s ?? 1, ...gates[i].more });
    else out.push({ id: `${id}w${i}`, kind: "kit", ref: short ? "curtainshort" : "curtain", x: r1(x), z: r1(z), ry, s: 1 });
  }
  return towers;
}
/** A straight wall run of square towers along x or z (rectangular baileys). */
const sq = (id, x, z, more = {}) => ({ id, kind: "kit", ref: "squaretower", x, z, ry: 0, s: 1, ...more });
const wall = (id, x, z, ry, ref = "curtain") => ({ id, kind: "kit", ref, x, z, ry, s: 1 });

/** Keeps a place's words (its act and label) from the world's file as it is, by id; else `fallback`. */
const wordsFrom = (doc) => {
  const by = new Map(doc.objects.map((o) => [o.id, o]));
  return (id, fallback = {}) => {
    const o = by.get(id);
    return o ? { label: o.label, act: o.act } : fallback;
  };
};

/** A room of the castle's ranges (castle.js "room*"), its door facing `face` (into the courtyard). */
const FACE = { S: 0, N: 180, E: 90, W: -90 };
const room = (id, ref, x, z, face, more = {}) => ({ id, kind: "kit", ref, x, z, ry: FACE[face], s: 1, ...more });
/** A spot in a room (its own x, z: x across it, z toward its door), in the world. */
const inRoom = (r, lx, lz) => {
  const a = (r.ry * Math.PI) / 180;
  return { x: r1(r.x + lx * Math.cos(a) + lz * Math.sin(a)), z: r1(r.z - lx * Math.sin(a) + lz * Math.cos(a)) };
};
/** Steps' new words: { id: [title, text] }. */
const reword = (steps, words) => steps.map((s) => (words[s.id] ? { ...s, title: words[s.id][0], text: words[s.id][1] } : { ...s }));

// --- Robinhood World: a concentric castle on a lake ------------------------------------------------------------------
// An outer ring of sixteen round towers, the Neon Gate south and the Water Gate north; inside it a quadrangle of rooms
// built against its own battlemented walls round one courtyard (Bodiam's plan), round towers at its corners. You arrive
// in the courtyard, the gate hall behind you; the quest goes room to room round it, each opening into the next (the
// corners by their passages), from the Welcome Room beside the gate to the Water Gate, and the rooms past it lead
// back round to the courtyard.
function robinhood() {
  const old = read("robinhood");
  const W = wordsFrom(old);
  const objects = [];
  const R = (id, ref, x, z, face, label, act = true) => {
    const o = room(id, ref, x, z, face, { ...(act ? W(id) : {}), label });
    objects.push(o);
    return o;
  };
  // the rooms, in the order you walk them: the south range west of the gate, the west range, the north range, the
  // east range, the south range back to the gate
  R("readme", "room", 14, 34, "N", "The Welcome Room");
  R("castle", "roomgate", 0, 34, "N", "The Gate Hall");
  R("market", "roomexchange", -14, 34, "N", "Market Orders");
  R("limit", "roomexchange", -28, 34, "N", "Limit Orders");
  R("invest", "room", -41, 21, "E", "The Investing Hall");
  R("crypto", "roomtreasury", -41, 7, "E", "The Crypto Treasury");
  const lodge = R("keeperroom", "roomguard", -41, -7, "E", "The Keeper's Lodge", false);
  R("wallet", "roomvault", -41, -21, "E", "The Wallet Strongroom");
  R("chain", "roommap", -28, -34, "S", "The Chain Map Room");
  R("faucet", "roomfountain", -14, -34, "S", "The Faucet Fountain");
  R("bridge", "roomgate", 0, -34, "S", "The Water Gate");
  R("docs", "roomlibrary", 14, -34, "S", "The Builders' Library");
  R("legend", "roomcouncil", 28, -34, "S", "The Legend Chamber");
  R("gold", "roomtreasury", 41, -21, "W", "The Gold Treasury");
  R("retire", "roomvault", 41, -7, "W", "The Retirement Vault");
  R("learn", "roomlibrary", 41, 7, "W", "The Learning Library");
  const study = R("sageroom", "roomworkshop", 41, 21, "W", "The Sage's Study", false);
  R("help", "roomchapel", 28, 34, "N", "The Help Chapel");
  // the quadrangle's corner towers, at the corners' outer edges (the passages round the corners stay open)
  for (const [x, z] of [[-47, 40], [47, 40], [-47, -40], [47, -40]]) objects.push({ id: `ct${x}${z}`.replace(/-/g, "m"), kind: "kit", ref: "drumtower", x, z, ry: deg(Math.atan2(-x, -z)), s: 1 });
  // the courtyard: its fountain, a well, banners; the portals home, to Arbitrum World, to the Worlds page
  objects.push({ id: "fountain", kind: "kit", ref: "fountaintiered", x: 0, z: -4, ry: 0, s: 1, label: "The courtyard fountain" });
  objects.push({ id: "well", kind: "kit", ref: "well", x: 22, z: -14, ry: 0, s: 1 });
  for (const [x, z] of [[-9, 12], [9, 12], [-24, -12], [24, 2]]) objects.push({ id: `ban${x}${z}`.replace(/-/g, "m"), kind: "kit", ref: "banner", x, z, ry: 0, s: 1 });
  for (const [id, x, z, to, label] of [["toarb", -24, 16, "arbitrumworld", "Arbitrum World"], ["home", 24, 16, "world", "Sendy Universe"], ["worlds", 24, 4, "worlds", "Worlds"]])
    objects.push({ id, kind: "portal", ref: "ring", x, z, ry: 0, s: 1, label, act: { type: "portal", to } });
  // the outer ring: sixteen towers, its curtains tower face to tower face, the gates lined up with the quadrangle's
  ring(objects, { id: "o", cx: 0, cz: 0, R: 76, n: 16, a0: (78.75 * Math.PI) / 180, gates: { 0: { id: "neongate", more: { label: "The Neon Gate" } }, 8: { id: "watergate", s: 0.85, more: { label: "The Water Gate (outer)" } } } });
  // out over the lake: the drawbridge before the Neon Gate, the pier beyond the Water Gate
  objects.push({ id: "drawbridge", kind: "kit", ref: "drawbridge", x: 0, z: 100, ry: 0, s: 1.3, label: "The drawbridge" });
  objects.push({ id: "pier", kind: "kit", ref: "drawbridge", x: 0, z: -100, ry: 180, s: 1, label: "The pier" });
  const npcs = [
    { ...old.npcs.find((n) => n.id === "neon"), x: 5, z: 19, ry: 200 },
    { ...old.npcs.find((n) => n.id === "keeper"), ...inRoom(lodge, 3, -1.4), ry: lodge.ry },
    { ...old.npcs.find((n) => n.id === "sage"), ...inRoom(study, 3, -1.4), ry: study.ry },
  ];
  const steps = reword(old.loop.steps, {
    s2: ["The Welcome Room", "Behind you as you arrive: the room to the right of the gate hall. Read its notice."],
    s3: ["The Gate Hall", "Next door west: the castle's gate hall, where the way in from the lake comes through."],
    s4: ["Market Orders", "Through the gate hall's west door: the counting house next to it."],
    s5: ["Limit Orders", "On through the next door west."],
    s6: ["The Investing Hall", "Through the corner passage into the west range: its first room."],
    s7: ["The Crypto Treasury", "The next room north along the west range."],
    s8: ["Talk to the Keeper", "In the Keeper's Lodge, the next room north. Ask about self-custody."],
    s9: ["The Wallet Strongroom", "The last room of the west range: Robinhood Wallet, and your seed phrase."],
    s10: ["The Chain Map Room", "Round the corner into the north range: Robinhood Chain."],
    s11: ["The Faucet Fountain", "Next door east: the fountain room, and the testnet faucet."],
    s12: ["The Water Gate", "The middle of the north range: the gate out to the lake and the bridge."],
  });
  return {
    ...old,
    about: "An unofficial, educational fan world: a concentric medieval castle on a lake, a room for everything Robinhood does round one courtyard, each explaining it and linking to its real page on robinhood.com.",
    theme: { ...old.theme, style: "rounded", land: "contained", sky: "day", stone: "#cbc3b2", slate: "#2f343b", building: "#cbc3b2", roof: "#2f343b", water: "#23434e", trim: "#ccff00", accent: "#ccff00", ground: { top: "#55633f", lip: "#6a7550", rock: "#5a5246", rock2: "#3b352d", road: "#8a7f6a" } },
    islands: [{ id: "castle", name: "The Castle Isle", x: 0, z: 0, r: 98, biome: "commons", plants: "some" }],
    bridges: [],
    spawn: { x: 0, z: 18, ry: 180 },
    objects,
    npcs,
    loop: {
      ...old.loop,
      intro: "You're in the castle's courtyard. Its rooms go round it, each opening into the next: twelve stops, from your guide to the Water Gate. Each room explains something and links to its real page on robinhood.com. The Rooms button on your quest card hops you to any room.",
      done: `${old.loop.done.replace(/ The rooms .*$/, "")} The rooms on round the courtyard lead you back to where you arrived.`,
      steps,
    },
  };
}

// --- Arbitrum World: a keep-and-bailey castle on a highland ---------------------------------------------------------
// A lower bailey you arrive in, its rooms along its south and west sides; stairs up to the upper ward on the rock,
// rooms along both its sides and the council chamber before the great square keep; down the east stair and back to
// the courtyard. One loop: in by the west, up, across the upper ward, down by the east.
function arbitrum() {
  const old = read("arbitrum");
  const W = wordsFrom(old);
  const objects = [];
  const R = (id, ref, x, z, face, label, { act = true, y = 0 } = {}) => {
    const o = room(id, ref, x, z, face, { ...(act ? W(id) : {}), label, ...(y ? { y } : {}) });
    objects.push(o);
    return o;
  };
  const UP = 4.8; // the upper ward's height (castle.js FLIGHT.rise)
  R("readme", "room", 14, 56, "N", "The Welcome Room");
  R("keep", "roomgate", 0, 56, "N", "The Rollup Gate");
  R("gas", "roomexchange", -14, 56, "N", "The Gas Counting House");
  R("bold", "roomguard", -27, 43, "E", "The BoLD Guardroom");
  R("gate", "roomgate", -27, 29, "E", "The Bridge Gate");
  const post = R("relaypost", "room", -27, 15, "E", "Relay's Post", { act: false });
  R("stylus", "roomworkshop", -27, -7, "E", "The Stylus Workshop", { y: UP });
  R("chains", "roommap", -27, -21, "E", "The Chains Map Room", { y: UP });
  R("forge", "roomforge", -27, -35, "E", "The Chain Forge", { y: UP });
  R("dao", "roomcouncil", 0, -24, "S", "The Council Chamber", { y: UP });
  R("docs", "roomlibrary", 27, -35, "W", "The Docs Library", { y: UP });
  R("foundation", "room", 27, -21, "W", "The Foundation Hall", { y: UP });
  R("portal", "roommap", 27, -7, "W", "The Ecosystem Map Room", { y: UP });
  const hall = R("home", "room", 27, 15, "W", "The Arbitrum Hall");
  // the upper ward: its rock faced in masonry, stairs up its front (the west and east ones by the ranges' doors, a
  // grand one in the middle), breast walls along its open edges, the keep at its back
  for (const x of [-22, 0, 22]) for (const z of [-10, -30, -50]) objects.push({ id: `tr${x}${z}`.replace(/-/g, "m"), kind: "kit", ref: "terrace", x, z, ry: 0, s: 1 });
  for (const [id, x] of [["stw", -25.5], ["stml", -2.55], ["stmr", 2.55], ["ste", 25.5]]) objects.push({ id, kind: "kit", ref: "flight", x, z: 3.92, ry: 0, s: 1 });
  const edge = (id, x, z, ry) => objects.push({ id, kind: "kit", ref: "parapet", x: r1(x), y: UP, z: r1(z), ry, s: 1 });
  for (const x of [-17.05, -9.1, 9.1, 17.05]) edge(`pf${x}`.replace(/[-.]/g, "m"), x, -0.4, 0);
  for (const s of [-1, 1]) for (const z of [-46.1, -54.1]) edge(`ps${s}${z}`.replace(/[-.]/g, "m"), s * 32.7, z, 90);
  for (let i = 0; i < 8; i++) edge(`pb${i}`, -28.9 + i * 8.25, -59.6, 0);
  objects.push({ id: "keeptower", kind: "kit", ref: "keep", x: 0, y: UP, z: -48, ry: 0, s: 1, label: "The Keep" });
  // the courtyard: the rill running down it from the ward, a well, banners, the portals
  objects.push({ id: "rill", kind: "kit", ref: "fountainrill", x: 0, z: 20, ry: 0, s: 0.6, label: "The rill" });
  objects.push({ id: "well", kind: "kit", ref: "well", x: -12, z: 22, ry: 0, s: 1 });
  for (const [x, z] of [[-8, 47], [8, 47], [-9, 10], [9, 10]]) objects.push({ id: `ban${x}${z}`.replace(/-/g, "m"), kind: "kit", ref: "banner", x, z, ry: 0, s: 1 });
  // (against the east curtain, facing the courtyard: off every way between the spawn, the rooms and the stairs)
  for (const [id, z, to, label] of [["torh", 28, "robinhoodworld", "Robinhood World"], ["uni", 36, "world", "Sendy Universe"], ["worlds", 44, "worlds", "Worlds"]])
    objects.push({ id, kind: "portal", ref: "ring", x: 26.5, z, ry: -90, s: 1, label, act: { type: "portal", to } });
  // the walls the ranges don't make: the east curtain, square towers at the corners; the gatehouse and its drawbridge
  objects.push(wall("ew", 31.6, 36, 90));
  for (const [x, z] of [[-33, 62], [33, 62], [33, 22], [-33, -60], [33, -60]]) objects.push(sq(`ct${x}${z}`.replace(/-/g, "m"), x, z, Math.abs(z) === 60 ? { y: UP } : {}));
  objects.push({ id: "rollupgate", kind: "kit", ref: "gatehouse", x: 0, z: 68.5, ry: 0, s: 1, label: "The gatehouse" });
  objects.push({ id: "drawbridge", kind: "kit", ref: "drawbridge", x: 0, z: 82, ry: 0, s: 1.35, label: "The drawbridge" });
  const npcs = [
    { ...old.npcs.find((n) => n.id === "navi"), x: -5, z: 41, ry: 160 },
    { ...old.npcs.find((n) => n.id === "relay"), ...inRoom(post, 3, -1.4), ry: post.ry },
    { ...old.npcs.find((n) => n.id === "delegate"), ...inRoom(hall, 3, -1.4), ry: hall.ry },
  ];
  const steps = reword(old.loop.steps, {
    s2: ["The Welcome Room", "Behind you as you arrive: the room to the right of the gate. Read its notice."],
    s3: ["The Rollup Gate", "Next door west: the gate hall, the way in from the drawbridge."],
    s4: ["The Gas Counting House", "Through the gate hall's west door: the counting house."],
    s5: ["The BoLD Guardroom", "Through the corner passage into the west range: its first room."],
    s6: ["The Bridge Gate", "The next room north: the postern out to the bridge."],
    s7: ["Talk to Relay", "In Relay's Post, the next room north."],
    s8: ["The Stylus Workshop", "Up the west stair to the upper ward: its first room."],
    s9: ["The Chain Forge", "Two rooms on, at the end of the upper west range."],
    s10: ["The Council Chamber", "Before the keep, in the middle of the upper ward: governance and the DAO."],
    s11: ["The Ecosystem Map Room", "Through the upper east range to its last room, at the top of the east stair."],
  });
  return {
    ...old,
    about: "An unofficial, educational fan world: a medieval keep-and-bailey castle on a highland, a room for each part of Arbitrum in its lower bailey and upper ward, each explaining it and linking to its real page.",
    theme: { ...old.theme, style: "ribbon", land: "contained", sky: "day", stone: "#8f969c", slate: "#2c3a52", building: "#8f969c", roof: "#2c3a52", water: "#1d3d66", trim: "#10e1ff", accent: "#10e1ff", ground: { top: "#5b6b44", lip: "#6f7b57", rock: "#55585a", rock2: "#34373a", road: "#7d7e72" } },
    islands: [
      { id: "keep", name: "The Highland", x: 0, z: 4, r: 86, biome: "heights", plants: "some" },
      { id: "north", name: "The Highland", x: 0, z: -50, r: 52, biome: "heights", plants: "some" },
    ],
    bridges: [],
    spawn: { x: 0, z: 40, ry: 180 },
    objects,
    npcs,
    loop: {
      ...old.loop,
      intro: "You're in the castle's lower bailey. Eleven stops lead through the west range, up the stair to the Council Chamber before the keep, and down the east stair. Each room explains something about Arbitrum and links to its real page. The quest card's Rooms button hops you to any room.",
      done: `${old.loop.done.replace(/ The east stair .*$/, "")} The east stair takes you back down to the courtyard, past the Docs Library, the Foundation Hall and the Arbitrum Hall.`,
      steps,
    },
  };
}

for (const [slug, doc] of [["robinhood", robinhood()], ["arbitrum", arbitrum()]]) {
  writeFileSync(path.join(DIR, `${slug}.json`), `${JSON.stringify(doc, null, 2)}\n`);
  console.log(slug, doc.objects.length, "pieces,", doc.loop.steps.length, "steps");
}
