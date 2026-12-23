// The Sendy World Kit's world document (game/KIT.md): what a world is, and the one sanitiser every world passes
// through, on the server before it is saved or served and on the page before it is drawn. Pure (no DOM, no three.js).
//
// A world is data, never code: every field is checked against the schema below, unknown keys are dropped, numbers
// are clamped, colours are "#rrggbb", text is plain (control and direction-override characters removed; the page
// draws it with textContent), links are https:// only, portals lead only to the game's own pages and other worlds.
//
//   normalise(doc)        → { doc, problems }   the world as it will be saved and drawn; problems: what was dropped
//   slugOf(name)          → "robinhood"          letters a–z only, 3–20 of them (null if too short)
//   blankWorld(name)      → a new world: one island, a spawn, a sign and a first quest step
import { BIOMES, MUSIC, REFS } from "./catalogue.js";
import { WORDS, isKitWord } from "../routes.js";
import { normalizeHex } from "../hex.js";

export const KIT_VERSION = 1;
/** The limits a world is held to (the server refuses a bigger document before it reads it: kitworlds.mjs). */
export const LIMITS = {
  bytes: 256 * 1024,
  islands: 24,
  bridges: 48,
  objects: 400,
  npcs: 40,
  lines: 12,
  steps: 40,
  name: 40,
  label: 40,
  text: 280,
  screen: 1200, // a building's own screen's text
  pics: 4, // pictures on a screen
  buttons: 4, // buttons on a screen
  url: 300,
  coord: 420, // every x and z within ±420 m of the middle
  island: [10, 90], // an island's radius (m)
};
/** The kinds of piece (catalogue.js REFS) and of action a piece or step can have. */
export const KINDS = Object.keys(REFS);
export const ACTS = ["none", "read", "link", "portal", "talk", "diamond", "screen"];
/** What a button on a building's own screen does: open a link (after the leaving step), count the quest step here, play a sound. */
export const BUTTON_DOES = ["link", "step", "sound"];
/** The game's sounds a button can play (meta/sounds.js Chip), and what the editor calls them. */
export const SOUNDS = { region: "Chime", respawn: "Fanfare", door: "Doorbell", whoosh: "Whoosh", warp: "Warp", blip: "Blip" };
/** The pieces that show a maker's picture (`img`). */
export const PICTURED = new Set(["picture", "poster", "picbanner"]);
/** An uploaded picture's id (meta/kitimages.mjs): 24 hex characters, or null. */
export const imageId = (v) => (typeof v === "string" && /^[a-f0-9]{24}$/.test(v) ? v : null);
/** Where an uploaded picture is served (our own origin, under the page's CSP: meta/kitimages.mjs). */
export const imageUrl = (id) => `/api/rh/meta/kit?op=img&id=${imageId(id) ?? ""}`;
export const DOES = ["visit", "read", "link", "talk"];
export const SKIES = ["auto", "day", "dusk", "night"];
/** A world's own weather (meta/weather: rain and snow round you, fog, wind, storms with thunder); "none": the plain sky. */
export const WEATHERS = ["none", "drizzle", "rain", "storm", "snow", "fog", "windy", "overcast"];
export const STYLES = ["rounded", "ribbon"];
/** "floating": islands over a sea far below; "contained": one land on the water, its shore the world's edge. */
export const LANDS = ["floating", "contained"];
/** Words a world isn't given: the showcases' (their documents ship with the game) and the guest's own draft. */
export const RESERVED = new Set(["sandbox", "robinhood", "arbitrum", "send", "sendy", "sendyuniverse", "official", "admin", "kit"]);

// --- the building blocks -------------------------------------------------------------------------------------------
const CTRL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f؜​-‏‪-‮⁠-⁤⁦-⁩﻿￹-￻]/g;
/** Plain text, at most `max` characters: no control or direction-override characters; new lines only where `lines`. */
export function text(v, max, { lines = false } = {}) {
  if (typeof v !== "string") return "";
  let s = v.normalize("NFC").replace(/\r\n?/g, "\n").replace(CTRL, "");
  s = lines ? s.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n") : s.replace(/\s+/g, " ");
  s = s.trim();
  return [...s].slice(0, max).join("").trim();
}
const num = (v, lo, hi, def) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
};
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const colour = (v, def = null) => normalizeHex(v) ?? def;
const pick = (v, list, def) => (list.includes(v) ? v : def);
const ID = /^[a-z0-9]{1,12}$/;
const idOf = (v) => (typeof v === "string" && ID.test(v) ? v : null);

