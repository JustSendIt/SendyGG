// The Sendy World Kit's world document (public/js/kit/format.js, game/KIT.md): one sanitiser for every world, so a
// world is data and never code; its catalogue matches the game's real assets; its layout (kit/layout.js) is the
// Universe's smooth islands, bridged where the world says.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BUILDINGS, CREATURES, KITS, NPC_LOOKS, PROPS } from "../../public/js/kit/catalogue.js";
import { LIMITS, RESERVED, blankWorld, normalise, portalWord, safeUrl, slugOf, text } from "../../public/js/kit/format.js";
import { kitEdge, kitLayout } from "../../public/js/kit/layout.js";
import { BIOMES } from "../../public/js/meta/biomes.js";
import { isKitWord, kitSlugOf, resolve, routeOf, WORDS } from "../../public/js/routes.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const MAN = JSON.parse(readFileSync(path.join(ROOT, "game", "public", "models", "meta", "manifest.json"), "utf8"));

test("kit catalogue: every landmark, prop, character and Glitchling is the manifest's own; every biome is biomes.js's", () => {
  assert.deepEqual(BUILDINGS.map((b) => b[0]).sort(), Object.keys(MAN.landmarks).sort());
  for (const [id, , w, d] of BUILDINGS) assert.deepEqual([w, d], MAN.landmarks[id].footprint, id);
  assert.deepEqual(PROPS.map((p) => p[0]).sort(), Object.keys(MAN.props).sort());
  assert.deepEqual([...NPC_LOOKS].sort(), Object.keys(MAN.npcs).sort());
  assert.deepEqual([...CREATURES].sort(), Object.keys(MAN.creatures).sort());
  assert.equal(new Set(KITS.map((k) => k[0])).size, KITS.length);
  for (const b of ["palace", "heights", "gardens", "fair", "commons", "quarter", "farms", "treasury", "keep"]) assert.ok(BIOMES[b], b);
});

test("kit format: text is plain (no control or direction-override characters), trimmed and capped; markup stays text", () => {
  assert.equal(text("  hello\u0000 ‮world⁦  ", 40), "hello world");
  assert.equal(text("a\n\n\n\nb", 40, { lines: true }), "a\n\nb");
  assert.equal(text("a\nb", 40), "a b");
  assert.equal(text("x".repeat(500), LIMITS.text).length, LIMITS.text);
  assert.equal(text("🚀".repeat(50), 10), "🚀".repeat(10)); // (characters, not UTF-16 halves)
  const { doc } = normalise({ name: "<script>alert(1)</script>", objects: [{ id: "a", kind: "kit", ref: "sign", label: "<img src=x onerror=alert(1)>" }] });
  assert.equal(doc.name, "<script>alert(1)</script>"); // (drawn with textContent: never markup)
  assert.equal(doc.objects[0].label, "<img src=x onerror=alert(1)>");
  assert.equal(text(42, 10), "");
  assert.equal(text(null, 10), "");
});

