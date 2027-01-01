// Trails: the fourth season slot (a Sendling's slot 7), an effect left behind a Sendling as it moves, drawn so each
// looks like its name. Season 1: chalk puffs and chalk marks at every step, soap bubbles that drift and pop, confetti
// that tumbles down and lies flat, notes that hop out in step and bounce, heel sparks that bounce off the ground, a
// seven-band rainbow arcing behind you, RGB-split glitch blocks, a comet's head and tapering ice-blue tail, columns of
// falling glyphs, a low fire left burning where you run, a pocket of night sky full of stars, curtains of aurora rays
// and a supernova's flash, shell and shock ring. Season 2: sand kicked up at every step, bursts of salt spray, foam
// patches that fizz away, a curling V-shaped wake, plankton that light up as you pass, gold coins that spin, glint and
// land flat, sonar rings across the ground, squirts of octopus ink, frosted sea-glass chips, moonlit ripples under your
// feet, launch smoke over a rocket flame, a spiral of stardust and a moonbeam that follows you. A trail of a season
// without a style here borrows Season 1's style of its week.
//
// One pool for everybody, drawn in one call: instanced quads from an 8×8 atlas of shapes drawn once on a canvas. A quad
// is a sprite facing the camera, a mark flat on the ground, a streak or ribbon segment (its width facing the camera)
// or a column turning about the vertical. Nothing is allocated while you play. How much each trail emits scales with
// the graphics tier (Settings → Graphics quality), on phones, with distance and with how many players trail at once.
//
//   const trails = createTrails(scene, { meta });   (meta: engine.tier and daynight.state.day, both optional)
//   trails.follow("p:42", object3D, () => yaw, () => avatar.motion);  trails.set("p:42", { key: "comet", week: 8 });
//   trails.update(dt, t, camera, pxScale, reduced);   once a frame (pxScale: kept for callers; quads are in metres)
//   trails.drop("p:42");
import * as THREE from "three";
import { VIEW } from "../view.js";
import { lightChip } from "../../vr/see.js";

const N = 3200; // the pool on a computer (a phone's is smaller): a dozen rich trails at a run fit with room to spare
const TAU = Math.PI * 2;
const G = 8, S = 64; // the atlas: 8×8 cells of 64 px
/** How a quad is drawn. */
export const MODE = { sprite: 0, ground: 1, seg: 2, column: 3 };
export const CELL = {
  dot: 0, glow: 1, bubble: 2, paper: 3, star: 4, sparkle: 5, note: 6, notes: 7,
  flame0: 8, flame1: 9, flame2: 10, puff0: 11, puff1: 12, streak: 13, pixel: 14, scan: 15,
  shock: 16, ripple: 17, smudge: 18, foam: 19, coin: 20, chip0: 21, chip1: 22, crescent: 23,
  band: 24, crest: 25, tail: 26, // row 3 is ribbon art: it runs along the cell, so a segment samples its middle and joints don't show
  aurora: 32, beam: 33, diamond: 34, burst: 35, cloud: 36, cross: 37, grain: 38, sandcloud: 39,
  glyph: 40, // ten code-rain glyphs from here
  drop: 50, plankton: 51, ping: 52, ink: 53, jet: 54, flake: 55, fizz: 56, leaf0: 57, leaf1: 58,
  // the element sets' trails, each a shape of its own
  coal: 59, splash: 60, pebble: 61, wisp: 62, bolt: 63, crystal: 27,
  firework: 28, // the Firecracker Trail's
};
const GLYPHS = "01357ACEF9";

