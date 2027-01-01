/**
 * Public mode at the HTTP edge (game/PUBLIC.md): which Host and Origin may reach the server, the
 * security headers every response carries, the session cookies a visitor gets (Secure on https, and
 * Path=/ so the game's own JSON-RPC routes see the session), how long static files may be cached, and
 * what a server error tells a visitor (nothing about this machine).
 *
 * "Local" is util.isLocal: a loopback peer with no proxy header, asking for this machine's own host.
 * A visitor through Cloudflare's tunnel is never local: the tunnel adds CF-Connecting-IP, and asks for
 * the public hostname.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { GENERIC_ERROR, MIN, ipTag, isLocal, refusalTally } from "../sendrh/util.mjs";

/**
 * May this request reach the server at all? This machine's own page (Host 127.0.0.1:PORT or
 * localhost:PORT, no Origin or its own), or in public mode a page of the public origin (Host the
 * public host, no Origin or PUBLIC_ORIGIN exactly). Anything else is DNS rebinding or another site.
 * `front` is the port in front of it, when there is one (sendy.gg's relay on 4800: game/ops/relay.mjs).
 */
export function allowedRequest(req, { port, front = port, cfg }) {
  const host = String(req.headers.host ?? "").toLowerCase();
  const origin = req.headers.origin;
  for (const p of new Set([port, front])) if (host === `127.0.0.1:${p}` || host === `localhost:${p}`) return !origin || origin === `http://${host}`;
  if (cfg.public && host === cfg.host) return !origin || origin === cfg.origin;
  return false;
}

/** A request from a visitor (not this machine's own page), in public mode. */
export const isVisitor = (req, cfg) => cfg.public && !isLocal(req);

/** The address asked for, a doubled slash at its front read as one: "sendy.gg//world" is meant as /world, and new URL
 *  would take what follows two slashes for another host (and throw on a bare "//": an error page). */
export const tidyUrl = (u) => (/^[/\\]{2}/.test(u ?? "") ? u.replace(/^[/\\]+/, "/") : u || "/");

/** CSP hashes of the page's inline scripts (index.html has one: the import map), so nothing else inline runs. */
export function inlineScriptHashes(html) {
  const out = [];
  for (const m of String(html).matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) out.push(`'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`);
  return out;
}

/**
 * The page's Content-Security-Policy, measured against the game (game/PUBLIC.md says how):
 *   scripts   this origin and the import map's hash (three.js and ethers are vendored here);
 *   styles    this origin, and inline: style attributes come with SVG and HTML the page writes;
 *   images    this origin, data: (on-chain SVG cards) and blob: (glTF textures, the map's terrain);
 *   connect   this origin, its WebSocket (the world socket), blob:/data: (glTF buffers);
 *   frames    none may embed the game (frame-ancestors), and it embeds nothing.
 */
export function contentSecurityPolicy({ host, https, scriptHashes = [] }) {
  const ws = `${https ? "wss" : "ws"}://${host}`;
  // (styles: 'unsafe-inline' is still needed. What uses it today, and so what is left before it can go: style
  // attributes the pages write as strings (ui.js h() with a string style, about 20 innerHTML templates, a few in the
  // HTML itself), five style elements made by script (morebelow.js, tips.js, meta/invites.js, engine/audiobtn.js,
  // engine/hideui.js) and the realm page's own <style>. CSP_STYLE_REPORTS=1 asks browsers what a policy without it
  // would refuse, refusing nothing: STYLE_POLICY_ASKED below.)
  return [
    "default-src 'self'",
    `script-src 'self' ${scriptHashes.join(" ")}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${ws} blob: data:`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(https ? ["upgrade-insecure-requests"] : []),
    // what a browser refuses under this policy, it tells the game (readCspReports; one log line a minute a kind)
    `report-uri ${CSP_REPORT.path}`,
    "report-to csp",
  ].join("; ");
}

/**
 * Where browsers send what the policy refused: POST, answered 204 whatever came. An address sends perMin a minute (a
 * page that trips the policy trips it a few times as it opens; past that the report is dropped, never refused aloud),
 * each at most `body` bytes; the log names at most `kinds` kinds a minute.
 */
export const CSP_REPORT = { path: "/api/csp-report", body: 16 * 1024, perMin: 20, kinds: 40 };
/**
 * The style policy without 'unsafe-inline', as a question (Content-Security-Policy-Report-Only, sent when
 * CSP_STYLE_REPORTS=1): browsers refuse nothing and report what it would have refused, so the owner can see exactly
 * which pages still need inline styles before the policy itself is tightened. report-to only: browsers that have it
 * send their reports together, a few times a minute, not one request for each style attribute.
 */