test("kit format: links are https:// to a real host only; portals go only to the game's pages and other worlds", () => {
  assert.equal(safeUrl("https://robinhood.com/us/en/"), "https://robinhood.com/us/en/");
  assert.equal(safeUrl("https://docs.arbitrum.io/welcome/get-started"), "https://docs.arbitrum.io/welcome/get-started");
  for (const bad of ["http://robinhood.com/", "javascript:alert(1)", "data:text/html,hi", "https://user:pw@evil.com/", "https://127.0.0.1/", "https://localhost/", "https://evil.com:8443/", "//evil.com", "https://" + "a".repeat(300) + ".com", " ", null, 7, "https://xn--e1afmkfd.xn--p1ai/"])
    assert.equal(safeUrl(bad), null, String(bad)); // (a look-alike international name too: xn--)
  assert.equal(portalWord("world"), "world");
  assert.equal(portalWord("Golf"), "golf");
  assert.equal(portalWord("robinhoodworld"), "robinhoodworld");
  for (const bad of ["../admin", "launch", "https://x.com", "nowhere", "wo", "world/x", ""]) assert.equal(portalWord(bad), null, bad);
  const { doc, problems } = normalise({
    objects: [
      { id: "a", kind: "kit", ref: "hall", act: { type: "link", url: "javascript:alert(1)" } },
      { id: "b", kind: "portal", ref: "ring", act: { type: "portal", to: "nowhere" } },
      { id: "c", kind: "portal", ref: "ring", act: { type: "portal", to: "golf" } },
      { id: "d", kind: "kit", ref: "hall", act: { type: "link", url: "https://arbitrum.io/" } },
    ],
  });
  assert.deepEqual(doc.objects.map((o) => [o.id, o.act?.type ?? null, o.act?.url ?? null]), [["a", "link", null], ["c", "portal", null], ["d", "link", "https://arbitrum.io/"]]);
  assert.equal(problems.length, 2);
  assert.deepEqual(normalise({ objects: [{ id: "w", kind: "kit", ref: "hall", act: { type: "link", url: "https://" } }] }).problems, [], "a link still being written is no problem");
});

test("kit format: unknown keys go, numbers are clamped, colours are #rrggbb, ids are unique, steps point at something real", () => {
  const { doc } = normalise({
    evil: "<x>",
    __proto__: { polluted: true },
    theme: { accent: "red", trim: "#ABC", ground: { top: "#112233", rock: "url(x)" }, sky: "storm", style: "gothic" },
    islands: [{ id: "a", r: 9999, x: 1e9, biome: "lava" }, { id: "a", r: 30 }, { id: "BAD!", r: 30 }],
    bridges: [["a", "a"], ["a", "zz"]],
    objects: [
      { id: "k", kind: "kit", ref: "castle", s: 99, ry: 9999, y: -500, tint: "nope", tint2: "#00FF00" },
      { id: "k", kind: "kit", ref: "tower" },
      { id: "m", kind: "building", ref: "notathing" },
      { id: "n", kind: "spaceship", ref: "x" },
    ],
    npcs: [{ id: "k", look: "sendy" }, { id: "g", look: "sendy", lines: Array(40).fill("hi") }, { id: "h", look: "dragon" }],
    loop: { steps: [{ id: "s1", target: "k" }, { id: "s1", target: "g" }, { id: "s2", target: "nobody" }, { id: "s3", target: "g", do: "dance" }] },
  });
  assert.equal(doc.evil, undefined);
  assert.equal({}.polluted, undefined);
  assert.equal(doc.theme.accent, "#c6f000");
  assert.equal(doc.theme.trim, "#aabbcc");
  assert.deepEqual(doc.theme.ground, { top: "#112233" });
  assert.equal(doc.theme.sky, "auto");
  assert.equal(doc.theme.style, "rounded");
  assert.deepEqual(doc.islands.map((i) => [i.id, i.r, i.x, i.biome]), [["a", LIMITS.island[1], LIMITS.coord, "commons"]]);
  assert.deepEqual(doc.bridges, []);
  assert.deepEqual(doc.objects.map((o) => [o.id, o.s, o.ry, o.y, o.tint ?? null, o.tint2 ?? null]), [["k", 4, 360, -10, null, "#00ff00"]]);
  assert.deepEqual(doc.npcs.map((n) => [n.id, n.lines.length]), [["g", LIMITS.lines]]);
  assert.deepEqual(doc.loop.steps.map((s) => [s.id, s.target, s.do]), [["s1", "k", "visit"], ["s3", "g", "visit"]]);
});