/** The atlas: white (or, for bubbles, coins and the like, coloured) shapes on transparent, drawn once. */
function atlas() {
  const c = document.createElement("canvas");
  c.width = c.height = S * G;
  const g = c.getContext("2d");
  const cell = (i, fn, wide = false) => {
    const x = (i % G) * S, y = Math.floor(i / G) * S;
    g.save();
    g.beginPath();
    g.rect(x + (wide ? 0 : 2), y + 2, S - (wide ? 0 : 4), S - 4); // each shape stays in its own cell
    g.clip();
    g.translate(x + S / 2, y + S / 2);
    g.fillStyle = "#fff";
    g.strokeStyle = "#fff";
    fn();
    g.restore();
  };
  const radial = (x, y, r, stops) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    for (const [k, a] of stops) gr.addColorStop(k, typeof a === "number" ? `rgba(255,255,255,${a})` : a);
    return gr;
  };
  const across = (stops) => {
    const gr = g.createLinearGradient(0, -30, 0, 30);
    for (const [k, a] of stops) gr.addColorStop(k, typeof a === "number" ? `rgba(255,255,255,${a})` : a);
    return gr;
  };
  const disc = (x, y, r) => (g.beginPath(), g.arc(x, y, r, 0, TAU), g.fill());
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const star = (pts, r0, r1) => {
    g.beginPath();
    for (let i = 0; i < pts * 2; i++) {
      const a = (i / (pts * 2)) * TAU - Math.PI / 2, r = i % 2 ? r1 : r0;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
  };
  const outlined = (p) => {
    g.lineJoin = "round";
    g.strokeStyle = "rgba(12,14,24,0.85)";
    g.lineWidth = 6;
    g.stroke(p);
    g.fillStyle = "#fff";
    g.fill(p);
  };

  cell(CELL.dot, () => ((g.fillStyle = radial(0, 0, 30, [[0, 1], [0.1, 1], [1, 0]])), g.fillRect(-32, -32, 64, 64)));
  cell(CELL.glow, () => ((g.fillStyle = radial(0, 0, 31, [[0, 1], [0.1, 0.95], [0.28, 0.4], [0.55, 0.1], [1, 0]])), g.fillRect(-32, -32, 64, 64)));
  cell(CELL.bubble, () => {
    // a soap film: clear in the middle, brighter toward the rim, bands of thin-film colour round it, a window highlight
    const R = 27;
    g.fillStyle = radial(0, 0, R, [[0, 0.04], [0.7, 0.1], [0.92, 0.35], [1, 0.6]]);
    disc(0, 0, R);
    for (let i = 0; i < 48; i++) {
      const a0 = (i / 48) * TAU, h = (i * 11.25 * 1.5 + 290) % 360;
      g.strokeStyle = `hsla(${h}, 90%, 72%, 0.6)`;
      g.lineWidth = 3.2;
      g.beginPath();
      g.arc(0, 0, R - 2.6, a0, a0 + TAU / 48 + 0.03);
      g.stroke();
    }
    g.strokeStyle = "rgba(255,255,255,0.85)";
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(0, 0, R - 0.7, 0, TAU);
    g.stroke();
    g.fillStyle = "rgba(255,255,255,0.95)";
    g.beginPath();
    g.ellipse(-10, -11, 7, 3.6, -0.75, 0, TAU);
    g.fill();
    g.fillStyle = "rgba(255,255,255,0.45)";
    g.beginPath();
    g.ellipse(11, 12, 4, 2, -0.75, 0, TAU);
    g.fill();
  });
  cell(CELL.paper, () => {
    const gr = g.createLinearGradient(-26, -26, 26, 26);
    gr.addColorStop(0, "#ffffff");
    gr.addColorStop(1, "#d4d4d4");
    g.fillStyle = gr;
    g.fillRect(-26, -26, 52, 52);
  });
  cell(CELL.star, () => ((g.shadowColor = "#fff"), (g.shadowBlur = 6), star(5, 23, 10)));
  cell(CELL.sparkle, () => {
    g.fillStyle = radial(0, 0, 14, [[0, 0.9], [1, 0]]);
    g.fillRect(-32, -32, 64, 64);
    g.fillStyle = "#fff";
    star(4, 30, 3.5);
  });
  cell(CELL.note, () => {
    // an eighth note: a tilted head, a stem and its flag, outlined so it reads on a bright sky
    const p = new Path2D();
    p.ellipse(-7, 16, 11, 7.5, -0.4, 0, TAU);
    p.rect(1.8, -27, 5, 42);
    p.moveTo(6.8, -27);
    p.bezierCurveTo(13, -21, 22, -15, 16, 0);
    p.bezierCurveTo(16, -9, 12, -13, 6.8, -14);
    p.closePath();
    outlined(p);
  });
  cell(CELL.notes, () => {
    // two eighth notes under one beam
    const p = new Path2D();
    p.ellipse(-15, 18, 9, 6.2, -0.4, 0, TAU);
    p.ellipse(11, 12, 9, 6.2, -0.4, 0, TAU);
    p.rect(-10, -21, 4.5, 39);
    p.rect(15.6, -27, 4.5, 39);
    p.moveTo(-10, -21);
    p.lineTo(20.1, -27);
    p.lineTo(20.1, -18);
    p.lineTo(-10, -12);
    p.closePath();
    outlined(p);
  });
  const flame = (lean, wav) => {
    // a tongue of fire: a rounded base, a wavering tip; solid low down, thin and soft toward the tip
    const p = new Path2D();
    p.moveTo(lean, -29);
    p.bezierCurveTo(lean * 0.4 + 8 + wav, -14, 19, 2, 15, 15);
    p.bezierCurveTo(11, 27, -11, 27, -15, 15);
    p.bezierCurveTo(-19, 2, lean * 0.4 - 8 - wav, -12, lean, -29);
    g.shadowColor = "#fff";
    g.shadowBlur = 7;
    const gr = g.createLinearGradient(0, 26, 0, -29);
    gr.addColorStop(0, "rgba(255,255,255,0.95)");
    gr.addColorStop(0.5, "rgba(255,255,255,0.8)");
    gr.addColorStop(1, "rgba(255,255,255,0.12)");
    g.fillStyle = gr;
    g.fill(p);
  };
  cell(CELL.flame0, () => flame(0, 0));
  cell(CELL.flame1, () => flame(8, 3));
  cell(CELL.flame2, () => flame(-7, -2));
  const puff = (s) => {
    // a billow: lumps of soft cloud, shaded lighter up and left
    seed = s;
    for (let i = 0; i < 10; i++) {
      const a = rand() * TAU, d = rand() * 12, r = 10 + rand() * 9, x = Math.cos(a) * d, y = Math.sin(a) * d * 0.8;
      g.fillStyle = radial(x, y, r, [[0, 0.62], [0.65, 0.42], [1, 0]]);
      g.fillRect(-32, -32, 64, 64);
    }
    g.globalCompositeOperation = "source-atop";
    const gr = g.createLinearGradient(-22, -22, 22, 22);
    gr.addColorStop(0, "rgba(255,255,255,0)");
    gr.addColorStop(1, "rgba(120,128,150,0.45)");
    g.fillStyle = gr;
    g.fillRect(-32, -32, 64, 64);
  };
  cell(CELL.puff0, () => puff(11));
  cell(CELL.puff1, () => puff(97));
  cell(CELL.streak, () => {
    // bright at its head (the cell's left: where a streak is now), fading along its tail
    g.save();
    g.scale(1, 0.2);
    g.fillStyle = radial(0, 0, 32, [[0, 1], [0.5, 0.8], [1, 0]]);
    g.fillRect(-32, -160, 64, 320);
    g.restore();
    g.globalCompositeOperation = "destination-in";
    const gr = g.createLinearGradient(-32, 0, 32, 0);
    gr.addColorStop(0, "rgba(255,255,255,0)");
    gr.addColorStop(0.12, "rgba(255,255,255,1)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(-32, -32, 64, 64);
  });
  cell(CELL.pixel, () => g.fillRect(-28, -28, 56, 56));
  cell(CELL.scan, () => {
    // a tear: three scan lines of different lengths
    g.fillRect(-30, -14, 60, 5);
    g.fillRect(-30, -2, 38, 4);
    g.fillRect(-12, 10, 42, 6);
  });
  cell(CELL.shock, () => {
    g.lineWidth = 5;
    g.shadowColor = "#fff";
    g.shadowBlur = 6;
    g.beginPath();
    g.arc(0, 0, 24, 0, TAU);
    g.stroke();
  });
  cell(CELL.ripple, () => {
    // a ripple: a crisp ring, a fainter one inside it and a little light in the water between
    g.fillStyle = radial(0, 0, 27, [[0, 0], [0.7, 0.05], [0.95, 0.16], [1, 0]]);
    disc(0, 0, 27);
    g.lineWidth = 2.6;
    g.beginPath();
    g.arc(0, 0, 26, 0, TAU);
    g.stroke();
    g.strokeStyle = "rgba(255,255,255,0.5)";
    g.lineWidth = 1.6;
    g.beginPath();
    g.arc(0, 0, 19, 0, TAU);
    g.stroke();
  });
  cell(CELL.smudge, () => {
    // a chalk mark: grainy, rough-edged, longer than it is wide
    seed = 5;
    for (let i = 0; i < 520; i++) {
      const a = rand() * TAU, d = Math.sqrt(rand()), x = Math.cos(a) * d * 13, y = Math.sin(a) * d * 27;
      g.fillStyle = `rgba(255,255,255,${0.25 + rand() * 0.55 * (1 - d * 0.6)})`;
      g.fillRect(x, y, 1.5 + rand() * 2, 1.5 + rand() * 2);
    }
  });
  cell(CELL.foam, () => {
    // a patch of foam: a thin white film and a lace of little bubbles, thicker in the middle
    g.fillStyle = radial(0, 0, 28, [[0, 0.45], [0.7, 0.25], [1, 0]]);
    disc(0, 0, 28);
    seed = 23;
    for (let i = 0; i < 46; i++) {
      const a = rand() * TAU, d = Math.pow(rand(), 0.7) * 24, r = 1.6 + rand() * 4.4;
      const x = Math.cos(a) * d, y = Math.sin(a) * d;
      g.fillStyle = "rgba(255,255,255,0.45)";
      disc(x, y, r);
      g.strokeStyle = "rgba(255,255,255,0.95)";
      g.lineWidth = 1.1;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.stroke();
    }
  });
  cell(CELL.coin, () => {
    // a gold coin: a darker milled rim, a lit face and an embossed star
    g.fillStyle = "#c98d16";
    disc(0, 0, 28);
    g.strokeStyle = "#a8700c";
    g.lineWidth = 1.2;
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * TAU;
      g.beginPath();
      g.moveTo(Math.cos(a) * 24, Math.sin(a) * 24);
      g.lineTo(Math.cos(a) * 28, Math.sin(a) * 28);
      g.stroke();
    }
    g.fillStyle = radial(-7, -7, 30, [[0, "#fff4b0"], [0.45, "#ffcf3a"], [1, "#d9951a"]]);
    disc(0, 0, 22.5);
    g.fillStyle = "#c98d16";
    star(5, 12, 5);
    g.translate(-1.2, -1.2);
    g.fillStyle = "#ffe680";
    star(5, 11, 4.4);
  });
  const chip = (s) => {
    // frosted sea glass: a worn, rounded chip, milky inside, its edges catching the light
    seed = s;
    const p = new Path2D(), n = 6;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rand() * 0.6, r = 17 + rand() * 9;
      p[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r);
    }
    p.closePath();
    g.lineJoin = "round";
    g.fillStyle = "rgba(255,255,255,0.7)";
    g.fill(p);
    g.strokeStyle = "rgba(255,255,255,0.95)";
    g.lineWidth = 5;
    g.stroke(p);
    g.fillStyle = "rgba(255,255,255,0.55)";
    g.beginPath();
    g.ellipse(-6, -7, 8, 4, -0.6, 0, TAU);
    g.fill();
  };
  cell(CELL.chip0, () => chip(31));
  cell(CELL.chip1, () => chip(59));
  cell(CELL.crescent, () => {
    g.shadowColor = "#fff";
    g.shadowBlur = 6;
    disc(-2, 0, 24);
    g.shadowBlur = 0;
    g.globalCompositeOperation = "destination-out";
    disc(9, -6, 21);
  });
  cell(CELL.band, () => ((g.fillStyle = across([[0, 0], [0.25, 0.4], [0.5, 1], [0.75, 0.4], [1, 0]])), g.fillRect(-32, -32, 64, 64)), true);
  cell(CELL.crest, () => {
    // a wave's crest: teal water either side of a line of white foam
    g.fillStyle = across([[0, "rgba(20,170,190,0)"], [0.16, "rgba(20,175,190,0.8)"], [0.4, "rgba(60,215,215,0.9)"], [0.47, "rgba(240,255,255,1)"], [0.53, "rgba(240,255,255,1)"], [0.6, "rgba(60,215,215,0.9)"], [0.84, "rgba(20,175,190,0.8)"], [1, "rgba(20,170,190,0)"]]);
    g.fillRect(-32, -32, 64, 64);
  }, true);
  cell(CELL.aurora, () => {
    // an aurora ray: a bright green lower edge, green-cyan rising into violet, fading at the top; soft at the sides
    const gr = g.createLinearGradient(0, 30, 0, -31);
    gr.addColorStop(0, "rgba(80,255,170,0)");
    gr.addColorStop(0.08, "rgba(90,255,175,1)");
    gr.addColorStop(0.35, "rgba(60,240,210,0.75)");
    gr.addColorStop(0.65, "rgba(150,110,255,0.5)");
    gr.addColorStop(1, "rgba(255,110,210,0)");
    g.fillStyle = gr;
    g.fillRect(-32, -32, 64, 64);
    g.globalCompositeOperation = "destination-in";
    const side = g.createLinearGradient(-30, 0, 30, 0);
    side.addColorStop(0, "rgba(255,255,255,0)");
    side.addColorStop(0.5, "rgba(255,255,255,1)");
    side.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = side;
    g.fillRect(-32, -32, 64, 64);
    g.globalCompositeOperation = "destination-out";
    seed = 41;
    for (let x = -30; x < 30; x += 3) ((g.fillStyle = `rgba(0,0,0,${rand() * 0.45})`), g.fillRect(x, -32, 3, 64));
  });
  cell(CELL.beam, () => {
    // a shaft of light: soft across, fading out toward the top and a little at the foot
    const gr = g.createLinearGradient(-30, 0, 30, 0);
    gr.addColorStop(0, "rgba(255,255,255,0)");
    gr.addColorStop(0.3, "rgba(255,255,255,0.55)");
    gr.addColorStop(0.5, "rgba(255,255,255,1)");
    gr.addColorStop(0.7, "rgba(255,255,255,0.55)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(-32, -32, 64, 64);
    g.globalCompositeOperation = "destination-in";
    const up = g.createLinearGradient(0, 30, 0, -30);
    up.addColorStop(0, "rgba(255,255,255,0.5)");
    up.addColorStop(0.12, "rgba(255,255,255,1)");
    up.addColorStop(0.6, "rgba(255,255,255,0.7)");
    up.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = up;
    g.fillRect(-32, -32, 64, 64);
  });
  cell(CELL.diamond, () => {
    g.beginPath();
    g.moveTo(0, -28);
    g.lineTo(20, 0);
    g.lineTo(0, 28);
    g.lineTo(-20, 0);
    g.closePath();
    g.fill();
  });
  cell(CELL.tail, () => {
    // a comet's tail: a hot core line in a wide soft coma, with filaments running along it
    g.fillStyle = across([[0, 0], [0.18, 0.12], [0.38, 0.45], [0.47, 1], [0.53, 1], [0.62, 0.45], [0.82, 0.12], [1, 0]]);
    g.fillRect(-32, -32, 64, 64);
    for (const [y, a] of [[-15, 0.35], [-9, 0.5], [8, 0.45], [14, 0.3], [20, 0.2]]) ((g.fillStyle = `rgba(255,255,255,${a})`), g.fillRect(-32, y, 64, 1.5));
  }, true);
  cell(CELL.burst, () => {
    // a spark's crackle: a white-hot point and jagged rays of different lengths
    g.fillStyle = radial(0, 0, 10, [[0, 1], [1, 0]]);
    g.fillRect(-32, -32, 64, 64);
    seed = 13;
    g.lineCap = "round";
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + rand() * 0.4, l = 14 + rand() * 16, k = (rand() - 0.5) * 0.5;
      g.lineWidth = 1.4 + rand() * 1.6;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(Math.cos(a + k) * l * 0.5, Math.sin(a + k) * l * 0.5);
      g.lineTo(Math.cos(a) * l, Math.sin(a) * l);
      g.stroke();
    }
  });
  cell(CELL.cloud, () => {
    // a little cartoon cloud: round tops, a flat bottom, shaded underneath
    g.beginPath();
    for (const [x, y, r] of [[-16, 4, 10], [-5, -4, 13], [9, -2, 12], [18, 6, 8], [0, 6, 11]]) (g.moveTo(x + r, y), g.arc(x, y, r, 0, TAU));
    g.save();
    g.clip();
    g.fillRect(-32, -32, 64, 44);
    g.restore();
    g.globalCompositeOperation = "source-atop";
    const gr = g.createLinearGradient(0, -16, 0, 14);
    gr.addColorStop(0, "rgba(255,255,255,0)");
    gr.addColorStop(1, "rgba(150,170,200,0.5)");
    g.fillStyle = gr;
    g.fillRect(-32, -32, 64, 64);
  });
  cell(CELL.cross, () => {
    // a star in the sky: a bright point with long, thin diffraction spikes and a short diagonal pair
    g.fillStyle = radial(0, 0, 9, [[0, 1], [0.4, 0.6], [1, 0]]);
    g.fillRect(-32, -32, 64, 64);
    const spike = (a, l, w) => {
      g.save();
      g.rotate(a);
      const gr = g.createLinearGradient(-l, 0, l, 0);
      gr.addColorStop(0, "rgba(255,255,255,0)");
      gr.addColorStop(0.5, "rgba(255,255,255,1)");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      g.fillRect(-l, -w / 2, l * 2, w);
      g.restore();
    };
    spike(0, 30, 2.2);
    spike(Math.PI / 2, 30, 2.2);
    spike(Math.PI / 4, 13, 1.6);
    spike(-Math.PI / 4, 13, 1.6);
  });
  cell(CELL.grain, () => {
    // a grain of sand: a rough little pebble, lit from up and left
    seed = 71;
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + rand() * 0.3, r = 17 + rand() * 9;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
    g.globalCompositeOperation = "source-atop";
    const gr = g.createLinearGradient(-20, -20, 20, 20);
    gr.addColorStop(0, "rgba(255,255,255,0)");
    gr.addColorStop(1, "rgba(110,80,40,0.55)");
    g.fillStyle = gr;
    g.fillRect(-32, -32, 64, 64);
  });
  cell(CELL.sandcloud, () => {
    // dust kicked off sand: a thin haze full of specks, thicker low down
    g.fillStyle = radial(0, 4, 28, [[0, 0.35], [0.6, 0.18], [1, 0]]);
    g.fillRect(-32, -32, 64, 64);
    seed = 83;
    for (let i = 0; i < 160; i++) {
      const a = rand() * TAU, d = Math.sqrt(rand()) * 24;
      g.fillStyle = `rgba(255,255,255,${0.4 + rand() * 0.6})`;
      g.fillRect(Math.cos(a) * d, Math.sin(a) * d * 0.75 + 3, 1.5 + rand() * 1.5, 1.5 + rand() * 1.5);
    }
  });
  cell(CELL.drop, () => {
    // a drop of water in flight: round where it is (the cell's left), drawn out to a point behind, a highlight on it
    g.beginPath();
    g.arc(-14, 0, 13, Math.PI / 2, -Math.PI / 2);
    g.bezierCurveTo(4, -12, 18, -4, 30, 0);
    g.bezierCurveTo(18, 4, 4, 12, -14, 13);
    g.closePath();
    g.fillStyle = "rgba(255,255,255,0.75)";
    g.fill();
    g.strokeStyle = "rgba(255,255,255,1)";
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = "#fff";
    g.beginPath();
    g.ellipse(-18, -5, 4, 2.6, -0.5, 0, TAU);
    g.fill();
  });
  cell(CELL.plankton, () => {
    // a speck of plankton lit up: a tiny hot core, its glow, the faint ring of its body
    g.fillStyle = radial(0, 0, 26, [[0, 1], [0.12, 0.9], [0.3, 0.25], [1, 0]]);
    g.fillRect(-32, -32, 64, 64);
    g.strokeStyle = "rgba(255,255,255,0.55)";
    g.lineWidth = 1.5;
    g.beginPath();
    g.ellipse(0, 0, 13, 10, 0.5, 0, TAU);
    g.stroke();
  });
  cell(CELL.ping, () => {
    // a sonar ping: a sharp leading edge with its sound fading in behind it, and a fainter ring inside
    g.fillStyle = radial(0, 0, 28, [[0, 0], [0.45, 0], [0.88, 0.45], [0.95, 1], [1, 0]]);
    g.fillRect(-32, -32, 64, 64);
    g.strokeStyle = "rgba(255,255,255,0.4)";
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(0, 0, 15, 0, TAU);
    g.stroke();
  });
  cell(CELL.ink, () => {
    // a cloud of ink in water: a dense middle and curling tendrils thinning out from it
    for (const [x, y, r] of [[-4, 2, 15], [6, -4, 12], [-8, -7, 10], [5, 8, 11]]) ((g.fillStyle = radial(x, y, r, [[0, 0.95], [0.6, 0.8], [1, 0]])), g.fillRect(-32, -32, 64, 64));
    seed = 29;
    g.lineCap = "round";
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + rand() * 0.6, c = rand() < 0.5 ? -1 : 1;
      for (let k = 0; k < 8; k++) {
        const t0 = k / 8, t1 = (k + 1) / 8, r0 = 9 + t0 * 17, r1 = 9 + t1 * 17, w0 = a + c * t0 * 2.6, w1 = a + c * t1 * 2.6;
        g.strokeStyle = `rgba(255,255,255,${0.9 - t0 * 0.6})`;
        g.lineWidth = 7 - t0 * 5.5;
        g.beginPath();
        g.moveTo(Math.cos(w0) * r0, Math.sin(w0) * r0);
        g.lineTo(Math.cos(w1) * r1, Math.sin(w1) * r1);
        g.stroke();
      }
    }
  });
  cell(CELL.jet, () => {
    // a rocket's exhaust: a cone from the nozzle (top) to a point, with bright shock diamonds down its middle
    const gr = g.createLinearGradient(0, -30, 0, 30);
    gr.addColorStop(0, "rgba(255,255,255,0.95)");
    gr.addColorStop(1, "rgba(255,255,255,0.1)");
    g.fillStyle = gr;
    g.shadowColor = "#fff";
    g.shadowBlur = 6;
    g.beginPath();
    g.moveTo(-12, -29);
    g.lineTo(12, -29);
    g.quadraticCurveTo(9, 6, 0, 30);
    g.quadraticCurveTo(-9, 6, -12, -29);
    g.fill();
    g.shadowBlur = 0;
    g.fillStyle = "#fff";
    for (const [y, w, h] of [[-17, 6, 7], [-2, 4.5, 6], [12, 3, 5]]) {
      g.beginPath();
      g.moveTo(0, y - h);
      g.lineTo(w, y);
      g.lineTo(0, y + h);
      g.lineTo(-w, y);
      g.closePath();
      g.fill();
    }
  });
  cell(CELL.flake, () => {
    // a flake of glitter: a little hexagon with one facet catching the light
    g.fillStyle = "rgba(255,255,255,0.8)";
    g.beginPath();
    for (let i = 0; i < 6; i++) g.lineTo(Math.cos((i / 6) * TAU) * 22, Math.sin((i / 6) * TAU) * 22);
    g.closePath();
    g.fill();
    g.fillStyle = "#fff";
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(22, 0);
    g.lineTo(11, -19);
    g.closePath();
    g.fill();
  });
  cell(CELL.fizz, () => {
    // fizz: a few tiny bubbles together
    for (const [x, y, r] of [[-8, 6, 9], [9, 3, 7], [1, -10, 6], [12, -12, 4], [-14, -8, 4]]) {
      g.fillStyle = "rgba(255,255,255,0.25)";
      disc(x, y, r);
      g.strokeStyle = "rgba(255,255,255,0.95)";
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.stroke();
    }
  });
  const veins = (pts) => {
    g.strokeStyle = "rgba(120,120,120,0.85)";
    g.lineCap = "round";
    for (const [w, x0, y0, x1, y1] of pts) ((g.lineWidth = w), g.beginPath(), g.moveTo(x0, y0), g.lineTo(x1, y1), g.stroke());
  };
  const shade = () => {
    g.globalCompositeOperation = "source-atop";
    const gr = g.createLinearGradient(-24, -24, 24, 24);
    gr.addColorStop(0, "rgba(255,255,255,0)");
    gr.addColorStop(1, "rgba(40,40,40,0.35)");
    g.fillStyle = gr;
    g.fillRect(-32, -32, 64, 64);
    g.globalCompositeOperation = "source-over";
  };
  cell(CELL.leaf0, () => {
    // a leaf: pointed oval on a short stalk, a midrib and veins (darker, so its colour shows in them too)
    g.beginPath();
    g.moveTo(0, -28);
    g.bezierCurveTo(18, -16, 17, 10, 0, 22);
    g.bezierCurveTo(-17, 10, -18, -16, 0, -28);
    g.fill();
    shade();
    veins([[2.4, 0, -24, 0, 29], [1.4, 0, -10, 9, -16], [1.4, 0, -10, -9, -16], [1.4, 0, 0, 11, -6], [1.4, 0, 0, -11, -6], [1.2, 0, 9, 9, 3], [1.2, 0, 9, -9, 3]]);
  });
  cell(CELL.leaf1, () => {
    // a lobed leaf: five pointed lobes round a stalk at the bottom, deep notches between them, veins out to each tip
    const tips = [[20, 21], [160, 21], [210, 24], [270, 28], [330, 24]], cy = 3, P = (deg, r) => [Math.cos((deg * Math.PI) / 180) * r, cy + Math.sin((deg * Math.PI) / 180) * r];
    g.beginPath();
    for (let k = 0; k < tips.length; k++) {
      const [a, r] = tips[k], [b] = tips[(k + 1) % tips.length], mid = (a + ((b - a + 360) % 360) / 2) % 360;
      g.lineTo(...P(a, r));
      g.lineTo(...P(mid, k === 0 ? 5 : 11)); // (between the two low lobes: the stalk)
    }
    g.closePath();
    g.fill();
    shade();
    veins([[2.2, 0, cy, 0, 30], ...tips.map(([a, r]) => [1.4, 0, cy, ...P(a, r * 0.85)])]);
  });
  // the element sets' trails
  cell(CELL.coal, () => {
    // a glowing coal: a lumpy blob, white-hot in its heart and dimming to its crust
    g.beginPath();
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2, r = 20 + ((k * 7) % 5) * 2;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.8);
    }
    g.closePath();
    g.fillStyle = radial(0, 0, 26, [[0, 1], [0.45, 0.85], [1, 0.35]]);
    g.fill();
  });
  cell(CELL.splash, () => {
    // a splash: a crown of water thrown up from where the foot came down, drops on its points
    g.beginPath();
    g.moveTo(-24, 18);
    for (let k = 0; k <= 6; k++) {
      const x = -24 + k * 8;
      g.lineTo(x + 4, k % 2 ? -4 : -14);
      g.lineTo(x + 8, 10);
    }
    g.lineTo(24, 18);
    g.closePath();
    g.fill();
    for (const [x, y] of [[-17, -24], [0, -27], [17, -24]]) (g.beginPath(), g.arc(x, y, 4, 0, Math.PI * 2), g.fill());
  });
  cell(CELL.pebble, () => {
    // a pebble: a rounded rock with a lit facet
    g.beginPath();
    for (const [x, y] of [[-20, 6], [-14, -12], [2, -18], [18, -9], [21, 8], [8, 17], [-10, 16]]) g.lineTo(x, y);
    g.closePath();
    g.globalAlpha = 0.8;
    g.fill();
    g.globalAlpha = 1;
    g.beginPath();
    for (const [x, y] of [[-12, -10], [2, -16], [10, -6], [-4, -2]]) g.lineTo(x, y);
    g.closePath();
    g.fill();
  });
  cell(CELL.wisp, () => {
    // a wisp of wind: a curl, thick where it comes from and thin where it winds in
    g.lineCap = "round";
    for (let k = 0; k < 28; k++) {
      const a0 = k * 0.32, a1 = (k + 1) * 0.32, r0 = 24 - k * 0.75, r1 = 24 - (k + 1) * 0.75;
      g.lineWidth = Math.max(1.5, 7 - k * 0.2);
      g.beginPath();
      g.moveTo(Math.cos(a0) * r0, Math.sin(a0) * r0 * 0.7);
      g.lineTo(Math.cos(a1) * r1, Math.sin(a1) * r1 * 0.7);
      g.stroke();
    }
  });
  cell(CELL.bolt, () => {
    // a lightning bolt: a jagged zigzag down from a cloud's edge to a point
    g.beginPath();
    for (const [x, y] of [[4, -28], [-12, -2], [0, -2], [-8, 28], [14, -6], [2, -6], [14, -28]]) g.lineTo(x, y);
    g.closePath();
    g.fill();
  });
  cell(CELL.crystal, () => {
    // an ice crystal: a six-sided plate with a star of ribs inside it
    g.beginPath();
    for (let k = 0; k < 6; k++) g.lineTo(Math.cos((k / 6) * Math.PI * 2) * 24, Math.sin((k / 6) * Math.PI * 2) * 24);
    g.closePath();
    g.globalAlpha = 0.45;
    g.fill();
    g.globalAlpha = 1;
    g.lineWidth = 3;
    g.stroke();
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI;
      g.beginPath();
      g.moveTo(Math.cos(a) * 22, Math.sin(a) * 22);
      g.lineTo(-Math.cos(a) * 22, -Math.sin(a) * 22);
      g.stroke();
    }
  });
  cell(CELL.firework, () => {
    // a little firework: rays thrown out from an empty middle, long and short by turns, each with a bead of light at its end
    g.lineCap = "round";
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU, long = i % 2 === 0, r = long ? 25 : 17;
      g.lineWidth = long ? 2.4 : 1.7;
      g.beginPath();
      g.moveTo(Math.cos(a) * 7, Math.sin(a) * 7);
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      g.stroke();
      g.beginPath();
      g.arc(Math.cos(a) * r, Math.sin(a) * r, long ? 3 : 2.1, 0, TAU);
      g.fill();
    }
  });
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (let k = 0; k < GLYPHS.length; k++)
    cell(CELL.glyph + k, () => {
      g.font = "bold 46px monospace";
      g.lineJoin = "round";
      g.strokeStyle = "rgba(6,20,4,0.8)";
      g.lineWidth = 6;
      g.strokeText(GLYPHS[k], 0, 2);
      g.shadowColor = "#fff";
      g.shadowBlur = 5;
      g.fillText(GLYPHS[k], 0, 2);
    });
  const tex = new THREE.CanvasTexture(c);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.premultiplyAlpha = true; // (filtered soft edges keep their colour, no dark fringe)
  return tex;
}

