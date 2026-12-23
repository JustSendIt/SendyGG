// Loads the game's real browser modules (game/public/js) in node, for behavioural tests of the client: the module under
// test (and any other named with real()) runs as written; every other game module it imports is replaced by a stand-in
// that exports the same names, each taken from stub(file, {...}) (an unset name is a no-op function). A small stand-in
// DOM (h(), El) and stand-ins for the station kit (verb, station, live) record what a page builds, so a test can type
// into an input, press a verb and read what the page shows. "/vendor/ethers.min.js" is the ethers package and "three"
// an empty module.
//
//   import { real, stub, H, el, find, textOf } from "./client-harness.mjs";
//   real("game/play/nftLoan.js", "meta/sendlings/data.js");
//   stub("game.js", { view: (...a) => chain.view(...a) });
//   const mod = (await import(clientUrl("game/play/nftLoan.js"))).default;
//   const own = await import(realUrl("meta/sendlings/chain.js")); // as written, while importers still get its stand-in
//
// Install it before the first import of a game module (the hooks are process-wide, so one test file uses one set of
// stand-ins; a test changes behaviour through the functions it handed in, not by re-stubbing).
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const PUBLIC_JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public", "js");
export const clientUrl = (rel) => pathToFileURL(path.join(PUBLIC_JS, rel)).href;
/** A module as written even where the same file is a stand-in for the modules that import it (a separate instance). */
export const realUrl = (rel) => `${clientUrl(rel)}?real`;

/** The harness's shared state: the real files (helpers.js and engine/fmt.js always: plain sums and text, part of whatever uses them), the stand-ins' values, and what the page built. */
export const H = (globalThis.__clientHarness ??= { real: new Set(["helpers.js", "engine/fmt.js"]), stubs: {}, verbs: [], stations: [], lives: [], installed: false });

/** Files (relative to public/js) that load as written. */
export const real = (...rels) => rels.forEach((r) => H.real.add(r));
/** Values for a stand-in module's names (file relative to public/js; "*" for any stand-in). */
export const stub = (rel, names) => Object.assign((H.stubs[rel] ??= {}), names);

/** The names a module exports (following `export * from`), read from its source. */
function exportNames(file, seen = new Set()) {
  if (seen.has(file)) return new Set();
  seen.add(file);
  const src = readFileSync(file, "utf8");
  const out = new Set();
  for (const m of src.matchAll(/^export\s+(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/gm)) out.add(m[1]);
  for (const m of src.matchAll(/^export\s+(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) out.add(m[1]);
  for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm))
    for (const part of m[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/).pop().trim();
      if (name) out.add(name);
    }
  for (const m of src.matchAll(/^export\s+\*\s+from\s+["']([^"']+)["']/gm)) for (const n of exportNames(path.resolve(path.dirname(file), m[1]), seen)) out.add(n);
  if (/^export\s+default\b/m.test(src)) out.add("default");
  return out;
}

/** A stand-in's value for `name`: what the test gave, else a no-op function. */
H.value = (rel, name) => {
  const mine = H.stubs[rel];
  if (mine && name in mine) return mine[name];
  const any = H.stubs["*"];
  if (any && name in any) return any[name];
  const f = () => undefined;
  f.missing = `${rel}:${name}`;
  return f;
};

function standIn(rel, file) {
  const lines = [`const __standIn = (n) => globalThis.__clientHarness.value(${JSON.stringify(rel)}, n);`];
  for (const name of exportNames(file)) lines.push(name === "default" ? `export default __standIn("default");` : `export const ${name} = __standIn(${JSON.stringify(name)});`);
  return lines.join("\n");
}

if (!H.installed) {
  H.installed = true;
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "/vendor/ethers.min.js") return next("ethers", context);
      if (specifier === "three") return { url: "harness:three", shortCircuit: true };
      return next(specifier, context);
    },
    load(url, context, next) {
      if (url === "harness:three") return { format: "module", source: "export default {};", shortCircuit: true };
      if (url.startsWith("file:")) {
        const u = new URL(url);
        const asWritten = u.searchParams.has("real"); // realUrl(): this one import as written, its imports as usual
        u.search = "";
        const file = fileURLToPath(u);
        if (file.startsWith(PUBLIC_JS + path.sep)) {
          const rel = path.relative(PUBLIC_JS, file).split(path.sep).join("/");
          if (!asWritten && !H.real.has(rel)) return { format: "module", source: standIn(rel, file), shortCircuit: true };
          return { format: "module", source: readFileSync(file, "utf8"), shortCircuit: true };
        }
      }
      return next(url, context);
    },
  });
}

