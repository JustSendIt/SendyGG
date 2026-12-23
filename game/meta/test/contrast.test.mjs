// Readable text everywhere (the owner, 2026-12-04: "Make sure no white text is on a green background, make sure all text
// has proper contrast so is readable by all users quickly"). WCAG AA: 4.5:1 for text, 3:1 for large text and a
// control's edge. The colour tokens' documented pairs are checked here, and every rule in every stylesheet (and every
// page's own <style>) that sets both a text colour and an opaque fill. A rule that puts light text on a green fill fails
// whatever its ratio. Gradient fills count by their linear stops; radial highlights (a badge's shine) are left to the
// headless sweep, which measures the pixels behind each text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public");
const SKIP_DIRS = new Set(["vendor", "models", "media", "fonts", "img", "node_modules"]);
const sheets = [];
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) SKIP_DIRS.has(e.name) || walk(p);
    else if (/\.(css|html)$/.test(e.name)) {
      const t = readFileSync(p, "utf8");
      const css = e.name.endsWith(".html") ? [...t.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n") : t;
      if (css.trim()) sheets.push({ file: path.relative(PUBLIC, p), css: css.replace(/\/\*[\s\S]*?\*\//g, "") });
    }
  }
})(PUBLIC);

/** { selector, decls } for each rule of a sheet (a @media's rules included). */
const rulesOf = (css) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => {
    const decls = {};
    for (const d of m[2].split(";")) {
      const i = d.indexOf(":");
      if (i > 0) decls[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    }
    return { sel: m[1].split(/[;}]/).pop().trim(), decls };
  });
const rootTokens = (css) => Object.assign({}, ...rulesOf(css).filter((r) => /(^|,)\s*(:root|html)\s*(,|$)/.test(r.sel)).map((r) => r.decls));
const sheet = (rel) => sheets.find((s) => s.file === rel).css;
const GAME = rootTokens(sheet("css/game.css"));
const META = rootTokens(sheet("css/meta.css"));

