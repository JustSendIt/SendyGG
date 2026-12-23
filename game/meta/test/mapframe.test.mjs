// The minimap's square and its circle (public/js/meta/mapframe.js): the Send Moon's disc
// is inside the square, and from anywhere on the islands the circle still holds it.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadSky } from "../rings.mjs";
import { MAP_INSET, MAP_ZOOM_MAX, MAP_ZOOM_MIN, MAP_ZOOM_STEP, clampMapZoom, discInSquare, mapSpan, moonDisc, pinchMapZoom, stepMapZoom, viewRadius, wheelMapZoom, zoomedRadius } from "../../public/js/meta/mapframe.js";

const SKY = loadSky(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "meta", "sky.json"));
const bounds = SKY.doc.bounds;
const disc = moonDisc(SKY.doc.moon);
const islandSpan = Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]) + 20;

test("minimap: without a moon the square is the islands' bounds plus 20 m", () => {
  const f = mapSpan(bounds, null);
  assert.equal(f.span, islandSpan);
  assert.equal(f.cx, (bounds[0] + bounds[2]) / 2);
  assert.equal(f.cz, (bounds[1] + bounds[3]) / 2);
  assert.equal(viewRadius(0, 0, null, islandSpan), islandSpan / (2 * 2.2));
});

test("minimap: the moon's disc sits inside the square, and the islands still do", () => {
  assert.ok(disc, "sky.json has a moon");
  const f = mapSpan(bounds, disc);
  assert.ok(discInSquare(disc, f), "the disc is inside the square");
  const h = f.span / 2;
  assert.ok(bounds[0] >= f.cx - h && bounds[2] <= f.cx + h && bounds[1] >= f.cz - h && bounds[3] <= f.cz + h, "the islands are too");
  // the disc is not the whole square: there is room around it
  assert.ok(f.span > disc.r * 2 + 40, "padding keeps the disc off the square's edge");
});

test("minimap: from the islands and from the moon itself, the disc stays inside the circle", () => {
  const [x0, z0, x1, z1] = bounds;
  const spots = [
    [(x0 + x1) / 2, (z0 + z1) / 2],
    [x0, z0],
    [x0, z1],
    [x1, z0],
    [x1, z1],
    [disc.x, disc.z],
    [disc.x + disc.r * 0.8, disc.z],
  ];
  for (const [x, z] of spots) {
    const radius = viewRadius(x, z, disc, islandSpan);
    const far = Math.hypot(x - disc.x, z - disc.z) + disc.r;
    assert.ok(far <= radius * MAP_INSET + 1e-6, `disc leaves the circle at (${x}, ${z}): far ${far} rim ${radius}`);
    assert.ok(far < radius - 1, "the disc is inside the rim, not sitting on it");
  }
  // standing on the moon, the view is the moon, not the whole flight
  const onMoon = viewRadius(disc.x, disc.z, disc, islandSpan);
  const fromTown = viewRadius((x0 + x1) / 2, (z0 + z1) / 2, disc, islandSpan);
  assert.ok(onMoon < fromTown / 4, "up on the moon the map tightens");
  assert.ok(onMoon >= disc.r / MAP_INSET - 1e-6, "and still holds the whole disc");
});

test("minimap: a player can zoom in and out, and the stops hold", () => {
  assert.equal(clampMapZoom(1), 1);
  assert.equal(clampMapZoom(null), 1);
  assert.equal(clampMapZoom(""), 1);
  assert.equal(clampMapZoom("nope"), 1);
  assert.equal(clampMapZoom(1e9), MAP_ZOOM_MAX);
  assert.equal(clampMapZoom(0), MAP_ZOOM_MIN);
  assert.equal(zoomedRadius(220, 1), 220);
  assert.equal(zoomedRadius(220, 2), 110);
  assert.ok(zoomedRadius(220, MAP_ZOOM_MAX) < zoomedRadius(220, 1) / 10, "the closest view is much nearer than the map's own framing");
  const closer = stepMapZoom(1, 1);
  const farther = stepMapZoom(1, -1);
  assert.equal(closer, MAP_ZOOM_STEP);
  assert.ok(farther < 1 && farther >= MAP_ZOOM_MIN);
  assert.equal(stepMapZoom(MAP_ZOOM_MAX, 1), MAP_ZOOM_MAX);
  assert.equal(stepMapZoom(MAP_ZOOM_MIN, -1), MAP_ZOOM_MIN);
  // one wheel notch up looks closer; one notch down looks farther; a trackpad's small delta is a fraction of a notch
  const notch = wheelMapZoom(1, -100, 0);
  assert.ok(Math.abs(notch - MAP_ZOOM_STEP) < 1e-9, `a notch up should be one step, got ${notch}`);
  assert.ok(wheelMapZoom(1, 100, 0) < 1);
  assert.ok(wheelMapZoom(2, -16, 0) > 2 && wheelMapZoom(2, -16, 0) < notch * 2);
  assert.equal(wheelMapZoom(1, 0, 0), 1);
  // a pinch that doubles the finger span doubles the zoom, and a pinch that shrinks looks farther
  assert.ok(Math.abs(pinchMapZoom(2, 2) - 4) < 1e-9);
  assert.ok(pinchMapZoom(2, 0.5) < 2);
  assert.equal(pinchMapZoom(MAP_ZOOM_MAX, 4), MAP_ZOOM_MAX);
  assert.equal(pinchMapZoom(1, 0), 1);
});
