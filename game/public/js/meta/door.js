// The front door: which screen the game opens on after the title, and where
// "back" goes. The 3D world (/world) whenever this browser can draw it with
// WebGL2 and the player hasn't picked the classic map; the 2D map (/map)
// otherwise. Tiny on purpose: main.js and scene.js import it without pulling
// in three.js.

const KEY = "meta.frontDoor";
let support = null;

/** True when this browser can create a WebGL2 context (checked once, the context released straight away). */
export function webgl2() {
  if (support !== null) return support;
  support = false;
  try {
    if (new URLSearchParams(location.search).has("nogl")) return support; // a test switch: behave as a browser without WebGL2
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2");
    support = Boolean(gl);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    support = false;
  }
  return support;
}

/** "world" or "map": what the player chose, else the 3D world when it can be drawn. */
export function frontDoor() {
  let pick = null;
  try {
    pick = localStorage.getItem(KEY);
  } catch {}
  if (pick === "map") return "map";
  return webgl2() ? "world" : "map";
}

/** Remembers the player's choice (in this browser: WebGL2 is a property of the device, not of the save). */
export function setFrontDoor(which) {
  try {
    localStorage.setItem(KEY, which === "map" ? "map" : "world");
  } catch {}
}

/** True while the 3D world is the front door (deep links then open places over it). */
export const worldIsHome = () => frontDoor() === "world";

/** The route that "back to the world" means right now ("world" or "map": nav.js go()). */
export const homeHash = () => (worldIsHome() ? "world" : "map");

/**
 * Who reads the gamepad. While the 3D world has the controls, `owner()` is true and
 * the 2D game's focus-walking pad (engine/input.js) stands aside.
 */
const NONE = [];
export const padOwner = {
  owner: null,
  taken() {
    try {
      return Boolean(this.owner?.());
    } catch {
      return false;
    }
  },
  read() {
    try {
      return navigator.getGamepads?.() ?? NONE;
    } catch {
      return NONE;
    }
  },
};