const vert = /* glsl */ `
  attribute vec3 iPos; attribute vec3 iDir; attribute vec4 iCol; attribute vec4 iSz; attribute vec2 iMd;
  varying vec2 vUv; varying vec4 vCol; varying float vCell; varying float vAdd;
  void main() {
    vec2 c = position.xy; // the quad's corner, -0.5..0.5
    if (iCol.a <= 0.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // a dead or waiting particle (or a ribbon's newest point): nothing to draw
      return;
    }
    float mode = iMd.x;
    vUv = c + 0.5;
    vCol = iCol;
    vCell = iSz.w;
    vAdd = iMd.y;
    vec3 w;
    if (mode < 0.5) {
      // a sprite facing the camera: size iSz.x tall, iSz.y as wide (its aspect), turned iSz.z in the picture
      vec4 mv = viewMatrix * vec4(iPos, 1.0);
      float s = min(iSz.x, 0.45 * max(0.1, -mv.z)); // never more than about half the view, up close
      float cr = cos(iSz.z), sr = sin(iSz.z);
      vec2 q = c * vec2(s * iSz.y, s);
      mv.xy += vec2(cr * q.x - sr * q.y, sr * q.x + cr * q.y);
      vCol.a *= smoothstep(0.6, 1.6, -mv.z);
      gl_Position = projectionMatrix * mv;
      return;
    }
    if (mode < 1.5) {
      // flat on the ground: iSz.x long (along its heading iSz.z), iSz.y as wide
      float cr = cos(iSz.z), sr = sin(iSz.z);
      vec2 q = c * vec2(iSz.x * iSz.y, iSz.x);
      w = iPos + vec3(cr * q.x + sr * q.y, 0.0, -sr * q.x + cr * q.y);
    } else if (mode < 2.5) {
      // a streak or ribbon segment from iPos to iPos + iDir, iSz.x wide at its start and iSz.y at its end, its alpha
      // going from iCol.a to iSz.z; its width faces the camera
      float u = c.x + 0.5;
      vec3 a = iPos + iDir * u;
      float len = length(iDir);
      vec3 ax = len > 1e-5 ? iDir / len : vec3(1.0, 0.0, 0.0);
      vec3 side = cross(normalize(cameraPosition - a), ax);
      float sl = length(side);
      side = sl > 1e-4 ? side / sl : vec3(0.0, 1.0, 0.0);
      w = a + side * c.y * mix(iSz.x, iSz.y, u);
      vCol.a = mix(iCol.a, iSz.z, u);
      if (vCell > 23.5 && vCell < 31.5) vUv.x = 0.2 + 0.6 * u;
    } else {
      // a column standing up, turned about the vertical to face the camera: iSz.x tall, iSz.y as wide
      vec3 tc = cameraPosition - iPos;
      vec3 r = normalize(vec3(tc.z, 0.0, -tc.x) + vec3(1e-4, 0.0, 0.0));
      w = iPos + r * c.x * iSz.x * iSz.y + vec3(0.0, c.y * iSz.x, 0.0);
    }
    vec4 mv = viewMatrix * vec4(w, 1.0);
    vCol.a *= smoothstep(0.6, 1.6, -mv.z); // none fill the lens up close
    gl_Position = projectionMatrix * mv;
  }`;
const frag = /* glsl */ `
  uniform sampler2D uAtlas; uniform float uLight;
  varying vec2 vUv; varying vec4 vCol; varying float vCell; varying float vAdd;
  void main() {
    float cx = floor(mod(vCell + 0.5, 8.0)), cy = floor((vCell + 0.5) / 8.0);
    vec4 t = texture2D(uAtlas, vec2((cx + vUv.x) / 8.0, 1.0 - (cy + 1.0 - vUv.y) / 8.0));
    float a = t.a * vCol.a;
    if (a < 0.01) discard;
    // premultiplied (the atlas too): vAdd 0 blends normally (and is lit like the world: dimmer at night), 1 adds light
    gl_FragColor = vec4(vCol.rgb * t.rgb * mix(uLight, 1.0, vAdd) * vCol.a, a * (1.0 - vAdd));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`; // (both only act drawing straight to a canvas, as the wardrobe's turntable does; the world draws to a linear target)

const col = (hex, k = 1) => {
  const c = new THREE.Color(hex).multiplyScalar(k);
  return [c.r, c.g, c.b];
};
const cols = (k, ...hex) => hex.map((h) => col(h, k));
const PAL = {
  white: col("#ffffff"),
  chalk: cols(1, "#fff4dc", "#ffd6f0", "#cfe6ff", "#e6ffcc", "#fff0a8"),
  drop: col("#e8fbff", 1.4),
  confetti: cols(1.05, "#9ee81f", "#c6f000", "#ffc61a", "#ffb340", "#ff2bd6", "#00d8ff", "#8a5cff", "#f4f6f0"),
  notes: cols(1.6, "#ff2bd6", "#00e5ff", "#ffe14a"),
  heel: col("#fff6d8", 3),
  rainbow: cols(1.5, "#ff3030", "#ff8a1f", "#ffe03a", "#3fd84a", "#2fa0ff", "#4a4dff", "#a24dff"),
  cloud: col("#ffffff", 1.05),
  glitch: [col("#ff2bd6", 1.9), col("#fff7a0", 1.1), col("#00e5ff", 1.9)],
  cometHead: col("#eaf8ff", 3),
  ice: col("#bfe8ff", 2.4),
  soot: col("#3c3a40"),
  stars: cols(2.6, "#ffffff", "#cfe8ff", "#ffe08a"),
  ray: col("#ffffff", 1.25),
  nova: cols(2.3, "#ffd36b", "#fff4dc", "#ff2bd6", "#9fe0ff"),
  novaFlash: col("#fffaf0", 4),
  sand: cols(1, "#f2c879", "#e3ad5c", "#fff0c8", "#d99a4a"),
  dust: cols(0.8, "#e2c18a", "#d4b07a"),
  spray: cols(1.25, "#c8f2ff", "#8fdcff", "#e8fbff", "#6fcbff"),
  mist: col("#e2f4fb", 0.95),
  foam: cols(1.05, "#ffffff", "#eefcff", "#dff6ff"),
  coin: col("#ffffff", 1.05),
  sonar: cols(2.4, "#00e5ff", "#7fe6ff"),
  ink: cols(1, "#2a1446", "#3d1f6e", "#16101f", "#4a2585"),
  inkGlint: col("#ffd6f6", 2.4),
  seaglass: cols(1.15, "#8fe6cf", "#7fd39b", "#86a8f0", "#e8f7f2", "#c9ec90", "#8fe6cf", "#86a8f0", "#e7bd72"),
  ripples: cols(2.1, "#e6eeff", "#b8c8ff", "#ffffff"),
  glitter: cols(2.4, "#ff7bd5", "#ffd23a", "#7fd6ff"),
  beam: col("#dcefff", 1.5),
  leaves: cols(1, "#e4531c", "#f08a24", "#f2c230", "#b8321c", "#d96a1e", "#8d5a2b", "#9cc63a", "#f2a23a"),
  moonGold: col("#ffe066", 2),
  moonStar: col("#e8f4ff", 2.2),
  // the New Year Hunt's trail (January 2027)
  cracker: cols(2.5, "#ffc53d", "#fff3b0", "#9ee81f", "#5ff0ff", "#ffffff", "#ffc53d", "#ff8ac6"),
  crackerRise: col("#ffd98a", 2.6),
  crackerPop: col("#fffaf0", 3.2),
  // the element sets' trails (ELEMENTS.md "The element sets")
  pebbles: cols(1, "#8a7560", "#6e5d4c", "#a89276", "#5d5148", "#c9b38f"),
  earthDust: cols(0.85, "#b9a07e", "#a38b6b", "#cdb796"),
  wind: cols(1.3, "#ffffff", "#e6f4ff", "#d7eefc"),
  volt: cols(2.6, "#8ff3ff", "#c9a7ff", "#ffffff", "#5a7cff"),
  snow: cols(1.2, "#ffffff", "#eef9ff", "#d9efff"),
};
/** Colour ramps over a particle's life (index 0: none). */
const RAMPS = [
  null,
  cols(1, "#fffbe8", "#ffe066", "#ff9a2e", "#ff4a1a").map((c, i) => c.map((v) => v * [3.2, 2.8, 2.3, 1.6][i])),
  cols(1, "#ffe9a0", "#ffb52e", "#ff7a1a", "#e0301a", "#3a0c06").map((c, i) => c.map((v) => v * [2, 2, 1.8, 1.3, 0.6][i])),
  cols(1, "#fff6d0", "#ffe08a", "#ffb52e").map((c, i) => c.map((v) => v * [2.2, 2, 1.8][i])),
  cols(1, "#fff0a0", "#ffb340", "#ff5a1f", "#a01a0a").map((c, i) => c.map((v) => v * [3, 2.6, 2, 1][i])),
  cols(1, "#f4ffe0", "#c6f000", "#6fd11f", "#1f6a14").map((c, i) => c.map((v) => v * [3, 2.2, 1.6, 1][i])),
  cols(1, "#ffffff", "#ffe08a", "#ff9ad8", "#ff2bd6").map((c, i) => c.map((v) => v * [3, 2.6, 2.2, 1.8][i])),
  cols(1, "#ffb060", "#fbf3ea", "#f2f3f6", "#eceef2", "#e2e5ec", "#d8dbe4", "#ccd0da", "#c2c6d0").map((c, i) => c.map((v) => v * (i ? 0.82 : 1.4))),
  cols(1, "#ffffff", "#ffe066", "#ff8a1f").map((c, i) => c.map((v) => v * [3, 2.8, 2.4][i])),
  cols(1, "#e8ffff", "#3df5ff", "#1fd0c0", "#0f7f8a").map((c, i) => c.map((v) => v * [3.2, 2.4, 1.8, 1.2][i])),
  cols(1, "#ffffe0", "#e8ff4a", "#9ee81f", "#3f8a1f").map((c, i) => c.map((v) => v * [3, 2.4, 1.8, 1.1][i])),
  cols(1, "#ffffff", "#bff0ff", "#5fd0ff", "#2f8cff").map((c, i) => c.map((v) => v * [2.2, 1.7, 1.4, 1.1][i])),
];
const R = { spark: 1, flame: 2, core: 3, ember: 4, code: 5, nova: 6, smoke: 7, exhaust: 8, plankton: 9, plankLime: 10, comet: 11 };
const pick = (a, r) => a[Math.floor(r * a.length) % a.length];

// particle flags
const F_FLICK = 1, F_TWINKLE = 2, F_POP = 4, F_HOLD = 8, F_FLAT = 16, F_REST = 32, F_GLINT = 64, F_GLYPHS = 128, F_FLAMES = 256, F_WAVE = 512, F_LINEAR = 1024, F_RIBBON = 2048, F_STREAK = 4096, F_SWING = 8192;
const NONE = -1e9; // no floor
/**
 * A kind of particle: everything emit() needs past position, velocity, colour, size, life and cell. A style keeps its
 * kinds here, made once, and sets a kind's per-particle fields (a spin, a delay) just before emitting one.
 *   add 0 blends normally (lit like the world), 1 adds light; a opacity; grav, drag, grow (m/s); rot, rotv (radians);
 *   wob a sideways sway; mode (MODE); aspect width over height; flip, flipv a spin about its upright (its width goes
 *   with cos: a coin or a scrap of paper turning), shade its back's brightness; land: it stops on the floor it was
 *   made over (bounce: how much of its fall it keeps); flat: it lies flat there; streak: drawn as a streak this many
 *   seconds of its speed long; delay before it shows; ramp (R); fl more flags.
 */
