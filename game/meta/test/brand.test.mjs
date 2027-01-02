// The brand is one thing on every page of sendy.gg, and the same thing as on sendrh.com (owner, 2026-12-11: "make sure
// all branding and UIs on sendy.gg are consistent with SendRH branding and UIs"):
//   · css/brand.css (the pages that stand alone) and css/game.css (the game's own pages) name the same tokens the same;
//   · both hold sendrh.com's values (its public/styles.css :root, pinned here: a change there is made here by hand);
//   · every page links a sheet that carries the tokens, the brand's theme colour and its icons;
//   · no token points at itself (a self-reference silently drops every use of it);
//   · the old near-misses of the brand's colours stay gone from the stylesheets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../public");
const read = (rel) => readFileSync(path.join(PUB, rel), "utf8");
const bare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
/** A sheet's :root tokens, name → value as written. */
function rootTokens(css) {
  const out = {};
  for (const m of bare(css).matchAll(/:root\s*\{([^{}]*)\}/g)) for (const d of m[1].split(";")) {
    const i = d.indexOf(":");
    if (i > 0 && d.slice(0, i).trim().startsWith("--")) out[d.slice(0, i).trim()] ??= d.slice(i + 1).trim().replace(/\s+/g, " ");
  }
  return out;
}

// sendrh.com's brand (JustSendIt public/styles.css :root), by hand
const SENDRH = {
  "--green": "#a8ce00", "--green-bright": "#c6f000", "--green-dark": "#7e9a00", "--rh-green": "#00C805", "--gold": "#ffb340", "--gold-deep": "#e07b00",
  "--diamond": "#9fe0ff", "--diamond-deep": "#2a7fb0", "--red": "#ff5d5d", "--neon-magenta": "#ff3ba7", "--neon-violet": "#a45cff", "--neon-cyan": "#45e5ff",
  "--void": "#000000", "--ink": "#050604", "--ink-1": "#020301", "--ink-2": "#0c0e09", "--ink-3": "#14170f", "--ink-4": "#22261b", "--ink-5": "#3a4032",
  "--text": "#f2f6ec", "--text-dim": "#b6beac", "--text-mute": "#949c8a", "--focus": "#f2f6ec", "--on-green": "var(--ink-1)", "--on-gold": "var(--ink-1)",
  "--ctl-fill": "var(--green)", "--ctl-fill-hi": "var(--green-bright)", "--ctl-fill-lo": "var(--green-dark)", "--ctl-ink": "var(--ink-1)", "--edge-ctl": "#7e8a6e",
  "--r-1": "10px", "--r-2": "14px", "--r-3": "18px", "--r-4": "22px", "--r-pill": "999px",
  "--font-body": "'Rubik', system-ui, -apple-system, sans-serif", "--font-disp": "'Luckiest Guy', 'Rubik', cursive",
  "--font-mono": "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
};
const PAGES = ["index.html", "realm/index.html", "realm/sea3d/index.html", "realm/world3d/index.html", "sendgolf/index.html", "sendracing/index.html", "sendskiing/index.html", "sendsurfing/index.html", "sendclimbing/index.html", "sendsports/index.html", "sendsupport/index.html", "sendtournaments/index.html", "sendworlds/index.html"];

test("brand: the standalone pages' tokens are the game's, and both are sendrh.com's", () => {
  const brand = rootTokens(read("css/brand.css")), game = rootTokens(read("css/game.css"));
  for (const [k, v] of Object.entries(SENDRH)) {
    assert.equal(brand[k], v, `css/brand.css ${k}`);
    assert.equal(game[k], v, `css/game.css ${k}`);
  }
  // every token the brand sheet names, the game names the same (the game's sheet has more: its own layout and districts)
  for (const [k, v] of Object.entries(brand)) assert.equal(game[k], v, `${k}: css/brand.css says ${v}, css/game.css says ${game[k]}`);
  // the white secondary is this site's own (owner, 2026-12-04), kept in both
  assert.equal(brand["--ctl-2-fill"], "#f4f6f0");
});