export const STYLE_POLICY_ASKED = "style-src-elem 'self'; style-src-attr 'none'; report-to csp";

const CSP_DIRECTIVES = new Set(["default-src", "script-src", "script-src-elem", "script-src-attr", "style-src", "style-src-elem", "style-src-attr", "img-src", "media-src", "font-src", "connect-src", "worker-src", "object-src", "frame-src", "base-uri", "form-action", "frame-ancestors"]);
/**
 * A browser's report(s), cut to fixed words for the log: [{ kind }] where kind is "refused|would refuse <directive>:
 * <what> on <page>". Nothing of the report's own text gets through: the directive is one of the policy's or "another
 * directive", what was blocked is a word (inline, eval, data, blob, this site's own file, another site), and the page
 * is its first path word if that is lower-case letters, digits and dashes ("/world"), else "/" or "/(other)". Both
 * forms browsers send are read: report-uri's { "csp-report": {...} } and the Reporting API's [{ type, body }].
 */
export function readCspReports(text, { origin = "" } = {}) {
  let v;
  try {
    v = JSON.parse(String(text));
  } catch {
    return [];
  }
  const list = Array.isArray(v) ? v.filter((r) => r?.type === "csp-violation").map((r) => r.body) : v?.["csp-report"] ? [v["csp-report"]] : [];
  const out = [];
  for (const r of list.slice(0, 50)) {
    if (!r || typeof r !== "object") continue;
    const d = String(r.effectiveDirective ?? r["effective-directive"] ?? r["violated-directive"] ?? "").split(" ")[0];
    const blocked = String(r.blockedURL ?? r["blocked-uri"] ?? "");
    const what = /^(inline|eval|data|blob)\b/.test(blocked) ? /^[a-z]+/.exec(blocked)[0] : blocked === "self" || (origin && blocked.startsWith(origin)) ? "this site's own file" : "another site";
    let page = "/(other)";
    try {
      const seg = new URL(String(r.documentURL ?? r["document-uri"] ?? ""), "http://x").pathname.split("/")[1] ?? "";
      if (seg === "") page = "/";
      else if (/^[a-z0-9-]{1,24}$/.test(seg)) page = `/${seg}`;
    } catch {}
    out.push({ kind: `${r.disposition === "report" ? "would refuse" : "refused"} ${CSP_DIRECTIVES.has(d) ? d : "another directive"}: ${what} on ${page}` });
  }
  return out;
}

/**
 * What the game uses (the gamepad, full screen, sound, copy to clipboard, and the map's picture or clip of its own tab:
 * js/capture.js, which the browser asks the player about each time; and a VR headset's place in the room, which it asks
 * about too: js/vr/), and nothing else.
 */
export const PERMISSIONS_POLICY = "gamepad=(self), fullscreen=(self), autoplay=(self), clipboard-write=(self), display-capture=(self), camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), bluetooth=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), xr-spatial-tracking=(self), clipboard-read=()";

/** The headers every response gets in public mode, for a request to `host`. */
export function securityHeaders({ host, https, scriptHashes, styleReports = false }) {
  return {
    "content-security-policy": contentSecurityPolicy({ host, https, scriptHashes }),
    "reporting-endpoints": `csp="${CSP_REPORT.path}"`,
    ...(styleReports ? { "content-security-policy-report-only": STYLE_POLICY_ASKED } : {}),
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "permissions-policy": PERMISSIONS_POLICY,
    "x-frame-options": "DENY",
    "cross-origin-opener-policy": "same-origin",
    // what Cloudflare sends for sendy.gg too (HSTS preload list: a year, every subdomain, preload), so the header stays
    // eligible even if the edge setting were ever turned off
    ...(https ? { "strict-transport-security": "max-age=31536000; includeSubDomains; preload" } : {}),
  };
}

/**
 * A session cookie as a visitor gets it: Path=/ (the game's /rpc routes check the session behind a cast
 * move, and they are outside /api/rh), and Secure when the public origin is https.
 */
export function visitorCookie(c, { https }) {
  let s = String(c).replace(/;\s*Path=\/api\/rh\b/i, "; Path=/");
  if (https && !/;\s*Secure\b/i.test(s)) s += "; Secure";
  return s;
}

/**
 * Wraps one response: adds the security headers, and rewrites its Set-Cookie headers for a visitor.
 * Done at writeHead, so every route (SendRH's, the meta world's, the server's own) gets the same.
 */
