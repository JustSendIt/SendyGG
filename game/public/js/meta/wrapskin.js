// The Vehicle wraps' skins (js/meta/wrap.js puts them on the vehicles): each a seamless tile drawn on a 2D canvas. Pure:
// no three.js, so the wardrobe's icon (game/tools/wrap-icon.mjs) draws from the same code.
//
//   WRAPS                     the skins by key (a wardrobe manifest item's `wrap`)
//   skinOf(key)               a skin of WRAPS, or a plain one for a wrap with none of its own (a Workshop-built one)
//   drawSkin(ctx, key, size)  skin `key`'s tile at size × size (it repeats both ways)
//   drawIcon(ctx, key)        its 128 px wardrobe icon: a wheel wearing the skin

/** The skins. `scale`: pattern tiles per metre of the vehicle; `paint`: which painter draws it (its key by default). */
export const WRAPS = {
  // Sendmas (gift 1: earned by opening all 25 presents, Dec 1–25): evergreen with candy-cane bands, snowflakes and gold stars
  sendmas: { name: "Sendmas Wrap", scale: 0.9, ground: "#0f5c3a", bands: ["#d7263d", "#fbfbf6", "#d7263d"], flake: "#fbfbf6", star: "#ffc93c" },
  // the New Year Hunt's (January 2027, day 10): a midnight sky full of fireworks, each in its own colors, over a gold
  // skyline with its windows lit
  fireworks: { name: "Fireworks Night Wrap", scale: 0.7, ground: "#0d0a26", glow: "#2a1a6a", star: "#f4f6f0", bursts: [["#ffc53d", "#fff3b0"], ["#9ee81f", "#e9ffb0"], ["#5ff0ff", "#e8fbff"], ["#ff7ab8", "#ffe3f1"], ["#a45cff", "#e6d4ff"], ["#f4f6f0", "#ffc53d"]], city: "#1a1440", lit: "#ffc53d" },
  // the backdrops that became wraps (2026-12-02), each in its picture's pattern and colours: Launch Day's starry navy
  // sky, rockets on smoke and bunting; Snowy Night's trees on snow under a moon; Northern Lights' aurora over peaks
  launch: { name: "Launch Day", scale: 0.8, ground: "#1b2754", star: "#ffd84d", flags: ["#ff5fa2", "#ffd84d", "#45d4ff", "#9ee81f", "#ff8a3d"], body: "#f4f6f0", nose: "#e8344e", glass: "#45d4ff", smoke: "#e9ecf5" },
  snowynight: { name: "Snowy Night", scale: 0.8, ground: "#1e2b5e", snow: "#f4f6fb", tree: "#2f9e57", tree2: "#1f7a43", trunk: "#7a4b2a", star: "#ffd84d", balls: ["#e8344e", "#45d4ff", "#ffd84d", "#ff5fa2"], moon: "#fff3b0" },
  aurora: { name: "Northern Lights", scale: 0.7, ground: "#151a3d", lights: ["#3ff08a", "#ff4fd8", "#44e0ff"], peak: "#b7a6ec", peak2: "#8f7fd0", snow: "#f4f6fb", pine: "#1f6b4f", star: "#f4f6fb" },
  // map finds (game/meta/finds.json), each its place's: the Sky Circuit's finish flag with neon racing stripes, Holo
  // Moon's shimmer with moons, the Quadlands' mud with tyre tracks
  checkered: { name: "Checkered Flag", scale: 0.9, ground: "#f4f6f0", check: "#141a12", stripes: ["#9ee81f", "#ff2bd6"] },
  holomoon: { name: "Holo Moon", scale: 0.7, ground: "#2a1f6b", shimmer: ["#7b5cff", "#38d9ff", "#ff6ad5", "#7b5cff"], moon: "#fff6c8", star: "#ffffff" },
  mud: { name: "Mud Splatter", scale: 0.9, ground: "#c9a26b", mud: ["#7a4f2a", "#5a3218", "#9a6a3a"], track: "#3f2a16" },
  // the element sets' wraps (contracts/sendlings/ELEMENTS.md "The element sets"), each its element as it really looks:
  // flames licking up from a red-hot base; rolling waves with foam; rock strata with crystal flecks; sky with streaming
  // wind and cloud; a storm sky split by bolts; glacier ice with blue cracks and frost
  blaze: { name: "Blaze Wrap", scale: 0.8, ground: "#3a0d05", flame: ["#7a1d06", "#ff5a1a", "#ffc53d", "#fff6d6"], ember: "#ffc53d" },
  waves: { name: "Wave Wrap", scale: 0.7, ground: "#0b4f6c", sea: ["#0b4f6c", "#127a9b", "#1fa3c7", "#5fd0ef"], foam: "#e8fbff" },
  bedrock: { name: "Bedrock Wrap", scale: 0.8, ground: "#5d5148", strata: ["#3b342d", "#8a7560", "#6e5d4c", "#a89276", "#5d5148"], fleck: "#f3c969", quartz: "#f6efe2" },
  skyline: { name: "Skyline Wrap", scale: 0.6, ground: "#8fb7d6", sky: ["#8fb7d6", "#b6d4ea", "#d7eefc"], cloud: "#ffffff", wind: "#f4fbff" },
  thunderbolt: { name: "Thunderbolt Wrap", scale: 0.8, ground: "#1c2038", cloud: ["#262b45", "#30365a"], bolt: "#8ff3ff", core: "#ffffff", glow: "#5a7cff" },
  glacier: { name: "Glacier Wrap", scale: 0.7, ground: "#cfeeff", ice: ["#e9f8ff", "#bfe4f7", "#9fdcff"], crack: "#2b5f8a", frost: "#ffffff" },
};

