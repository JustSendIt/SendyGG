// Where somebody is in the game, for their feedback (js/support/form.js): whereAmI() gives the features round them, the
// likeliest first: the window they have open (and its tab), what they're riding, the building at hand, the page, the
// district, the world. Each is { id } (one of features.js's) or { label } (a window of no feature's own).
//
// It only reads the page: the open window's own name, the address, and the 3D world's public handle (window.meta).
import { ALL, featureOf, featureOfPath } from "./features.js";
import { deviceOf } from "./kit.js";

/** A window's name → the feature it is (the first that fits). */
const WINDOWS = [
  [/^sound$|audio/i, "sound"],
  [/^graphics|render distance/i, "graphics"],
  [/settings/i, "settings"],
  [/notification|what.?s ready/i, "bell"],
  [/season pass|season hall/i, "seasonpass"],
  [/starter pass|shard shop/i, "seasonpass"],
  [/check-?in/i, "checkin"],
  [/trophies|ranking|leaderboard|results/i, "trophies"],
  [/airdrop party/i, "airdrop"],
  [/new year|firework/i, "newyear"],
  [/present|sendmas/i, "sendmas"],
  [/party|invite/i, "parties"],
  [/wardrobe|dress|wearable|lodge|gear/i, "clothes"],
  [/my sendling|your sendling|sendlings?$|first sendling/i, "mysendling"],
  [/send id|account/i, "signup"],
  [/send power/i, "sendpower"],
  [/sendrh/i, "sendrh"],
  [/chat|frens/i, "chat"],
  [/glitch/i, "glitchlings"],
  [/quirk/i, "quirks"],
  [/map finds/i, "finds"],
  [/quest|story|journal/i, "quests"],
  [/grand tour|sendy.s tour/i, "tour"],
  [/wallet|chain|testnet/i, "wallet"],
  [/photo|picture|clip/i, "capture"],
  [/portal/i, "portals"],
  [/launch pad/i, "home"],
  [/conversation/i, "npcs"],
  [/send sports/i, "soccer"],
  [/^menu\b/i, "menu"],
];
/** What carries you (player.js `mount`) → the feature. */
const MOUNTS = { car: "circuit", sled: "ski", bike: "bikes", moto: "bikes", atv: "quad", ski: "ski", ride: "jetski", surf: "surf" };

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const fold = (s) => clean(s).toLowerCase().replace(/^the /, "").replace(/[^a-z0-9 ]+/g, "").trim();
const named = new Map(ALL.map((f) => [fold(f.name), f.id]));

const seen = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
/** The window on top: its name and the tab that's on, or null. */
function openWindow() {
  const all = [...document.querySelectorAll('[role="dialog"], dialog[open]')].filter((e) => !e.closest(".sg-root") && !e.hidden && seen(e) && !e.matches('.portal-card[hidden], [aria-label="Directions"]')); // (the way to somewhere is no window)
  const w = all.at(-1);
  if (!w) return null;
  const by = w.getAttribute("aria-labelledby");
  const name = clean(w.getAttribute("aria-label") || (by && document.getElementById(by.split(" ")[0])?.textContent) || w.querySelector("h1, h2, h3")?.textContent);
  if (!name) return null;
  const tab = clean([...w.querySelectorAll('[role="tab"][aria-selected="true"]')].find(seen)?.textContent).slice(0, 30);
  return { name: name.slice(0, 60), tab };
}

/** The 3D world, if it's what's on the screen. */
function inWorld() {
  const m = globalThis.window?.meta;
  if (!m?.flags?.visible) return [];
  const out = [];
  const p = m.player, pos = p?.pos;
  const mount = MOUNTS[p?.mount ?? p?.state?.mount];
  if (mount) out.push({ id: mount });
  if (pos) {
    // the building at hand: within 20 m of its door
    let best = null, d = 20;
    for (const f of ALL) {
      if (f.group !== "places") continue;
      const at = m.placePos?.(f.id.slice(2));
      if (!at) continue;
      const how = Math.hypot(pos.x - at.front.x, pos.z - at.front.z);
      if (how < d) (d = how), (best = f.id);
    }
    if (best) out.push({ id: best });
    if (pos.y > 250) out.push({ id: "space" });
    else if (pos.y < -0.6) out.push({ id: "sea" });
  }
  if (featureOf(`d:${m.region}`) && !m.land) out.push({ id: `d:${m.region}` });
  return out;
}

/** Every feature somebody is at now, the likeliest first, each once. Never empty. */
export function whereAmI() {
  const out = [];
  const add = (s) => {
    if (!s) return;
    const key = s.id ?? s.label;
    if (!out.some((x) => (x.id ?? x.label) === key)) out.push(s);
  };
  const w = openWindow();
  if (w) {
    const id = named.get(fold(w.name)) ?? WINDOWS.find(([re]) => re.test(w.name))?.[1];
    const tab = w.tab && (named.get(fold(w.tab)) ?? WINDOWS.find(([re]) => re.test(w.tab))?.[1]);
    if (tab && featureOf(tab)) add({ id: tab });
    if (id && featureOf(id)) add({ id });
    else add({ label: w.name });
  }
  const page = featureOfPath(location.pathname);
  // a building's page over the world is where you are; the world itself comes after what's in it
  if (page?.group === "places") add({ id: page.id });
  for (const s of inWorld()) add(s);
  if (page && page.id !== "support") add({ id: page.id });
  else if (!page && /^\/[a-z]+world$/.test(location.pathname)) add({ label: clean(document.title.split(" · ")[0]) || "A World Kit world" }), add({ id: "worlds" });
  else if (!page) add({ label: clean(document.title.split(" · ")[0]) || "Sendy Universe" });
  if (deviceOf() === "phone") add({ id: "phone" });
  if (!out.length) add({ id: "else" });
  return out;
}

/** The page's own word, for Sendy ("golf", "world", ""). */
export const pageWord = () => /^\/([a-z]+)$/.exec(location.pathname)?.[1] ?? "";
