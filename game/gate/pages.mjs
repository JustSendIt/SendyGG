/**
 * The game's pages, sent so that they come up as soon as they can.
 *
 * A page's code is some three hundred files, and a browser learns of a file only from the one that asks for it: up to
 * eleven waits, one after another, each as long as the way to this Mac and back. So a page goes out with the list of all
 * of them in its head, and they're asked for at once: as soon as its stylesheets are there, which its first picture (the
 * loading screen) waits for and which would have to share the line with them. And each is asked for by a stamp of what's in it
 * (/js/main.js?v=1a2b3c4d5e, through the page's own import map), so a browser and Cloudflare's edge may keep it for good:
 * an edit gives it another stamp, and somebody who comes back asks only for what has changed. Its stylesheets likewise.
 *
 *   createPages({ root, at, later, fresh, log })
 *                                       root: the public folder; at: files served from elsewhere, by address; later: the code each page always asks for a little after it
 *                                       has started (import() in its code), by the page's word: in the list too, after what
 *                                       it starts with; fresh: ms a page is good for before its files are looked at again
 *                                       (on the live server they never change while it runs)
 *     .send(res, file, req, { word })   the page's answer; false: this one isn't made (no import map, or something is
 *                                       wrong): send the file as it is
 *   importsOf(text)                     the files a module asks for before it runs (tests)
 *   askFor(first)                       the page's little script that asks for all of the files in its import map
 *
 * The game's one page has the loading screen in its head (js/meta/loading.js data-app). Where it loads a world it goes out with
 * that world's name (js/routes.js worldName; one made with the World Kit names itself by its address), else without it.
 */
import { createHash } from "node:crypto";
import { open, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { isKitWord, worldName } from "../public/js/routes.js";
import { inlineScriptHashes } from "./http.mjs";
import { contentTag, stampOf } from "./static.mjs";

const pack = promisify(gzip);

const ASKS = /(?:^|[\s;}])(?:import|export)\s*(?:[\w*{}\s,$]+?\s*from\s*)?["']([^"'\n]+)["']/g;
/** What a module asks for before it runs, as it's written there (import() isn't: that's for later). */
export const importsOf = (text) => [...new Set([...String(text).replace(/\/\*[\s\S]*?\*\/|(?:^|[ \t])\/\/.*$/gm, "").matchAll(ASKS)].map((m) => m[1]))];

const MAP = /(<script type="importmap">)([\s\S]*?)(<\/script>)/, ENTRY = /<script\b[^>]*\btype="module"[^>]*>/g, SHEET = /<link\b[^>]*\brel="stylesheet"[^>]*>/g;
/** A page's plain scripts of its own (the first things it runs), and the loading screen of the game's one page among them. */
const PLAIN = /<script\b(?![^>]*\btype=)[^>]*\bsrc="\/js\/[^"?]+"[^>]*>/g, VEIL = /[ \t]*<script\b[^>]*\bdata-app\b[^>]*><\/script>\n?/;
/** Sheets some code looks for by their address in the page, to add them where they aren't: these keep it as it is. */
export const LOOKED_FOR = new Set(["/css/meta-social.css", "/css/meta-fun.css", "/css/cup.css"]);
/** Right after the import map, which is right after the stylesheets: a script waits for those. The first so many come first. */
export const askFor = (first) =>
  `{let i=0;for(const a of new Set(Object.values(JSON.parse(document.currentScript.previousElementSibling.textContent).imports)))if(a.includes("?v=")){const l=document.createElement("link");l.rel="modulepreload";if(i++>=${first})l.fetchPriority="low";l.href=a;document.head.append(l)}}`;
const attr = (tag, name) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? null;