const kind = (o) => ({ add: 1, a: 1, grav: 0, drag: 1, grow: 0, rot: 0, rotv: 0, wob: 0, mode: MODE.sprite, aspect: 1, flip: 0, flipv: 0, shade: 1, land: false, bounce: 0, flat: false, streak: 0, delay: 0, ramp: 0, fl: 0, ...o });

// Season 1
const CHALK_PUFF = kind({ add: 0, a: 0.75, grav: 0.25, drag: 3, grow: 0.45 });
const CHALK_MARK = kind({ add: 0, a: 0.95, mode: MODE.ground, aspect: 0.5 });
const CHALK_FALL = kind({ add: 0, a: 0.6, grav: 0.6, drag: 2, grow: 0.3, wob: 0.3 });
const BUBBLE = kind({ add: 0.15, a: 0.95, grav: -0.3, drag: 0.7, wob: 0.9, fl: F_POP | F_HOLD });
const PAPER = kind({ add: 0, grav: 2.4, drag: 3, wob: 0.8, land: true, flat: true, shade: 0.62 }); // (it flutters down at 0.8 m/s)
const NOTE = kind({ add: 0.25, grav: 4.4, drag: 0.5, wob: 0.4, land: true, bounce: 0.55 });
const SPARK = kind({ add: 0.8, grav: 9.8, drag: 0.6, land: true, bounce: 0.4, streak: 0.07, ramp: R.spark });
const HEEL = kind({ a: 0.95, grow: -3 });
const BAND = kind({ add: 0.4, a: 0.95, grav: 3.4, drag: 0.3, mode: MODE.seg, fl: F_LINEAR });
const CLOUDLET = kind({ add: 0, a: 0.9, grav: -0.1, drag: 2, grow: 0.3 });
const BLOCK = kind({ add: 0.55, a: 0.95, fl: F_FLICK });
const TAIL = kind({ drag: 1.5, grow: -0.36, mode: MODE.seg, ramp: R.comet, fl: F_LINEAR });
const HEAD = kind({});
const ICE = kind({ a: 0.9, drag: 1, rotv: 3, fl: F_TWINKLE });
const GLYPH = kind({ add: 0.6, ramp: R.code, fl: F_GLYPHS });
const TONGUE = kind({ add: 0.75, a: 0.95, grav: -1.2, drag: 2.2, grow: -0.45, aspect: 0.62, wob: 0.5, ramp: R.flame, fl: F_FLAMES });
const CORE = kind({ add: 0.85, a: 0.9, grav: -1.2, drag: 2.2, grow: -0.35, aspect: 0.55, wob: 0.5, ramp: R.core, fl: F_FLAMES });
const EMBER = kind({ grav: -0.8, drag: 0.9, wob: 1.2, ramp: R.ember });
const SOOT = kind({ add: 0, a: 0.25, grav: -0.6, drag: 1.2, grow: 0.7 });
const TWINKLE = kind({ add: 0.7, drag: 1.2, fl: F_TWINKLE });
const RAY = kind({ add: 0.85, a: 0.38, drag: 0.5, mode: MODE.column, aspect: 0.17, wob: 0.35, fl: F_WAVE });
const NOVA_CORE = kind({ drag: 2.5, grow: -0.6 });
const CRACKER_GLINT = kind({ drag: 2, grow: -0.12, fl: F_TWINKLE });
const CRACKER_RISE = kind({ streak: 0.09, drag: 0.4 });
const CRACKER_POP = kind({ grow: 2.4 });
const CRACKER_BLOOM = kind({ a: 0.95, grow: 1.9, grav: 0.4, drag: 2 });
const CRACKER_RAY = kind({ streak: 0.07, grav: 2.4, drag: 2.6 });
const CRACKER_BIT = kind({ grav: 2.4, drag: 2.4, grow: -0.05 });
const NOVA_BIT = kind({ drag: 1.4 });
const NOVA_FLASH = kind({ grow: 5 });
const NOVA_RING = kind({ a: 0.95, mode: MODE.ground, grow: 11, ramp: R.nova, fl: F_LINEAR });
const NOVA_SHELL = kind({ a: 0.7, grow: 7, ramp: R.nova, fl: F_LINEAR });
const NOVA_RAY = kind({ drag: 1.6, streak: 0.06 });
// Season 2
const GRAIN = kind({ add: 0, grav: 9.8, drag: 0.4, land: true });
const DUST = kind({ add: 0, a: 0.6, grav: -0.15, drag: 2.2, grow: 0.7 });
const DROP = kind({ add: 0.2, a: 1, grav: 9.8, drag: 0.5, streak: 0.035 });
const MIST = kind({ add: 0, a: 0.28, grav: -0.1, drag: 1.8, grow: 0.8 });
const FOAM = kind({ add: 0.05, a: 0.9, mode: MODE.ground, grow: -0.12 });
const FIZZ = kind({ add: 0.3, a: 0.95, grav: -1.2, drag: 3, fl: F_POP | F_HOLD });
const FLECK = kind({ add: 0.2, a: 0.95, grav: 3, drag: 0.8 });
const CREST = kind({ add: 0.1, a: 0.95, grav: 1.6, drag: 0.6, mode: MODE.seg, grow: 0.3 });
const PLANKTON = kind({ drag: 1, wob: 0.4, ramp: R.plankton });
const COIN = kind({ add: 0, grav: 9.8, drag: 0.25, land: true, flat: true, bounce: 0.35, fl: F_GLINT });
const PING = kind({ mode: MODE.ground, grow: 7, fl: F_LINEAR });
const ECHO = kind({ a: 0.45, mode: MODE.ground, grow: 7, fl: F_LINEAR });
const BLIP = kind({ a: 0.9, grow: -1.5 });
const INK = kind({ add: 0, a: 0.85, drag: 2.6, grow: 0.85, wob: 0.15 });
const INK_GLINT = kind({ rotv: 3, fl: F_TWINKLE });
const CHIP = kind({ add: 0.25, a: 1, grav: 9.8, drag: 0.4, land: true, flat: true, bounce: 0.3, shade: 0.85, fl: F_GLINT });
const RIPPLE = kind({ a: 0.9, mode: MODE.ground, grow: 1.5, fl: F_LINEAR });
const MOON_GLINT = kind({ rotv: 2, fl: F_TWINKLE });
const EXHAUST = kind({ a: 0.95, aspect: 0.5, grow: -0.8, ramp: R.exhaust, fl: F_TWINKLE });
const BILLOW = kind({ add: 0, a: 0.78, grav: -0.5, drag: 1.3, grow: 1.4, ramp: R.smoke });
const GLITTER = kind({ add: 0.8, drag: 1.1, fl: F_TWINKLE });
const BEAM = kind({ add: 0.85, a: 0.2, mode: MODE.column, aspect: 0.26 });
const POOL = kind({ add: 0.85, a: 0.35, mode: MODE.ground });
const CRESCENT = kind({ add: 0.6, grav: 0.3, drag: 1.2, wob: 0.3 });
const MOON_STAR = kind({ drag: 1, fl: F_TWINKLE });
const MOON_RING = kind({ a: 0.9, mode: MODE.ground, grow: 8, fl: F_LINEAR });
// the element sets' trails
const COAL = kind({ add: 0.9, a: 0.9, mode: MODE.ground, grow: -0.08, ramp: R.ember });
const SPLASH = kind({ a: 0.85, mode: MODE.ground, grow: 1.1, fl: F_LINEAR });
const WISP = kind({ add: 0.55, a: 0.55, drag: 1.4, wob: 0.9, aspect: 0.35, grow: 0.5 });
const CRACKLE = kind({ a: 0.95, grow: -3 });
const VOLT = kind({ add: 0.9, grav: 1.5, drag: 1.8, streak: 0.05, fl: F_TWINKLE });
const CROWN = kind({ add: 0.3, a: 0.9, grow: 1.2, fl: F_POP });
const SNOW = kind({ add: 0.25, a: 0.95, grav: 0.55, drag: 2, wob: 0.9, rotv: 1, land: true, shade: 0.9 });
// a wardrobe trail (a map find)
const LEAF = kind({ add: 0, grav: 1.3, drag: 2.6, wob: 1.1, land: true, flat: true, shade: 0.72, fl: F_SWING }); // (it sways down at 0.5 m/s)

/** A direction `a` radians round from behind you (positive: toward your right), as x and z into `out`. */
const fan = (o, a, out) => {
  const c = Math.cos(a), s = Math.sin(a);
  out[0] = o.bx * c + o.sx * s;
  out[1] = o.bz * c + o.sz * s;
  return out;
};
const D = [0, 0];

/**
 * The styles. Each draws its trail through emit(x, y, z, vx, vy, vz, colour, size, life, cell, kind) at the trail's
 * origin `o`: o.x/y/z (the feet), o.bx/bz (behind you, unit), o.sx/sz (your right), o.fx/fz (the foot that just
 * landed), o.floor (the ground under you, NONE in the air), o.air, o.moving (0..1.6, a walk is ~0.7), o.yaw, o.r
 * (richness 0..1 by week), o.t (seconds), o.k (the emission budget, 0..1), o.cx/cz (the camera's right).
 *   spawn (rate a second moving, idle standing, airRate in the air: `air` instead of spawn there when it has one);
 *   step(e, o, rnd, foot) on each footfall on the ground (foot -1 left, 1 right);
 *   tick(e, o, rnd, link) every `tickEvery` s while moving (and standing with tickIdle): link(lane, i) strings a
 *   ribbon's points together;  pulse(e, o, rnd) every `every(o)` s.
 */
/** The Firecracker Trail's little firework at x, y, z, after `wait` s: a flash, the bloom and its sparks, one color. */
function cracker(e, o, rnd, x, y, z, wait) {
  CRACKER_POP.delay = CRACKER_BLOOM.delay = CRACKER_BIT.delay = CRACKER_RAY.delay = wait;
  const c = pick(PAL.cracker, rnd()), a0 = rnd() * TAU, n = Math.max(6, Math.round(12 * o.k));
  CRACKER_BLOOM.rot = a0;
  e(x, y, z, 0, 0, 0, PAL.crackerPop, 0.28, 0.16, CELL.glow, CRACKER_POP);
  e(x, y, z, 0, 0.1, 0, c, 0.24, 0.46, CELL.firework, CRACKER_BLOOM);
  for (let i = 0; i < n; i++) {
    const u = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - u * u), a = i * 2.39996 + a0, s = 1.7 + rnd() * 0.5;
    e(x, y, z, Math.cos(a) * r * s, u * s + 0.35, Math.sin(a) * r * s, i % 4 ? c : PAL.crackerPop, i % 2 ? 0.05 : 0.075, 0.55 + rnd() * 0.3, i % 2 ? CELL.streak : CELL.sparkle, i % 2 ? CRACKER_RAY : CRACKER_BIT);
  }
}