test("brand: every page carries the tokens, the theme colour and the icons", () => {
  assert.deepEqual(readdirSync(PUB, { recursive: true }).map(String).filter((f) => f.endsWith(".html") && !/^(vendor|dev)[\\/]/.test(f)).map((f) => f.split(path.sep).join("/")).sort(), [...PAGES].sort(), "a new page joins PAGES (and links the brand)");
  for (const page of PAGES) {
    const html = read(page);
    assert.ok(/href="\/?css\/(brand|game)\.css"/.test(html), `${page} links css/brand.css or css/game.css`);
    assert.match(html, /<meta name="theme-color" content="#c6f000">/, `${page}: the brand's theme colour`);
    assert.match(html, /<link rel="icon" href="\/?img\/logo-128\.png">/, `${page}: the icon`);
    assert.match(html, /<link rel="apple-touch-icon" href="\/?img\/logo-180\.png">/, `${page}: the touch icon`);
    if (/css\/brand\.css/.test(html)) assert.ok(html.indexOf("css/brand.css") < html.search(/href="\/(css\/(?!brand)|realm\/realm\.css)/), `${page}: the brand sheet comes before the page's own`);
  }
  for (const f of ["fonts/ibm-plex-mono-latin-c11adc91.woff2", "fonts/ibm-plex-mono-latin-ext-535a3114.woff2", "fonts/ibm-plex-mono-LICENSE.txt", "img/logo-128.png", "img/logo-180.png"]) assert.ok(existsSync(path.join(PUB, f)), f);
  assert.equal((read("fonts/fonts.css").match(/font-family: 'IBM Plex Mono'/g) ?? []).length, 2, "the label face: Latin and Latin Extended");
});

test("brand: the older emoji are in color on Apple's browsers too, in every weight of both faces, and only what is an emoji by itself", () => {
  const css = bare(read("fonts/fonts.css"));
  const faces = [...css.matchAll(/@font-face \{([^}]*local\('Apple Color Emoji'\)[^}]*)\}/g)].map((m) => m[1]);
  const at = (f) => [/font-family: '([^']+)'/.exec(f)[1], Number(/font-weight: (\d+)/.exec(f)[1])].join(" ");
  const own = [...css.matchAll(/@font-face \{([^}]*url\((?:luckiest|rubik)[^}]*)\}/g)].map((m) => at(m[1]));
  assert.deepEqual(faces.map(at).sort(), [...new Set(own)].sort(), "one for each weight the page has (a face only joins its own weight's)");
  for (const f of faces) {
    const has = (ch) => /unicode-range: ([^;]+);/.exec(f)[1].split(", ").some((r) => { const [a, b = a] = r.slice(2).split("-").map((x) => parseInt(x, 16)); const c = ch.codePointAt(0); return c >= a && c <= b; });
    for (let c = 0x2000; c < 0x3300; c++) assert.equal(has(String.fromCodePoint(c)), /^\p{Emoji_Presentation}$/u.test(String.fromCodePoint(c)), `U+${c.toString(16)}`);
    assert.ok(!f.includes("url("), "nothing to download");
  }
});

test("brand: no token points at itself, and the old near-misses stay gone", () => {
  // (cream, lavender greys, a second cyan, a second lime, off inks: each now one of the brand's tokens)
  const GONE = ["#fff8ee", "#141a12", "#00e5ff", "#9ee81f", "#d3d9c9", "#c9bfe6", "#0b1000", "#effcff", "#f4f7ff", "#111410", "#cdbfee", "#b9b3d6", "#4fc3ff", "#8ad315"];
  const sheets = [...readdirSync(path.join(PUB, "css")).filter((f) => f.endsWith(".css")).map((f) => `css/${f}`), "realm/realm.css"];
  for (const rel of sheets) {
    const css = bare(read(rel));
    assert.ok(!/(--[\w-]+)\s*:\s*var\(\1\s*[,)]/.test(css), `${rel}: a token that points at itself`);
    for (const hex of GONE) assert.ok(!css.toLowerCase().includes(hex), `${rel} still paints ${hex}: use the brand's token`);
  }
  // no panel on a violet-black (the sea's blues, meta-ocean.css and meta-surf.css, and SendRH's own shadow colours aside)
  for (const rel of sheets.filter((f) => !/(brand|meta-ocean|meta-surf)\.css$/.test(f))) for (const m of bare(read(rel)).matchAll(/(background(?:-color|-image)?)\s*:\s*([^;}]+)/g)) for (const c of m[2].matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)) {
    const [r, g, b] = c.slice(1).map(Number);
    assert.ok(!(Math.max(r, g, b) < 80 && b - g >= 5 && b >= r), `${rel}: ${c[0]}) is a violet-black: the brand's inks are --ink … --ink-5`);
  }
  // Support's buttons are the same two pills
  const support = bare(read("css/support.css"));
  assert.match(support, /\.sg-go \{[^}]*border-radius: var\(--r-pill[^}]*linear-gradient\(180deg, var\(--sg-lime\), var\(--sg-lime-d\)\)/);
  assert.match(support, /\.sg-mini \{[^}]*border-radius: var\(--r-pill[^}]*border: 2px solid var\(--sg-lime-d\)/);
  // the sports pages' buttons are the brand's: a white pill with a green edge, the green ledge for the main action,
  // olive (never see-through) when it can't be pressed
  const golf = bare(read("css/golf.css"));
  assert.match(golf, /\.gf-btn \{[^}]*border: 2px solid var\(--ctl-2-edge[^}]*background: var\(--ctl-2-fill[^}]*color: var\(--ctl-ink/);
  assert.match(golf, /\.gf-btn\.primary \{[^}]*linear-gradient\(180deg, var\(--green-bright[^}]*box-shadow: 0 4px 0 var\(--green-dark/);
  assert.match(golf, /\.gf-btn:disabled \{[^}]*background: var\(--ctl-fill-dis/);
  assert.ok(!/\.gf-btn:disabled \{[^}]*opacity/.test(golf));
});