export function createPages({ root, at: elsewhere = {}, later = {}, fresh = Infinity, log = () => {} }) {
  const made = new Map(), files = new Map(); // a page's file and word → { at, page (a promise) }; an address → { key, stamp, asks }

  /** A file under the public folder: its stamp and what it asks for; null: there's none. */
  async function look(at) {
    const file = elsewhere[at] ?? path.join(root, at);
    if (!elsewhere[at] && !file.startsWith(root + path.sep)) return null;
    let fh;
    try {
      const st = await stat(file);
      if (!st.isFile()) return null;
      const key = `${st.size}:${st.mtimeMs}:${st.ctimeMs}:${st.ino}`, had = files.get(at);
      if (had?.key === key) return had;
      fh = await open(file, "r");
      const tag = await contentTag(file, fh, await fh.stat()), now = { key, stamp: stampOf(tag), asks: /\.m?js$/.test(at) ? importsOf(await fh.readFile("utf8")) : [] };
      files.set(at, now);
      return now;
    } catch {
      return null;
    } finally {
      await fh?.close().catch(() => {});
    }
  }

  /** Every file these ask for, and those for theirs …, the nearest first: address → its stamp. */
  async function all(entries, resolve) {
    const out = new Map();
    for (let row = entries; row.length; ) {
      const found = await Promise.all(row.map(look)), next = [];
      found.forEach((f, i) => f && out.set(row[i], f.stamp));
      found.forEach((f, i) => {
        for (const ask of f?.asks ?? []) {
          const at = resolve(ask, row[i]);
          if (at && !out.has(at) && !next.includes(at)) next.push(at);
        }
      });
      row = next;
    }
    return out;
  }

  async function make(file, then, name) {
    const as = await readFile(file, "utf8"), html = as.replace(VEIL, (t) => (name == null ? "" : t.replace("data-app", `data-app data-where="${name}"`))), had = MAP.exec(html);
    if (!had) return null;
    const names = JSON.parse(had[2]).imports, bare = Object.keys(names);
    const resolve = (ask, from) => {
      if (/^\.{0,2}\//.test(ask)) return new URL(ask, `http://x${from}`).pathname;
      if (names[ask]) return names[ask];
      const k = bare.filter((b) => b.endsWith("/") && ask.startsWith(b)).sort((a, b) => b.length - a.length)[0];
      return k ? names[k] + ask.slice(k.length) : null;
    };
    const own = (src) => (src && !/^\w+:|^\/\//.test(src) ? new URL(src, "http://x/").pathname : null);
    const starts = [], asked = [];
    for (const t of html.match(ENTRY) ?? []) {
      const src = attr(t, "src"), at = own(src);
      if (!at) continue;
      if (!src.includes("?")) starts.push(at);
      else for (const ask of (await look(at))?.asks ?? []) asked.push(resolve(ask, at)); // (it reads its own address: that stays, and what it asks for is in the list)
    }
    const list = await all([...new Set([...starts, ...asked.filter(Boolean)])], resolve), first = list.size;
    for (const [at, stamp] of await all(then, resolve)) list.has(at) || list.set(at, stamp);
    const at = (a) => (list.has(a) ? `${a}?v=${list.get(a)}` : a), imports = {};
    // (every file by its address, the nearest first, then by its name, however it's asked for: one file must never be there twice)
    for (const f of list.keys()) imports[f] = at(f);
    for (const [k, a] of Object.entries(names)) {
      imports[k] = at(a);
      if (k.endsWith("/")) for (const f of list.keys()) if (f.startsWith(a)) imports[k + f.slice(a.length)] = at(f);
    }
    const sheets = new Map();
    for (const t of html.match(SHEET) ?? []) {
      const href = attr(t, "href"), a = own(href);
      if (a && !href.includes("?") && !LOOKED_FOR.has(a)) sheets.set(t, t.replace(/\bhref="[^"]*"/, (await look(a))?.stamp ? `href="${a}?v=${(await look(a)).stamp}"` : "$&"));
    }
    const plain = new Map();
    for (const t of html.match(PLAIN) ?? []) {
      const a = own(attr(t, "src")), s = (await look(a))?.stamp;
      if (s) plain.set(t, t.replace(/\bsrc="[^"]*"/, `src="${a}?v=${s}"`));
    }
    const text = html
      .replace(PLAIN, (t) => plain.get(t) ?? t)
      .replace(MAP, (_, a, __, b) => `${a}${JSON.stringify({ imports })}${b}<script>${askFor(first)}</script>`)
      .replace(ENTRY, (t) => {
        const src = attr(t, "src"), a = own(src);
        return a && !src.includes("?") && list.has(a) ? t.replace(/\bsrc="[^"]*"/, () => `src="${at(a)}"`) : t;
      })
      .replace(SHEET, (t) => sheets.get(t) ?? t);
    const body = Buffer.from(text), tag = createHash("sha256").update(body).digest("base64url").slice(0, 27);
    return { body, packed: await pack(body, { level: 9 }), tag, scripts: inlineScriptHashes(text), files: list.size };
  }

  const page = (file, word = "") => {
    // (one page for all the World Kit's worlds: any word may be one, and each page made stays)
    const then = Object.hasOwn(later, word) ? later[word] : [], name = isKitWord(word) ? "" : worldName(word), key = `${file} ${then.join(" ")} ${name}`, had = made.get(key);
    if (had && Date.now() - had.at < fresh) return had.page;
    const now = { at: Date.now(), page: make(file, then, name).catch((err) => (log(`page ${path.relative(root, file)}: sent as it is (${err?.message ?? err})`), null)) };
    made.set(key, now);
    return now.page;
  };

  return {
    page,
    async send(res, file, req, { word = "", cache = "no-cache, no-transform" } = {}) {
      const p = await page(file, word);
      if (!p || res.destroyed || res.headersSent) return Boolean(p);
      const packs = /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? "")), etag = `"${p.tag}${packs ? "-gz" : ""}"`;
      const head = { "content-type": "text/html; charset=utf-8", "cache-control": cache, vary: "accept-encoding", etag };
      res.pageScripts = p.scripts; // (its import map is its own, so its policy names it: gate/http.mjs guardResponse)
      const none = req.headers["if-none-match"];
      if (none && none.split(",").some((t) => ((t = t.trim().replace(/^W\//, "")), t === "*" || t === etag))) return res.writeHead(304, head), res.end(), true;
      const body = packs ? p.packed : p.body;
      res.writeHead(200, { ...head, ...(packs ? { "content-encoding": "gzip" } : {}), "content-length": body.length });
      res.end(req.method === "HEAD" ? undefined : body);
      return true;
    },
  };
}