// --- a stand-in DOM: what the pages under test touch ----------------------------------------------------------------
export class Text {
  constructor(s) {
    this.data = String(s);
    this.parentNode = null;
  }
  get textContent() {
    return this.data;
  }
}
const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
export class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.className = "";
    this.attrs = {};
    this.dataset = {};
    this.children = [];
    this.parentNode = null;
    this.listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.value = "";
    this.style = { setProperty() {} };
    this.id = "";
  }
  get classList() {
    const self = this;
    const list = () => self.className.split(/\s+/).filter(Boolean);
    return {
      add: (...c) => (self.className = [...new Set([...list(), ...c])].join(" ")),
      remove: (...c) => (self.className = list().filter((x) => !c.includes(x)).join(" ")),
      contains: (c) => list().includes(c),
      toggle: (c, on = !list().includes(c)) => (on ? self.classList.add(c) : self.classList.remove(c), on),
    };
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k.startsWith("data-")) this.dataset[camel(k.slice(5))] = String(v);
    if (k === "value") this.value = String(v);
    if (k === "checked") this.checked = true;
    if (k === "selected") this.selected = true;
  }
  getAttribute(k) {
    return k in this.attrs ? this.attrs[k] : null;
  }
  removeAttribute(k) {
    delete this.attrs[k];
  }
  addEventListener(type, fn) {
    (this.listeners[type] ??= []).push(fn);
  }
  removeEventListener(type, fn) {
    this.listeners[type] = (this.listeners[type] ?? []).filter((f) => f !== fn);
  }
  /** Fires `type` at the element (a test's typing or click); resolves when the handlers' promises do. */
  fire(type, ev = {}) {
    const e = { type, target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...ev };
    return Promise.all((this.listeners[type] ?? []).map((fn) => fn(e)));
  }
  click() {
    return this.fire("click");
  }
  append(...kids) {
    for (const k of kids.flat(Infinity)) {
      if (k == null || k === false) continue;
      const n = k instanceof El || k instanceof Text ? k : new Text(k);
      if (n.parentNode) n.parentNode.children = n.parentNode.children.filter((c) => c !== n);
      n.parentNode = this;
      this.children.push(n);
    }
  }
  prepend(...kids) {
    const old = this.children;
    this.children = [];
    this.append(...kids);
    this.children.push(...old);
  }
  replaceChildren(...kids) {
    this.children.forEach((c) => (c.parentNode = null));
    this.children = [];
    this.append(...kids);
  }
  replaceWith(...nodes) {
    const p = this.parentNode;
    if (!p) return;
    const at = p.children.indexOf(this);
    const fresh = nodes.map((n) => (n instanceof El || n instanceof Text ? n : new Text(n)));
    fresh.forEach((n) => (n.parentNode = p));
    p.children.splice(at, 1, ...fresh);
    this.parentNode = null;
  }
  after(...nodes) {
    const p = this.parentNode;
    if (!p) return;
    const at = p.children.indexOf(this);
    const fresh = nodes.map((n) => (n instanceof El || n instanceof Text ? n : new Text(n)));
    fresh.forEach((n) => (n.parentNode = p));
    p.children.splice(at + 1, 0, ...fresh);
  }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }
  get textContent() {
    return this.children.map((c) => c.textContent).join("");
  }
  set textContent(v) {
    this.replaceChildren(...(v === "" || v == null ? [] : [String(v)]));
  }
  get innerText() {
    return this.textContent;
  }
  matches(sel) {
    return sel.split(",").some((one) => {
      const s = one.trim();
      const attr = s.match(/^([a-z]*)\[([\w-]+)(?:="([^"]*)")?\]$/i);
      if (attr) return (!attr[1] || this.tagName === attr[1].toUpperCase()) && (attr[3] === undefined ? attr[2] in this.attrs : this.attrs[attr[2]] === attr[3]);
      const [tag, ...cls] = s.split(".");
      return (!tag || this.tagName === tag.toUpperCase()) && cls.every((c) => this.classList.contains(c));
    });
  }
  querySelectorAll(sel) {
    return find(this, (e) => e.matches(sel));
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  closest(sel) {
    for (let e = this; e; e = e.parentNode) if (e instanceof El && e.matches(sel)) return e;
    return null;
  }
}

/** ui.js's h(), on the stand-in DOM. */
export function h(spec, attrs, ...kids) {
  if (attrs == null || typeof attrs !== "object" || attrs instanceof El || attrs instanceof Text || Array.isArray(attrs)) {
    if (attrs != null) kids.unshift(attrs);
    attrs = {};
  }
  const [tag, ...classes] = spec.split(".");
  const [name, idPart] = tag.split("#");
  const e = new El(name || "div");
  if (idPart) e.id = idPart;
  if (classes.length) e.className = classes.join(" ");
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className += (e.className ? " " : "") + v;
    else if (k in e && typeof v !== "string") e[k] = v;
    else e.setAttribute(k, v === true ? "" : String(v));
  }
  e.append(...kids);
  return e;
}
export const clear = (e, ...kids) => (e.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false)), e);

