// The small canvases drawn at the screen's own dots (public/js/crisp.js), and the pictures that go with them.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { bigIcon, crisp, dots, paintPatches, ratio } from "../../public/js/crisp.js";

const PUB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public");

test("the ratio is the screen's own, up to 3", () => {
  const was = globalThis.devicePixelRatio;
  for (const [dpr, want] of [[undefined, 1], [1, 1], [2, 2], [2.625, 2.625], [3, 3], [4, 3]]) {
    globalThis.devicePixelRatio = dpr;
    assert.equal(ratio(), want);
  }
  globalThis.devicePixelRatio = was;
});

test("a canvas gets the dots it's shown with, in its drawing's own shape", () => {
  assert.deepEqual(dots(84, 210, [120, 300], 3), [252, 630]);
  assert.deepEqual(dots(520, 624, [520, 624], 1), [520, 624]);
  assert.deepEqual(dots(120, 210, [120, 420], 2), [120, 420], "a box too low for it: as object-fit: contain shows it");
  assert.deepEqual(dots(0, 0, [22, 78], 2), [44, 156], "not laid out yet: its own size");
});

test("crisp sizes the canvas, draws it, and draws it again only when asked", () => {
  const was = globalThis.devicePixelRatio;
  globalThis.devicePixelRatio = 3;
  const canvas = { width: 120, height: 300, clientWidth: 84, clientHeight: 210 };
  const drawn = [];
  crisp(canvas, (c) => drawn.push([c.width, c.height]));
  crisp(canvas, (c) => drawn.push([c.width, c.height]));
  assert.deepEqual(drawn, [[252, 630], [252, 630]], "the second time from its first shape, not from the size it was given");
  globalThis.devicePixelRatio = was;
});

test("paintPatches gives every dot its own color and asks far less often than once a dot", () => {
  const A = [1, 2, 3], B = [4, 5, 6], at = (i, j) => (Math.hypot(i - 200, j - 130) < 90.5 ? A : B);
  for (const [w, h] of [[400, 260], [397, 255], [8, 8], [1, 1]]) {
    let asked = 0;
    const data = new Uint8ClampedArray(w * h * 4);
    paintPatches(data, w, h, (i, j) => (asked++, at(i, j)));
    let wrong = 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (data[(j * w + i) * 4] !== at(i, j)[0] || data[(j * w + i) * 4 + 3] !== 255) wrong++;
    assert.equal(wrong, 0, `${w} × ${h}`);
    if (w > 100) assert.ok(asked < (w * h) / 5, `${asked} asked for ${w * h} dots`);
  }
});

test("a wearable shown large has its large picture, and falls back to the small one", () => {
  const a = bigIcon(303), img = { dataset: {}, style: {}, src: a.src };
  assert.ok(existsSync(path.join(PUB, a.src)));
  a.onerror({ target: img });
  assert.equal(img.src, "img/wardrobe/303.png");
  a.onerror({ target: img });
  assert.equal(img.style.display, "none");
  // every present of the hunt and every sunken piece
  for (let id = 303; id <= 355; id++) assert.ok(existsSync(path.join(PUB, bigIcon(id).src)), `wardrobe ${id}`);
  for (let id = 456; id <= 470; id++) assert.ok(bigIcon(id).src.includes("/big/") && existsSync(path.join(PUB, bigIcon(id).src)), `wardrobe ${id}`); // (the New Year Hunt's)
});

test("the pictures loaded at the start stay light, and each portal's picture is 1280 wide", () => {
  assert.ok(statSync(path.join(PUB, "img/sendy-idle.webp")).size < 400_000);
  assert.ok(statSync(path.join(PUB, "img/logo-256.webp")).size < 40_000);
  const dir = path.join(PUB, "img/portals");
  for (const f of readdirSync(dir)) {
    const b = readFileSync(path.join(dir, f));
    const plain = b.toString("latin1", 12, 16) === "VP8 "; // (else the extended kind, its size less one at 24 and 27)
    if (!plain) assert.equal(b.toString("latin1", 12, 16), "VP8X", f);
    assert.deepEqual(plain ? [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff] : [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1], [1280, 720], f);
  }
});