/** A link out of the game: https only, a real host name, no user:password@, at most LIMITS.url long; else null. */
export function safeUrl(v) {
  if (typeof v !== "string" || v.length > LIMITS.url) return null;
  let u;
  try {
    u = new URL(v.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase();
  // a name with a dot and letters in its last label (not a bare IP, not localhost)
  if (!/^(?=.{4,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/.test(host)) return null;
  if (host.split(".").some((l) => l.startsWith("xn--"))) return null; // (no look-alike international names: a homograph of a real site)
  const out = u.toString();
  return out.length > LIMITS.url ? null : out;
}
/** The host a link goes to, as the page shows it before you leave ("robinhood.com"). */
export const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};
/** Where a portal can lead: one of the game's own pages, or a world (…world). */
export function portalWord(v) {
  const w = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (!/^[a-z]{3,40}$/.test(w)) return null;
  if (w === "launch") return null; // (the launch pad isn't a place to go to)
  return WORDS.includes(w) || isKitWord(w) ? w : null;
}

/** A world's word from its name: its letters, lower case, 3–20 of them; null when there aren't 3. */
export function slugOf(name) {
  const s = String(name ?? "").normalize("NFKD").toLowerCase().replace(/[^a-z]/g, "").slice(0, 20);
  return s.length >= 3 ? s : null;
}

// --- the document --------------------------------------------------------------------------------------------------
const NO_PORTAL = "a portal to a page that isn't the game's (nor a plain https:// site) was dropped";
function action(a, P) {
  const type = pick(a?.type, ACTS, "none");
  if (type === "none") return null;
  const title = text(a.title, LIMITS.label);
  const body = text(a.text, LIMITS.text, { lines: true });
  if (type === "read" || type === "talk") return body || title ? { type, ...(title ? { title } : {}), text: body } : null;
  if (type === "link") {
    // (one still being written, "https://" or nothing yet, stays a link with no address: it opens nothing)
    const raw = typeof a.url === "string" ? a.url.trim() : "";
    const url = raw && raw !== "https://" ? safeUrl(raw) : null;
    if (raw && raw !== "https://" && !url) P.push(`a link that isn't a plain https:// address was left out`);
    return { type, ...(url ? { url } : {}), ...(title ? { title } : {}), ...(body ? { text: body } : {}) };
  }
  if (type === "portal") {
    const url = typeof a.url === "string" ? safeUrl(a.url.trim()) : null;
    const to = url ? null : portalWord(a.to);
    if (!to && !url) return P.push(NO_PORTAL), null;
    return url ? { type, url, ...(title ? { title } : {}) } : { type, to, ...(title ? { title } : {}) };
  }
  if (type === "diamond") return { type, ...(title ? { title } : {}), ...(body ? { text: body } : {}) };
  if (type === "screen") {
    // a building's own screen: its title, its words, its pictures, its buttons (all plain: drawn as text, never markup)
    const words = text(a.text, LIMITS.screen, { lines: true });
    const pics = [...new Set((Array.isArray(a.pics) ? a.pics : []).map(imageId).filter(Boolean))].slice(0, LIMITS.pics);
    const buttons = [];
    for (const b of Array.isArray(a.buttons) ? a.buttons.slice(0, LIMITS.buttons) : []) {
      const label = text(b?.label, LIMITS.label);
      if (!label) continue;
      const does = pick(b.do, BUTTON_DOES, "link");
      if (does === "link") {
        const raw = typeof b.url === "string" ? b.url.trim() : "";
        const url = raw && raw !== "https://" ? safeUrl(raw) : null;
        if (raw && raw !== "https://" && !url) P.push(`a button's link that isn't a plain https:// address was left out`);
        buttons.push({ label, do: does, ...(url ? { url } : {}) });
      } else if (does === "sound") buttons.push({ label, do: does, sound: pick(b.sound, Object.keys(SOUNDS), "region") });
      else buttons.push({ label, do: does });
    }
    return { type, ...(title ? { title } : {}), ...(words ? { text: words } : {}), ...(pics.length ? { pics } : {}), ...(buttons.length ? { buttons } : {}) };
  }
  return null;
}

/**
 * The world as it will be saved and drawn, and what was left out of it. Never throws on bad input: anything that
 * isn't right is dropped or clamped (and said in `problems`); a document that isn't an object is a blank world.
 */
export function normalise(input) {
  const P = [];
  const d = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const C = LIMITS.coord;
  const name = text(d.name, LIMITS.name) || "My world";
  const slug = typeof d.slug === "string" && /^[a-z]{3,20}$/.test(d.slug) ? d.slug : slugOf(name);
  const t = d.theme && typeof d.theme === "object" ? d.theme : {};
  const ground = t.ground && typeof t.ground === "object" ? t.ground : null;
  const theme = {
    style: pick(t.style, STYLES, "rounded"),
    land: pick(t.land, LANDS, "floating"),
    stone: colour(t.stone, "#cfc6b4"),
    slate: colour(t.slate, "#3b4048"),
    sky: pick(t.sky, SKIES, "auto"),
    weather: pick(t.weather, WEATHERS, "none"),
    music: pick(t.music, MUSIC, "title"),
    accent: colour(t.accent, "#c6f000"),
    trim: colour(t.trim, "#ffffff"),
    trim2: colour(t.trim2, colour(t.accent, "#c6f000")),
    ink: colour(t.ink, "#0e1116"),
    paper: colour(t.paper, "#ffffff"),
    building: colour(t.building, "#f4f4f6"),
    roof: colour(t.roof, colour(t.accent, "#c6f000")),
    water: t.water === null ? null : colour(t.water, "#2a6f8f"),
    ...(colour(t.skyColor) ? { skyColor: colour(t.skyColor) } : {}), // (the sky leans to it: install.js tintSky)
    ...(ground ? { ground: Object.fromEntries(["top", "lip", "rock", "rock2", "road", "sand"].map((k) => [k, colour(ground[k])]).filter(([, v]) => v)) } : {}),
  };

  // islands: ids unique, at most LIMITS.islands
  const seen = new Set();
  const islands = [];
  for (const i of Array.isArray(d.islands) ? d.islands : []) {
    if (islands.length >= LIMITS.islands) {
      P.push(`only ${LIMITS.islands} islands are kept`);
      break;
    }
    const id = idOf(i?.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    islands.push({
      id,
      name: text(i.name, LIMITS.label) || `Island ${islands.length + 1}`,
      x: round(num(i.x, -C, C, 0), 1),
      z: round(num(i.z, -C, C, 0), 1),
      r: round(num(i.r, LIMITS.island[0], LIMITS.island[1], 36), 1),
      biome: pick(i.biome, BIOMES, "commons"),
      plants: pick(i.plants, ["lush", "some", "none"], "some"),
    });
  }
  if (!islands.length) islands.push({ id: "home", name: "Home", x: 0, z: 0, r: 40, biome: "commons", plants: "some" });
  const isl = new Set(islands.map((i) => i.id));
  const bridges = [];
  const pairs = new Set();
  for (const b of Array.isArray(d.bridges) ? d.bridges : []) {
    if (bridges.length >= LIMITS.bridges) break;
    const [a, c] = Array.isArray(b) ? b : [];
    if (!isl.has(a) || !isl.has(c) || a === c) continue;
    const k = [a, c].sort().join(":");
    if (pairs.has(k)) continue;
    pairs.add(k);
    bridges.push([a, c]);
  }
  const s0 = d.spawn && typeof d.spawn === "object" ? d.spawn : {};
  const spawn = { x: round(num(s0.x, -C, C, islands[0].x), 1), z: round(num(s0.z, -C, C, islands[0].z), 1), ry: Math.round(num(s0.ry, -360, 360, 0)) };

  // pieces: ids unique across pieces and characters (a quest step names one)
  const used = new Set();
  const objects = [];
  for (const o of Array.isArray(d.objects) ? d.objects : []) {
    if (objects.length >= LIMITS.objects) {
      P.push(`only ${LIMITS.objects} pieces are kept`);
      break;
    }
    const id = idOf(o?.id);
    const kind = pick(o?.kind, KINDS, null);
    if (!id || used.has(id) || !kind) continue;
    if (!REFS[kind].has(o.ref)) {
      P.push(`a piece of a kind the kit doesn't have (${text(String(o.ref ?? ""), 24)}) was dropped`);
      continue;
    }
    used.add(id);
    const act = action(o.act, P);
    const out = {
      id,
      kind,
      ref: o.ref,
      x: round(num(o.x, -C, C, 0)),
      z: round(num(o.z, -C, C, 0)),
      y: round(num(o.y, -10, 60, 0)),
      ry: Math.round(num(o.ry, -360, 360, 0)),
      s: round(num(o.s, 0.25, 4, 1)),
    };
    const label = text(o.label, LIMITS.label);
    if (label) out.label = label;
    const tint = colour(o.tint), tint2 = colour(o.tint2), ink = colour(o.ink);
    if (tint) out.tint = tint;
    if (tint2) out.tint2 = tint2;
    if (ink) out.ink = ink; // (a board's writing)
    // a maker's picture on it (an uploaded one: meta/kitimages.mjs); a board's look (one of ten: build.js BOARD_LOOKS)
    if (PICTURED.has(o.ref) && imageId(o.img)) out.img = o.img;
    if (o.ref === "welcomeboard") out.look = Math.min(10, Math.max(1, Math.round(Number(o.look) || 1)));
    // a portal is its own action: where it leads
    // (or to a site of the maker's own: an https:// address, after the leaving step)
    if (kind === "portal") {
      const url = typeof o.act?.url === "string" ? safeUrl(o.act.url.trim()) : null;
      const to = url ? null : portalWord(o.act?.to ?? o.to);
      if (!to && !url) {
        used.delete(id);
        P.push(NO_PORTAL);
        continue;
      }
      out.act = url ? { type: "portal", url } : { type: "portal", to };
    } else if (act) out.act = act;
    objects.push(out);
  }
  const npcs = [];
  for (const n of Array.isArray(d.npcs) ? d.npcs : []) {
    if (npcs.length >= LIMITS.npcs) {
      P.push(`only ${LIMITS.npcs} characters are kept`);
      break;
    }
    const id = idOf(n?.id);
    if (!id || used.has(id) || !REFS.npc.has(n.look)) continue;
    used.add(id);
    const lines = (Array.isArray(n.lines) ? n.lines : []).map((l) => text(l, LIMITS.text, { lines: true })).filter(Boolean).slice(0, LIMITS.lines);
    npcs.push({
      id,
      name: text(n.name, LIMITS.label) || "Friend",
      look: n.look,
      x: round(num(n.x, -C, C, 0)),
      z: round(num(n.z, -C, C, 0)),
      ry: Math.round(num(n.ry, -360, 360, 0)),
      lines: lines.length ? lines : ["gm!"],
    });
  }

  // the game loop: steps in order, each at a piece or a character that exists
  const L = d.loop && typeof d.loop === "object" ? d.loop : {};
  const steps = [];
  const stepIds = new Set();
  for (const s of Array.isArray(L.steps) ? L.steps : []) {
    if (steps.length >= LIMITS.steps) break;
    const id = idOf(s?.id);
    if (!id || stepIds.has(id) || !used.has(s.target)) {
      if (s && s.target && !used.has(s.target)) P.push(`a quest step at a piece that isn't in the world was dropped`);
      continue;
    }
    stepIds.add(id);
    steps.push({ id, title: text(s.title, LIMITS.label) || `Step ${steps.length + 1}`, text: text(s.text, LIMITS.text, { lines: true }), target: s.target, do: pick(s.do, DOES, "visit") });
  }
  const loop = { title: text(L.title, LIMITS.label), intro: text(L.intro, LIMITS.text, { lines: true }), done: text(L.done, LIMITS.text, { lines: true }), steps };

  const out = {
    kit: KIT_VERSION,
    name,
    ...(slug ? { slug } : {}),
    about: text(d.about, LIMITS.text, { lines: true }),
    theme,
    islands,
    bridges,
    spawn,
    objects,
    npcs,
    loop,
  };
  // a showcase's banner (its "unofficial" line), and the world's own diamond (stage 3: kit/diamond.js)
  const banner = text(d.banner, LIMITS.text);
  if (banner) out.banner = banner;
  const notice = text(d.notice, LIMITS.text);
  if (notice) out.notice = notice;
  const dm = diamondOf(d.diamond);
  if (dm) out.diamond = dm;
  if (JSON.stringify(out).length > LIMITS.bytes) P.push("the world is over its size limit");
  return { doc: out, problems: [...new Set(P)] };
}

// --- a world's own diamond (kit/diamond.js): its addresses, the code tested on practice, its facets and their ABIs ---
export const FACET_KINDS = ["booster", "template", "own"];
export const TEMPLATE_IDS = ["counter", "guestbook", "points", "stamps"];
const ADDR = (v) => (typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v) ? v : null);
const HASH = (v) => (typeof v === "string" && /^0x[0-9a-f]{64}$/.test(v) ? v : null);
const ABI_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const ABI_TYPE = /^(u?int(8|16|24|32|40|48|56|64|72|80|88|96|104|112|120|128|136|144|152|160|168|176|184|192|200|208|216|224|232|240|248|256)?|address|bool|string|bytes([1-9]|[12][0-9]|3[0-2])?)(\[\])?$/;
const abiParams = (l) => {
  if (!Array.isArray(l) || l.length > 8) return null;
  const out = l.map((x) => ({ name: typeof x?.name === "string" && ABI_NAME.test(x.name) ? x.name : "", type: x?.type }));
  return out.every((x) => typeof x.type === "string" && ABI_TYPE.test(x.type)) ? out : null;
};
/** A facet's functions as the Diamond Hall's forms need them: plain types only (no tuples), 32 at most. */
export function abiOf(abi) {
  const out = [];
  for (const f of Array.isArray(abi) ? abi : []) {
    if (out.length >= 32 || f?.type !== "function" || !ABI_NAME.test(f.name ?? "")) continue;
    const inputs = abiParams(f.inputs), outputs = abiParams(f.outputs ?? []);
    if (inputs && outputs) out.push({ type: "function", name: f.name, stateMutability: pick(f.stateMutability, ["view", "pure", "nonpayable", "payable"], "nonpayable"), inputs, outputs });
  }
  return out;
}
function diamondOf(D) {
  if (!D || typeof D !== "object") return null;
  const out = {};
  if (ADDR(D.local)) out.local = D.local;
  if (ADDR(D.testnet)) out.testnet = D.testnet;
  const tested = (Array.isArray(D.tested) ? D.tested : []).map(HASH).filter(Boolean).slice(-32);
  if (tested.length) out.tested = tested;
  const facets = [];
  const ids = new Set();
  for (const f of Array.isArray(D.facets) ? D.facets : []) {
    if (facets.length >= 8) break;
    const id = idOf(f?.id);
    const kind = pick(f?.kind, FACET_KINDS, null);
    if (!id || ids.has(id) || !kind) continue;
    ids.add(id);
    const x = { id, name: text(f.name, LIMITS.label) || "Facet", kind, abi: abiOf(f.abi) };
    if (kind === "template") {
      x.template = pick(f.template, TEMPLATE_IDS, "counter");
      x.values = Object.fromEntries(Object.entries(f.values && typeof f.values === "object" ? f.values : {}).filter(([k]) => /^[a-z]{1,12}$/.test(k)).slice(0, 4).map(([k, v]) => [k, typeof v === "number" ? num(v, -1e9, 1e9, 0) : text(String(v ?? ""), 24)]));
    }
    if (HASH(f.hash)) x.hash = f.hash;
    if (ADDR(f.local)) x.local = f.local;
    if (ADDR(f.testnet)) x.testnet = f.testnet;
    facets.push(x);
  }
  if (facets.length) out.facets = facets;
  return Object.keys(out).length ? out : null;
}

/** A new world: one island, the spawn, a welcome sign, a friend to talk to and a first quest step. */
export function blankWorld(name = "My world") {
  return normalise({
    name,
    about: "A world of my own in Sendy Universe.",
    theme: { style: "rounded", sky: "auto", accent: "#c6f000" },
    islands: [{ id: "home", name: "Home", x: 0, z: 0, r: 42, biome: "commons", plants: "some" }],
    spawn: { x: 0, z: 16, ry: 180 },
    objects: [{ id: "welcome", kind: "kit", ref: "welcomeboard", look: 1, x: 0, z: 6, ry: 0, s: 1, label: "Welcome", act: { type: "screen", title: "Welcome to my world", text: "This is my world in Sendy Universe. Walk up to things and press E (or tap) to read a board, talk, or go through a door.\n\nHave a look round!" } }],
    npcs: [{ id: "guide", name: "Guide", look: "sendy", x: 6, z: 8, ry: 200, lines: ["gm! Welcome to my world.", "Look around: every building has something to show you."] }],
    loop: { title: "First steps", intro: "Explore this world.", done: "You've seen it all!", steps: [{ id: "s1", title: "Read the welcome board", text: "Walk up to the board and press E.", target: "welcome", do: "read" }, { id: "s2", title: "Say gm to the Guide", text: "Find the Guide and talk.", target: "guide", do: "talk" }] },
  }).doc;
}
