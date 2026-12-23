// The World Kit's walkthrough (game/KIT.md "The walkthrough"): after a draft (or any time, from the World tab), one
// part of the world at a time, in order, each with every option the editor has for it (editor.js draws them: the
// survey only says which part, which pieces and which panel). Pure, so the tests walk it.
//
//   SURVEY                       the steps, in order
//   stepPieces(doc, step)        → [{ type: "piece" | "npc", id, name, sub }]: what that step is about, in the world
//   createSurvey({ at, seen })   → where you are: next / back / skip / go, what you've seen (kept when you leave)
import { CASTLE, ROOM_REFS, nameOf } from "./catalogue.js";
import { PICTURED } from "./format.js";

/** The parts of a world, in the order the walkthrough takes them. `cat`: the palette's category to add more. */
export const SURVEY = [
  { id: "land", title: "Land and water", tab: "islands", what: "Your islands: their names, sizes and plants, the bridges between them, the sea round them and the ground's own color." },
  { id: "sky", title: "Sky and weather", tab: "world", what: "The time of day, the weather (rain, snow, fog, storms), the sky's own color and the music." },
  { id: "buildings", title: "Buildings and rooms", tab: "piece", cat: "kit", what: "Every building and room: pick one to move, turn, size, name or recolour it, or add more." },
  { id: "screens", title: "Screens and links", tab: "piece", what: "What each building shows when visitors walk up and press E: its screen's words, pictures and buttons, or a link out (https:// only, after a warning)." },
  { id: "nature", title: "Nature", tab: "piece", cat: "nature", what: "Trees, flowers, grass, hills and the sea life: pick one to change it, or add more from the palette." },
  { id: "fun", title: "Quirks and vehicles", tab: "piece", cat: "quirk", what: "The quirks visitors can play with and the rides they can take." },
  { id: "characters", title: "Characters", tab: "piece", cat: "npc", what: "Who lives here: their names, looks and what they say." },
  { id: "quest", title: "The quest", tab: "quest", what: "The steps visitors follow, in order: where each one is, what they do there and the hint they read." },
  { id: "board", title: "The welcome board", tab: "piece", what: "The first thing visitors read: its look, its colors, its words and pictures." },
  { id: "colours", title: "Colors and pictures", tab: "world", cat: "kit", what: "The world's colors on the color wheel, and pictures of your own on posters, banners and screens." },
];
const WALLS = new Set([...CASTLE].filter((r) => !ROOM_REFS.includes(r) && !["keep", "greathall", "chapel", "well", "gatehouse", "board"].includes(r)));
const isBuilding = (o) => (o.kind === "kit" || o.kind === "building") && o.ref !== "welcomeboard" && !PICTURED.has(o.ref);
const nameOfPiece = (o) => o.label || nameOf(o.kind, o.ref);

/** What one step is about, in this world: its pieces (and characters), the main ones first. */
export function stepPieces(doc, step) {
  const id = typeof step === "string" ? step : step?.id;
  const P = (o) => ({ type: "piece", id: o.id, name: nameOfPiece(o), sub: nameOf(o.kind, o.ref) });
  const objects = doc?.objects ?? [];
  switch (id) {
    case "buildings":
      // (a castle's walls and towers are many: the rooms, halls and landmarks first, then them)
      return [...objects.filter((o) => isBuilding(o) && !WALLS.has(o.ref)), ...objects.filter((o) => isBuilding(o) && WALLS.has(o.ref))].map(P);
    case "screens":
      return objects.filter((o) => isBuilding(o) && !WALLS.has(o.ref)).map(P);
    case "nature":
      return objects.filter((o) => o.kind === "nature").map(P);
    case "fun":
      return objects.filter((o) => o.kind === "quirk" || o.kind === "vehicle").map(P);
    case "characters":
      return (doc?.npcs ?? []).map((n) => ({ type: "npc", id: n.id, name: n.name, sub: nameOf("npc", n.look) }));
    case "board":
      return objects.filter((o) => o.ref === "welcomeboard").map(P);
    case "colours":
      return objects.filter((o) => PICTURED.has(o.ref)).map(P);
    default:
      return [];
  }
}
/** How many of a step's pieces are walls and towers (listed after the rest). */
export const wallCount = (doc) => (doc?.objects ?? []).filter((o) => isBuilding(o) && WALLS.has(o.ref)).length;

/** Where you are in the walkthrough. `seen`: the steps you've been to (Back and Skip keep them; leaving keeps them). */
export function createSurvey({ at = 0, seen = [] } = {}) {
  let i = Math.min(SURVEY.length - 1, Math.max(0, Math.round(Number(at)) || 0));
  const been = new Set(seen.filter((s) => SURVEY.some((x) => x.id === s)));
  been.add(SURVEY[i].id);
  const S = {
    get at() {
      return i;
    },
    get step() {
      return SURVEY[i];
    },
    get first() {
      return i === 0;
    },
    get last() {
      return i === SURVEY.length - 1;
    },
    get seen() {
      return SURVEY.filter((s) => been.has(s.id)).map((s) => s.id);
    },
    /** To step `n` (0-based), clamped. */
    go(n) {
      i = Math.min(SURVEY.length - 1, Math.max(0, Math.round(Number(n)) || 0));
      been.add(SURVEY[i].id);
      return S.step;
    },
    next: () => S.go(i + 1),
    back: () => S.go(i - 1),
    /** On without changing anything here (the same as Next: every change is made as you make it, and undo has it). */
    skip: () => S.go(i + 1),
    /** What to keep when the walkthrough closes part-way. */
    save: () => ({ at: i, seen: S.seen }),
  };
  return S;
}