test("kit format: limits on islands, pieces and size; a blank world is a whole one; normalising twice changes nothing", () => {
  const many = normalise({ islands: Array.from({ length: 60 }, (_, i) => ({ id: `i${i}`, r: 10 })), objects: Array.from({ length: 900 }, (_, i) => ({ id: `o${i}`, kind: "prop", ref: "bench" })) });
  assert.equal(many.doc.islands.length, LIMITS.islands);
  assert.equal(many.doc.objects.length, LIMITS.objects);
  assert.ok(many.problems.some((p) => /islands/.test(p)) && many.problems.some((p) => /pieces/.test(p)));
  assert.ok(JSON.stringify(many.doc).length < LIMITS.bytes);
  const b = blankWorld("Captain's Land!");
  assert.equal(b.slug, "captainsland");
  assert.ok(b.islands.length && b.objects.length && b.npcs.length && b.loop.steps.length);
  assert.deepEqual(normalise(b).doc, b);
  assert.deepEqual(normalise(normalise(many.doc).doc).doc, many.doc);
  assert.equal(normalise("not an object").doc.islands.length, 1);
  assert.equal(normalise(null).doc.name, "My world");
});

test("kit words: /<name>world for a world, never a page of the game's own; slugs are letters only", () => {
  assert.equal(slugOf("Robin Hood!"), "robinhood");
  assert.equal(slugOf("ab"), null);
  assert.equal(slugOf("Ünïcödé Wörld"), "unicodeworld");
  assert.equal(slugOf("x".repeat(40)).length, 20);
  assert.ok(isKitWord("robinhoodworld") && isKitWord("sandboxworld"));
  for (const w of ["world", "playground", "worlds", "aworld", "Robinworld", "robin-world", "robinworlds"]) assert.equal(isKitWord(w), false, w);
  // no page of the game's own ends in "world" but /world (a world made with the kit would shadow it)
  for (const w of WORDS) assert.ok(w === "world" || !w.endsWith("world"), w);
  assert.equal(kitSlugOf("arbitrumworld"), "arbitrum");
  assert.deepEqual(resolve("/arbitrumworld"), { page: "index.html" });
  assert.deepEqual(resolve("/ArbitrumWorld"), { redirect: "/arbitrumworld" });
  assert.deepEqual(resolve("/worlds"), { page: "index.html" });
  assert.deepEqual(resolve("/admin"), { page: "index.html" });
  assert.equal(routeOf("/arbitrumworld"), "arbitrumworld");
  for (const s of ["sandbox", "robinhood", "arbitrum"]) assert.ok(RESERVED.has(s));
});

test("kit layout: touching islands are one; bridges cross the water where asked; the spawn stands on ground; nobody walks off the edge", () => {
  const { doc } = normalise({
    islands: [{ id: "a", x: 0, z: 0, r: 30 }, { id: "c", x: 40, z: 0, r: 12 }, { id: "b", x: 110, z: 0, r: 20 }, { id: "far", x: 400, z: 400, r: 12 }],
    bridges: [["a", "b"], ["c", "b"], ["a", "far"]],
    spawn: { x: 300, z: -300 },
  });
  const L = kitLayout(doc);
  assert.deepEqual(L.regionIds, ["kit-a", "kit-b", "kit-far"]);
  assert.equal(L.regionOfIsland.get("c"), "kit-a");
  assert.equal(L.bridges.length, 1, "one bridge a pair (a and c are one), none over 95 m of water");
  assert.equal(L.islandAt(0, 0), "kit-a");
  assert.equal(L.islandAt(40, 0), "kit-a");
  assert.equal(L.islandAt(110, 0), "kit-b");
  assert.equal(L.islandAt(75, 40), null);
  assert.deepEqual([L.launchpad.x, L.launchpad.z], [0, 0], "a spawn over the water stands on the first island");
  const E = kitEdge(L);
  const p = { x: 5000, z: 0 }, v = { x: 3, z: 0 };
  assert.equal(E.holdLine(p, v), true);
  const d = Math.hypot(p.x - E.center[0], p.z - E.center[1]);
  assert.ok(d <= E.r + 1e-6);
  assert.ok((v.x * (p.x - E.center[0]) + v.z * (p.z - E.center[1])) / d < 1e-9, "no speed outward");
  assert.equal(E.holdLine({ x: 0, z: 0 }, { x: 0, z: 0 }), false);
});
