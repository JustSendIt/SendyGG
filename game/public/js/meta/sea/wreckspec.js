// The shipwrecks on the deep sea floor (UNIVERSE.md §4 "The sea"): where each lies, its hull's sections, the solid rock
// it makes for swimmers, and where its two treasure chests are (one on the wreck, one in its debris). Pure maths, no
// three.js: sea/wrecks.js draws them, ocean.addRock makes them solid, game/meta/sunken.json holds the chests' spots and
// game/meta/test/sunken.test.mjs checks every chest can be reached (clear of the wrecks' rock, the stadiums, and with
// open water over it).
//
// A wreck's frame: x along the ship (+x the bow), y up from the sand under its middle, z across. A section: a hull of
// length L, beam B and depth D at (dx, dz) in that frame, turned by yaw, listing by roll (rad, + to starboard), sunk
// `sink` m into the sand.
export const WORLD_C = [12, -4]; // the world's middle (the mountains' ring's): wrecks lie along the deep arc round it

/** The ships, oldest first. era: when it sank; items: the wardrobe pieces its chests hold (lib/seeds/wardrobe-catalogue.json). */
export const WRECKS = [
  {
    id: "longship",
    name: "a Viking longship",
    era: "about 900 AD",
    at: [-318, 216],
    sections: [{ kind: "longship", L: 22, B: 4.6, D: 1.7, dx: 0, dz: 0, yaw: 0, roll: 0.18, sink: 0.4 }],
    chests: [{ on: "deck", dx: -1.5, dz: 0 }, { on: "sand", dx: 4, dz: -9 }],
  },
  {
    id: "galleon",
    name: "the pirate galleon Black Doubloon",
    era: "1715",
    at: [152, -374],
    sections: [{ kind: "galleon", L: 36, B: 10, D: 7, dx: 0, dz: 0, yaw: 0, roll: -0.32, sink: 1.6 }],
    chests: [{ on: "deck", dx: -4, dz: 0 }, { on: "sand", dx: 10, dz: 13 }],
  },
  {
    id: "titanic",
    name: "the Titanic",
    era: "1912",
    at: [22, 377],
    // she broke in two: the bow ploughed in upright, the stern lies crushed and turned 600 m away (here, 30 m of debris)
    sections: [
      { kind: "titanicBow", L: 86, B: 17, D: 19, dx: -42, dz: 2, yaw: Math.PI + 0.06, roll: 0.03, sink: 3.5 },
      { kind: "titanicStern", L: 62, B: 17, D: 17, dx: 50, dz: -6, yaw: 3.1, roll: -0.22, sink: 4 },
    ],
    chests: [{ on: "deck", dx: -62, dz: 0, section: 0 }, { on: "sand", dx: 5, dz: 8 }],
  },
  {
    id: "sub",
    name: "a WWII submarine",
    era: "1943",
    at: [292, -324],
    sections: [{ kind: "sub", L: 62, B: 6.8, D: 6.8, dx: 0, dz: 0, yaw: 0, roll: 0.12, sink: 1.2 }],
    chests: [{ on: "deck", dx: 14, dz: 0 }, { on: "sand", dx: -12, dz: 10 }],
  },
  {
    id: "battleship",
    name: "a WWII battleship",
    era: "1944",
    at: [282, 276],
    sections: [{ kind: "battleship", L: 118, B: 20, D: 11, dx: 0, dz: 0, yaw: 0, roll: -0.12, sink: 2.5 }],
    chests: [{ on: "deck", dx: 40, dz: 0 }, { on: "sand", dx: -20, dz: 18 }],
  },
];
export const WRECK_BY_ID = Object.fromEntries(WRECKS.map((w) => [w.id, w]));

/** A wreck's heading (rad, its +x in the world): along the deep arc, the tangent to the ring round the world's middle. */
export const headingOf = (w) => Math.atan2(w.at[1] - WORLD_C[1], w.at[0] - WORLD_C[0]) + Math.PI / 2;
/** A point in a wreck's frame (along, across) → the world's [x, z]. */
export function toWorld(w, dx, dz) {
  const h = headingOf(w), c = Math.cos(h), s = Math.sin(h);
  return [w.at[0] + dx * c - dz * s, w.at[1] + dx * s + dz * c];
}
/** How high a section's deck's middle stands over the sand under the wreck (listing about its keel, sunk in the sand). */
export const deckOf = (sec) => sec.D * 0.97 * Math.cos(sec.roll) - sec.sink;
/** Where the deck's middle has moved across (the wreck's frame), listing about the keel: [along, across]. */
const deckShift = (sec) => {
  const o = sec.D * 0.97 * Math.sin(sec.roll);
  return [-Math.sin(sec.yaw) * o, Math.cos(sec.yaw) * o];
};

/**
 * The wreck's solid rock for swimmers (ocean.addRock's cylinders): circles of the beam along each section, from under
 * the sand to its deck. bed: the sand's height at the wreck's middle.
 */
export function rocksOf(w, bed) {
  const out = [];
  for (const sec of w.sections) {
    const r = sec.B * 0.42, n = Math.max(2, Math.ceil(sec.L / (r * 1.2))), top = bed + deckOf(sec) - 0.4;
    const c = Math.cos(sec.yaw), s = Math.sin(sec.yaw);
    for (let i = 0; i < n; i++) {
      // (a finer hull's ends are narrower: the circles shrink to the bow and stern)
      const u = (i + 0.5) / n - 0.5, along = u * (sec.L - r);
      const [x, z] = toWorld(w, sec.dx + along * c, sec.dz + along * s);
      out.push({ x, z, r: r * (1 - 0.45 * Math.max(0, Math.abs(u) * 2 - 0.55)), y0: bed - 3, y1: top });
    }
  }
  return out;
}

/** The wreck's chests: { x, z, on, y (given the sand's height there: bedAt(x, z)) }; a deck chest stands on the deck. */
export function chestsOf(w, bedAt) {
  const bed = bedAt(w.at[0], w.at[1]);
  return w.chests.map((c) => {
    const sec = w.sections[c.section ?? 0];
    if (c.on !== "deck") {
      const [x, z] = toWorld(w, c.dx, c.dz);
      return { x, z, on: c.on, y: bedAt(x, z) };
    }
    const [sa, sz] = deckShift(sec);
    const [x, z] = toWorld(w, c.dx + sa, c.dz + sz);
    return { x, z, on: c.on, y: bed + deckOf(sec) };
  });
}
