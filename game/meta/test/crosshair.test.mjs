// The player's crosshair (public/js/meta/crosshair.js; Settings → Crosshair in engine/hud.js): the game's own as the
// default, any saved value made safe, every shape drawn, the red over a target, and the choice kept in P.settings.xhair
// through a save and a load (state.js), so it follows a Send ID like every other setting.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SHAPES, XHAIR_DEFAULT, XHAIR_RANGE, XHAIR_SWATCHES, hotColor, isDefaultXhair, paintXhair, storeXhair, tidyXhair, xhairSvg } from "../../public/js/meta/crosshair.js";

const read = (p) => readFileSync(fileURLToPath(new URL(`../../public/${p}`, import.meta.url)), "utf8");

test("crosshair: the default is the game's own (a 20 px lime ring, 2 px, round a white dot, inked), and nothing is saved for it", () => {
  assert.deepEqual({ ...XHAIR_DEFAULT }, { shape: "classic", color: "#c6f000", size: 20, thick: 2, alpha: 1, outline: true });
  assert.ok(Object.isFrozen(XHAIR_DEFAULT));
  // the HUD's lime is the brand's bright green (css/meta.css names it, css/game.css holds the value; the fallback says the same)
  const [, token, fallback] = /--meta-lime:\s*var\((--[\w-]+),\s*(#[0-9a-f]{6})\)/i.exec(read("css/meta.css"));
  const lime = new RegExp(`${token}:\\s*(#[0-9a-f]{6})`, "i").exec(read("css/game.css"))[1].toLowerCase();
  assert.equal(token, "--green-bright");
  assert.equal(fallback.toLowerCase(), lime, "the fallback is the token's own value");
  assert.equal(XHAIR_DEFAULT.color, lime, "the HUD's lime");
  for (const none of [undefined, null, {}, "x", 7, []]) assert.deepEqual(tidyXhair(none), { ...XHAIR_DEFAULT }, `${JSON.stringify(none)} reads as the default`);
  assert.ok(isDefaultXhair(undefined) && isDefaultXhair({ color: "#C6F000" }));
  assert.ok(!isDefaultXhair({ size: 21 }));
  // the old CSS crosshair, line for line: a 20 px box with a 2 px border (the ring's middle 9 px out), 1.5 px of ink
  // either side of it, and a 4 px white dot ringed in 1.5 px of ink
  const svg = xhairSvg(null);
  assert.match(svg, /width="24" height="24" viewBox="-2 -2 24 24"/);
  assert.match(svg, /<circle cx="10" cy="10" r="9" fill="none" stroke="rgba\(4, 6, 4, 0.85\)" stroke-width="5"\/>/);
  assert.match(svg, /<circle cx="10" cy="10" r="9" fill="none" stroke="currentColor" stroke-width="2"\/>/);
  assert.match(svg, /<circle cx="10" cy="10" r="3.5" fill="rgba\(4, 6, 4, 0.85\)"\/>/);
  assert.match(svg, /<circle cx="10" cy="10" r="2" fill="#ffffff"\/>/);
  assert.ok(svg.indexOf("stroke-width=\"5\"") < svg.indexOf("stroke-width=\"2\""), "the ink under the colour");
});

test("crosshair: a saved value is made safe (shape, colour, the sliders' ranges, the outline), unknown keys dropped", () => {
  assert.deepEqual(tidyXhair({ shape: "gap", color: "#ABC", size: 33, thick: 3.5, alpha: 0.55, outline: false, evil: "<script>" }), { shape: "gap", color: "#aabbcc", size: 33, thick: 3.5, alpha: 0.55, outline: false });
  const t = tidyXhair({ shape: "star", color: "url(javascript:x)", size: 999, thick: -4, alpha: 0, outline: "no" });
  assert.equal(t.shape, "classic");
  assert.equal(t.color, XHAIR_DEFAULT.color, "only a hex colour gets into the svg's style");
  assert.equal(t.size, XHAIR_RANGE.size[1]);
  assert.equal(t.thick, XHAIR_RANGE.thick[0]);
  assert.equal(t.alpha, XHAIR_RANGE.alpha[0]);
  assert.equal(t.outline, true, "only false turns the outline off");
  assert.equal(tidyXhair({ size: "40" }).size, 40, "a number in a string (a range input's value)");
  assert.equal(tidyXhair({ size: 12.4 }).size, 12, "on the slider's steps");
  assert.equal(tidyXhair({ thick: 2.3 }).thick, 2.5);
  assert.equal(tidyXhair({ alpha: 0.3 }).alpha, 0.3, "no float dust (0.30000000000000004)");
  assert.equal(tidyXhair({ size: null, thick: "", alpha: NaN }).size, XHAIR_DEFAULT.size);
  assert.equal(tidyXhair({ color: " #00E5FF " }).color, "#00e5ff");
  for (const [c] of XHAIR_SWATCHES) assert.equal(tidyXhair({ color: c }).color, c, `the ${c} swatch is a tidy hex`);
  assert.equal(XHAIR_SWATCHES[0][0], XHAIR_DEFAULT.color, "the first quick pick is the game's own lime");
});

test("crosshair: every shape draws at every size and thickness, centred on the aim, inside its box", () => {
  assert.ok(SHAPES.length >= 7);
  assert.equal(SHAPES[0][0], "classic");
  for (const [shape, name, tip] of SHAPES) {
    assert.ok(name && tip, `${shape} has a name and a tip`);
    for (const size of [XHAIR_RANGE.size[0], 20, 37, XHAIR_RANGE.size[1]])
      for (const thick of [XHAIR_RANGE.thick[0], 2, XHAIR_RANGE.thick[1]]) {
        const svg = xhairSvg({ shape, size, thick });
        assert.match(svg, new RegExp(`^<svg [^>]*width="${size + 4}" height="${size + 4}" viewBox="-2 -2 ${size + 4} ${size + 4}"`), `${shape} ${size}/${thick}`);
        assert.ok(!/NaN|undefined|Infinity/.test(svg), `${shape} ${size}/${thick}: ${svg}`);
        // every coordinate inside the box (the outline's pad included)
        for (const n of svg.replace(/^<svg[^>]*>/, "").match(/-?\d+(\.\d+)?/g).map(Number)) assert.ok(n >= -2 && n <= size + 4, `${shape} ${size}/${thick}: ${n}`);
        const parts = svg.match(/currentColor|#ffffff/g) ?? [];
        assert.ok(parts.length >= 1, `${shape} paints something`);
      }
  }
  // the outline: an ink copy under every part, or none
  const inked = xhairSvg({ shape: "gap" }), bare = xhairSvg({ shape: "gap", outline: false });
  assert.equal((inked.match(/rgba\(4, 6, 4/g) ?? []).length, 4);
  assert.equal((bare.match(/rgba\(4, 6, 4/g) ?? []).length, 0);
  // the shape buttons' icons: one colour (the button's), no ink, no white dot
  const icon = xhairSvg({ shape: "classic", size: 18 }, { mono: true });
  assert.ok(!/rgba|#ffffff/.test(icon), icon);
  // the chevron's point is the aim
  assert.match(xhairSvg({ shape: "chevron", size: 20, thick: 2 }), /points="1,16.3 10,10 19,16.3"/);
});

test("crosshair: over something to hit it turns red, or white when it is a red already", () => {
  assert.equal(hotColor(XHAIR_DEFAULT.color), "#ff4a6a", "the game's own: as before");
  for (const c of ["#ffffff", "#00e5ff", "#ffe14a", "#39ff6a", "#a46bff", "#808080", "#000000", "#300000"]) assert.equal(hotColor(c), "#ff4a6a", c);
  for (const c of ["#ff3b3b", "#ff0000", "#e0204a", "#ff4a6a", "#ff2b70"]) assert.equal(hotColor(c), "#ffffff", c);
  assert.equal(hotColor("nonsense"), "#ff4a6a");
});

test("crosshair: paintXhair draws into the element with its colour, the red and the opacity", () => {
  const props = {};
  const el = { innerHTML: "", style: { opacity: "", setProperty: (k, v) => (props[k] = v) } };
  paintXhair(el, { shape: "dot", color: "#00e5ff", alpha: 0.6 });
  assert.match(el.innerHTML, /^<svg /);
  assert.deepEqual(props, { "--xh": "#00e5ff", "--xh-hot": "#ff4a6a" });
  assert.equal(el.style.opacity, "0.6");
  paintXhair(el, null);
  assert.equal(el.style.opacity, "", "fully solid: no opacity left behind");
  assert.equal(props["--xh"], "#c6f000");
});

test("crosshair saving: P.settings.xhair through a save and a load, the default as no key (old saves read the same)", () => {
  // engine/hud.js setXh: storeXhair(P.settings, …), then state.js save() writes JSON.stringify(P): to the game server
  // for a Send ID (gate/index.mjs progress: the body kept as it is) or this browser's localStorage for a guest
  const P = { name: "Sendy", settings: { sound: true, motion: true, gfx: "auto", dist: "high" } };
  const mine = storeXhair(P.settings, { shape: "crossdot", color: "#FF9A1F", size: 28, thick: 3, alpha: 0.8, outline: false });
  assert.deepEqual(P.settings.xhair, { shape: "crossdot", color: "#ff9a1f", size: 28, thick: 3, alpha: 0.8, outline: false });
  assert.deepEqual(mine, P.settings.xhair);
  assert.notEqual(mine, P.settings.xhair, "a copy, not the sheet's own object");
  // state.js loadProgress: Object.assign(P, DEFAULTS(), saved, …), the saved settings whole
  const loaded = Object.assign({ settings: { sound: true, motion: true, gfx: "auto", dist: "high" } }, JSON.parse(JSON.stringify(P)));
  assert.deepEqual(tidyXhair(loaded.settings.xhair), mine, "it comes back as it was chosen");
  // world.js: controls.setCrosshair(P.settings.xhair) draws it
  const props = {};
  paintXhair({ innerHTML: "", style: { setProperty: (k, v) => (props[k] = v) } }, loaded.settings.xhair);
  assert.equal(props["--xh"], "#ff9a1f");
  // back to the game's own: the key goes, so the save is what an old one was
  assert.deepEqual(storeXhair(P.settings, XHAIR_DEFAULT), { ...XHAIR_DEFAULT });
  assert.ok(!("xhair" in P.settings));
  assert.deepEqual(tidyXhair(JSON.parse(JSON.stringify(P)).settings.xhair), { ...XHAIR_DEFAULT });
  // a save from before the choice existed
  assert.deepEqual(tidyXhair({ sound: true }.xhair), { ...XHAIR_DEFAULT });
  // a hand-edited or old-shaped save can't break the page
  const odd = { settings: { xhair: { shape: "<img onerror=alert(1)>", color: "red;}", size: "huge" } } };
  assert.deepEqual(tidyXhair(odd.settings.xhair), { ...XHAIR_DEFAULT });
});

test("crosshair: every crosshair in the game is the player's (controls.js draws it, world.js hands it over, the sheet sets it)", () => {
  const controls = read("js/meta/controls.js"), world = read("js/meta/world.js"), hud = read("js/engine/hud.js"), css = read("css/meta.css");
  assert.match(controls, /paintXhair\(cross, null\)/, "the game's own until the player's arrives");
  assert.match(controls, /setCrosshair\(x\) \{\s*paintXhair\(cross, x\);/);
  assert.match(world, /controls\.setCrosshair\(P\.settings\.xhair\)/);
  assert.match(world, /addEventListener\("meta:crosshair", crosshair\)/);
  assert.match(world, /removeEventListener\("meta:crosshair", crosshair\)/);
  assert.match(hud, /h\("h3\.sheet-sub", "Crosshair"\)/);
  assert.match(hud, /storeXhair\(s, /);
  assert.match(hud, /dispatchEvent\(new Event\("meta:crosshair"\)\)/);
  // the CSS only places and colours it: no ring or dot of its own left to disagree with the svg
  const rule = /\.meta-crosshair \{([^}]*)\}/.exec(css)[1];
  assert.ok(!/(^|[;\s])(border|width|height|margin)\s*:/.test(rule), rule);
  assert.match(css, /\.meta-crosshair\.hot \{ color: var\(--xh-hot/);
  assert.match(css, /\.meta-layer\.is-photo \.meta-crosshair \{ display: none; \}/, "photo mode still hides it");
  // the old realm engine's page is gone (its addresses answer 301s to the lands, which use controls.js)
  const routes = read("js/routes.js");
  assert.match(routes, /realm\[1\] === "world3d"\) return \{ redirect:/);
  // no other page draws a crosshair of its own
  for (const page of ["sendsports/index.html", "sendracing/index.html", "sendskiing/index.html", "sendgolf/index.html"]) assert.ok(!/crosshair|reticle/i.test(read(page)), page);
});