export function guardResponse(req, res, cfg, { scriptHashes }) {
  if (!cfg.public) return;
  const visitor = !isLocal(req);
  const host = visitor ? cfg.host : String(req.headers.host ?? "");
  const extra = securityHeaders({ host, https: visitor && cfg.https, scriptHashes, styleReports: Boolean(cfg.cspStyleReports) });
  const writeHead = res.writeHead.bind(res);
  res.writeHead = (status, ...rest) => {
    let headers = rest.find((x) => x && typeof x === "object") ?? null;
    // (a page with an import map of its own: gate/pages.mjs)
    if (res.pageScripts) extra["content-security-policy"] = contentSecurityPolicy({ host, https: visitor && cfg.https, scriptHashes: res.pageScripts });
    const reason = typeof rest[0] === "string" ? rest[0] : undefined;
    for (const [k, v] of Object.entries(extra)) if (!res.hasHeader(k) && !(headers && Object.keys(headers).some((h) => h.toLowerCase() === k))) res.setHeader(k, v);
    if (visitor) {
      const fix = (v) => (Array.isArray(v) ? v.map((c) => visitorCookie(c, cfg)) : visitorCookie(v, cfg));
      if (res.hasHeader("set-cookie")) res.setHeader("set-cookie", fix(res.getHeader("set-cookie")));
      if (headers) {
        headers = { ...headers };
        for (const k of Object.keys(headers)) if (k.toLowerCase() === "set-cookie") headers[k] = fix(headers[k]);
      }
    }
    return reason !== undefined ? writeHead(status, reason, headers ?? undefined) : writeHead(status, headers ?? undefined);
  };
}

/** Raw upgrade refusals carry the same frame and sniffing rules (the socket answers no page). */
export const UPGRADE_HEADERS = "x-content-type-options: nosniff\r\nx-frame-options: DENY\r\n";

const LONG = new Set([".glb", ".png", ".jpg", ".webp", ".mp4", ".vtt", ".woff2", ".mp3", ".ogg", ".svg"]);
/**
 * Cache-Control for a static file served to a visitor: heavy files that rarely change (models,
 * pictures, media, fonts, the vendored libraries) a day in the browser and Cloudflare's edge; the
 * page, code and data revalidate every time (a 304 when unchanged), so an edit shows at once.
 * Pages also say no-transform: Cloudflare then adds nothing to them (no analytics beacon, which
 * the zone injects even with Web Analytics off and which our CSP would block anyway). Only pages:
 * no-transform also stops Cloudflare compressing, which the big files need.
 * Null for this machine's own page, which keeps its own rules (server.mjs serveFile).
 */
export function visitorCache(ext, { vendor = false } = {}) {
  if (LONG.has(ext) || vendor) return { "cache-control": "public, max-age=86400", revalidate: true };
  if (ext === ".html") return { "cache-control": "no-cache, no-transform", revalidate: true };
  return { "cache-control": "no-cache", revalidate: true };
}

/** What a failed request tells a visitor: the status, and for a server fault nothing more than "try again". */
export function errorAnswer(req, err, cfg) {
  const status = err?.status ?? (err?.code >= 400 && err?.code < 600 ? err.code : 500);
  if (status >= 500 && cfg.public && !isLocal(req)) return { status, body: { error: GENERIC_ERROR } };
  return { status, body: { error: err?.message ?? String(err) } };
}

/** The page's index.html, read once, for its inline-script hashes. */
export function pageScriptHashes(indexFile) {
  try {
    return inlineScriptHashes(readFileSync(indexFile, "utf8"));
  } catch {
    return [];
  }
}

/**
 * POST /api/csp-report (gate/index.mjs): reads a browser's report(s) and counts each kind for the owner's log, one line
 * a minute a kind (util.refusalTally: nothing kept, never who). Always answered 204: a browser doesn't read the answer,
 * and a report past an address's count or size is dropped without a word.
 */
export function cspReports({ limit, log, origin = "" }) {
  const tally = refusalTally({ log, say: (kind, n) => `the page's policy ${kind}: ${n} report${n === 1 ? "" : "s"} in the last minute` });
  return {
    tally,
    async handle(req, res) {
      const done = () => (res.writeHead(204, { "cache-control": "no-store" }), res.end());
      if (!limit(`csp:${ipTag(req)}`, CSP_REPORT.perMin, MIN)) return req.resume(), done();
      let size = 0;
      const chunks = [];
      try {
        for await (const c of req) {
          size += c.length;
          if (size > CSP_REPORT.body) return req.resume(), done();
          chunks.push(c);
        }
      } catch {
        return done();
      }
      for (const { kind } of readCspReports(Buffer.concat(chunks).toString("utf8"), { origin })) tally.note(tally.has(kind) || tally.open() < CSP_REPORT.kinds ? kind : "sent more kinds of report than the log names in a minute");
      return done();
    },
  };
}
