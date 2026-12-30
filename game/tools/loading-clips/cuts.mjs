// The loading screen's clips: each one's name (public/js/meta/loading.js CLIPS says which page shows it) → the take it's cut
// from (page.js FILM.take) and the second it starts at there (the phone's from another, if there's a third), SECONDS long.
// meta/test/loading-film.test.mjs holds the three together.
export const SECONDS = 3.2;
// Each shape's two sizes, the whole and the small one (-s, for a middling line): width, height, the most it may weigh. A
// phone held upright takes three quarters of full HD: as sharp to the eye there, and light on a phone's line.
export const SIZES = {
  wide: { "": [1920, 1080, 2_000_000], "-s": [1280, 720, 700_000] },
  tall: { "": [810, 1440, 1_300_000], "-s": [540, 960, 450_000] },
};
export const CUTS = {
  // the Universe
  fly: ["fly", 0.2],
  palace: ["palace", 0.4],
  jetski: ["jetski", 0.1],
  "palace-night": ["palace-night", 0.4],
  // the games
  golf: ["golf-green", 0.5],
  "golf-tee": ["golf-tee", 1],
  tennis: ["tennis-y", 2.75],
  volleyball: ["volleyball-n", 10],
  baseball: ["baseball-p", 15.35],
  football: ["football-c", 17.4],
  basketball: ["basketball-k", 6],
  soccer: ["soccer-a", 6.2],
  hockey: ["hockey-a", 5.3],
  bowling: ["bowling-a", 17.4],
  racing: ["racing-a", 7],
  skiing: ["skiing-a", 5],
  surfing: ["surfing-d", 6.3],
  climbing: ["climbing-e", 8.6],
  skate: ["skate-mega2", 3.4],
  royale: ["royale-fall", 1.2],
  "royale-glide": ["royale-glide2", 1.3],
  arenas: ["fps-market3", 1.65],
  "arenas-port": ["fps-port", 5.9],
  colosseum: ["colosseum-b", 7.2],
  // the lands and the showcase worlds
  citadel: ["citadel3", 0.5],
  realm: ["realm", 0.6],
  sea: ["sea", 0.6],
  robinhoodworld: ["robinhoodworld", 0.8],
  arbitrumworld: ["arbitrumworld", 0.8],
};
