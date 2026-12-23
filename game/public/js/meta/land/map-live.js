// What's going on in the Sendlands, on its maps (land mode): the beacons and who holds them, your lit waystones and the
// dark ones, your graves and others', your quests' next places, the camps, lairs, trading posts, merchants, villages
// and whatever other sites geo.js lays out (drawn generically: a new kind shows with its own icon if it has one here,
// else a diamond in a colour of its own), the other heroes, and you. Pure but for the canvas it's handed (node tests
// draw into a stand-in context).
//
//   buildLive({ S, cat, you, now, graves, others })   the state as the maps read it (realm/citadel/world.js mapLive)
//   questTargets(S, cat, you)          [{ key, name, step, x, z, tracked }]: each running quest's next place
//   siteLists()                        [{ kind, style, list }]: every site kind geo.js has, but the gathering nodes
//   drawOverlay(g, view, live, o)      the sites and the live state over a map picture (realm/citadel/art.js drawFull)
//   drawMini(g, v, live, sites)        the same, small, on the minimap (map.js)
//   paintIcon(g, icon, x, y, r, color, lit)   one icon
//   legendOf()                         [{ icon, color, lit, label }] for the map's key
//   litSites(live), nearestLit(live, x, z), wayWords(x, z, tx, tz)   for the map's words
//   holderColor(account)               a beacon holder's colour (the same hue art.js lights the flame in)
import * as G from "../../../realm/citadel/geo.js";
import * as Q from "../../../realm/citadel/quests.js";
import { ROOM_BY_ID, STATIONS, stationMatches } from "../../../realm/citadel/rooms.js";

const ms = (v) => (v == null ? 0 : v < 1e12 ? v * 1000 : v);
const INK = "#12031a";
/** Metres from a waystone the server lets you travel from (citadel.mjs LIM.siteReach). */
export const TRAVEL_REACH = 3;

