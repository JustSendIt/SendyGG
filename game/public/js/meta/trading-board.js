// The Trading Desk's roof board, live: SendRH.com's Send Fear & Greed dial and the ETH chart (sendrh/market.js), drawn on
// a canvas over the model's own chart (assets-src/landmarks.json "trading"; with no figures, that chart shows). The
// figures are asked for only while you're near enough to read it, once a minute at most.
//   mountBoard(model, { near })   model: the landmark's, as world.js stood it up; near(): are you close enough?
import * as THREE from "three";
import { DOWN, STEPS, UP, candleBoxes, dialAngle, market, moodOf, pct, usd } from "../sendrh/market.js";

/** The chart's screen on the model, in its own metres (landmarks.json: the chart at [0, 6.15, 0.4], 7.6 × 3.8). */
export const BOARD = { at: [0, 8.28, 0.98], w: 7.6, h: 3.8, px: [1024, 512], every: 20_000, reach: 170 };
const FONT = '"Luckiest Guy", "Arial Black", system-ui, sans-serif';

/** Draws the board: the dial on the left, ETH on the right. False when there's nothing to show. */
export function drawBoard(g, m, [W, H] = BOARD.px) {
  const list = m?.candles?.ETH, eth = m?.coins?.ETH, fg = m?.fg;
  if (!m?.on || !fg || !list || !eth) return false;
  g.fillStyle = "#0c100a";
  g.fillRect(0, 0, W, H);
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  // the dial
  const cx = 205, cy = 262, R = 132; // (its foot is behind the roof's edge from the ground: nothing to read below 440)
  g.lineWidth = 38;
  for (const [lo, hi, col] of STEPS) {
    g.strokeStyle = col;
    g.beginPath();
    g.arc(cx, cy, R, dialAngle(lo + 0.8), dialAngle(hi - 0.8));
    g.stroke();
  }
  g.fillStyle = "#f4f6f0";
  const a = dialAngle(fg.score);
  g.beginPath();
  g.moveTo(cx + Math.cos(a - Math.PI / 2) * 11, cy + Math.sin(a - Math.PI / 2) * 11);
  g.lineTo(cx + Math.cos(a) * (R - 8), cy + Math.sin(a) * (R - 8));
  g.lineTo(cx + Math.cos(a + Math.PI / 2) * 11, cy + Math.sin(a + Math.PI / 2) * 11);
  g.fill();
  g.beginPath();
  g.arc(cx, cy, 17, 0, Math.PI * 2);
  g.fill();
  g.font = `44px ${FONT}`;
  g.fillText("FEAR & GREED", cx, 74);
  g.fillStyle = moodOf(fg.score);
  g.font = `80px ${FONT}`;
  g.fillText(String(Math.round(fg.score)), cx, 362);
  g.fillStyle = "#f4f6f0";
  g.font = `44px ${FONT}`;
  g.fillText(fg.label.toUpperCase(), cx, 416, 380);
  // ETH
  g.fillStyle = "rgba(244, 246, 240, 0.25)";
  g.fillRect(420, 36, 3, H - 120);
  g.textAlign = "left";
  g.fillStyle = "#f4f6f0";
  g.font = `62px ${FONT}`;
  g.fillText(`ETH ${usd(eth.price, eth.price < 1000)}`, 456, 96, 350);
  if (eth.changePct !== null) {
    g.textAlign = "right";
    g.fillStyle = eth.changePct < 0 ? DOWN : UP;
    g.font = `50px ${FONT}`;
    g.fillText(pct(eth.changePct), W - 36, 94, 190);
  }
  const bars = list.slice(-40), B = candleBoxes(bars, W - 456 - 36, H - 140 - 92);
  for (const b of B.bars) {
    g.fillStyle = b.up ? UP : DOWN;
    g.fillRect(456 + b.x - 1.5, 140 + b.h, 3, Math.max(2, b.l - b.h));
    g.fillRect(456 + b.x - b.w / 2, 140 + Math.min(b.o, b.c), b.w, Math.max(3, Math.abs(b.o - b.c)));
  }
  return true;
}

export function mountBoard(model, { near = () => true } = {}) {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = BOARD.px;
  const g = canvas.getContext("2d");
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.w, BOARD.h), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(0.9, 0.9, 0.9) }));
  mesh.name = "tradingBoard";
  mesh.position.set(...BOARD.at);
  mesh.visible = false;
  model.add(mesh);
  let shown = null;
  async function tick() {
    if (document.hidden || !near()) return;
    const m = await market(60_000);
    if (!m || m === shown) return;
    shown = m;
    mesh.visible = drawBoard(g, m);
    tex.needsUpdate = true;
  }
  tick();
  setInterval(tick, BOARD.every);
  return { mesh, tick };
}
