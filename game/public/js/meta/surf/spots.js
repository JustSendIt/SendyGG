// The surf breaks round Sendy Beach (UNIVERSE.md §4 "Surfing"): pure data (no three.js, no DOM), so surf/index.js, the
// beach's layout (beach/layout.js keeps its things clear of them) and the tests all read the same list.
//
// One break in each section of Sendy Beach's shore (angles round the world's middle, from +x toward +z), each its
// own kind (wave.js TYPES), the giants where the open water runs deepest and furthest out (clear of Send Sports' stadium
// islands and the jet ski course; the Send Sky Circuit's deck stands high over the swell, its piers in it like a pier's)
export const SPOTS = [
  { deg: 15, type: "giant", kind: "aframe", name: "Summit Giants" },
  { deg: 45, type: "point", kind: "right", name: "Lime Point" },
  { deg: 75, type: "rollers", kind: "aframe", name: "Neon Rollers", S0: 96 },
  { deg: 105, type: "beach", kind: "aframe", name: "Diamond Peak", S0: 92, size: [1.2, 1.9] },
  { deg: 135, type: "giant", kind: "right", name: "Glacier Giants" },
  { deg: 165, type: "slab", kind: "left", name: "Comet Slab", S0: 135 },
  { deg: 195, type: "reef", kind: "right", name: "Comet Reef", S0: 145 },
  { deg: 225, type: "point", kind: "right", name: "Send Rights" },
  { deg: 255, type: "beach", kind: "aframe", name: "Sunset Peaks" },
  { deg: 285, type: "reef", kind: "left", name: "Moon Lefts" },
  { deg: 315, type: "slab", kind: "right", name: "Shred Slab" },
  { deg: 345, type: "point", kind: "left", name: "Neon Cove" },
];