function parse(v) {
  let m = v.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    let h = m[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join("");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1);
  }
  m = v.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
    return [p[0], p[1], p[2], p[3] ?? 1];
  }
  return { white: [255, 255, 255, 1], black: [0, 0, 0, 1], transparent: [0, 0, 0, 0] }[v] ?? null;
}
/** A colour value through var() (the rule's own, its sheet's :root, then the game's and the world's) and color-mix(in srgb). */
function color(v, scopes, depth = 0) {
  if (!v || depth > 10) return null;
  v = v.trim();
  const m = v.match(/^var\((--[\w-]+)\s*(?:,\s*([\s\S]+))?\)$/);
  if (m) return color(scopes.map((s) => s[m[1]]).find((x) => x != null) ?? m[2], scopes, depth + 1);
  const mix = v.match(/^color-mix\(in srgb,\s*([\s\S]+?)(?:\s+(\d+)%)?\s*,\s*([\s\S]+?)(?:\s+(\d+)%)?\)$/);
  if (mix) {
    const a = color(mix[1], scopes, depth + 1), b = color(mix[3], scopes, depth + 1);
    if (!a || !b) return null;
    const t = mix[2] ? +mix[2] / 100 : mix[4] ? 1 - mix[4] / 100 : 0.5, al = a[3] * t + b[3] * (1 - t);
    return al ? [0, 1, 2].map((i) => (a[i] * a[3] * t + b[i] * b[3] * (1 - t)) / al).concat(al) : [0, 0, 0, 0];
  }
  return parse(v);
}
const lum = (c) => {
  const [r, g, b] = c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
/** Lime and green fills (the Send greens, not a dark green panel). */
const isGreen = (c) => c[1] > 110 && c[1] >= c[0] * 0.95 && c[1] > c[2] * 1.6 && lum(c) > 0.2;
const isLight = (c) => lum(c) > 0.45;
const tok = (name, scopes = [GAME, META]) => {
  const c = color(`var(${name})`, scopes);
  assert.ok(c, `${name} resolves to a colour`);
  return c;
};

test("contrast: the colour tokens' documented pairs meet WCAG AA", () => {
  const pairs = [
    // controls: near-black labels on light fills (the primary's lime, the secondary's white, gold, ice, red)
    ["--ctl-ink", "--ctl-fill"], ["--ctl-ink", "--ctl-fill-hi"], ["--ctl-ink", "--ctl-fill-dis"],
    ["--on-green", "--green-bright"], ["--on-green", "--green-dark"], ["--on-green", "--green"],
    ["--ctl-ink", "--ctl-2-fill"], ["--ctl-ink", "--ctl-2-fill-hi"],
    ["--on-gold", "--gold"], ["--on-gold", "--gold-deep"], ["--on-diamond", "--diamond"], ["--on-red", "--red"],
    // reading text on the dark panels
    ["--text", "--ink"], ["--text", "--ink-3"], ["--text-dim", "--ink-3"], ["--text-mute", "--ink-3"], ["--text-mute", "--ink-4"],
    // the world's HUD
    ["--meta-ink", "--meta-lime"], ["--meta-white", "--meta-void"], ["--meta-ink", "--meta-white"],
  ];
  for (const [fg, bg] of pairs) assert.ok(ratio(tok(fg), tok(bg)) >= 4.5, `${fg} on ${bg}: ${ratio(tok(fg), tok(bg)).toFixed(2)}`);
  // a control's edge against the page it sits on (3:1)
  assert.ok(ratio(tok("--ctl-2-edge"), tok("--ink")) >= 3, "the secondary button's edge on the dark page");
  assert.ok(ratio(tok("--ctl-fill"), tok("--ink")) >= 3, "the primary's fill on the dark page");
});

test("contrast: no stylesheet puts light text on a green fill, and every opaque text/fill pair meets WCAG AA", () => {
  const bad = [];
  for (const { file, css } of sheets) {
    const own = rootTokens(css);
    for (const r of rulesOf(css)) {
      // (a page's html/body colour only sets the default under its full-screen 3D canvas: the panels carry their own fills)
      if (/^(@|from$|to$|\d+%)/.test(r.sel) || /^(html|body)(\s*,\s*(html|body))?$/.test(r.sel) || !r.decls.color) continue;
      const scopes = [Object.fromEntries(Object.entries(r.decls).filter(([k]) => k.startsWith("--"))), own, GAME, META];
      const fg = color(r.decls.color, scopes);
      const fill = r.decls["background-color"] ?? r.decls.background;
      if (!fg || fg[3] < 1 || !fill || /url\(|radial-gradient|conic-gradient/.test(fill)) continue;
      const stops = /linear-gradient/.test(fill)
        ? [...fill.matchAll(/(#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|var\(--[\w-]+(?:,\s*[^()]+)?\)|color-mix\([^()]*(?:\([^()]*\)[^()]*)*\))/gi)].map((m) => color(m[1], scopes))
        : [color(fill.split(/\s+(?![^(]*\))/)[0], scopes)];
      if (!stops.length || stops.some((c) => !c || c[3] < 0.95)) continue; // see-through: what's under it decides (the sweep's job)
      const size = r.decls["font-size"] ?? "";
      const large = /(?:^|[\s,(])(?:1\.[5-9]|[2-9](?:\.\d+)?)rem|(?:2[4-9]|[3-9]\d)px/.test(size);
      for (const bg of stops) {
        const cr = ratio(fg, bg);
        if ((isGreen(bg) && isLight(fg)) || cr < (large ? 3 : 4.5)) bad.push(`${file} ${r.sel.slice(0, 70)}: ${r.decls.color} on ${fill.slice(0, 50)} = ${cr.toFixed(2)}`);
      }
    }
  }
  assert.deepEqual(bad, []);
});
