// The small shared pieces of Support and Ask Sendy (js/support/): elements, the server's doors, times. Plain DOM and no
// imports, so every page of the site can load it (the app, golf, racing, the sports, the Kingdom Realm, /support).

/** An element. `class`, `on<event>` and `dataset` are handled; null, undefined and false are left out. */
export function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k === "value") e.value = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return e;
}

// (the chain this tab plays on, as net.js keeps it: the testnet's Send IDs are its own)
const NET = (() => {
  try {
    return sessionStorage.getItem("send.net.tab") === "testnet" ? "testnet" : "";
  } catch {
    return "";
  }
})();
/** The game server: GET, or POST with a body. Throws an Error with the server's words (and .status, and its own fields). */
export async function api(path, body = null, query = {}) {
  const u = new URLSearchParams(Object.entries({ ...query, ...(NET ? { net: NET } : {}) }).filter(([, v]) => v !== undefined && v !== null && v !== ""));
  let r;
  try {
    r = await fetch(`/api/rh/meta/${path}${String(u) ? `?${u}` : ""}`, body ? { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { credentials: "same-origin" });
  } catch {
    throw Object.assign(new Error("Can't reach the game right now. Check your connection and try again."), { status: 0 });
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || (r.status >= 500 ? "The game is busy for a moment. Try again shortly." : "That didn't work. Try again.")), { ...j, status: r.status });
  return j;
}

/** How long ago: "just now", "5 min ago", "3 h ago", "2 days ago", then the date. */
export function ago(at, now = Date.now()) {
  const s = Math.max(0, (now - at) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86_400 * 2) return "yesterday";
  if (s < 86_400 * 14) return `${Math.floor(s / 86_400)} days ago`;
  return new Date(at).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}
/** How long until: "in 12 min", "in 2 h". */
export const until = (at, now = Date.now()) => {
  const m = Math.max(1, Math.ceil((at - now) / 60_000));
  return m < 60 ? `in ${m} min` : `in ${Math.ceil(m / 60)} h`;
};

/** What this is being played on. */
export function deviceOf() {
  const coarse = matchMedia("(pointer: coarse)").matches, short = Math.min(innerWidth, innerHeight);
  return coarse && short < 600 ? "phone" : coarse ? "tablet" : "desktop";
}

let css = null;
/** The stylesheet, once, on whatever page this is. */
export function style() {
  if (css || document.querySelector('link[href="/css/support.css"]')) return;
  css = el("link", { rel: "stylesheet", href: "/css/support.css" });
  document.head.append(css);
}

/** Says something for a screen reader. */
export function say(text) {
  let live = document.querySelector(".sg-live");
  if (!live) document.body.append((live = el("div", { class: "sg-live", "aria-live": "polite", "data-focus-keep": "" })));
  live.textContent = "";
  setTimeout(() => (live.textContent = text), 60);
}

/** A value kept in this browser, never a worry when it can't be. */
export const keep = {
  get(key, store = localStorage) {
    try {
      return JSON.parse(store.getItem(key) ?? "null");
    } catch {
      return null;
    }
  },
  set(key, v, store = localStorage) {
    try {
      v === null ? store.removeItem(key) : store.setItem(key, JSON.stringify(v));
    } catch {}
  },
};
