// The HUD's "🚀 N" pill beside the Menu button: players in the 3D world right now, guests included. A click
// opens a small panel with the site's numbers (GET /api/stats, game/gate/stats.mjs): people's page views (Cloudflare's, without our own checks or crawlers)
// (all time and the past 24 hours), guest accounts, signed-up accounts and SendRH.com-verified ones, and one
// line chart of them by day, each line in its own colour and on its own scale (so every line's rise shows).
import { clear, h } from "../ui.js";

const EVERY_MS = 30_000;
const SERIES = [
  { key: "views", now: "views", label: "Page views, all time", color: "var(--neon-cyan)", cf: true },
  { key: "day", now: "views24h", label: "Page views, past 24 h", color: "var(--neon-violet)", cf: true },
  { key: "guests", now: "guests", label: "Guest accounts", color: "var(--gold)" },
  { key: "signedUp", now: "signedUp", label: "Signed up", color: "var(--green-bright)" },
  { key: "verified", now: "verified", label: "Verified SendRH", color: "var(--text)" },
];
const fmt = (n) => (n == null ? "—" : Number(n).toLocaleString("en-US"));
const dayLabel = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

let stats = null;
let timer = null;
let pop = null;
let shownAt = null;
const num = h("b.hud-num", "…");
const pill = h(
  "button#hud-online.hud-pill.hud-online",
  { type: "button", "data-tip": "Players in the world right now (guests too). Click for the site's numbers", "aria-label": "Players online now", "aria-expanded": "false", onclick: () => toggle() },
  h("span", { "aria-hidden": "true" }, "🚀"),
  num,
);

async function load() {
  try {
    const r = await fetch("/api/stats", { cache: "no-store", credentials: "same-origin" });
    if (!r.ok) return;
    stats = await r.json();
    num.textContent = fmt(stats.online);
    pill.setAttribute("aria-label", `${stats.online} players online now`);
    if (pop) draw(shownAt);
  } catch {} // offline or restarting: keep the last number
}
function poll() {
  clearInterval(timer);
  timer = setInterval(() => document.visibilityState === "visible" && load(), EVERY_MS);
}

/** The pill (one element, moved into each HUD redraw). */
export function onlinePill() {
  if (!timer) {
    load();
    poll();
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && load());
  }
  return pill;
}

function toggle() {
  if (pop) return close();
  pop = h("div.online-pop", { role: "dialog", "aria-label": "Sendy Universe in numbers" });
  document.body.append(pop);
  pill.setAttribute("aria-expanded", "true");
  draw();
  place();
  load();
  setTimeout(() => {
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", onKey, true);
    addEventListener("resize", place);
  });
}
function close() {
  pop?.remove();
  pop = null;
  pill.setAttribute("aria-expanded", "false");
  document.removeEventListener("pointerdown", outside, true);
  document.removeEventListener("keydown", onKey, true);
  removeEventListener("resize", place);
}
const outside = (e) => !pop?.contains(e.target) && !pill.contains(e.target) && close();
function onKey(e) {
  if (e.key !== "Escape") return;
  e.stopPropagation();
  close();
}
// under the pill, or above it when it sits in the phone's bottom dock; kept on the screen
function place() {
  if (!pop) return;
  const r = pill.getBoundingClientRect();
  const w = Math.min(340, innerWidth - 24);
  pop.style.width = `${w}px`;
  pop.style.left = `${Math.max(12, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 12))}px`;
  const below = r.top < innerHeight / 2;
  pop.style.top = below ? `${r.bottom + 8}px` : "";
  pop.style.bottom = below ? "" : `${innerHeight - r.top + 8}px`;
}

function draw(at = null) {
  if (!pop) return;
  shownAt = at;
  const s = stats;
  const hist = s?.history ?? [];
  const shown = SERIES.filter((x) => !x.cf || s?.views != null);
  const row = at == null ? null : hist[at];
  const value = (x) => (row ? row[x.key] : s?.[x.now]);
  clear(
    pop,
    h("div.online-head", h("b", "🚀 ", fmt(s?.online)), h("span", " in the world now"), h("button.online-x", { type: "button", "data-tip": "Close (Esc)", "aria-label": "Close", onclick: close }, "✕")),
    h(
      "ul.online-rows",
      SERIES.map((x) => h("li", h("i", { style: { background: x.color }, "aria-hidden": "true" }), h("span", x.label), h("b", fmt(x.cf && s?.views == null ? null : value(x))))),
    ),
    hist.length ? chart(hist, shown, at) : null,
    h("div.online-foot", row ? dayLabel(row.d) : s?.views == null ? "Page views: waiting on Cloudflare" : "Each line on its own scale · tap a day"),
  );
}

function chart(hist, shown, at) {
  const W = 300, H = 110, P = 4;
  const x = (i) => (hist.length < 2 ? W / 2 : P + (i * (W - 2 * P)) / (hist.length - 1));
  const svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${shown
    .map((sr) => {
      const max = Math.max(1, ...hist.map((r) => r[sr.key]));
      const pts = hist.map((r, i) => `${x(i).toFixed(1)},${(H - P - ((H - 2 * P) * r[sr.key]) / max).toFixed(1)}`);
      return hist.length < 2 ? `<circle cx="${pts[0].split(",")[0]}" cy="${pts[0].split(",")[1]}" r="3" fill="${sr.color}"/>` : `<polyline points="${pts.join(" ")}" fill="none" stroke="${sr.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
    })
    .join("")}${at != null ? `<line x1="${x(at)}" x2="${x(at)}" y1="0" y2="${H}" stroke="var(--text-mute)" stroke-width="1" vector-effect="non-scaling-stroke"/>` : ""}</svg>`;
  const pick = (e) => {
    const b = e.currentTarget.getBoundingClientRect();
    const i = Math.max(0, Math.min(hist.length - 1, Math.round(((e.clientX - b.left) / b.width) * (hist.length - 1))));
    if (i !== shownAt) draw(i);
  };
  return h(
    "div.online-chart",
    { "data-tip": "Each category by day, each line on its own scale: point at a day for its numbers", html: svg, onpointermove: pick, onpointerdown: pick, onpointerleave: (e) => e.pointerType === "mouse" && draw() },
    h("div.online-axis", h("span", dayLabel(hist[0].d)), h("span", dayLabel(hist.at(-1).d))),
  );
}