// --- the skin's tile ----------------------------------------------------------------------------------------------
const mod = (a, n) => ((a % n) + n) % n;
/** A small seeded random (the same marks every time for a key). */
function rand(seed) {
  let a = 0;
  for (const ch of String(seed)) a = (a * 31 + ch.charCodeAt(0)) | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Draws `fn(x, y)` at (x, y) and again across every edge of a size × size tile, so a mark on an edge tiles cleanly. */
const tiled = (size, x, y, fn) => {
  for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) fn(x + ox, y + oy);
};
function starShape(ctx, x, y, r, points = 5, inner = 0.45) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? r * inner : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}
function flakeShape(ctx, x, y, r, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, r * 0.16);
  ctx.lineCap = "round";
  for (let a = 0; a < 6; a++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r);
    ctx.moveTo(0, -r * 0.55);
    ctx.lineTo(r * 0.28, -r * 0.8);
    ctx.moveTo(0, -r * 0.55);
    ctx.lineTo(-r * 0.28, -r * 0.8);
    ctx.stroke();
  }
  ctx.restore();
}
function moonShape(ctx, x, y, r, color, ground) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = ground;
  ctx.beginPath();
  ctx.arc(x + r * 0.45, y - r * 0.2, r * 0.85, 0, Math.PI * 2);
  ctx.fill();
}
/** Small stars and dots scattered over the tile (seeded by `key`), kept off the rows in `skip` ([y0, y1] pairs). */
function sky(ctx, size, key, color, n, skip = []) {
  const r = rand(key), k = size / 512;
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const x = r() * size, y = r() * size, big = r() < 0.3;
    if (skip.some(([a, b]) => y > a * k && y < b * k)) continue;
    tiled(size, x, y, (a, b) => {
      if (big) starShape(ctx, a, b, (5 + r() * 0) * k, 5);
      else (ctx.beginPath(), ctx.arc(a, b, 1.6 * k, 0, Math.PI * 2));
      ctx.fill();
    });
  }
}

