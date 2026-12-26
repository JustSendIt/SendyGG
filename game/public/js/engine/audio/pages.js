// Every page of the game and what you hear on it (owner, 2026-12-06: "make sure there is music and natural game sounds
// in all of the games servers. None should just be silent"). For each address (routes.js WORDS, the kit's worlds):
//   doc     the document that serves it (routes.js PAGE_FILE): the Universe's app, the realm's hub or sea, golf, racing,
//           the sports
//   mood    the name its score plays first (zen-score.js moodOf; the Universe's pages then follow the region, the lands
//           their area, golf its hole, racing the race)
//   sounds  the game sounds it makes as you play: names in sfx.js (and its palette), meta/sounds.js and each game's own
//           (the realm's fights, the sports, golf, the Sky Circuit); a page's running sounds (engines, the crowd's
//           beds) come on top
//   nature  the world around the music plays there (engine/zen.js: water, wind, birds by day, an owl by night, as
//           its mood has them), on the game sounds' switch
// and every document carries the 🔊 (engine/audiobtn.js: 🎵 music, 🔊 game sounds, 🔇 mute all). Pure data:
// game/meta/test/audio-pages.test.mjs keeps it complete and true; game/tools/audio-pages-steps.js listens to each page.
import { WORDS, PLACES, REALM_AREAS, SPORT_PAGES, REALM_HUB, REALM_SEA, GOLF, RACING, SKIING, SURFING, CLIMBING, TOURNAMENTS, KIT_HUB, ADMIN_PAGE, isKitWord, placeOf, READING } from "../../routes.js";

/** Each page's own clicks and chimes (the app's buttons, or engine/audiobtn.js uiClicks() on the pages outside it). */
export const UI = ["tap", "open", "close"];
const WALK = ["step", "jump", "land"];
const FIGHT = ["swing", "hit", "hurt", "dodge"];
const CROWD = ["spRoar", "spApplause", "spGasp"];

/** The documents and the file each is (public/…). */
export const DOCS = { app: "index.html", hub: "realm/index.html", sea: "realm/sea3d/index.html", golf: "sendgolf/index.html", racing: "sendracing/index.html", skiing: "sendskiing/index.html", surfing: "sendsurfing/index.html", climbing: "sendclimbing/index.html", tournaments: "sendtournaments/index.html", sports: "sendsports/index.html" };

/** What a page sounds like: { doc, mood, sounds, nature }, or null for a word that isn't a page. */
export function pageAudio(word) {
  const w = String(word ?? "").replace(/^\//, "");
  const area = Object.keys(REALM_AREAS).find((a) => REALM_AREAS[a] === w);
  const sport = Object.keys(SPORT_PAGES).find((s) => SPORT_PAGES[s] === w);
  if (w === "world" || w === "playground") return { doc: "app", mood: "town", sounds: [...UI, ...WALK, "warp", "region", "coin"], nature: true };
  if (w === "map" || w === "about" || w === "whitepaper" || w === ADMIN_PAGE) return { doc: "app", mood: "title", sounds: [...UI, "tab"], nature: true };
  if (w === "launch") return { doc: "app", mood: "launch", sounds: [...UI, "reveal", "gift-burst"], nature: true };
  if (w === KIT_HUB || isKitWord(w)) return { doc: "app", mood: "worlds", sounds: [...UI, ...WALK], nature: true };
  if (w === "citadel") return { doc: "app", mood: "citadel", sounds: [...UI, ...WALK, ...FIGHT], nature: true };
  if (w === "royale" || w === "arenas") return { doc: "app", mood: "royale", sounds: [...UI, ...WALK, ...FIGHT], nature: true }; // (Send Royale and its Arenas: the guns sound through royale/gunsound.js)
  if (w === "skate") return { doc: "app", mood: "skate", sounds: [...UI, ...WALK, "skPop", "skLand", "skSketch", "skGrind", "skTrick", "skBig", "skBail", "skKick", "skSend"], nature: true }; // (Send Skate Park: js/meta/skate/sound.js)
  if (area === "arena" || area === "stands") return { doc: "app", mood: area, sounds: [...UI, ...WALK, ...FIGHT, ...CROWD, "spHorn"], nature: true };
  if (area) return { doc: "app", mood: area, sounds: [...UI, ...WALK, ...FIGHT], nature: true };
  if (w === REALM_HUB) return { doc: "hub", mood: "hub", sounds: [...UI, "select", "reveal", "swap", "hammer", "success"], nature: true };
  if (w === REALM_SEA) return { doc: "sea", mood: "sea", sounds: [...UI, "coin", "chest", "flyOn", "flyOff", "whoosh"], nature: true };
  if (w === GOLF) return { doc: "golf", mood: "golf", sounds: [...UI, "golfHit", "golfLand", "golfPlop", "golfCup"], nature: true };
  if (w === RACING) return { doc: "racing", mood: "racing", sounds: [...UI, "nitro", "nitroReady", "notReady", "cirLight", "cirGo"], nature: true };
  if (w === TOURNAMENTS) return { doc: "tournaments", mood: "colosseum", sounds: [...UI, "launch", "coin", "hit", "success", "powerup", "levelup"], nature: true };
  if (w === SURFING) return { doc: "surfing", mood: "surfing", sounds: [...UI, "srfBeep", "srfGo", "srfHorn", "srfPop", "srfMove", "srfBig", "srfSmack", "srfSplash", "srfSpit", "srfBank"], nature: true };
  if (w === CLIMBING) return { doc: "climbing", mood: "climbing", sounds: [...UI, "clmBeep", "clmGo", "clmGrab", "clmFoot", "clmLeap", "clmCatch", "clmPerfect", "clmChalk", "clmTired", "clmHit", "clmRope", "clmWarn", "clmBell"], nature: true };
  if (w === SKIING) return { doc: "skiing", mood: "skiing", sounds: [...UI, "skrBeep", "skrGo", "skrGate", "skrMiss", "skrHome", "skrCrash", "skrTrick", "skrBig", "skrShot", "skrHit"], nature: true };
  if (sport) return { doc: "sports", mood: w, sounds: [...UI, ...(sport === "bowling" ? ["spRoll", "spPins"] : ["spKick", "spBounce"]), "spWhistle", ...CROWD], nature: true };
  if (placeOf(w)) return { doc: "app", mood: "title", sounds: [...UI, "tab", "coin"], nature: true }; // (each place then its own theme: engine/scene.js)
  return null;
}

/** Every page there is, by its word (and one kit world's, standing for them all). */
export const PAGE_WORDS = [...WORDS.filter((w) => !READING.includes(w)), "sandboxworld"]; // (the Support board and "Want your own world?" are pages to read: quiet)
export { PLACES };
