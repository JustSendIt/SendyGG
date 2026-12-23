/**
 * The World Kit's newer pieces and actions through the one sanitiser (public/js/kit/format.js normalise): every piece
 * id once in the catalogue; a building's own screen (plain words, at most 4 pictures and 4 buttons, links https:// only);
 * a portal to the maker's own site (https:// only); the welcome board's ten looks; a picture only by an upload's id; the
 * sky's own colour.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { KITS } from "../../public/js/kit/catalogue.js";
import { LIMITS, blankWorld, normalise } from "../../public/js/kit/format.js";

const one = (o) => normalise({ name: "T", islands: [{ id: "a", r: 40 }], objects: [{ id: "p", kind: "kit", x: 0, z: 0, ...o }] });

test("kit pieces: every piece's id is in the catalogue once", () => {
  const ids = KITS.map((k) => k[0]);
  assert.deepEqual(ids.filter((x, i) => ids.indexOf(x) !== i), []);
});

test("kit pieces: a building's own screen keeps plain words, its pictures and its buttons; links are https:// only", () => {
  const id = "a".repeat(24);
  const { doc, problems } = one({
    ref: "hall",
    act: {
      type: "screen",
      title: "<b>Hi</b>",
      text: "x".repeat(LIMITS.screen + 50),
      pics: [id, id, "nope", "b".repeat(24), "c".repeat(24), "d".repeat(24), "e".repeat(24)],
      buttons: [
        { label: "Site", do: "link", url: "https://example.com/a" },
        { label: "Bad", do: "link", url: "javascript:alert(1)" },
        { label: "Data", do: "link", url: "data:text/html,hi" },
        { label: "Ding", do: "sound", sound: "nope" },
        { label: "Five", do: "step" },
      ],
    },
  });
  const a = doc.objects[0].act;
  assert.equal(a.type, "screen");
  assert.equal(a.title, "<b>Hi</b>", "kept as words (drawn as text, never markup)");
  assert.equal(a.text.length, LIMITS.screen);
  assert.deepEqual(a.pics, [id, "b".repeat(24), "c".repeat(24), "d".repeat(24)], "upload ids only, each once, four at most");
  assert.equal(a.buttons.length, LIMITS.buttons);
  assert.equal(a.buttons[0].url, "https://example.com/a");
  assert.equal(a.buttons[1].url, undefined, "javascript: is never kept");
  assert.equal(a.buttons[2].url, undefined, "nor data:");
  assert.equal(a.buttons[3].sound, "region", "a sound the game has");
  assert.ok(problems.some((p) => /https/.test(p)));
});

test("kit pieces: a portal leads to a game page or a plain https:// site, nothing else", () => {
  const port = (act) => normalise({ name: "T", islands: [{ id: "a", r: 40 }], objects: [{ id: "p", kind: "portal", ref: "ring", x: 0, z: 0, act }] }).doc.objects[0]?.act ?? null;
  assert.deepEqual(port({ type: "portal", url: "https://example.com/x" }), { type: "portal", url: "https://example.com/x" });
  assert.deepEqual(port({ type: "portal", to: "golf" }), { type: "portal", to: "golf" });
  assert.equal(port({ type: "portal", url: "javascript:alert(1)" }), null);
  assert.equal(port({ type: "portal", url: "http://example.com" }), null);
});

test("kit pieces: the welcome board's look is one of ten; a picture is an upload's id; the sky can have its own colour", () => {
  assert.equal(one({ ref: "welcomeboard", look: 7 }).doc.objects[0].look, 7);
  assert.equal(one({ ref: "welcomeboard", look: 99 }).doc.objects[0].look, 10);
  assert.equal(one({ ref: "welcomeboard", look: "x" }).doc.objects[0].look, 1);
  assert.equal(one({ ref: "welcomeboard", ink: "#ABCDEF" }).doc.objects[0].ink, "#abcdef");
  assert.equal(one({ ref: "poster", img: "f".repeat(24) }).doc.objects[0].img, "f".repeat(24));
  assert.equal(one({ ref: "poster", img: "../../etc/passwd" }).doc.objects[0].img, undefined);
  assert.equal(one({ ref: "hall", img: "f".repeat(24) }).doc.objects[0].img, undefined, "only the picture pieces carry one");
  assert.equal(normalise({ name: "T", theme: { skyColor: "#FF8800" } }).doc.theme.skyColor, "#ff8800");
  assert.equal(normalise({ name: "T", theme: { skyColor: "red; background:url(x)" } }).doc.theme.skyColor, undefined);
  const w = blankWorld();
  assert.equal(w.objects.find((o) => o.id === "welcome").ref, "welcomeboard", "a new world's welcome is a real board");
});

test("kit pieces: the game's quirks, vehicles and nature are pieces of their own kinds; only a lily pad or a jet ski goes on the water", async () => {
  const { QUIRKS, VEHICLES, NATURE, AFLOAT, REFS, sizeOf, nameOf } = await import("../../public/js/kit/catalogue.js");
  const { KIND_ORDER } = await import("../../public/js/meta/fun/quirk-words.js");
  const { CARS } = await import("../../public/js/meta/circuit/cars.js");
  assert.deepEqual(QUIRKS.map((q) => q[0]).sort(), [...KIND_ORDER].sort(), "every quirk the game has");
  for (const c of CARS) assert.ok(REFS.vehicle.has(`car:${c.id}`), `the ${c.name}`);
  for (const v of ["bike", "moto", "atv", "jetski", "sled"]) assert.ok(REFS.vehicle.has(v), v);
  for (const n of ["oak", "pine", "cherry", "shrub", "boxwood", "palm", "crystal", "rock", "lilypad"]) assert.ok(REFS.nature.has(n), n);
  assert.deepEqual(sizeOf("vehicle", "car:dune").map((x) => x > 0), [true, true, true]);
  assert.equal(nameOf("quirk", "shroom"), "Boing Shroom");
  const { doc } = normalise({ name: "T", islands: [{ id: "a", r: 40 }], objects: [{ id: "t", kind: "nature", ref: "oak", x: 1, z: 1 }, { id: "q", kind: "quirk", ref: "gong", x: 5, z: 5 }, { id: "v", kind: "vehicle", ref: "car:dune", x: 9, z: 9 }, { id: "x", kind: "nature", ref: "baobab", x: 3, z: 3 }] });
  assert.deepEqual(doc.objects.map((o) => `${o.kind}:${o.ref}`), ["nature:oak", "quirk:gong", "vehicle:car:dune"], "an unknown one is left out");
  assert.deepEqual([...AFLOAT].sort(), ["nature:lilypad", "vehicle:jetski"]);
  assert.equal(QUIRKS.length + VEHICLES.length + NATURE.length, 17 + 5 + CARS.length + 14 + 8 + 9, "quirks, rides and cars, trees and the rest, patches and hills, sea life");
});

test("kit pieces: hills the ground follows, flower and grass patches beside them, sea life only in the water", async () => {
  const { GROUNDED, SEA_LIFE, REFS } = await import("../../public/js/kit/catalogue.js");
  const H = await import("../../public/js/kit/hills.js");
  for (const r of ["hill", "bighill", "grass", "flowers:daisy", "flowers:pom"]) assert.ok(GROUNDED(r) && REFS.nature.has(r), r);
  assert.ok(!GROUNDED("oak") && !GROUNDED("sea:dolphin"));
  for (const r of ["sea:dolphin", "sea:turtle", "sea:jelly", "sea:octopus"]) assert.ok(SEA_LIFE("nature", r) && REFS.nature.has(r), r);
  const doc = { objects: [{ id: "h", kind: "nature", ref: "hill", x: 0, z: 0, s: 1 }, { id: "f", kind: "nature", ref: "flowers:tulip", x: 30, z: 0, s: 1 }, { id: "g", kind: "nature", ref: "grass", x: 13, z: 0, s: 1 }] };
  const hills = H.hillsOf(doc);
  assert.deepEqual(hills, [{ x: 0, z: 0, r: 12, h: 4 }]);
  assert.equal(H.heightAt(hills, 0, 0), 4, "its top");
  assert.ok(Math.abs(H.heightAt(hills, 6, 0) - 2) < 1e-9, "halfway up");
  assert.equal(H.heightAt(hills, 12.1, 0), 0, "past its foot");
  const p = H.patchesOf(doc, hills);
  assert.equal(p.flowers.length, 26, "a patch's flowers, the same every time");
  assert.deepEqual(H.patchesOf(doc, hills).flowers, p.flowers);
  assert.ok(p.flowers.every((f) => f.sp === "tulip" && Math.hypot(f.x - 30, f.z) <= 2.01));
  assert.ok(p.grass.length > 0 && p.grass.length < 640 && p.grass.every(([x, z]) => H.heightAt(hills, x, z) < 0.05), "the grass patch's clumps that aren't on the hill");
});