/* ---------- the sites ---------- */
/** How each kind of site looks on the maps. Kinds geo.js adds later get styleOf's generic look. */
export const SITE_STYLE = {
  villages: { icon: "village", color: "#ffd27a", label: "Village", size: 1.15 },
  waystones: { icon: "waystone", color: "#7ae0ff", label: "Waystone" },
  beacons: { icon: "beacon", color: "#ff8a3d", label: "Beacon" },
  shrines: { icon: "shrine", color: "#fff4b0", label: "Shrine", size: 0.9 },
  camps: { icon: "camp", color: "#ff7a5a", label: "Camp", size: 0.85 },
  lairs: { icon: "lair", color: "#ff3a7a", label: "Lair" },
  posts: { icon: "post", color: "#ffb340", label: "Trading post" },
  merchants: { icon: "cart", color: "#ff9ad5", label: "Merchant" },
  bridges: { icon: "bridge", color: "#e8c89a", label: "Bridge", size: 0.8, far: 5200 },
  ruins: { icon: "ruin", color: "#c0b4d4", label: "Ruins", size: 0.9 },
  watchtowers: { icon: "tower", color: "#d8ccf0", label: "Watchtower", size: 0.9 },
  towers: { icon: "tower", color: "#d8ccf0", label: "Watchtower", size: 0.9 },
};
const SKIP = new Set(["nodes", "plots"]); // (hundreds of gathering nodes; the farm's plots are one field)
const hashOf = (s) => { let h = 2166136261; for (const ch of String(s ?? "")) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
/** A kind's look: its own, else a diamond in a hue of its own and its name as the label. */
export function styleOf(kind) {
  if (SITE_STYLE[kind]) return SITE_STYLE[kind];
  const word = String(kind).replace(/s$/, "").replace(/[-_]/g, " ");
  return (SITE_STYLE[kind] = { icon: "diamond", color: `hsl(${hashOf(kind) % 360}, 75%, 66%)`, label: word.charAt(0).toUpperCase() + word.slice(1), size: 0.85 });
}
let LISTS = null;
const isSpot = (o) => o && typeof o === "object" && Number.isFinite(o.x) && Number.isFinite(o.y) && o.id != null;
/** Every kind of site geo.js lays out (SITES, and any other list of { id, x, y } it exports), but the nodes and plots. */
export function siteLists() {
  if (LISTS) return LISTS;
  const seen = new Set(), out = [];
  const add = (kind, list) => {
    const mine = list.filter((s) => isSpot(s) && !seen.has(s.id));
    for (const s of mine) seen.add(s.id);
    if (mine.length) out.push({ kind, style: styleOf(kind), list: mine });
  };
  // each region's lair (geo.js LAIRS: region → the camp its boss walks from) is drawn as a lair, not a camp
  const lairIds = new Set(G.LAIRS && typeof G.LAIRS === "object" ? Object.values(G.LAIRS).filter(Boolean) : []);
  if (lairIds.size) add("lairs", (G.SITES.camps ?? []).filter((c) => lairIds.has(c.id)));
  for (const [kind, list] of Object.entries(G.SITES)) if (!SKIP.has(kind) && Array.isArray(list)) add(kind, list);
  for (const [name, v] of Object.entries(G)) if (Array.isArray(v) && v.length && v.every(isSpot)) add(name.toLowerCase(), v);
  return (LISTS = out);
}
let PATHS = null;
/** The paths geo.js lays beside its roads (PATHS, or any other exported list of { pts } but the roads and rivers). */
export function pathLists() {
  if (PATHS) return PATHS;
  const out = [];
  for (const [name, v] of Object.entries(G)) if (name !== "ROADS" && name !== "RIVERS" && Array.isArray(v) && v.length && v.every((p) => p && Array.isArray(p.pts) && p.pts.length > 1)) out.push(...v);
  return (PATHS = out);
}
/** A site's name on the map. */
export function siteTitle(kind, s) {
  if (s.name) return s.name;
  if (s.village) { const v = G.SITE_BY_ID.get(s.village); if (v?.name) return `${v.name} ${styleOf(kind).label.toLowerCase()}`; }
  const named = Q.siteName(s);
  if (named && named !== s.id) return named.charAt(0).toUpperCase() + named.slice(1);
  return `${styleOf(kind).label}${s.region ? ` · ${Q.regionName(s.region).replace(/^the /, "")}` : ""}`;
}

/* ---------- the live state ---------- */
/** A colour from an account: the very colour art.js lights a held beacon's flame in (three's setHSL works in linear
 *  light, so it's made there, then encoded for the canvas). */
export function holderColor(account) {
  const h = (hashOf(account) % 360) / 360, s = 0.85, l = 0.58, q = l + s - l * s, p = 2 * l - q;
  const hue = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * 6 * (2 / 3 - t) : p; };
  const enc = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
  return `rgb(${enc(hue(h + 1 / 3))}, ${enc(hue(h))}, ${enc(hue(h - 1 / 3))})`;
}
const nearest = (list, x, z, ok = () => true) => {
  let best = null, bd = Infinity;
  for (const s of list) {
    if (!ok(s)) continue;
    const d = (s.x - x) ** 2 + (s.y - z) ** 2;
    if (d < bd) (bd = d), (best = s);
  }
  return best;
};
const at = (spot, name) => (spot ? { x: spot.x, z: spot.y, name: name ?? spot.name ?? "" } : null);
/** Where a quest's step is done, from `you` (the nearest of several), or null (anywhere, or nowhere on the map). */
export function stepPlace(step, cat, you, S = null) {
  if (!step) return null;
  const x = you?.x ?? G.LAND.center[0], z = you?.z ?? G.LAND.center[1];
  const anchor = (id) => G.ANCHORS[id] && { x: G.ANCHORS[id].at[0], z: G.ANCHORS[id].at[1], name: G.ANCHORS[id].name };
  switch (step.type) {
    case "talk": return at(Q.giverSpot(step.npc));
    case "reach": return at(Q.reachSpot(step.site));
    case "meditate": return step.site ? at(Q.reachSpot(step.site) ?? Q.giverSpot("The Sage")) : anchor("garden");
    case "learn": return anchor(`tutor_${String(step.lesson).split(".")[0]}`);
    case "bank": return anchor("vault");
    case "barter": return anchor("provisioner");
    case "craft": return anchor("forge");
    case "light": {
      const held = (b) => { const st = S?.world?.beacons?.[b.id]; return st && ms(st.until) > Date.now() && st.account === S?.account; };
      const b = nearest(G.SITES.beacons, x, z, (b) => (!step.region || b.region === step.region) && !held(b));
      return at(b, Q.siteName(b));
    }
    case "gather": {
      const n = nearest(G.SITES.nodes, x, z, (n) => n.skill === step.skill && (n.tier || 1) >= (step.tier || 1));
      return n && { x: n.x, z: n.y, name: (cat?.skills?.find((s) => s.id === step.skill)?.name ?? step.skill) };
    }
    case "kill": {
      const mon = step.monster !== "*" && cat?.monsters?.find((m) => m.key === step.monster);
      if (!mon) return null;
      const c = nearest(G.SITES.camps, x, z, (c) => c.region === mon.region);
      return c ? { x: c.x, z: c.y, name: mon.name } : null;
    }
    case "build": {
      if (step.kind === "water") { const p = G.SITES.plots[0]; return p ? { x: p.x, z: p.y, name: "The farm plots" } : null; }
      const list = step.kind === "shrine" ? G.SITES.shrines.filter((s) => s.region !== "citadel") : step.kind === "bridge" ? G.SITES.bridges : null;
      const s = list && nearest(list, x, z);
      return s ? at(s, Q.siteName(s)) : null;
    }
    case "work": {
      let best = null, bd = Infinity;
      for (const st of STATIONS) {
        if (!stationMatches(step.station, st)) continue;
        const room = ROOM_BY_ID.get(st.room);
        if (!room) continue;
        const d = (room.door[0] - x) ** 2 + (room.door[1] - z) ** 2;
        if (d < bd) (bd = d), (best = { x: room.door[0], z: room.door[1], name: room.name });
      }
      return best;
    }
    default: return null;
  }
}
/** Each running quest's next place: [{ key, name, step, x, z, tracked }], the tracked one first. */
export function questTargets(S, cat, you) {
  const out = [];
  if (!S || !cat?.quests) return out;
  for (const q of cat.quests) {
    const st = S.quests?.[q.key];
    if (!Q.isActive(q, st)) continue;
    const step = q.steps[st.step], p = stepPlace(step, cat, you, S);
    if (!p) continue;
    out.push({ key: q.key, name: q.name, step: Q.stepText(step, cat), place: p.name, x: p.x, z: p.z, tracked: q.key === S.tracked });
  }
  return out.sort((a, b) => b.tracked - a.tracked);
}
/** The waystones `S`'s hero has lit (the server's list in GET /me; the Citadel's is everyone's). */
export function litWaystones(S) {
  const lit = new Set(["citadel-waystone"]);
  for (const id of S?.me?.waystones ?? []) lit.add(id);
  for (const s of S?.world?.structures ?? []) if (s.kind === "waystone" && s.by === S.account) lit.add(s.site || s.id); // (an older server's way)
  return lit;
}
/**
 * The state the maps read: { now, you, beacons: Map(id → { name, color, mine }), lit: Set, atWaystone, graves, quests,
 * others }. graves: [{ id, x, y, owner, ownerName, publicAt, until }] (world.js graves()); others: [{ x, z, name }].
 */