/** Every element under `root` (itself included) that `pred` accepts, in document order. */
export function find(root, pred) {
  const out = [];
  const walk = (n) => {
    if (!(n instanceof El)) return;
    if (pred(n)) out.push(n);
    n.children.forEach(walk);
  };
  walk(root);
  return out;
}
export const textOf = (n) => (n == null ? "" : n.textContent);

// --- the station kit (engine/ui-game.js, screens/kit.js): recorded, so a test can press what a page built ------------
/** verb(label, tip, run, o): a button that remembers its run; H.verbs lists every one made. */
export function verb(label, tip, run, o = {}) {
  const b = h("button.verb", { type: "button", "data-tip": tip }, label);
  Object.assign(b, { label, tip, run, o });
  H.verbs.push(b);
  return b;
}
export function station(o = {}) {
  const s = h("section.station", h("h3", o.title ?? ""), h("p", o.desc ?? ""), ...(o.children ?? []), h("div.station-actions", ...(o.actions ?? [])));
  s.opts = o;
  H.stations.push(s);
  return s;
}
/** live(draw): an element filled by draw(); redraw() runs it again (H.lives lists them). */
export function live(draw, tag = "div.stack") {
  const e = h(tag);
  e.draw = draw;
  e.redraw = async (o = {}) => {
    const out = await draw(o);
    e.replaceChildren(...[out].flat(Infinity).filter((x) => x != null && x !== false));
    return out;
  };
  H.lives.push(e);
  return e;
}
/** A refusal as the kit makes one (an Error the verb shows as the reason). */
export const refuse = (msg) => Object.assign(new Error(msg), { refusal: true });
export const grid = (...xs) => h("div.grid", ...xs);
export const stationNamed = (title) => H.stations.find((s) => s.opts.title === title) ?? null;
export const verbsIn = (root, label) => find(root, (e) => e.run && (label === undefined || e.label === label || String(e.label).startsWith(label)));
export const verbNamed = (label) => H.verbs.filter((v) => v.label === label).at(-1) ?? null;
