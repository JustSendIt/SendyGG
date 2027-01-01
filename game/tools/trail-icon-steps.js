// playtest.mjs steps that draw a wardrobe trail's 128 px icon from the trail's own shapes (js/meta/social/trails.js's
// atlas): its pieces along a rising arc, small to big, as the Season Hall trail icons are drawn. Returns
// { "<typeId>": "data:image/png;base64,…" }; write each to game/public/img/wardrobe/<typeId>.png, e.g.
//   node game/tools/playtest.mjs --url <origin>/ --script game/tools/trail-icon-steps.js > out.json
//   node -e 'for (const [id, u] of Object.entries(require("./out.json").result)) require("fs").writeFileSync(`game/public/img/wardrobe/${id}.png`, Buffer.from(u.split(",")[1], "base64"))'
// then node game/assets-src/wardrobe-manifest.mjs --keep.
const THREE = await import("three");
const { createTrails, CELL } = await import("/js/meta/social/trails.js");
const ICONS = {
  389: { cells: [CELL.leaf1, CELL.leaf0], colors: ["#f2c230", "#e4531c", "#f08a24", "#b8321c", "#d96a1e", "#9cc63a", "#f2a23a"] }, // Falling Leaves
  463: { cells: [CELL.firework, CELL.sparkle], colors: ["#ffc53d", "#fff3b0", "#9ee81f", "#ffffff", "#5ff0ff", "#ffc53d", "#ff8ac6"] }, // Firecracker Trail
  // the element sets' trails (contracts/sendlings/ELEMENTS.md "The element sets")
  397: { cells: [CELL.coal, CELL.dot], colors: ["#ff5a1a", "#ffc53d", "#ff8a1f", "#fff0a0", "#e0301a"] }, // Ember Trail
  408: { cells: [CELL.splash, CELL.dot], colors: ["#8fdcff", "#c8f2ff", "#1fa3c7", "#e8fbff", "#6fcbff"] }, // Droplet Trail
  419: { cells: [CELL.pebble, CELL.puff0], colors: ["#8a7560", "#b9a07e", "#6e5d4c", "#a89276", "#cdb796"] }, // Dust Trail
  430: { cells: [CELL.wisp], colors: ["#ffffff", "#d7eefc", "#e6f4ff", "#bfe0f5"] }, // Wisp Trail
  441: { cells: [CELL.bolt, CELL.streak], colors: ["#8ff3ff", "#5a7cff", "#c9a7ff", "#e8fbff"] }, // Spark Trail
  452: { cells: [CELL.crystal], colors: ["#ffffff", "#d9efff", "#bfe8ff", "#eef9ff"] }, // Snowfall Trail
};
const atlas = createTrails(new THREE.Scene(), { max: 1 }).mesh.material.uniforms.uAtlas.value.image;
const out = {};
for (const [id, { cells, colors }] of Object.entries(ICONS)) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const tile = document.createElement("canvas");
  tile.width = tile.height = 64;
  const t = tile.getContext("2d");
  const n = 7;
  for (let i = 0; i < n; i++) {
    const k = i / (n - 1), cell = cells[i % cells.length];
    // the cell, tinted (its veins keep their shade), on its own tile
    t.globalCompositeOperation = "source-over";
    t.clearRect(0, 0, 64, 64);
    t.drawImage(atlas, (cell % 8) * 64, Math.floor(cell / 8) * 64, 64, 64, 0, 0, 64, 64);
    t.globalCompositeOperation = "multiply";
    t.fillStyle = colors[i % colors.length];
    t.fillRect(0, 0, 64, 64);
    t.globalCompositeOperation = "destination-in";
    t.drawImage(atlas, (cell % 8) * 64, Math.floor(cell / 8) * 64, 64, 64, 0, 0, 64, 64);
    // along an arc from the bottom left (small) to the top right (big), each turned its own way
    const x = 14 + k * 88, y = 112 - k * 82 - Math.sin(k * Math.PI) * 16, s = 18 + k * 30;
    g.save();
    g.translate(x, y);
    g.rotate(-0.9 + i * 1.3);
    g.shadowColor = "rgba(0,0,0,0.25)";
    g.shadowBlur = 3;
    g.shadowOffsetY = 1.5;
    g.drawImage(tile, -s / 2, -s / 2, s, s);
    g.restore();
  }
  out[id] = c.toDataURL("image/png");
}
return out;