export function buildLive({ S, cat, you, now = Date.now(), graves = [], others = [] }) {
  const beacons = new Map();
  for (const [id, b] of Object.entries(S?.world?.beacons ?? {})) if (b && ms(b.until) > now) beacons.set(id, { name: b.name || "A hero", color: holderColor(b.account ?? b.name), mine: b.account != null && b.account === S.account, until: ms(b.until) });
  const lit = litWaystones(S);
  const here = you && G.SITES.waystones.find((w) => lit.has(w.id) && Math.hypot(w.x - you.x, w.y - you.z) <= TRAVEL_REACH);
  return {
    now,
    you: you ? { x: you.x, z: you.z, yaw: you.yaw ?? null } : null,
    account: S?.account ?? 0,
    beacons,
    lit,
    atWaystone: here?.id ?? null,
    graves: graves.map((g) => ({ id: g.id, x: g.x, z: g.y, mine: g.owner === S?.account, name: g.ownerName || "A hero", open: g.owner === S?.account || g.killer === S?.account || ms(g.publicAt) <= now, until: ms(g.until) })),
    quests: questTargets(S, cat, you),
    others,
  };
}
/** The waystones the live state says you've lit (their sites). */
export const litSites = (live) => G.SITES.waystones.filter((w) => live?.lit?.has(w.id));
/** The lit waystone nearest (x, z), or null. */
export const nearestLit = (live, x, z) => nearest(litSites(live), x, z);
const COMPASS = ["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"];
/** "1.2 km north-west" from (x, z) to (tx, tz) on the map (north is up: −z). */
export function wayWords(x, z, tx, tz) {
  const d = Math.hypot(tx - x, tz - z);
  if (d < 15) return "right here";
  const a = Math.atan2(tz - z, tx - x), k = ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
  return `${d < 950 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`} ${COMPASS[k]}`;
}

/* ---------- icons ---------- */
/**
 * One icon, centred on (x, y), `r` its half-size in the canvas's pixels. `lit`: drawn bright with a halo (a held beacon,
 * a waystone you've lit, the tracked quest); false: dim.
 */
export function paintIcon(g, icon, x, y, r, color, lit = true) {
  g.save();
  g.translate(x, y);
  g.lineJoin = "round";
  g.lineCap = "round";
  g.lineWidth = Math.max(1.2, r * 0.24);
  g.strokeStyle = INK;
  if (lit && (icon === "beacon" || icon === "waystone" || icon === "quest")) { // a soft halo, no shadowBlur (it's slow)
    g.globalAlpha = 0.28;
    g.fillStyle = color;
    g.beginPath();
    g.arc(0, 0, r * 1.75, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
  }
  g.fillStyle = lit ? color : "#4a3e5e";
  g.beginPath();
  switch (icon) {
    case "village": // a house: walls and a roof
      g.moveTo(-r * 0.8, r * 0.85); g.lineTo(-r * 0.8, -r * 0.1); g.lineTo(0, -r * 0.9); g.lineTo(r * 0.8, -r * 0.1); g.lineTo(r * 0.8, r * 0.85); g.closePath();
      g.fill(); g.stroke();
      g.fillStyle = INK; g.fillRect(-r * 0.18, r * 0.25, r * 0.36, r * 0.6);
      break;
    case "waystone": // a standing stone, a rune glowing on it
      g.moveTo(-r * 0.5, r * 0.95); g.lineTo(-r * 0.36, -r * 0.6); g.lineTo(0, -r * 1.05); g.lineTo(r * 0.36, -r * 0.6); g.lineTo(r * 0.5, r * 0.95); g.closePath();
      g.fill(); g.stroke();
      g.fillStyle = lit ? "#ffffff" : color;
      g.beginPath(); g.arc(0, -r * 0.05, r * 0.2, 0, Math.PI * 2); g.fill();
      break;
    case "beacon": // a flame
      g.moveTo(0, -r * 1.05);
      g.bezierCurveTo(r * 0.35, -r * 0.55, r * 0.95, -r * 0.1, r * 0.72, r * 0.45);
      g.bezierCurveTo(r * 0.55, r * 0.95, -r * 0.55, r * 0.95, -r * 0.72, r * 0.45);
      g.bezierCurveTo(-r * 0.95, -r * 0.1, -r * 0.2, -r * 0.4, 0, -r * 1.05);
      g.fill(); g.stroke();
      g.fillStyle = lit ? "#fff4c8" : "#6a5a80";
      g.beginPath(); g.ellipse(0, r * 0.4, r * 0.28, r * 0.38, 0, 0, Math.PI * 2); g.fill();
      break;
    case "shrine": // two pillars under an arch
      g.moveTo(-r * 0.85, r * 0.9); g.lineTo(-r * 0.85, -r * 0.2); g.arc(0, -r * 0.2, r * 0.85, Math.PI, 0); g.lineTo(r * 0.85, r * 0.9); g.lineTo(r * 0.45, r * 0.9); g.lineTo(r * 0.45, -r * 0.15); g.arc(0, -r * 0.15, r * 0.45, 0, Math.PI, true); g.lineTo(-r * 0.45, r * 0.9); g.closePath();
      g.fill(); g.stroke();
      break;
    case "camp": // a tent
      g.moveTo(0, -r * 0.95); g.lineTo(r * 0.95, r * 0.8); g.lineTo(-r * 0.95, r * 0.8); g.closePath();
      g.fill(); g.stroke();
      g.fillStyle = INK; g.beginPath(); g.moveTo(0, -r * 0.1); g.lineTo(r * 0.3, r * 0.8); g.lineTo(-r * 0.3, r * 0.8); g.closePath(); g.fill();
      break;
    case "lair": // a cave mouth with fangs
      g.moveTo(-r, r * 0.8); g.arc(0, r * 0.8, r, Math.PI, 0); g.closePath();
      g.fill(); g.stroke();
      g.fillStyle = INK; g.beginPath(); g.arc(0, r * 0.8, r * 0.6, Math.PI, 0); g.closePath(); g.fill();
      g.fillStyle = "#ffffff";
      for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * r * 0.35, r * 0.25); g.lineTo(s * r * 0.15, r * 0.25); g.lineTo(s * r * 0.25, r * 0.6); g.closePath(); g.fill(); }
      break;
    case "post": // a crate with a coin on it
      g.rect(-r * 0.85, -r * 0.5, r * 1.7, r * 1.35);
      g.fill(); g.stroke();
      g.fillStyle = "#fff0b0"; g.beginPath(); g.arc(0, r * 0.18, r * 0.36, 0, Math.PI * 2); g.fill(); g.stroke();
      break;
    case "cart": // a covered cart on a wheel
      g.moveTo(-r * 0.95, r * 0.35); g.lineTo(-r * 0.95, -r * 0.3); g.quadraticCurveTo(0, -r * 1.1, r * 0.95, -r * 0.3); g.lineTo(r * 0.95, r * 0.35); g.closePath();
      g.fill(); g.stroke();
      g.fillStyle = INK; g.beginPath(); g.arc(0, r * 0.62, r * 0.36, 0, Math.PI * 2); g.fill();
      break;
    case "bridge": // an arch with its deck
      g.rect(-r, -r * 0.35, r * 2, r * 0.4);
      g.fill(); g.stroke();
      g.beginPath(); g.arc(0, r * 0.75, r * 0.6, Math.PI, 0); g.stroke();
      break;
    case "ruin": // a broken column
      g.moveTo(-r * 0.45, r * 0.9); g.lineTo(-r * 0.45, -r * 0.5); g.lineTo(-r * 0.1, -r * 0.85); g.lineTo(r * 0.1, -r * 0.45); g.lineTo(r * 0.45, -r * 0.7); g.lineTo(r * 0.45, r * 0.9); g.closePath();
      g.fill(); g.stroke();
      g.fillStyle = INK; g.fillRect(-r * 0.7, r * 0.75, r * 1.4, r * 0.22);
      break;
    case "tower": // a watchtower, crenelled
      g.moveTo(-r * 0.45, r * 0.95); g.lineTo(-r * 0.55, -r * 0.6); g.lineTo(-r * 0.75, -r * 0.6); g.lineTo(-r * 0.75, -r * 1.0); g.lineTo(-r * 0.25, -r * 1.0); g.lineTo(-r * 0.25, -r * 0.8); g.lineTo(r * 0.25, -r * 0.8); g.lineTo(r * 0.25, -r * 1.0); g.lineTo(r * 0.75, -r * 1.0); g.lineTo(r * 0.75, -r * 0.6); g.lineTo(r * 0.55, -r * 0.6); g.lineTo(r * 0.45, r * 0.95); g.closePath();
      g.fill(); g.stroke();
      break;
    case "grave": // a headstone, a cross on it
      g.moveTo(-r * 0.7, r * 0.9); g.lineTo(-r * 0.7, -r * 0.3); g.arc(0, -r * 0.3, r * 0.7, Math.PI, 0); g.lineTo(r * 0.7, r * 0.9); g.closePath();
      g.fill(); g.stroke();
      g.fillStyle = INK; g.fillRect(-r * 0.08, -r * 0.65, r * 0.16, r * 0.9); g.fillRect(-r * 0.32, -r * 0.4, r * 0.64, r * 0.16);
      break;
    case "quest": // a gem with a "!"
      g.moveTo(0, -r * 1.1); g.lineTo(r * 0.85, 0); g.lineTo(0, r * 1.1); g.lineTo(-r * 0.85, 0); g.closePath();
      g.fill(); g.stroke();
      g.fillStyle = INK; g.fillRect(-r * 0.11, -r * 0.62, r * 0.22, r * 0.72); g.beginPath(); g.arc(0, r * 0.42, r * 0.13, 0, Math.PI * 2); g.fill();
      break;
    case "hero": // another hero
      g.arc(0, 0, r * 0.62, 0, Math.PI * 2);
      g.fill(); g.stroke();
      break;
    case "you": // an arrow, pointing where you face (the canvas is turned by the caller)
      g.moveTo(0, -r * 1.15); g.lineTo(r * 0.85, r * 0.9); g.lineTo(0, r * 0.45); g.lineTo(-r * 0.85, r * 0.9); g.closePath();
      g.fill(); g.stroke();
      break;
    default: // a diamond (a kind with no icon of its own)
      g.moveTo(0, -r); g.lineTo(r * 0.8, 0); g.lineTo(0, r); g.lineTo(-r * 0.8, 0); g.closePath();
      g.fill(); g.stroke();
  }
  g.restore();
}

/* ---------- the overlay ---------- */
/** "1:23" or "1 h 5 min" from ms. */
const left = (t) => { const s = Math.max(0, Math.round(t / 1000)); return s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
function label(g, text, x, y, px, color = "#ffffff") {
  g.font = `400 ${px}px 'Luckiest Guy', system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineWidth = Math.max(3, px * 0.3);
  g.strokeStyle = INK;
  g.strokeText(text, x, y);
  g.fillStyle = color;
  g.fillText(text, x, y);
}
/**
 * The sites and the live state over a map picture. view: { toX, toY, ppm, S, k (canvas px a css px), span, t (s) };
 * o.hits: an array to fill with what a tap can find ({ x, y, r, kind, id, title, sub, lit, site }).
 */
