/**
 * The code a page always asks for a little after it has started (an import() in its code), by the page's word: it's in the
 * list the page goes out with (gate/pages.mjs), after what it starts with, so it's there by the time it's asked for.
 * Something left out here only comes later; something too much is a download for nothing (gate/test/pages.test.mjs: every
 * file here is one, and one its page asks for).
 */
const WORLD = ["/js/meta/loading.js", "/js/engine/music.js", "/js/meta/world.js"];
/** The world's parts, in the order they come in (world.js mount, its last part). (Christmas isn't here: it's a month a year.) */
const PARTS = ["ocean.js", "jetski.js", "skyworld.js", "social/index.js", "sendlings/hud.js", "loops.js", "ski/index.js", "circuit/index.js", "beach/index.js", "surf/index.js", "finds.js", "sports/index.js", "skate/island.js"].map((f) => `/js/meta/${f}`);
/** A land's own (land/<its word>.js and what that puts into it), then what every land has. */
const land = (word, install) => [...WORLD, `/js/meta/land/${word}.js`, `/js/meta/${install}.js`, "/js/meta/skyworld.js", "/js/meta/social/npcs.js", "/js/meta/sendlings/hud.js"];

export const LATER = {
  "": WORLD,
  world: [...WORLD, "/js/engine/art/layout.js", ...PARTS],
  royale: land("royale", "royale/install"),
  arenas: land("arenas", "royale/arena-install"),
  skate: land("skate", "skate/install"),
  colosseum: land("colosseum", "colosseum/install"),
};