const PAINT = {
  sendmas(ctx, size, W) {
    const k = size / 512;
    // candy-cane bands across the diagonal, every 128 px of the tile (x + y), three stripes of 12 px each
    const img = ctx.getImageData(0, 0, size, size), d = img.data;
    const cols = W.bands.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255));
    const period = 128 * k, stripe = 12 * k;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const b = Math.floor(mod(x + y, period) / stripe);
        if (b >= cols.length) continue;
        const c = cols[b], i = (y * size + x) * 4;
        (d[i] = c[0] * 255), (d[i + 1] = c[1] * 255), (d[i + 2] = c[2] * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    // snowflakes and stars in the evergreen between the bands (the green runs from x + y = 36 to 128 in each period)
    for (const [x, y, r] of [[60, 22, 15], [188, 22, 11], [316, 22, 15], [444, 22, 11], [124, 214, 13], [252, 214, 15], [380, 214, 13], [508, 214, 11], [60, 406, 13], [188, 406, 11], [316, 406, 13], [444, 406, 11]]) tiled(size, x * k, y * k, (a, b) => flakeShape(ctx, a, b, r * k, W.flake));
    ctx.fillStyle = W.star;
    for (const [x, y, r] of [[30, 180, 8], [158, 180, 7], [286, 180, 8], [414, 180, 7], [94, 372, 7], [222, 372, 8], [350, 372, 7], [478, 372, 8]]) tiled(size, x * k, y * k, (a, b) => (starShape(ctx, a, b, r * k), ctx.fill()));
  },
  launch(ctx, size, W) {
    const k = size / 512;
    sky(ctx, size, "launch", W.star, 70, [[24, 80], [280, 336]]);
    // two rows of bunting: a string across the tile and a flag every 32 px, the colours in turn
    for (const row of [30, 286]) {
      ctx.strokeStyle = "#f4f6f0";
      ctx.lineWidth = 2 * k;
      ctx.beginPath();
      for (let x = 0; x <= 512; x += 8) ctx.lineTo(x * k, (row + 6 * Math.sin((x / 512) * Math.PI * 4)) * k);
      ctx.stroke();
      for (let i = 0; i < 16; i++) {
        const x = (i * 32 + 4) * k, y = (row + 6 * Math.sin(((i * 32 + 16) / 512) * Math.PI * 4)) * k;
        ctx.fillStyle = W.flags[i % W.flags.length];
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 24 * k, y);
        ctx.lineTo(x + 12 * k, y + 28 * k);
        ctx.closePath();
        ctx.fill();
      }
    }
    tiled(size, 440 * k, 160 * k, (a, b) => moonShape(ctx, a, b, 22 * k, W.star, W.ground));
    // rockets climbing to the right on a trail of smoke
    const rocket = (x, y, s) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 5);
      ctx.scale(s * k, s * k);
      ctx.fillStyle = W.smoke;
      for (const [dx, dy, r] of [[0, 40, 10], [-8, 56, 12], [6, 70, 13], [-4, 88, 15], [8, 104, 13]]) (ctx.beginPath(), ctx.arc(dx, dy, r, 0, Math.PI * 2), ctx.fill());
      ctx.fillStyle = "#ffb13d";
      ctx.beginPath();
      ctx.moveTo(-7, 24);
      ctx.lineTo(0, 44);
      ctx.lineTo(7, 24);
      ctx.fill();
      ctx.fillStyle = W.nose;
      ctx.beginPath();
      ctx.moveTo(-10, 14);
      ctx.lineTo(-18, 28);
      ctx.lineTo(-8, 24);
      ctx.moveTo(10, 14);
      ctx.lineTo(18, 28);
      ctx.lineTo(8, 24);
      ctx.fill();
      ctx.fillStyle = W.body;
      ctx.beginPath();
      ctx.ellipse(0, 0, 10, 26, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = W.nose;
      ctx.beginPath();
      ctx.moveTo(-8.5, -14);
      ctx.quadraticCurveTo(0, -36, 8.5, -14);
      ctx.fill();
      ctx.fillStyle = W.glass;
      ctx.beginPath();
      ctx.arc(0, -2, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    for (const [x, y, s] of [[130, 170, 1.15], [330, 430, 1], [470, 380, 0.7]]) tiled(size, x * k, y * k, (a, b) => rocket(a, b, s));
  },
  snowynight(ctx, size, W) {
    const k = size / 512;
    for (const [x, y, r] of [[40, 40, 7], [150, 110, 5], [260, 30, 6], [330, 120, 8], [470, 210, 6], [90, 230, 5], [210, 200, 7], [380, 250, 5], [30, 440, 6], [150, 470, 7], [280, 450, 5], [420, 480, 6]]) tiled(size, x * k, y * k, (a, b) => flakeShape(ctx, a, b, r * k, W.snow));
    sky(ctx, size, "snowynight", W.snow, 40, [[300, 420]]);
    tiled(size, 430 * k, 80 * k, (a, b) => moonShape(ctx, a, b, 24 * k, W.moon, W.ground));
    // a band of snow, its top in soft drifts, with trees standing on it
    ctx.fillStyle = W.snow;
    ctx.fillRect(0, 372 * k, size, 44 * k);
    for (let x = 0; x <= 512; x += 32) (ctx.beginPath(), ctx.arc(x * k, 376 * k, (14 + 6 * Math.sin(x)) * k, 0, Math.PI * 2), ctx.fill());
    const tree = (x, s, n) => {
      const base = 380 * k;
      ctx.fillStyle = W.trunk;
      ctx.fillRect(x - 5 * s * k, base - 10 * s * k, 10 * s * k, 14 * s * k);
      for (let i = 0; i < 3; i++) {
        const w = (34 - i * 8) * s * k, y0 = base - (8 + i * 22) * s * k;
        ctx.fillStyle = i % 2 ? W.tree2 : W.tree;
        ctx.beginPath();
        ctx.moveTo(x - w, y0);
        ctx.lineTo(x, y0 - 36 * s * k);
        ctx.lineTo(x + w, y0);
        ctx.closePath();
        ctx.fill();
      }
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = W.balls[i % W.balls.length];
        const bx = x + ((i % 3) - 1) * 12 * s * k, by = base - (18 + Math.floor(i / 3) * 20 + (i % 2) * 6) * s * k;
        (ctx.beginPath(), ctx.arc(bx, by, 3.2 * s * k, 0, Math.PI * 2), ctx.fill());
      }
      ctx.fillStyle = W.star;
      starShape(ctx, x, base - 86 * s * k, 9 * s * k);
      ctx.fill();
    };
    for (const [x, s, n] of [[64, 1.25, 6], [176, 0.8, 3], [300, 1.05, 5], [420, 0.85, 3], [490, 0.6, 2]]) tiled(size, x * k, 0, (a, b) => b === 0 && tree(a, s, n));
  },
  aurora(ctx, size, W) {
    const k = size / 512;
    sky(ctx, size, "aurora", W.star, 50, [[60, 230], [280, 512]]);
    // the lights: three ribbons waving across the tile (a whole number of waves, so the tile repeats)
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.lineCap = "round";
    W.lights.forEach((c, i) => {
      ctx.strokeStyle = c;
      ctx.shadowColor = c;
      ctx.shadowBlur = 18 * k;
      ctx.lineWidth = (20 - i * 3) * k;
      ctx.beginPath();
      for (let x = -8; x <= 520; x += 4) ctx.lineTo(x * k, (100 + i * 42 + 22 * Math.sin((x / 512) * Math.PI * 2 * (i + 1) + i)) * k);
      ctx.stroke();
    });
    ctx.restore();
    // snowy peaks along the bottom half, then a snow line with small pines
    const peaks = [[0, 150], [96, 110], [190, 160], [290, 100], [390, 140], [512, 150]];
    for (const [x, h] of peaks) {
      tiled(size, x * k, 0, (px, py) => {
        if (py !== 0) return;
        const base = 420 * k, top = base - h * k, w = h * 0.9 * k;
        ctx.fillStyle = x % 2 ? W.peak2 : W.peak;
        ctx.beginPath();
        ctx.moveTo(px - w, base);
        ctx.lineTo(px, top);
        ctx.lineTo(px + w, base);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = W.snow;
        ctx.beginPath();
        ctx.moveTo(px - w * 0.3, top + h * 0.3 * k);
        ctx.lineTo(px, top);
        ctx.lineTo(px + w * 0.3, top + h * 0.3 * k);
        ctx.lineTo(px + w * 0.1, top + h * 0.24 * k);
        ctx.lineTo(px - w * 0.08, top + h * 0.33 * k);
        ctx.closePath();
        ctx.fill();
      });
    }
    ctx.fillStyle = W.snow;
    ctx.fillRect(0, 418 * k, size, 40 * k);
    for (let x = 0; x <= 512; x += 32) (ctx.beginPath(), ctx.arc(x * k, 420 * k, 10 * k, 0, Math.PI * 2), ctx.fill());
    ctx.fillStyle = W.pine;
    for (let x = 16; x < 512; x += 48) {
      ctx.beginPath();
      ctx.moveTo((x - 9) * k, 426 * k);
      ctx.lineTo(x * k, 398 * k);
      ctx.lineTo((x + 9) * k, 426 * k);
      ctx.closePath();
      ctx.fill();
    }
  },
  checkered(ctx, size, W) {
    const k = size / 512, sq = 32 * k;
    ctx.fillStyle = W.check;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if ((x + y) % 2) ctx.fillRect(x * sq, y * sq, sq, sq);
    // two racing stripes down the middle of the tile, each in two colours
    for (const [x0, i] of [[192, 0], [288, 1]]) {
      ctx.fillStyle = W.stripes[i];
      ctx.fillRect(x0 * k, 0, 32 * k, size);
      ctx.fillStyle = W.stripes[1 - i];
      ctx.fillRect((x0 + 12) * k, 0, 8 * k, size);
    }
  },
  holomoon(ctx, size, W) {
    const k = size / 512;
    // a shimmer that runs round the tile in bands (a whole number of waves each way, so it repeats)
    const img = ctx.getImageData(0, 0, size, size), d = img.data;
    const cols = W.shimmer.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x + y) / size + 0.12 * Math.sin((x / size) * Math.PI * 4) + 0.08 * Math.sin((y / size) * Math.PI * 2);
        const t = mod(u * 1.5, 1) * (cols.length - 1), i0 = Math.floor(t), f = t - i0, a = cols[i0], b = cols[Math.min(i0 + 1, cols.length - 1)], o = (y * size + x) * 4;
        for (let c = 0; c < 3; c++) d[o + c] = a[c] + (b[c] - a[c]) * f;
      }
    }
    ctx.putImageData(img, 0, 0);
    sky(ctx, size, "holomoon", W.star, 60);
    ctx.save();
    ctx.globalAlpha = 0.9;
    for (const [x, y, r] of [[110, 120, 30], [380, 300, 24], [250, 450, 18], [470, 70, 14]]) {
      tiled(size, x * k, y * k, (a, b) => {
        ctx.fillStyle = W.moon;
        ctx.shadowColor = W.moon;
        ctx.shadowBlur = 14 * k;
        ctx.beginPath();
        ctx.arc(a, b, r * k, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = "rgba(42,31,107,0.25)";
        for (const [cx, cy, cr] of [[-0.3, -0.2, 0.22], [0.25, 0.15, 0.16], [-0.05, 0.35, 0.12]]) (ctx.beginPath(), ctx.arc(a + cx * r * k, b + cy * r * k, cr * r * k, 0, Math.PI * 2), ctx.fill());
      });
    }
    ctx.restore();
  },
  mud(ctx, size, W) {
    const k = size / 512, r = rand("mud");
    // tyre tracks across the tile, then splats of mud thrown up over them
    ctx.fillStyle = W.track;
    for (const y0 of [96, 352]) for (let x = 0; x < 512; x += 24) (ctx.fillRect(x * k, y0 * k, 14 * k, 10 * k), ctx.fillRect((x + 6) * k, (y0 + 22) * k, 14 * k, 10 * k));
    for (let i = 0; i < 26; i++) {
      const x = r() * size, y = r() * size, rr = (8 + r() * 26) * k, c = W.mud[i % W.mud.length];
      const drops = Array.from({ length: 6 }, () => [r() * Math.PI * 2, rr * (1.2 + r() * 1.3), rr * (0.12 + r() * 0.25)]);
      tiled(size, x, y, (a, b) => {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(a, b, rr, 0, Math.PI * 2);
        ctx.fill();
        for (const [ang, dist, dr] of drops) (ctx.beginPath(), ctx.arc(a + Math.cos(ang) * dist, b + Math.sin(ang) * dist, dr, 0, Math.PI * 2), ctx.fill());
      });
    }
  },
  blaze(ctx, size, W) {
    const k = size / 512, r = rand("blaze");
    // rows of flame tongues licking up, each from red at the root through orange to a yellow-white tip, embers above
    for (let row = 0; row < 4; row++) {
      const y0 = (row + 1) * 128 * k;
      for (let i = 0; i < 9; i++) {
        const x = ((i + (row % 2) * 0.5) / 9) * size, h = (70 + r() * 50) * k, w = (22 + r() * 14) * k;
        W.flame.forEach((c, j) => {
          const f = 1 - j * 0.22;
          tiled(size, x, y0, (a, b) => {
            ctx.fillStyle = c;
            ctx.beginPath();
            ctx.moveTo(a - w * f, b);
            ctx.bezierCurveTo(a - w * f, b - h * f * 0.5, a + w * f * 0.3, b - h * f * 0.6, a + w * 0.1, b - h * f);
            ctx.bezierCurveTo(a + w * f * 0.2, b - h * f * 0.5, a + w * f, b - h * f * 0.4, a + w * f, b);
            ctx.closePath();
            ctx.fill();
          });
        });
      }
    }
    ctx.fillStyle = W.ember;
    for (let i = 0; i < 40; i++) tiled(size, r() * size, r() * size, (a, b) => ctx.fillRect(a, b, 3 * k, 3 * k));
  },
  fireworks(ctx, size, W) {
    const k = size / 512, r = rand("fireworks");
    // a glow low in the sky, stars, and a small skyline along the foot of the tile, its windows lit
    for (const y of [0, 512]) {
      const g = ctx.createLinearGradient(0, (y - 170) * k, 0, y * k);
      g.addColorStop(0, "rgba(42,26,106,0)");
      g.addColorStop(1, W.glow);
      ctx.fillStyle = g;
      ctx.fillRect(0, (y - 170) * k, size, 170 * k);
    }
    sky(ctx, size, "fireworks", W.star, 46, [[430, 512]]);
    for (let x = 0, i = 0; x < 512; i++) {
      const w = Math.min(512 - x, 26 + Math.floor(r() * 26)), h = 34 + r() * 46;
      ctx.fillStyle = W.city;
      ctx.fillRect(x * k, (512 - h) * k, w * k, h * k);
      ctx.fillStyle = W.lit;
      for (let wy = 512 - h + 8; wy < 506; wy += 12) for (let wx = x + 6; wx < x + w - 6; wx += 10) if (r() < 0.5) ctx.fillRect(wx * k, wy * k, 4 * k, 5 * k);
      x += w;
    }
    // the fireworks: rays curving down a little at their ends, each tipped with a spark, a bright heart
    const at = [[110, 110, 92], [330, 78, 74], [232, 236, 104], [440, 226, 86], [64, 300, 70], [356, 366, 78]];
    at.forEach(([bx, by, R], i) => {
      const [c, core] = W.bursts[i % W.bursts.length], n = 16 + (i % 3) * 4;
      tiled(size, bx * k, by * k, (a, b) => {
        ctx.lineCap = "round";
        for (let j = 0; j < n; j++) {
          const t = (j / n) * Math.PI * 2 + i, L = R * (j % 2 ? 1 : 0.68) * k, ex = a + Math.cos(t) * L, ey = b + Math.sin(t) * L + 0.1 * L;
          ctx.strokeStyle = c;
          ctx.lineWidth = (j % 2 ? 4 : 3) * k;
          ctx.beginPath();
          ctx.moveTo(a + Math.cos(t) * L * 0.24, b + Math.sin(t) * L * 0.24);
          ctx.quadraticCurveTo(a + Math.cos(t) * L * 0.7, b + Math.sin(t) * L * 0.66, ex, ey);
          ctx.stroke();
          ctx.fillStyle = core;
          ctx.beginPath();
          ctx.arc(ex, ey, (j % 2 ? 5.5 : 4) * k, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = core;
        starShape(ctx, a, b, 13 * k, 8, 0.5);
        ctx.fill();
      });
    });
  },
  waves(ctx, size, W) {
    const k = size / 512;
    // bands of rolling waves, darker deep down, each crest edged with foam (whole waves across the tile, so it repeats)
    for (let row = 0; row < 8; row++) {
      const y0 = row * 64 * k, c = W.sea[row % W.sea.length];
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.moveTo(0, y0 + 64 * k);
      for (let x = 0; x <= 512; x += 8) ctx.lineTo(x * k, y0 + (24 + Math.sin(((x + row * 64) / 512) * Math.PI * 8) * 14) * k);
      ctx.lineTo(size, y0 + 64 * k);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = W.foam;
      ctx.lineWidth = 4 * k;
      ctx.beginPath();
      for (let x = 0; x <= 512; x += 8) ctx.lineTo(x * k, y0 + (24 + Math.sin(((x + row * 64) / 512) * Math.PI * 8) * 14) * k);
      ctx.stroke();
    }
  },
  bedrock(ctx, size, W) {
    const k = size / 512, r = rand("bedrock");
    // wavy strata of rock, then flecks of gold and points of quartz in them
    let y = 0;
    for (let i = 0; y < 512; i++) {
      const h = 28 + r() * 40, amp = 4 + r() * 8, ph = r() * Math.PI * 2;
      ctx.fillStyle = W.strata[i % W.strata.length];
      ctx.beginPath();
      ctx.moveTo(0, size);
      for (let x = 0; x <= 512; x += 8) ctx.lineTo(x * k, (y + Math.sin((x / 512) * Math.PI * 4 + ph) * amp) * k);
      ctx.lineTo(size, size);
      ctx.closePath();
      ctx.fill();
      y += h;
    }
    for (let i = 0; i < 30; i++) {
      const x = r() * size, yy = r() * size, gold = i % 3 === 0, rr = (gold ? 3 : 7) * k;
      tiled(size, x, yy, (a, b) => {
        ctx.fillStyle = gold ? W.fleck : W.quartz;
        ctx.beginPath();
        ctx.moveTo(a, b - rr * 1.6);
        ctx.lineTo(a + rr, b);
        ctx.lineTo(a, b + rr * 0.6);
        ctx.lineTo(a - rr, b);
        ctx.closePath();
        ctx.fill();
      });
    }
  },
  skyline(ctx, size, W) {
    const k = size / 512, r = rand("skyline");
    // soft bands of sky, puffs of cloud, and long streaks of wind curling across them
    W.sky.forEach((c, i) => ((ctx.fillStyle = c), ctx.fillRect(0, ((i * 512) / W.sky.length) * k, size, (512 / W.sky.length) * k)));
    for (let i = 0; i < 8; i++) {
      const x = r() * size, y = r() * size, n = 4 + Math.floor(r() * 3);
      const puffs = Array.from({ length: n }, (_, j) => [(j - n / 2) * 22 * k, (r() - 0.5) * 10 * k, (16 + r() * 14) * k]);
      tiled(size, x, y, (a, b) => {
        ctx.fillStyle = W.cloud;
        for (const [dx, dy, rr] of puffs) (ctx.beginPath(), ctx.arc(a + dx, b + dy, rr, 0, Math.PI * 2), ctx.fill());
      });
    }
    ctx.strokeStyle = W.wind;
    ctx.lineWidth = 3 * k;
    ctx.lineCap = "round";
    for (let i = 0; i < 10; i++) {
      const y = r() * size, x = r() * size;
      tiled(size, x, y, (a, b) => {
        ctx.beginPath();
        ctx.moveTo(a - 80 * k, b);
        ctx.bezierCurveTo(a - 30 * k, b - 12 * k, a + 10 * k, b + 12 * k, a + 50 * k, b);
        ctx.arc(a + 50 * k, b - 10 * k, 10 * k, Math.PI / 2, -Math.PI / 2, true);
        ctx.stroke();
      });
    }
  },
  thunderbolt(ctx, size, W) {
    const k = size / 512, r = rand("thunderbolt");
    // a storm sky of rolling cloud, split by jagged bolts with a white-hot core and a blue glow
    for (let i = 0; i < 18; i++) {
      const x = r() * size, y = r() * size, rr = (40 + r() * 50) * k;
      tiled(size, x, y, (a, b) => ((ctx.fillStyle = W.cloud[i % 2]), ctx.beginPath(), ctx.arc(a, b, rr, 0, Math.PI * 2), ctx.fill()));
    }
    for (let i = 0; i < 5; i++) {
      const x0 = r() * size, pts = [[0, 0]];
      for (let j = 1; j <= 8; j++) pts.push([(r() - 0.5) * 60 * k, (j * 64) * k]);
      for (const [lw, c] of [[14 * k, W.glow], [6 * k, W.bolt], [2 * k, W.core]]) {
        ctx.strokeStyle = c;
        ctx.lineWidth = lw;
        ctx.lineJoin = "miter";
        tiled(size, x0, 0, (a, b) => {
          ctx.beginPath();
          pts.forEach(([dx, dy], j) => (j ? ctx.lineTo(a + dx, b + dy) : ctx.moveTo(a + dx, b + dy)));
          ctx.stroke();
        });
      }
    }
  },
  glacier(ctx, size, W) {
    const k = size / 512, r = rand("glacier");
    // facets of glacier ice in pale blues, deep blue cracks between them, and frost flakes
    for (let i = 0; i < 26; i++) {
      const x = r() * size, y = r() * size, rr = (40 + r() * 40) * k, sides = 5 + Math.floor(r() * 3), ph = r() * 6;
      tiled(size, x, y, (a, b) => {
        ctx.fillStyle = W.ice[i % W.ice.length];
        ctx.strokeStyle = W.crack;
        ctx.lineWidth = 2 * k;
        ctx.beginPath();
        for (let j = 0; j < sides; j++) ctx.lineTo(a + Math.cos(ph + (j / sides) * Math.PI * 2) * rr, b + Math.sin(ph + (j / sides) * Math.PI * 2) * rr);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      });
    }
    for (let i = 0; i < 14; i++) {
      const x = r() * size, y = r() * size, rr = (8 + r() * 8) * k;
      tiled(size, x, y, (a, b) => flakeShape(ctx, a, b, rr, W.frost));
    }
  },
  /** A wrap with no skin of its own (a Workshop-built one): two colours from its key, in wide diagonal stripes. */
  plain(ctx, size, W) {
    const k = size / 512;
    ctx.fillStyle = W.band;
    for (let i = -2; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo((i * 128) * k, 0);
      ctx.lineTo((i * 128 + 48) * k, 0);
      ctx.lineTo((i * 128 + 48 - 512) * k, size);
      ctx.lineTo((i * 128 - 512) * k, size);
      ctx.closePath();
      ctx.fill();
    }
  },
};

/** Skin `key`'s description: a skin of WRAPS, or a plain one made from the key (a wrap with no skin of its own). */
export function skinOf(key) {
  if (WRAPS[key]) return WRAPS[key];
  const r = rand(key), hue = Math.floor(r() * 360);
  return { name: "Vehicle wrap", scale: 0.8, paint: "plain", ground: `hsl(${hue} 55% 28%)`, band: `hsl(${(hue + 150) % 360} 70% 62%)` };
}

/** Draws skin `key`'s tile (seamless: it repeats both ways) at size × size on a 2D context. */
export function drawSkin(ctx, key, size = 512) {
  if (!key) return;
  const W = skinOf(key);
  ctx.fillStyle = W.ground;
  ctx.fillRect(0, 0, size, size);
  PAINT[W.paint ?? key](ctx, size, W);
}

/** Skin `key`'s wardrobe icon on a 128 px canvas (transparent round it): a tyre round a wheel that wears the skin. */
export function drawIcon(ctx, key) {
  // drawn as 128 × 128, on a canvas of any size
  const k = ctx.canvas.width / 128, side = 256 * Math.max(1, Math.ceil(k / 2));
  const tile = document.createElement("canvas");
  tile.width = tile.height = side;
  drawSkin(tile.getContext("2d", { willReadFrequently: true }), key, side);
  ctx.save();
  ctx.scale(k, k);
  ctx.clearRect(0, 0, 128, 128);
  ctx.beginPath();
  ctx.arc(64, 64, 61, 0, Math.PI * 2);
  ctx.fillStyle = "#111410";
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(64, 64, 47, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(tile, -64, -64, 256, 256);
  ctx.restore();
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#f4f6f0";
  ctx.beginPath();
  ctx.arc(64, 64, 47, 0, Math.PI * 2);
  ctx.stroke();
  // the tread: notches round the tyre
  ctx.fillStyle = "#2a2f26";
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.save();
    ctx.translate(64 + Math.cos(a) * 56, 64 + Math.sin(a) * 56);
    ctx.rotate(a);
    ctx.fillRect(-2.5, -4.5, 5, 9);
    ctx.restore();
  }
  ctx.restore();
}