export function drawOverlay(g, view, live, o = {}) {
  const { toX, toY, S, k = 1, span = G.LAND.size[0], t = 0 } = view, hits = o.hits ?? null;
  const base = Math.max(5, Math.min(12, 4.5 + (G.LAND.size[0] / span) * 1.2)) * k; // (css px: small over the whole land, bigger as you zoom in)
  const names = span <= 3200, pad = base * 2;
  const onCanvas = (x, y) => x > -pad && y > -pad && x < S + pad && y < S + pad;
  const hit = (x, y, r, kind, id, title, sub, extra) => hits?.push({ x, y, r: Math.max(r * 1.4, 16 * k), kind, id, title, sub, ...extra });
  // the sites
  for (const { kind, style, list } of siteLists()) {
    if (kind === "waystones" || kind === "beacons") continue; // (drawn with their state, below)
    if (style.far && span > style.far) continue;
    const r = base * (style.size ?? 1);
    for (const s of list) {
      const x = toX(s.x), y = toY(s.y);
      if (!onCanvas(x, y)) continue;
      paintIcon(g, style.icon, x, y, r, style.color, true);
      const title = siteTitle(kind, s);
      if (names && (kind === "villages" || kind === "posts" || kind === "merchants" || s.name)) label(g, title, x, y + r * 1.9, Math.round(13 * k), "#fff4dc");
      hit(x, y, r, kind, s.id, title, kind === "camps" ? "Foes gather here" : style.label, { site: s });
    }
  }
  // beacons: lit in their holder's colour
  const br = base * 1.05;
  for (const b of G.SITES.beacons) {
    const x = toX(b.x), y = toY(b.y);
    if (!onCanvas(x, y)) continue;
    const held = live?.beacons?.get(b.id);
    paintIcon(g, "beacon", x, y, br, held ? held.color : SITE_STYLE.beacons.color, !!held);
    if (held && names) label(g, held.mine ? "Yours" : held.name, x, y - br * 1.9, Math.round(12 * k), held.color);
    hit(x, y, br, "beacons", b.id, Q.siteName(b).replace(/^a /, "A "), held ? `${held.mine ? "You hold it" : `${held.name} holds it`} · ${left(held.until - (live?.now ?? Date.now()))} left` : "Unlit: light it and hold the wave", { lit: !!held, site: b });
  }
  // waystones: yours lit and bright, the others dark; the ones you can travel to now ringed
  const wr = base * 1.1, from = live?.atWaystone;
  for (const w of G.SITES.waystones) {
    const x = toX(w.x), y = toY(w.y);
    if (!onCanvas(x, y)) continue;
    const lit = !!live?.lit?.has(w.id), go = lit && from && from !== w.id;
    if (go) {
      g.strokeStyle = "#c8ff2e";
      g.lineWidth = 2.5 * k;
      g.beginPath();
      g.arc(x, y, wr * (1.9 + 0.25 * Math.sin(t * 4)), 0, Math.PI * 2);
      g.stroke();
    }
    paintIcon(g, "waystone", x, y, wr, SITE_STYLE.waystones.color, lit);
    const title = w.id === "citadel-waystone" ? "The Citadel waystone" : siteTitle("waystones", w);
    if (names) label(g, title.replace(/ waystone$/, ""), x, y + wr * 1.9, Math.round(12 * k), lit ? "#bff4ff" : "#a898c0");
    hit(x, y, wr, "waystones", w.id, title, from === w.id ? "You're here" : go ? "Tap to travel here" : lit ? "Lit: travel here from another lit waystone" : "Dark: light it at the stone to travel here", { lit, go, site: w });
  }
  // graves
  for (const gr of live?.graves ?? []) {
    const x = toX(gr.x), y = toY(gr.z);
    if (!onCanvas(x, y)) continue;
    paintIcon(g, "grave", x, y, base, gr.mine ? "#c8ff2e" : "#e8e0f4", true);
    hit(x, y, base, "graves", gr.id, gr.mine ? "Your pack" : `${gr.name}'s pack`, `${gr.open ? "Lootable" : "Not lootable yet"} · gone in ${left(gr.until - (live?.now ?? Date.now()))}`, { site: gr });
  }
  // the quests' next places
  for (const q of live?.quests ?? []) {
    const x = toX(q.x), y = toY(q.z);
    if (!onCanvas(x, y)) continue;
    const r = base * (q.tracked ? 1.3 : 0.95);
    paintIcon(g, "quest", x, y, r, q.tracked ? "#ffd23a" : "#ffe9a0", q.tracked);
    if (q.tracked || names) label(g, q.step, x, y - r * 2, Math.round((q.tracked ? 14 : 12) * k), "#ffe38a");
    hit(x, y, r, "quests", q.key, q.name, `${q.step}${q.place ? ` · ${q.place}` : ""}`, { tracked: q.tracked });
  }
  // the other heroes
  for (const p of live?.others ?? []) {
    const x = toX(p.x), y = toY(p.z);
    if (!onCanvas(x, y)) continue;
    paintIcon(g, "hero", x, y, base * 0.85, "#ffffff", true);
    if (names && p.name) label(g, p.name, x, y - base * 1.6, Math.round(12 * k));
    hit(x, y, base * 0.85, "heroes", p.name, p.name || "A hero", "In the Sendlands now");
  }
  // you, facing your way
  const you = live?.you ?? o.you;
  if (you) {
    const x = toX(you.x), y = toY(you.z), r = base * 1.35;
    g.save();
    g.translate(x, y);
    if (you.yaw != null) g.rotate(Math.PI - you.yaw);
    paintIcon(g, you.yaw != null ? "you" : "hero", 0, 0, r, "#c8ff2e", true);
    g.restore();
    label(g, "You", x, y - r * 1.9, Math.round(15 * k));
  }
}
/** Is (x, y) on a canvas S pixels a side, give or take `pad`? */
const onCanvas = (x, y, S, pad) => x > -pad && y > -pad && x < S + pad && y < S + pad;
/** The same, small, on the minimap (v: hud3d.js's layer view). No allocations: it runs ten times a second. */
export function drawMini(g, v, live) {
  const S = v.S, r = 4.2 * v.dpr, pad = 10 * v.dpr;
  if (v.ppm > 0.012) {
    const lists = siteLists();
    for (let n = 0; n < lists.length; n++) {
      const { kind, style, list } = lists[n];
      if (kind === "waystones" || kind === "beacons" || (kind === "bridges" && v.ppm < 0.05)) continue;
      for (let i = 0; i < list.length; i++) { const s = list[i], x = v.x(s.x), y = v.y(s.y); if (onCanvas(x, y, S, pad)) paintIcon(g, style.icon, x, y, r * (style.size ?? 1), style.color, true); }
    }
  }
  const beacons = G.SITES.beacons;
  for (let i = 0; i < beacons.length; i++) {
    const b = beacons[i], x = v.x(b.x), y = v.y(b.y);
    if (!onCanvas(x, y, S, pad)) continue;
    const held = live?.beacons?.get(b.id);
    paintIcon(g, "beacon", x, y, r * 1.1, held ? held.color : SITE_STYLE.beacons.color, !!held);
  }
  const ws = G.SITES.waystones;
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i], x = v.x(w.x), y = v.y(w.y);
    if (onCanvas(x, y, S, pad)) paintIcon(g, "waystone", x, y, r * 1.15, SITE_STYLE.waystones.color, !!live?.lit?.has(w.id));
  }
  const graves = live?.graves;
  if (graves) for (let i = 0; i < graves.length; i++) { const gr = graves[i], x = v.x(gr.x), y = v.y(gr.z); if (onCanvas(x, y, S, pad)) paintIcon(g, "grave", x, y, r, gr.mine ? "#c8ff2e" : "#e8e0f4", true); }
  const qs = live?.quests;
  if (qs) for (let i = 0; i < qs.length; i++) { const q = qs[i], x = v.x(q.x), y = v.y(q.z); if (!q.tracked && onCanvas(x, y, S, pad)) paintIcon(g, "quest", x, y, r, "#ffe9a0", false); } // (the tracked one is a mark: it holds to the rim)
}
/** The key: what each icon on the map means (the kinds there are, then the live ones). */
export function legendOf() {
  const out = [];
  out.push({ icon: "you", color: "#c8ff2e", lit: true, label: "You" });
  out.push({ icon: "hero", color: "#ffffff", lit: true, label: "Other heroes" });
  out.push({ icon: "quest", color: "#ffd23a", lit: true, label: "Your quest's next step" });
  out.push({ icon: "waystone", color: SITE_STYLE.waystones.color, lit: true, label: "Waystone you've lit (tap to travel)" });
  out.push({ icon: "waystone", color: SITE_STYLE.waystones.color, lit: false, label: "Dark waystone" });
  out.push({ icon: "beacon", color: holderColor("example"), lit: true, label: "Beacon held (its holder's color)" });
  out.push({ icon: "beacon", color: SITE_STYLE.beacons.color, lit: false, label: "Unlit beacon" });
  out.push({ icon: "grave", color: "#c8ff2e", lit: true, label: "Your pack where you fell" });
  for (const { kind, style } of siteLists()) if (kind !== "waystones" && kind !== "beacons") out.push({ icon: style.icon, color: style.color, lit: true, label: style.label });
  return out;
}