const STYLES = {
  chalkDust: {
    // a fresh chalk line drawn on the grid behind you, in dashes, and a puff of pastel chalk dust at every step
    airRate: 7,
    tickEvery: 1 / 14,
    tick(e, o, rnd) {
      if (o.air) return;
      CHALK_MARK.rot = o.yaw + (rnd() - 0.5) * 0.08;
      e(o.x + o.bx * 0.3, o.floor + 0.02, o.z + o.bz * 0.3, 0, 0, 0, PAL.chalk[0], 0.3 + o.moving * 0.32, 3.2, CELL.smudge, CHALK_MARK);
    },
    step(e, o, rnd) {
      const c = pick(PAL.chalk, rnd());
      for (let i = 0, n = Math.max(2, Math.round(5 * o.k)); i < n; i++) {
        const a = rnd() * TAU, s = 0.4 + rnd() * 0.5;
        e(o.fx + o.bx * 0.05, o.floor + 0.05 + rnd() * 0.08, o.fz + o.bz * 0.05, Math.cos(a) * s + o.bx * 0.4, 0.35 + rnd() * 0.4, Math.sin(a) * s + o.bz * 0.4, rnd() < 0.7 ? c : pick(PAL.chalk, rnd()), 0.14 + rnd() * 0.12, 0.9 + rnd() * 0.6, CELL.dot, CHALK_PUFF);
      }
    },
    spawn(e, o, rnd) {
      e(o.x + (rnd() - 0.5) * 0.3, o.y + rnd() * 0.2, o.z + (rnd() - 0.5) * 0.3, o.bx * 0.3, -0.3, o.bz * 0.3, pick(PAL.chalk, rnd()), 0.12 + rnd() * 0.1, 1.1, CELL.dot, CHALK_FALL);
    },
  },
  bubbles: {
    // soap bubbles, most small and a few big, drifting up and swaying; each pops into droplets at its end
    rate: 10,
    idle: 1.5,
    spawn(e, o, rnd) {
      const s = 0.16 + rnd() * rnd() * 0.5;
      e(o.x + o.bx * 0.35 + (rnd() - 0.5) * 0.5, o.y + 0.45 + rnd() * 0.7, o.z + o.bz * 0.35 + (rnd() - 0.5) * 0.5, o.bx * 0.3 + (rnd() - 0.5) * 0.4, 0.25 + rnd() * 0.35, o.bz * 0.3 + (rnd() - 0.5) * 0.4, PAL.white, s, 1.6 + rnd() * 1.6, CELL.bubble, BUBBLE);
    },
  },
  confetti: {
    // scraps of paper thrown up from your shoulders: they flip as they flutter down and lie flat where they land
    rate: 18,
    spawn(e, o, rnd) {
      const a = rnd() * TAU, s = 0.5 + rnd() * 0.9;
      PAPER.rot = rnd() * TAU;
      PAPER.rotv = (rnd() - 0.5) * 6;
      PAPER.flip = rnd() * TAU;
      PAPER.flipv = (rnd() < 0.5 ? -1 : 1) * (7 + rnd() * 9);
      PAPER.aspect = 0.35 + rnd() * 0.25;
      e(o.x + o.bx * 0.25, o.y + 1.15 + rnd() * 0.4, o.z + o.bz * 0.25, Math.cos(a) * s + o.bx * 0.8, 0.8 + rnd() * 0.9, Math.sin(a) * s + o.bz * 0.8, pick(PAL.confetti, rnd()), 0.18 + rnd() * 0.07, 2.8 + rnd() * 0.8, CELL.paper, PAPER);
    },
  },
  musicNotes: {
    // a note hops out behind you at every step and bounces along the ground
    airRate: 4,
    step(e, o, rnd, foot) {
      NOTE.rot = foot * 0.25;
      NOTE.rotv = -foot * 0.4;
      e(o.x + o.bx * 0.35 + o.sx * foot * 0.2, o.y + 0.9 + rnd() * 0.3, o.z + o.bz * 0.35 + o.sz * foot * 0.2, o.bx * 0.6 + o.sx * foot * 0.5, 2.2 + rnd() * 0.6, o.bz * 0.6 + o.sz * foot * 0.5, pick(PAL.notes, rnd()), 0.3 + rnd() * 0.08, 1.4 + rnd() * 0.3, rnd() < 0.6 ? CELL.note : CELL.notes, NOTE);
    },
    air(e, o, rnd) {
      this.step(e, o, rnd, rnd() < 0.5 ? -1 : 1);
    },
  },
  sparks: {
    // a crackle at your heel at every step: a flash and a fan of sparks that streak, cool and bounce
    rate: 10,
    airRate: 30,
    step(e, o, rnd) {
      HEEL.rot = rnd() * TAU;
      e(o.fx + o.bx * 0.08, o.floor + 0.1, o.fz + o.bz * 0.08, 0, 0, 0, PAL.heel, 0.55, 0.12, CELL.burst, HEEL);
      for (let i = 0, n = Math.max(4, Math.round(14 * o.k)); i < n; i++) {
        const s = 2 + rnd() * 3.5;
        fan(o, (rnd() - 0.5) * 2.2, D);
        e(o.fx, o.floor + 0.05, o.fz, D[0] * s, 1 + rnd() * 2.6, D[1] * s, PAL.heel, 0.09 + rnd() * 0.04, 0.35 + rnd() * 0.35, CELL.streak, SPARK);
      }
    },
    spawn(e, o, rnd) {
      const s = 1 + rnd() * 2;
      fan(o, (rnd() - 0.5) * 2.4, D);
      e(o.x, o.y + 0.08, o.z, D[0] * s, o.air ? -1 - rnd() * 2 : 0.6 + rnd() * 1.5, D[1] * s, PAL.heel, 0.08 + rnd() * 0.04, 0.3 + rnd() * 0.3, CELL.streak, SPARK);
    },
  },
  rainbow: {
    // seven bands, red on top, arcing up behind you and down again; little clouds where it starts
    rate: 2.5,
    tickEvery: 1 / 24,
    spawn(e, o, rnd) {
      e(o.x + o.bx * 0.4 + (rnd() - 0.5) * 0.3, o.y + 0.35 + rnd() * 0.25, o.z + o.bz * 0.4 + (rnd() - 0.5) * 0.3, o.bx * 0.2, 0.1, o.bz * 0.2, PAL.cloud, 0.32 + rnd() * 0.12, 1.1, CELL.cloud, CLOUDLET);
    },
    tick(e, o, rnd, link) {
      for (let k = 0; k < 7; k++) link(k, e(o.x + o.bx * 0.3, o.y + 0.55 + (6 - k) * 0.085, o.z + o.bz * 0.3, 0, 2.3, 0, PAL.rainbow[k], 0.1, 1.35, CELL.band, BAND));
    },
  },
  glitch: {
    // blocks of you that didn't keep up: each split in magenta, white and cyan along the screen, snapped to a grid,
    // flickering; now and then a torn scan line
    rate: 24,
    spawn(e, o, rnd) {
      const q = (v) => Math.round(v * 8) / 8;
      const x = q(o.x + o.bx * 0.5 + (rnd() - 0.5) * 1.1), y = q(o.y + 0.15 + rnd() * 1.5), z = q(o.z + o.bz * 0.5 + (rnd() - 0.5) * 1.1);
      const s = 0.08 + rnd() * 0.1, l = 0.25 + rnd() * 0.35, d = 0.05 + s * 0.45, cl = rnd() < 0.2 ? CELL.scan : CELL.pixel;
      BLOCK.aspect = 1.5 + rnd() * 3.5;
      for (let k = -1; k <= 1; k++) e(x + o.cx * d * k, y, z + o.cz * d * k, 0, 0, 0, PAL.glitch[k + 1], s, l, cl, BLOCK);
    },
  },
  comet: {
    // a bright head on your back and a tail that tapers and cools from white to ice blue, shedding ice glitter
    rate: 8,
    tickEvery: 1 / 30,
    spawn(e, o, rnd) {
      const back = 0.3 + rnd() * 1.4;
      e(o.x + o.bx * back + (rnd() - 0.5) * 0.4, o.y + 0.75 + (rnd() - 0.5) * 0.4, o.z + o.bz * back + (rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.3, (rnd() - 0.5) * 0.3, (rnd() - 0.5) * 0.3, PAL.ice, 0.07 + rnd() * 0.06, 0.6, CELL.sparkle, ICE);
    },
    tick(e, o, rnd, link) {
      link(0, e(o.x + o.bx * 0.25, o.y + 0.85, o.z + o.bz * 0.25, 0, 0, 0, PAL.white, 0.44, 1, CELL.tail, TAIL)); // (a smooth streak: no jitter)
      e(o.x + o.bx * 0.4, o.y + 0.9, o.z + o.bz * 0.4, 0, 0, 0, PAL.cometHead, 0.9, 0.07, CELL.glow, HEAD);
    },
  },
  codeRain: {
    // columns of glyphs written top to bottom behind you, the newest white, the rest going lime and dark; they change
    rate: 5,
    spawn(e, o, rnd) {
      const back = 0.4 + rnd() * 0.8, side = (rnd() - 0.5) * 1.4;
      const x = o.x + o.bx * back + o.sx * side, z = o.z + o.bz * back + o.sz * side, top = o.y + 1.5 + rnd() * 0.9;
      for (let k = 0, n = 5 + Math.floor(rnd() * 4); k < n; k++) {
        GLYPH.delay = k * 0.06;
        e(x, top - k * 0.21, z, 0, 0, 0, PAL.white, 0.24, 0.75, CELL.glyph + Math.floor(rnd() * GLYPHS.length), GLYPH);
      }
      GLYPH.delay = 0;
    },
  },
  flame: {
    // low tongues of fire left burning on the ground where you run, white-gold at the root, orange, red at the tips,
    // with embers and a little smoke; in the air they stream back off your feet
    rate: 40,
    spawn(e, o, rnd) {
      const x = o.x + o.bx * 0.15 + (rnd() - 0.5) * 0.35, z = o.z + o.bz * 0.15 + (rnd() - 0.5) * 0.35, y = o.air ? o.y : o.floor;
      const vx = o.air ? o.bx * 1.5 : (rnd() - 0.5) * 0.2, vz = o.air ? o.bz * 1.5 : (rnd() - 0.5) * 0.2, vy = 0.6 + rnd() * 0.6, s = 0.36 + rnd() * 0.22;
      TONGUE.rot = CORE.rot = (rnd() - 0.5) * 0.25;
      e(x, y + s * 0.35, z, vx, vy, vz, PAL.white, s, 0.5 + rnd() * 0.2, CELL.flame0 + Math.floor(rnd() * 3), TONGUE);
      if (rnd() < 0.6) e(x, y + s * 0.22, z, vx, vy, vz, PAL.white, s * 0.55, 0.32, CELL.flame0 + Math.floor(rnd() * 3), CORE);
      if (rnd() < 0.12) e(x, y + 0.3, z, (rnd() - 0.5) * 0.6, 1.4 + rnd(), (rnd() - 0.5) * 0.6, PAL.white, 0.05, 0.9 + rnd() * 0.4, CELL.dot, EMBER);
      if (rnd() < 0.04 * o.k) e(x, y + 0.5, z, 0, 0.6, 0, PAL.soot, 0.3, 1.5, CELL.puff0, SOOT);
    },
  },
  starfield: {
    // a scatter of stars drifting out behind you as they fade: points of light with long thin spikes, and
    // five-pointed stars, all twinkling
    rate: 26,
    idle: 4,
    spawn(e, o, rnd) {
      const back = 0.3 + rnd() * 0.9, side = (rnd() - 0.5) * 1.6, kind = rnd();
      TWINKLE.rotv = (rnd() - 0.5) * 1.5;
      e(o.x + o.bx * back + o.sx * side, o.y + 0.2 + rnd() * 1.8, o.z + o.bz * back + o.sz * side, o.sx * side * 0.25 + o.bx * 0.2, 0.08, o.sz * side * 0.25 + o.bz * 0.2, pick(PAL.stars, rnd()), kind < 0.6 ? 0.14 + rnd() * rnd() * 0.2 : 0.09 + rnd() * 0.08, 1.4 + rnd() * 0.9, kind < 0.6 ? CELL.cross : CELL.star, TWINKLE);
    },
  },
  aurora: {
    // curtains of light: rays standing up behind you, green at their foot and violet above, swaying, their
    // brightness rippling along them
    rate: 34,
    idle: 6,
    spawn(e, o, rnd) {
      const back = 0.35 + rnd() * 0.4, side = (rnd() - 0.5) * 1.2, h = 1.2 + rnd() * 0.9;
      e(o.x + o.bx * back + o.sx * side, o.y + 0.35 + h * 0.5, o.z + o.bz * back + o.sz * side, 0, 0.12, 0, PAL.ray, h, 1.6 + rnd() * 0.5, CELL.aurora, RAY);
    },
  },
  supernova: {
    // a golden core trailing stars; every so often a white-hot flash, a shell and a ring across the ground
    rate: 30,
    idle: 6,
    every: (o) => (o.moving > 0.5 ? 1.5 : Infinity),
    spawn(e, o, rnd) {
      e(o.x + o.bx * 0.25, o.y + 0.9 + (rnd() - 0.5) * 0.2, o.z + o.bz * 0.25, (rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.3, (rnd() - 0.5) * 0.4, pick(PAL.nova, rnd() * rnd()), 0.42 + rnd() * 0.2, 0.65, CELL.glow, NOVA_CORE);
      if (rnd() < 0.5) {
        const a = rnd() * TAU, s = 0.8 + rnd() * 1.6;
        NOVA_BIT.rotv = (rnd() - 0.5) * 6;
        e(o.x, o.y + 0.4 + rnd() * 1.6, o.z, Math.cos(a) * s, 0.4 + rnd(), Math.sin(a) * s, pick(PAL.nova, rnd()), 0.16 + rnd() * 0.14, 0.9 + rnd() * 0.5, rnd() < 0.5 ? CELL.star : CELL.diamond, NOVA_BIT);
      }
    },
    pulse(e, o, rnd) {
      const y = o.air ? o.y : o.floor + 0.04;
      e(o.x, o.y + 0.9, o.z, 0, 0, 0, PAL.novaFlash, 1.2, 0.22, CELL.glow, NOVA_FLASH);
      e(o.x, y, o.z, 0, 0, 0, PAL.white, 0.6, 0.75, CELL.shock, NOVA_RING);
      e(o.x, o.y + 0.9, o.z, 0, 0, 0, PAL.white, 0.5, 0.45, CELL.shock, NOVA_SHELL);
      for (let i = 0, n = Math.max(6, Math.round(16 * o.k)); i < n; i++) {
        const a = (i / n) * TAU + rnd() * 0.2, s = 5 + rnd() * 2;
        e(o.x, o.y + 0.9, o.z, Math.cos(a) * s, (rnd() - 0.3) * 3, Math.sin(a) * s, pick(PAL.nova, rnd()), 0.06, 0.45, CELL.streak, NOVA_RAY);
      }
    },
  },
  // ---- Season 2, "Moontide": from the beach to the Moon -------------------------------------------------------
  sandPuffs: {
    // at every step a kick of sand grains, back and up, that fall and lie, and a puff of dust that hangs and spreads
    airRate: 3,
    step(e, o, rnd) {
      for (let i = 0, n = Math.max(4, Math.round(11 * o.k)); i < n; i++) {
        const s = 1 + rnd() * 2.2;
        fan(o, (rnd() - 0.5) * 1.6, D);
        e(o.fx, o.floor + 0.04, o.fz, D[0] * s, 1.2 + rnd() * 1.8, D[1] * s, pick(PAL.sand, rnd()), 0.045 + rnd() * 0.03, 0.7 + rnd() * 0.4, CELL.grain, GRAIN);
      }
      for (let i = 0; i < 2; i++) {
        DUST.rot = rnd() * TAU;
        e(o.fx + o.bx * 0.15, o.floor + 0.12, o.fz + o.bz * 0.15, o.bx * 0.5 + (rnd() - 0.5) * 0.3, 0.3, o.bz * 0.5 + (rnd() - 0.5) * 0.3, pick(PAL.dust, rnd()), 0.36 + rnd() * 0.16, 1 + rnd() * 0.5, CELL.sandcloud, DUST);
      }
    },
    spawn(e, o, rnd) {
      e(o.x + (rnd() - 0.5) * 0.3, o.y, o.z + (rnd() - 0.5) * 0.3, o.bx * 0.3, -0.5, o.bz * 0.3, pick(PAL.sand, rnd()), 0.05, 0.8, CELL.grain, GRAIN);
    },
  },
  seaSpray: {
    // bursts of spray flung back and to both sides, as if a wave just broke on you, a fine mist hanging after them
    rate: 6,
    every: (o) => (o.moving > 0.08 ? 0.55 / Math.min(1.5, 0.6 + o.moving * 0.5) : Infinity),
    spawn(e, o, rnd) {
      const s = 0.6 + rnd();
      fan(o, (rnd() - 0.5) * 2.6, D);
      e(o.x + o.bx * 0.2, o.y + 0.6 + rnd() * 0.5, o.z + o.bz * 0.2, D[0] * s, 1 + rnd(), D[1] * s, pick(PAL.spray, rnd()), 0.05 + rnd() * 0.03, 0.5 + rnd() * 0.3, CELL.drop, DROP);
    },
    pulse(e, o, rnd) {
      for (let i = 0, n = Math.max(8, Math.round(22 * o.k)); i < n; i++) {
        const s = 1.2 + rnd() * 2.2;
        fan(o, (rnd() - 0.5) * 2.8, D);
        e(o.x + o.bx * 0.2, o.y + 0.5 + rnd() * 0.5, o.z + o.bz * 0.2, D[0] * s, 2 + rnd() * 2.2, D[1] * s, pick(PAL.spray, rnd()), 0.06 + rnd() * 0.04, 0.6 + rnd() * 0.4, CELL.drop, DROP);
      }
      for (let i = 0; i < 2; i++) e(o.x + o.bx * 0.4 + (rnd() - 0.5) * 0.5, o.y + 0.6 + rnd() * 0.5, o.z + o.bz * 0.4 + (rnd() - 0.5) * 0.5, o.bx * 0.5, 0.4, o.bz * 0.5, PAL.mist, 0.45 + rnd() * 0.2, 1.1 + rnd() * 0.5, rnd() < 0.5 ? CELL.puff0 : CELL.puff1, MIST);
    },
  },
  seaFoam: {
    // a patch of foam at every step, lying on the ground, shrinking as little bubbles fizz up out of it and pop
    airRate: 6,
    step(e, o, rnd) {
      FOAM.rot = rnd() * TAU;
      e(o.fx, o.floor + 0.025, o.fz, 0, 0, 0, pick(PAL.foam, rnd()), 0.8 + rnd() * 0.3, 2.4 + rnd() * 0.8, CELL.foam, FOAM);
      for (let i = 0, n = Math.max(2, Math.round(7 * o.k)); i < n; i++) {
        const a = rnd() * TAU, d = rnd() * 0.35;
        FIZZ.delay = rnd() * 1.8;
        e(o.fx + Math.cos(a) * d, o.floor + 0.04, o.fz + Math.sin(a) * d, 0, 0.25 + rnd() * 0.3, 0, PAL.white, 0.07 + rnd() * 0.05, 0.18 + rnd() * 0.25, CELL.fizz, FIZZ);
      }
      FIZZ.delay = 0;
    },
    spawn(e, o, rnd) {
      e(o.x + (rnd() - 0.5) * 0.4, o.y + rnd() * 0.3, o.z + (rnd() - 0.5) * 0.4, o.bx * 0.3, -0.4, o.bz * 0.3, pick(PAL.foam, rnd()), 0.06 + rnd() * 0.06, 0.8, CELL.dot, FLECK);
    },
  },
  waveWake: {
    // a V of water peeling off both sides behind you: two crests of teal and white foam that rise, curl over and
    // sink as they spread, throwing flecks of foam
    rate: 14,
    tickEvery: 1 / 20,
    spawn(e, o, rnd) {
      const side = rnd() < 0.5 ? -1 : 1;
      e(o.x + o.bx * 0.5 + o.sx * side * 0.3, o.y + 0.25, o.z + o.bz * 0.5 + o.sz * side * 0.3, o.sx * side * (1.2 + rnd() * 0.6) + o.bx * 0.3, 0.8 + rnd() * 0.8, o.sz * side * (1.2 + rnd() * 0.6) + o.bz * 0.3, PAL.foam[0], 0.07 + rnd() * 0.06, 0.5 + rnd() * 0.3, CELL.dot, FLECK);
    },
    tick(e, o, rnd, link) {
      for (let k = 0; k < 2; k++) {
        const side = k ? 1 : -1;
        link(k, e(o.x + o.bx * 0.3 + o.sx * side * 0.18, o.y + 0.06, o.z + o.bz * 0.3 + o.sz * side * 0.18, o.sx * side * 1.8 + o.bx * 0.4, 0.9, o.sz * side * 1.8 + o.bz * 0.4, PAL.white, 0.4, 1.1, CELL.crest, CREST));
      }
    },
  },
  planktonGlow: {
    // specks in the water you pass through light up (a flash, then a slow cyan or lime glow) and drift
    rate: 30,
    idle: 3,
    spawn(e, o, rnd) {
      const a = rnd() * TAU, d = 0.2 + rnd() * 0.8, y = o.air ? o.y : o.floor;
      PLANKTON.ramp = rnd() < 0.7 ? R.plankton : R.plankLime;
      e(o.x + o.bx * 0.3 + Math.cos(a) * d, y + 0.05 + rnd() * rnd() * 1.1, o.z + o.bz * 0.3 + Math.sin(a) * d, (rnd() - 0.5) * 0.15, 0.05 + rnd() * 0.1, (rnd() - 0.5) * 0.15, PAL.white, 0.1 + rnd() * 0.12, 1.6 + rnd(), CELL.plankton, PLANKTON);
    },
  },
  doubloons: {
    // gold coins tossed out behind you, spinning (edge-on, then face-on with a glint), bouncing and lying flat
    rate: 9,
    spawn(e, o, rnd) {
      const a = rnd() * TAU, s = 0.5 + rnd() * 0.8;
      COIN.flip = rnd() * TAU;
      COIN.flipv = (8 + rnd() * 8) * (rnd() < 0.5 ? -1 : 1);
      COIN.rot = (rnd() - 0.5) * 0.4;
      e(o.x + o.bx * 0.3, o.y + 0.95 + rnd() * 0.25, o.z + o.bz * 0.3, Math.cos(a) * s + o.bx * 0.9, 2.4 + rnd() * 1.4, Math.sin(a) * s + o.bz * 0.9, PAL.coin, 0.28 + rnd() * 0.06, 1.9 + rnd() * 0.6, CELL.coin, COIN);
    },
  },
  sonarRings: {
    // a ping on a steady beat: a ring racing out across the ground from you, and a fainter echo after it
    every: (o) => (o.moving > 0.08 ? 0.7 : 1.4),
    pulse(e, o, rnd) {
      const y = (o.air ? o.y : o.floor) + 0.04;
      e(o.x, y, o.z, 0, 0, 0, PAL.sonar[0], 0.35, 1.15, CELL.ping, PING);
      ECHO.delay = 0.16;
      e(o.x, y, o.z, 0, 0, 0, PAL.sonar[1], 0.35, 1, CELL.ping, ECHO);
      ECHO.delay = 0;
      e(o.x, o.y + 0.1, o.z, 0, 0, 0, PAL.sonar[1], 0.35 + rnd() * 0.05, 0.16, CELL.glow, BLIP);
    },
  },
  inkCloud: {
    // squirts of dark violet ink shot out behind you, slowing and billowing into clouds, flecked with glints
    rate: 3,
    every: (o) => (o.moving > 0.08 ? 0.5 : Infinity),
    spawn(e, o, rnd) {
      const back = 0.6 + rnd() * 1.2;
      e(o.x + o.bx * back + (rnd() - 0.5) * 0.6, o.y + 0.5 + rnd() * 0.6, o.z + o.bz * back + (rnd() - 0.5) * 0.6, 0, 0.1, 0, PAL.inkGlint, 0.1, 0.6, CELL.sparkle, INK_GLINT);
    },
    pulse(e, o, rnd) {
      for (let i = 0, n = Math.max(3, Math.round(7 * o.k)); i < n; i++) {
        const s = 2 + rnd() * 1.6, sp = (rnd() - 0.5) * 0.9;
        INK.rot = rnd() * TAU;
        INK.rotv = (rnd() - 0.5) * 0.8;
        e(o.x + o.bx * 0.3, o.y + 0.55 + rnd() * 0.35, o.z + o.bz * 0.3, (o.bx + o.sx * sp) * s, (rnd() - 0.3) * 0.6, (o.bz + o.sz * sp) * s, pick(PAL.ink, rnd()), 0.36 + rnd() * 0.18, 1.6 + rnd() * 0.6, CELL.ink, INK);
      }
    },
  },
  seaGlass: {
    // frosted chips of sea glass tumbling out behind you, catching the light as they turn, landing flat
    rate: 12,
    spawn(e, o, rnd) {
      const a = rnd() * TAU, s = 0.4 + rnd() * 0.8;
      CHIP.rot = rnd() * TAU;
      CHIP.rotv = (rnd() - 0.5) * 9;
      CHIP.flip = rnd() * TAU;
      CHIP.flipv = (rnd() - 0.5) * 16;
      CHIP.aspect = 0.7 + rnd() * 0.5;
      e(o.x + o.bx * 0.25, o.y + 0.85 + rnd() * 0.4, o.z + o.bz * 0.25, Math.cos(a) * s + o.bx * 0.8, 1.8 + rnd() * 1.4, Math.sin(a) * s + o.bz * 0.8, pick(PAL.seaglass, rnd()), 0.17 + rnd() * 0.1, 2 + rnd() * 0.6, rnd() < 0.5 ? CELL.chip0 : CELL.chip1, CHIP);
    },
  },
  moonlitRipples: {
    // silver ripples spreading on the ground from every step, a second ring after the first, moonlight glinting on
    // them; standing still, a slow ripple now and then
    idle: 0.8,
    airRate: 2,
    step(e, o, rnd) {
      e(o.fx, o.floor + 0.03, o.fz, 0, 0, 0, PAL.ripples[0], 0.3, 1.6, CELL.ripple, RIPPLE);
      RIPPLE.delay = 0.2;
      e(o.fx, o.floor + 0.03, o.fz, 0, 0, 0, PAL.ripples[1], 0.2, 1.4, CELL.ripple, RIPPLE);
      RIPPLE.delay = 0;
      for (let i = 0, n = Math.max(1, Math.round(3 * o.k)); i < n; i++) {
        const a = rnd() * TAU, d = 0.3 + rnd() * 0.5;
        MOON_GLINT.delay = 0.2 + rnd() * 0.5;
        e(o.fx + Math.cos(a) * d, o.floor + 0.05, o.fz + Math.sin(a) * d, 0, 0.05, 0, PAL.ripples[2], 0.06 + rnd() * 0.05, 0.5 + rnd() * 0.4, CELL.sparkle, MOON_GLINT);
      }
      MOON_GLINT.delay = 0;
    },
    spawn(e, o, rnd) {
      e(o.x, (o.air ? o.y : o.floor) + 0.03, o.z, 0, 0, 0, PAL.ripples[rnd() < 0.5 ? 0 : 1], 0.3, 1.6, CELL.ripple, RIPPLE);
    },
  },
  rocketSmoke: {
    // a rocket's exhaust jet at your feet (a cone with shock diamonds, white-gold to orange) over billowing launch
    // smoke (lit orange where it leaves the jet, then white to grey), with sparks; in the air the plume pours down
    rate: 22,
    airRate: 30,
    spawn(e, o, rnd) {
      const js = 0.5 + rnd() * 0.12;
      e(o.x + o.bx * 0.1, o.y + (o.air ? -js * 0.45 : js * 0.45), o.z + o.bz * 0.1, o.bx * 0.3, 0, o.bz * 0.3, PAL.white, js, 0.08, CELL.jet, EXHAUST);
      BILLOW.rot = rnd() * TAU;
      BILLOW.rotv = (rnd() - 0.5) * 0.6;
      e(o.x + o.bx * 0.3 + (rnd() - 0.5) * 0.3, o.y + (o.air ? -0.1 : 0.25), o.z + o.bz * 0.3 + (rnd() - 0.5) * 0.3, o.bx * 0.9 + (rnd() - 0.5) * 0.8, (o.air ? -1.6 - rnd() : 0.2) + rnd() * 0.4, o.bz * 0.9 + (rnd() - 0.5) * 0.8, PAL.white, 0.4 + rnd() * 0.25, 1.9 + rnd() * 0.7, rnd() < 0.5 ? CELL.puff0 : CELL.puff1, BILLOW);
      if (rnd() < 0.25) {
        fan(o, (rnd() - 0.5) * 2, D);
        e(o.x, o.y + 0.15, o.z, D[0] * 2.5, o.air ? -2 : 1 + rnd() * 2, D[1] * 2.5, PAL.heel, 0.03, 0.45, CELL.streak, SPARK);
      }
    },
  },
  stardust: {
    // glitter flakes and sparkles in pink, gold and blue, wound in a two-armed spiral round the line you take,
    // twinkling and turning
    rate: 42,
    idle: 8,
    spawn(e, o, rnd) {
      const a = o.t * 7 + (rnd() < 0.5 ? 0 : Math.PI) + (rnd() - 0.5) * 0.5, r = 0.35 + rnd() * 0.2, s = 1.1 + rnd() * 0.5;
      const ca = Math.cos(a), sa = Math.sin(a);
      GLITTER.rotv = (rnd() - 0.5) * 8;
      e(o.x + o.bx * 0.4 + o.sx * ca * r, o.y + 0.85 + sa * r, o.z + o.bz * 0.4 + o.sz * ca * r, -o.sx * sa * s + o.bx * 0.3, ca * s, -o.sz * sa * s + o.bz * 0.3, pick(PAL.glitter, rnd()), 0.08 + rnd() * rnd() * 0.16, 1.2 + rnd() * 0.6, rnd() < 0.65 ? CELL.flake : CELL.sparkle, GLITTER);
    },
  },
  moonbeam: {
    // a shaft of moonlight standing on you with a pool of light at its foot, following you; crescent moons and stars
    // drift out of it, and now and then a ring of moonlight runs across the ground
    rate: 9,
    idle: 4,
    tickEvery: 1 / 16,
    tickIdle: true,
    every: (o) => (o.moving > 0.5 ? 1.8 : Infinity),
    spawn(e, o, rnd) {
      const a = rnd() * TAU, s = 0.5 + rnd() * 0.7, moon = rnd() < 0.5;
      (moon ? CRESCENT : MOON_STAR).rotv = (rnd() - 0.5) * 2;
      e(o.x + Math.cos(a) * 0.25, o.y + 0.4 + rnd() * 2, o.z + Math.sin(a) * 0.25, Math.cos(a) * s + o.bx * 0.4, 0.15, Math.sin(a) * s + o.bz * 0.4, moon ? PAL.moonGold : PAL.moonStar, moon ? 0.2 + rnd() * 0.1 : 0.12 + rnd() * 0.1, 1.3 + rnd() * 0.5, moon ? CELL.crescent : rnd() < 0.5 ? CELL.star : CELL.sparkle, moon ? CRESCENT : MOON_STAR);
    },
    tick(e, o) {
      e(o.x, o.y + 1.7, o.z, 0, 0, 0, PAL.beam, 3.4, 0.3, CELL.beam, BEAM);
      e(o.x, (o.air ? o.y : o.floor) + 0.03, o.z, 0, 0, 0, PAL.beam, 1.3, 0.3, CELL.dot, POOL);
    },
    pulse(e, o, rnd) {
      e(o.x, (o.air ? o.y : o.floor) + 0.04, o.z, 0, 0, 0, PAL.beam, 0.5, 0.8, CELL.shock, MOON_RING);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + rnd() * 0.3;
        MOON_STAR.rotv = -4;
        e(o.x, o.y + 0.4, o.z, Math.cos(a) * 1.8, 1.4, Math.sin(a) * 1.8, PAL.moonGold, 0.2, 0.8, CELL.star, MOON_STAR);
      }
    },
  },
  // ---- wardrobe trails (lib/seeds/wardrobe-catalogue.json `slot: "trail"`, `trail`: the style) -----------------------
  fallingLeaves: {
    // autumn leaves let go above and behind you: each one rocks from side to side and turns over as it sways down,
    // then lies flat where it lands; your steps kick a few up off the ground again
    rate: 12,
    idle: 3,
    spawn(e, o, rnd) {
      const back = 0.2 + rnd() * 0.6, side = (rnd() - 0.5) * 1.2;
      LEAF.rot = (rnd() - 0.5) * 1.2;
      LEAF.flip = rnd() * TAU;
      LEAF.flipv = (rnd() < 0.5 ? -1 : 1) * (2.5 + rnd() * 3);
      e(o.x + o.bx * back + o.sx * side, o.y + 1.1 + rnd() * 0.7, o.z + o.bz * back + o.sz * side, o.bx * 0.3 + (rnd() - 0.5) * 0.4, -0.2, o.bz * 0.3 + (rnd() - 0.5) * 0.4, pick(PAL.leaves, rnd()), 0.22 + rnd() * 0.1, 4.4 + rnd() * 1.2, rnd() < 0.55 ? CELL.leaf0 : CELL.leaf1, LEAF);
    },
    step(e, o, rnd, foot) {
      if (rnd() < 0.5) return;
      LEAF.rot = rnd() * TAU;
      LEAF.flip = rnd() * TAU;
      LEAF.flipv = (rnd() < 0.5 ? -1 : 1) * (4 + rnd() * 3);
      e(o.fx + o.bx * 0.1, o.floor + 0.05, o.fz + o.bz * 0.1, o.bx * 0.8 + o.sx * foot * 0.4, 1.3 + rnd() * 0.6, o.bz * 0.8 + o.sz * foot * 0.4, pick(PAL.leaves, rnd()), 0.22 + rnd() * 0.08, 2.8 + rnd() * 0.6, rnd() < 0.55 ? CELL.leaf0 : CELL.leaf1, LEAF);
    },
  },
  firecracker: {
    // Firecracker Trail (New Year's): a spark whizzes up from every footstep and bursts into a little firework, one color
    // each, its sparks dropping and going out; a crackle of gold behind you between them
    rate: 10,
    idle: 2,
    spawn(e, o, rnd) {
      const x = o.x + o.bx * 0.35 + (rnd() - 0.5) * 0.5, y = o.y + 0.25 + rnd() * 0.9, z = o.z + o.bz * 0.35 + (rnd() - 0.5) * 0.5;
      e(x, y, z, (rnd() - 0.5) * 0.8, 0.3 + rnd() * 0.6, (rnd() - 0.5) * 0.8, pick(PAL.cracker, rnd() * 0.3), 0.1 + rnd() * 0.08, 0.35 + rnd() * 0.3, CELL.sparkle, CRACKER_GLINT);
      if (o.air && o.moving && rnd() < 0.22) cracker(e, o, rnd, x + o.sx * (rnd() - 0.5) * 1.2, y + 0.3, z + o.sz * (rnd() - 0.5) * 1.2, 0); // (off the ground they go off behind you)
    },
    step(e, o, rnd) {
      if (o.floor === NONE) return;
      const a = rnd() * TAU, lean = 0.25 + rnd() * 0.35, up = 0.95 + rnd() * 0.75, T = 0.26;
      const x = o.fx + o.bx * 0.35 + Math.cos(a) * lean, z = o.fz + o.bz * 0.35 + Math.sin(a) * lean, y = o.floor + up;
      e(o.fx + o.bx * 0.2, o.floor + 0.05, o.fz + o.bz * 0.2, (x - o.fx - o.bx * 0.2) / T, up / T, (z - o.fz - o.bz * 0.2) / T, PAL.crackerRise, 0.05, T, CELL.streak, CRACKER_RISE);
      cracker(e, o, rnd, x, y, z, T);
    },
  },
  // ---- the element sets' trails (wardrobe types 397, 408, 419, 430, 441, 452: contracts/sendlings/ELEMENTS.md) --------
  emberTrail: {
    // Ember Trail: every footprint left as a glowing coal that cools, and embers rising from it and from behind you
    rate: 12,
    idle: 3,
    spawn(e, o, rnd) {
      e(o.x + o.bx * 0.3 + (rnd() - 0.5) * 0.4, o.y + 0.2 + rnd() * 0.6, o.z + o.bz * 0.3 + (rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.3, 0.5 + rnd() * 0.6, (rnd() - 0.5) * 0.3, PAL.white, 0.05 + rnd() * 0.04, 1.2 + rnd() * 0.6, CELL.dot, EMBER);
    },
    step(e, o, rnd) {
      if (o.floor === NONE) return;
      COAL.rot = rnd() * TAU;
      e(o.fx, o.floor + 0.02, o.fz, 0, 0, 0, PAL.white, 0.22, 1.6, CELL.coal, COAL);
      for (let i = 0, n = Math.max(2, Math.round(6 * o.k)); i < n; i++) e(o.fx + (rnd() - 0.5) * 0.15, o.floor + 0.05, o.fz + (rnd() - 0.5) * 0.15, (rnd() - 0.5) * 0.5, 0.9 + rnd() * 0.9, (rnd() - 0.5) * 0.5, PAL.white, 0.04 + rnd() * 0.03, 0.9 + rnd() * 0.5, CELL.dot, EMBER);
    },
  },
  dropletTrail: {
    // Droplet Trail: a splash thrown up at every step, a ripple spreading where the foot came down, a fine drip behind
    rate: 8,
    idle: 2,
    spawn(e, o, rnd) {
      e(o.x + o.bx * 0.25 + (rnd() - 0.5) * 0.3, o.y + 0.5 + rnd() * 0.5, o.z + o.bz * 0.25 + (rnd() - 0.5) * 0.3, o.bx * 0.2, 0, o.bz * 0.2, PAL.drop, 0.05, 0.7, CELL.dot, DROP);
    },
    step(e, o, rnd) {
      if (o.floor === NONE) return;
      e(o.fx, o.floor + 0.02, o.fz, 0, 0, 0, pick(PAL.foam, rnd()), 0.18, 0.8, CELL.shock, SPLASH);
      e(o.fx, o.floor + 0.12, o.fz, 0, 0.3, 0, pick(PAL.spray, rnd()), 0.26, 0.35, CELL.splash, CROWN);
      for (let i = 0, n = Math.max(3, Math.round(9 * o.k)); i < n; i++) {
        const a = rnd() * TAU, sp = 0.6 + rnd() * 0.9;
        e(o.fx, o.floor + 0.05, o.fz, Math.cos(a) * sp, 1.4 + rnd() * 1.2, Math.sin(a) * sp, pick(PAL.spray, rnd()), 0.05 + rnd() * 0.03, 0.5 + rnd() * 0.3, CELL.dot, DROP);
      }
    },
  },
  dustTrail: {
    // Dust Trail: a puff of dry earth at every step and a few pebbles kicked back that roll to a stop
    rate: 4,
    step(e, o, rnd, foot) {
      if (o.floor === NONE) return;
      for (let i = 0, n = Math.max(2, Math.round(4 * o.k)); i < n; i++) {
        DUST.rotv = (rnd() - 0.5) * 0.8;
        e(o.fx + o.bx * 0.1 + (rnd() - 0.5) * 0.2, o.floor + 0.08, o.fz + o.bz * 0.1 + (rnd() - 0.5) * 0.2, o.bx * 0.6 + (rnd() - 0.5) * 0.4, 0.25 + rnd() * 0.3, o.bz * 0.6 + (rnd() - 0.5) * 0.4, pick(PAL.earthDust, rnd()), 0.28 + rnd() * 0.2, 1.4 + rnd() * 0.6, rnd() < 0.5 ? CELL.puff0 : CELL.puff1, DUST);
      }
      for (let i = 0; i < 2; i++) {
        CHIP.rot = rnd() * TAU;
        e(o.fx, o.floor + 0.06, o.fz, o.bx * (1.2 + rnd()) + o.sx * foot * 0.3, 1 + rnd() * 0.8, o.bz * (1.2 + rnd()) + o.sz * foot * 0.3, pick(PAL.pebbles, rnd()), 0.08 + rnd() * 0.05, 2.4, CELL.pebble, CHIP);
      }
    },
    spawn(e, o, rnd) {
      // in the air: grit shaken loose, falling away behind you
      if (o.air) return e(o.x + (rnd() - 0.5) * 0.3, o.y, o.z + (rnd() - 0.5) * 0.3, o.bx * 0.8, -0.5, o.bz * 0.8, pick(PAL.pebbles, rnd()), 0.06 + rnd() * 0.04, 1.4, CELL.pebble, GRAIN);
      e(o.x + o.bx * 0.3, (o.floor === NONE ? o.y : o.floor) + 0.1, o.z + o.bz * 0.3, o.bx * 0.4, 0.15, o.bz * 0.4, pick(PAL.earthDust, rnd()), 0.35, 1.6, CELL.puff0, DUST);
    },
  },
  wispTrail: {
    // Wisp Trail: wisps of wind curling off you in a loose spiral, and the odd puff of cloud
    rate: 20,
    idle: 5,
    spawn(e, o, rnd) {
      const a = o.t * 5 + rnd() * 0.8, r = 0.3 + rnd() * 0.25, ca = Math.cos(a), sa = Math.sin(a);
      WISP.rot = a;
      e(o.x + o.bx * 0.3 + o.sx * ca * r, o.y + 0.5 + sa * r * 0.8 + rnd() * 0.4, o.z + o.bz * 0.3 + o.sz * ca * r, -o.sx * sa * 1.2 + o.bx * 0.8, ca * 0.6, -o.sz * sa * 1.2 + o.bz * 0.8, pick(PAL.wind, rnd()), 0.26 + rnd() * 0.2, 0.9 + rnd() * 0.5, CELL.wisp, WISP);
      if (rnd() < 0.08) e(o.x + o.bx * 0.6, o.y + 0.9 + rnd() * 0.6, o.z + o.bz * 0.6, o.bx * 0.3, 0.1, o.bz * 0.3, PAL.cloud, 0.35 + rnd() * 0.2, 1.8, CELL.cloud, MIST);
    },
  },
  sparkTrail: {
    // Spark Trail: a blue-white crackle at every step and a fan of charged sparks that zip off and wink out
    rate: 6,
    airRate: 18,
    step(e, o, rnd) {
      if (o.floor === NONE) return;
      CRACKLE.rot = rnd() * TAU;
      e(o.fx + o.bx * 0.06, o.floor + 0.3, o.fz + o.bz * 0.06, 0, 0, 0, pick(PAL.volt, rnd()), 0.6, 0.12, CELL.bolt, CRACKLE);
      for (let i = 0, n = Math.max(4, Math.round(12 * o.k)); i < n; i++) {
        const sp = 2.4 + rnd() * 3;
        fan(o, (rnd() - 0.5) * 2.6, D);
        e(o.fx, o.floor + 0.08, o.fz, D[0] * sp, 0.6 + rnd() * 1.8, D[1] * sp, pick(PAL.volt, rnd()), 0.06 + rnd() * 0.04, 0.25 + rnd() * 0.25, CELL.streak, VOLT);
      }
    },
    spawn(e, o, rnd) {
      fan(o, (rnd() - 0.5) * 2, D);
      e(o.x, o.y + 0.3 + rnd() * 0.6, o.z, D[0] * 1.5, (rnd() - 0.5) * 1.5, D[1] * 1.5, pick(PAL.volt, rnd()), 0.05, 0.3, CELL.streak, VOLT);
    },
  },
  snowfallTrail: {
    // Snowfall Trail: snowflakes let go above and behind you, turning as they sway down and settling where they land;
    // a glint of frost at every step
    rate: 16,
    idle: 4,
    spawn(e, o, rnd) {
      const back = 0.2 + rnd() * 0.7, side = (rnd() - 0.5) * 1.2;
      SNOW.rot = rnd() * TAU;
      e(o.x + o.bx * back + o.sx * side, o.y + 1 + rnd() * 0.8, o.z + o.bz * back + o.sz * side, o.bx * 0.2 + (rnd() - 0.5) * 0.3, -0.15, o.bz * 0.2 + (rnd() - 0.5) * 0.3, pick(PAL.snow, rnd()), 0.12 + rnd() * 0.08, 3.6 + rnd() * 1.2, CELL.crystal, SNOW);
    },
    step(e, o, rnd) {
      if (o.floor === NONE) return;
      TWINKLE.rotv = (rnd() - 0.5) * 2;
      e(o.fx, o.floor + 0.04, o.fz, 0, 0.05, 0, PAL.ice, 0.12, 0.7, CELL.sparkle, TWINKLE);
    },
  },
};
/** Season 1's trails by week, the fallback for a trail of a later season without its own style. */
const BY_WEEK = ["chalkDust", "bubbles", "confetti", "musicNotes", "sparks", "rainbow", "glitch", "comet", "codeRain", "flame", "starfield", "aurora", "supernova"];
export const TRAIL_STYLES = Object.keys(STYLES);
/** True when `key` has a style of its own (not a borrowed Season 1 week's). */
export const hasStyle = (key) => Object.hasOwn(STYLES, key);
export const styleFor = (key, week = 1) => STYLES[key] ?? STYLES[BY_WEEK[Math.max(0, Math.min(12, week - 1))]];

/**
 * The pool. Options: max (particles; a phone's default is smaller), name, scale (on every size), meta (reads
 * meta.engine.tier and meta.daynight.state.day when there), phone (default: a coarse pointer), atlas (false: none, for
 * tests in Node).
 */
export function createTrails(scene, { max, name = "trails", scale = 1, meta = null, phone, atlas: useAtlas = true } = {}) {
  phone ??= lightChip();
  max ??= phone ? 1800 : N;
  // what is drawn (the instance attributes) ...
  const pos = new Float32Array(max * 3), dir = new Float32Array(max * 3), icol = new Float32Array(max * 4), isz = new Float32Array(max * 4), imd = new Float32Array(max * 2);
  // ... and how each particle lives
  const vel = new Float32Array(max * 3), base = new Float32Array(max * 3);
  const size = new Float32Array(max), life = new Float32Array(max), maxLife = new Float32Array(max), a0 = new Float32Array(max), grav = new Float32Array(max), drag = new Float32Array(max), grow = new Float32Array(max), rot = new Float32Array(max), rotv = new Float32Array(max), wob = new Float32Array(max), seed = new Float32Array(max);
  const aspect = new Float32Array(max), flip = new Float32Array(max), flipv = new Float32Array(max), shade = new Float32Array(max), floor = new Float32Array(max), bounce = new Float32Array(max), stretch = new Float32Array(max), delay = new Float32Array(max);
  const pa = new Float32Array(max); // each particle's own alpha this frame (a ribbon segment fades into its next point's)
  const flags = new Uint16Array(max), ramp = new Uint8Array(max), gen = new Uint32Array(max), next = new Int32Array(max).fill(-1), nextGen = new Uint32Array(max);

  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const inst = (a, n) => new THREE.InstancedBufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
  const A = { iPos: inst(pos, 3), iDir: inst(dir, 3), iCol: inst(icol, 4), iSz: inst(isz, 4), iMd: inst(imd, 2) };
  for (const [k, v] of Object.entries(A)) geo.setAttribute(k, v);
  const ALL = Object.values(A);
  geo.instanceCount = 0;
  const uniforms = { uAtlas: { value: useAtlas ? atlas() : null }, uLight: { value: 1 } };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide });
  mat.name = "Neon_trails";
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  scene.add(mesh);

  // the next slot; the slots in use (twice what's alive, so the draw range and uploads stay small); one past the highest
  // slot alive (the draw range)
  let cursor = 0, win = Math.min(max, 512), top = 0;
  const rnd = Math.random;
  let sizeK = 1, curFloor = NONE, curF = null;
  function emit(x, y, z, vx, vy, vz, c, s, l, cl, k) {
    let i = cursor;
    for (let n = 0; life[i] > 0 && n < 6; n++) i = i + 1 >= win ? 0 : i + 1; // pass over the living (a coin lying on the ground outlives a spark)
    cursor = i + 1 >= win ? 0 : i + 1;
    gen[i]++;
    const j = i * 3;
    pos[j] = x;
    pos[j + 1] = y;
    pos[j + 2] = z;
    vel[j] = vx;
    vel[j + 1] = vy;
    vel[j + 2] = vz;
    base[j] = c[0];
    base[j + 1] = c[1];
    base[j + 2] = c[2];
    size[i] = s * sizeK * scale;
    life[i] = maxLife[i] = l;
    a0[i] = k.a;
    grav[i] = k.grav;
    drag[i] = k.drag;
    grow[i] = k.grow * scale;
    rot[i] = k.rot;
    rotv[i] = k.rotv;
    wob[i] = k.wob;
    aspect[i] = k.aspect;
    flip[i] = k.flip;
    flipv[i] = k.flipv;
    shade[i] = k.shade;
    floor[i] = k.land ? curFloor : NONE;
    bounce[i] = k.bounce;
    stretch[i] = k.streak;
    delay[i] = k.delay;
    ramp[i] = k.ramp;
    seed[i] = rnd() * TAU;
    flags[i] = k.fl | (k.flat ? F_FLAT : 0) | (k.streak ? F_STREAK : 0);
    next[i] = -1;
    isz[i * 4 + 3] = cl;
    icol[i * 4 + 3] = pa[i] = 0;
    imd[i * 2] = k.streak ? MODE.seg : k.mode;
    imd[i * 2 + 1] = k.add;
    if (i + 1 > top) top = i + 1;
    return i;
  }
  /** Strings ribbon point `i` on after the last point of lane `lane` of the trail being drawn. */
  function link(lane, i) {
    const f = curF, p = f.lane[lane];
    if (p >= 0 && gen[p] === f.laneGen[lane] && life[p] > 0) {
      next[p] = i;
      nextGen[p] = gen[i];
    }
    f.lane[lane] = i;
    f.laneGen[lane] = gen[i];
    flags[i] |= F_RIBBON;
  }
  const POP_DROP = kind({ add: 0.5, a: 0.9, grav: 6, drag: 1 }), POP_RING = kind({ add: 0.6, a: 0.8, grow: 6 });
  /** A bubble's end: a flash of its film and, for a big one, droplets flying off. */
  function pop(i) {
    const j = i * 3, s = size[i];
    curFloor = NONE;
    sizeK = 1;
    emit(pos[j], pos[j + 1], pos[j + 2], 0, 0, 0, PAL.white, s * 0.9 / scale, 0.08, CELL.shock, POP_RING);
    if (s < 0.1) return;
    for (let k = 0; k < 5; k++) {
      const a = rnd() * TAU, v = 1 + rnd();
      emit(pos[j] + Math.cos(a) * s * 0.4, pos[j + 1], pos[j + 2] + Math.sin(a) * s * 0.4, Math.cos(a) * v, rnd() * v, Math.sin(a) * v, PAL.drop, 0.035, 0.22, CELL.dot, POP_DROP);
    }
  }

  const followers = new Map(); // id -> { obj, ry, motion, style, key, week, acc, px, py, pz, has, stepPh, foot, tickT, pulseT, lane, laneGen, own }
  const wp = new THREE.Vector3();
  const o = { x: 0, y: 0, z: 0, bx: 0, bz: 0, sx: 0, sz: 0, fx: 0, fz: 0, floor: NONE, air: false, moving: 0, yaw: 0, r: 0, t: 0, k: 1, cx: 1, cz: 0 };
  const endRibbons = (f) => f.lane.fill(-1);
  let crowd = 0, fill = 0; // other players trailing, and the share of the pool alive, last frame

  function update(dt, t, camera, _px, reduced = false) {
    const tier = meta?.engine?.tier ?? 3, day = meta?.daynight?.state?.day;
    uniforms.uLight.value = day == null ? 1 : 0.3 + 0.7 * day;
    const tierK = (tier >= 3 ? 1 : tier === 2 ? 0.7 : 0.45) * (phone ? 0.7 : 1) * (reduced ? 0.5 : 1);
    const reach = 60 * (VIEW.k || 1);
    const m = camera.matrixWorld.elements, cl = Math.hypot(m[0], m[2]) || 1;
    o.cx = m[0] / cl;
    o.cz = m[2] / cl;
    let others = 0;
    // emit
    for (const f of followers.values()) {
      if (!f.style) continue;
      f.obj.getWorldPosition(wp);
      if (!f.has) {
        f.px = wp.x;
        f.py = wp.y;
        f.pz = wp.z;
        f.has = true;
        continue;
      }
      const dx = wp.x - f.px, dz = wp.z - f.pz, vy = (wp.y - f.py) / Math.max(dt, 1e-3);
      f.px = wp.x;
      f.py = wp.y;
      f.pz = wp.z;
      const speed = Math.hypot(dx, dz) / Math.max(dt, 1e-3);
      const far = camera.position.distanceTo(wp);
      if (speed > 40 || !f.obj.visible || far > reach) {
        endRibbons(f); // a warp, not a step; or out of sight
        continue;
      }
      if (!f.own) others++;
      const mo = f.motion?.();
      const air = mo ? Boolean(mo.fly || mo.float || !mo.grounded) : Math.abs(vy) > 2.5;
      const style = f.style, r = Math.max(0, Math.min(1, (f.week - 1) / 12));
      const moving = Math.min(1.6, speed / 4.6);
      // others share what's left: fewer each in a crowd, and fewer still as the pool fills (yours never thins)
      const room = fill > 0.7 ? Math.max(0.05, (1 - fill) / 0.3) : 1;
      const k = Math.min(1, tierK * (far < 15 ? 1 : 15 / far) * (f.own ? 1 : Math.min(1, 8 / Math.max(1, crowd)) * room));
      const fwd = f.ry();
      o.x = wp.x;
      o.y = wp.y;
      o.z = wp.z;
      o.bx = -Math.sin(fwd);
      o.bz = -Math.cos(fwd);
      o.sx = -Math.cos(fwd); // your right: (−cos, sin) of your heading's (sin, cos)
      o.sz = Math.sin(fwd);
      o.floor = air ? NONE : wp.y;
      o.air = air;
      o.moving = moving;
      o.yaw = fwd;
      o.r = r;
      o.t = t;
      o.k = k;
      sizeK = 0.9 + r * 0.2;
      curFloor = o.floor;
      curF = f;
      // the steady stream
      const rate = air ? (style.airRate ?? style.rate ?? 0) * Math.max(0.3, moving) : moving > 0.08 ? (style.rate ?? 0) * (0.8 + r * 0.6) * moving : (style.idle ?? 0) * (0.6 + r);
      f.acc += rate * k * dt;
      if (f.acc >= 1) {
        let n = Math.min(8, Math.floor(f.acc));
        f.acc -= n;
        const spawn = air && style.air ? style.air : style.spawn;
        while (spawn && n-- > 0) spawn.call(style, emit, o, rnd);
      }
      // footfalls: in step with a walk or a run (about 2.4 and 3.7 a second)
      if (style.step && !air && moving > 0.08) {
        f.stepPh += dt * (1.5 + speed * 0.3);
        while (f.stepPh >= 1) {
          f.stepPh -= 1;
          f.foot = -f.foot;
          o.fx = wp.x + o.sx * f.foot * 0.13 + o.bx * 0.05;
          o.fz = wp.z + o.sz * f.foot * 0.13 + o.bz * 0.05;
          style.step(emit, o, rnd, f.foot);
        }
      }
      // ribbons and anything else on a fixed beat while you move
      if (style.tick && (moving > 0.05 || style.tickIdle)) {
        f.tickT += dt;
        const every = (style.tickEvery ?? 0.05) * (tierK < 0.6 ? 1.5 : 1);
        if (f.tickT >= every) {
          f.tickT %= every;
          style.tick(emit, o, rnd, link);
        }
      } else if (style.tick) endRibbons(f);
      // pulses
      if (style.pulse) {
        f.pulseT += dt;
        if (f.pulseT >= style.every(o)) {
          f.pulseT = 0;
          style.pulse(emit, o, rnd);
        }
      }
      curF = null;
    }
    crowd = others;
    // move
    let hi = 0, alive = 0;
    for (let i = 0; i < top; i++) {
      const c4 = i * 4;
      if (life[i] <= 0) {
        icol[c4 + 3] = 0;
        continue;
      }
      hi = i + 1;
      alive++;
      if (delay[i] > 0) {
        delay[i] -= dt;
        icol[c4 + 3] = 0;
        continue;
      }
      life[i] -= dt;
      const fl = flags[i];
      if (life[i] <= 0) {
        icol[c4 + 3] = 0;
        if (fl & F_POP) pop(i);
        continue;
      }
      const j = i * 3;
      if (!(fl & F_REST)) {
        const kd = Math.max(0, 1 - drag[i] * dt);
        vel[j] *= kd;
        vel[j + 1] = vel[j + 1] * kd - grav[i] * dt;
        vel[j + 2] *= kd;
        const w = wob[i] ? Math.sin(t * 5 + seed[i]) * wob[i] * dt : 0;
        pos[j] += vel[j] * dt + w;
        pos[j + 1] += vel[j + 1] * dt;
        pos[j + 2] += vel[j + 2] * dt + w * 0.6;
        if (pos[j + 1] < floor[i]) {
          // the ground: bounce, or come to rest there (lying flat, for a coin, a chip or a scrap of paper)
          pos[j + 1] = floor[i];
          if (bounce[i] > 0 && vel[j + 1] < -1.2) {
            vel[j + 1] *= -bounce[i];
            vel[j] *= 0.55;
            vel[j + 2] *= 0.55;
            rotv[i] *= 0.5;
            flipv[i] *= 0.6;
          } else {
            vel[j] = vel[j + 1] = vel[j + 2] = 0;
            rotv[i] = flipv[i] = 0;
            flags[i] = fl | F_REST;
            if (fl & F_FLAT) {
              imd[i * 2] = MODE.ground;
              pos[j + 1] = floor[i] + 0.02;
              flip[i] = 0;
              flags[i] &= ~F_GLINT;
            }
          }
        }
      }
      rot[i] += rotv[i] * dt;
      size[i] = Math.max(0, size[i] + grow[i] * dt);
      // how much of it shows
      const f = Math.max(0, life[i] / maxLife[i]);
      let a = fl & F_LINEAR ? f : f < 0.3 ? f / 0.3 : 1;
      if (fl & F_HOLD) a = 1; // (a bubble: whole to the end, then it pops)
      if (f > 0.92 && !(fl & F_RIBBON)) a *= (1 - f) / 0.08; // a quick fade in
      if (!reduced) {
        if (fl & F_FLICK) a *= Math.sin(t * 40 + seed[i] * 7) > -0.2 ? 1 : 0.15;
        if (fl & F_TWINKLE) a *= 0.55 + 0.45 * Math.sin(t * 9 + seed[i] * 3);
        if (fl & F_WAVE) a *= 0.55 + 0.45 * Math.sin(t * 2.4 - (pos[j] + pos[j + 2]) * 1.3);
        if (fl & F_GLYPHS && rnd() < dt * 5) isz[c4 + 3] = CELL.glyph + Math.floor(rnd() * GLYPHS.length);
        if (fl & F_FLAMES && rnd() < dt * 14) {
          isz[c4 + 3] = CELL.flame0 + Math.floor(rnd() * 3); // a tongue of fire licks: a new shape, a new lean
          rot[i] = (rnd() - 0.5) * 0.36;
        }
      }
      icol[c4 + 3] = pa[i] = a * a0[i];
      // its colour: its own, or along its ramp; darker turned away; a glint face-on
      let cr = base[j], cg = base[j + 1], cb = base[j + 2];
      const rp = ramp[i] ? RAMPS[ramp[i]] : null;
      if (rp) {
        const q = (1 - f) * (rp.length - 1), q0 = Math.floor(q), q1 = Math.min(rp.length - 1, q0 + 1), u = q - q0;
        cr = rp[q0][0] + (rp[q1][0] - rp[q0][0]) * u;
        cg = rp[q0][1] + (rp[q1][1] - rp[q0][1]) * u;
        cb = rp[q0][2] + (rp[q1][2] - rp[q0][2]) * u;
      }
      let asp = aspect[i];
      if (flipv[i] !== 0) {
        flip[i] += flipv[i] * dt;
        const c = Math.cos(flip[i]), ac = Math.abs(c);
        asp *= Math.max(0.07, ac);
        let lit = c < 0 ? shade[i] : 1;
        if (fl & F_GLINT && ac > 0.93) lit *= 1 + 2.4 * ((ac - 0.93) / 0.07);
        cr *= lit;
        cg *= lit;
        cb *= lit;
      }
      icol[c4] = cr;
      icol[c4 + 1] = cg;
      icol[c4 + 2] = cb;
      isz[c4] = size[i];
      if (fl & F_STREAK) {
        // a streak as long as `stretch` seconds of its speed, behind it (never shorter than it is thick)
        let sx = -vel[j] * stretch[i], sy = -vel[j + 1] * stretch[i], sz = -vel[j + 2] * stretch[i];
        const len = Math.hypot(sx, sy, sz), min = size[i] * 1.5;
        if (len < min) {
          const kk = len > 1e-6 ? min / len : 0;
          sx = len > 1e-6 ? sx * kk : 0;
          sy = len > 1e-6 ? sy * kk : -min;
          sz *= kk;
        }
        dir[j] = sx;
        dir[j + 1] = sy;
        dir[j + 2] = sz;
        isz[c4 + 1] = size[i];
        isz[c4 + 2] = icol[c4 + 3];
      } else if (!(fl & F_RIBBON)) {
        isz[c4 + 1] = asp;
        // a falling leaf rocks from side to side as it sways down (its sway is `wob`'s, in time)
        isz[c4 + 2] = fl & F_SWING && !(fl & F_REST) ? rot[i] + 0.7 * Math.sin(t * 5 + seed[i]) : rot[i];
      }
    }
    top = hi;
    fill = alive / max;
    win = Math.min(max, Math.max(512, alive * 2 + 128));
    // ribbons: each point draws the segment to the next newer point of its lane, its width and alpha running into that
    // point's (the newest point, with none after it yet, shows nothing)
    for (let i = 0; i < top; i++) {
      if (!(flags[i] & F_RIBBON) || life[i] <= 0) continue;
      const n = next[i], c4 = i * 4, j = i * 3;
      if (n < 0 || gen[n] !== nextGen[i] || life[n] <= 0 || delay[n] > 0) {
        icol[c4 + 3] = 0;
        continue;
      }
      const k = n * 3, sx = pos[k] - pos[j], sy = pos[k + 1] - pos[j + 1], sz = pos[k + 2] - pos[j + 2];
      if (sx * sx + sy * sy + sz * sz > 16) {
        icol[c4 + 3] = 0;
        continue;
      }
      dir[j] = sx;
      dir[j + 1] = sy;
      dir[j + 2] = sz;
      isz[c4 + 1] = size[n];
      isz[c4 + 2] = pa[n];
    }
    geo.instanceCount = top;
    if (top) for (const at of ALL) (at.clearUpdateRanges?.(), at.addUpdateRange?.(0, top * at.itemSize), (at.needsUpdate = true));
  }

  return {
    mesh,
    /** Emits for `obj` (its world position) when it has a trail. ry: () => its facing (radians); motion: () => its
     *  avatar's motion ({ grounded, fly, float }: avatar.js), to know the air from the ground. */
    follow(id, obj, ry = () => obj.rotation.y, motion = null) {
      const f = followers.get(id) ?? { acc: 0, px: 0, py: 0, pz: 0, has: false, stepPh: 0, foot: 1, tickT: 0, pulseT: 0, style: null, key: null, week: 1, lane: new Int32Array(8).fill(-1), laneGen: new Uint32Array(8), own: id === "you" };
      f.obj = obj;
      f.ry = ry;
      f.motion = motion;
      f.has = false;
      followers.set(id, f);
      return f;
    },
    /** Sets (or clears, with null) the trail of `id`: { key, week }. */
    set(id, trail) {
      const f = followers.get(id);
      if (!f) return;
      f.style = trail ? styleFor(trail.key, trail.week) : null;
      f.week = trail?.week ?? 1;
      f.key = trail?.key ?? null;
      endRibbons(f);
    },
    drop: (id) => followers.delete(id),
    /** The trail `id` shows ({ key, week } or null), for tests and tools. */
    trailOf: (id) => (followers.get(id)?.style ? { key: followers.get(id).key, week: followers.get(id).week } : null),
    update,
    /** Ends every particle at once (tools: a clean stage). */
    clear() {
      life.fill(0);
      top = cursor = 0;
      geo.instanceCount = 0;
      for (const f of followers.values()) endRibbons(f);
    },
    /** What is alive now, counted by "mode:cell" ({ total, kinds, rise: the mean upward speed of each kind's moving
     *  ones }), for tests and tools (it allocates). */
    census() {
      const kinds = {}, rise = {}, moving = {};
      let total = 0;
      for (let i = 0; i < top; i++) {
        if (life[i] <= 0) continue;
        total++;
        const k = `${imd[i * 2]}:${isz[i * 4 + 3]}`;
        kinds[k] = (kinds[k] ?? 0) + 1;
        if (flags[i] & F_REST || delay[i] > 0) continue;
        rise[k] = (rise[k] ?? 0) + vel[i * 3 + 1];
        moving[k] = (moving[k] ?? 0) + 1;
      }
      for (const k of Object.keys(rise)) rise[k] /= moving[k];
      return { total, kinds, rise };
    },
    get live() {
      return top;
    },
    get max() {
      return max;
    },
    dispose() {
      scene.remove(mesh);
      geo.dispose();
      mat.dispose();
      uniforms.uAtlas.value?.dispose();
    },
  };
}
