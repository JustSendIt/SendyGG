// The house style's finishes, one table for every room in every world: the Universe's buildings and the ski lodges
// (rooms-in.js), the Sendlands' rooms (land/rooms-3d.js) and the Kingdom's (realm/areas/art.js), the last two through
// land/house-shell.js. Each archetype's floor (boards, tiles, stone, concrete or carpet, in two shades), its walls, its
// wainscot and its trim.
export const FINISH = {
  hall: { floor: "boards", f: ["#9a7350", "#8a6646"], wall: "#f1ece2", wains: "#c9b79c", trim: "#ffffff" },
  market: { floor: "tiles", f: ["#e8e0d0", "#c9bda6"], wall: "#f4efe4", wains: "#b89b74", trim: "#ffffff" },
  vault: { floor: "stone", f: ["#bdb7ad", "#a9a297"], wall: "#e9e4da", wains: "#8f8678", trim: "#d9b65a" },
  workshop: { floor: "concrete", f: ["#9a9a96", "#8d8d89"], wall: "#e6e2da", wains: "#7d7466", trim: "#cfcfcf" },
  arcade: { floor: "carpet", f: ["#2b2440", "#35294f"], wall: "#2f2a44", wains: "#221d36", trim: "#9fe0ff" },
  greenhouse: { floor: "tiles", f: ["#b98d63", "#a87b53"], wall: "#eef3e6", wains: "#8aa070", trim: "#ffffff" },
  observatory: { floor: "boards", f: ["#5b4a3c", "#4f4034"], wall: "#e3e6f0", wains: "#3c4260", trim: "#d9b65a" },
  barracks: { floor: "stone", f: ["#a99f91", "#978d80"], wall: "#e8e0d2", wains: "#7a6750", trim: "#bfa77a" },
  studio: { floor: "boards", f: ["#d8c4a6", "#c9b392"], wall: "#f7f2ee", wains: "#e2d6cf", trim: "#ffffff" },
  lodge: { floor: "boards", f: ["#a67c55", "#97704c"], wall: "#f5f0e6", wains: "#a47c54", trim: "#ffffff" }, // (the ski lodges and gear huts: rooms-in.js house())
};
