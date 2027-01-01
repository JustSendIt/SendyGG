// 25 Days of Sendmas on the title screen (Christmas 2026): snow over a synthwave night, a string of lights, Sendy in a
// Santa hat and the Present Hunt's banner (the hunt itself: meta/xmas.js in the world, game/meta/presents.mjs on the
// server). The banner says a new present is hidden in the world every day from 1 to 25 December, each a new Christmas
// wearable for your Sendling; counts down to the next one in the player's own time; gives today's hint once it is out
// (the server's GET, which never tells a day still to come), and from the 26th counts down to the hunt's end (every
// present stays until the year ends); and its button drops you into the world with the hunt's
// sheet open (sessionStorage "xmas.hunt": xmas.js reads it once the world is up).
//
// Up until the hunt ends, and then the New Year's card takes its place, on an open page too (home.js, holidays.js);
// ?xmas=1 puts it up any day, ?xmas=0 never.
//
//   if (sendmasOn()) { const s = sendmas({ wrap, stage, onHunt }); ...; s.hat(sendy3d, canvas); ... s.dispose(); }
import { rhApi } from "../sendrh/rh.js";
import { h } from "../ui.js";
import { reducedMotion as reduced } from "../helpers.js";
import { NEW_YEAR } from "./holidays.js";

export const SENDMAS = { from: Date.UTC(2026, 10, 30), to: NEW_YEAR, start: Date.UTC(2026, 11, 1), days: 25, ends: NEW_YEAR }; // (ends: the hunt's, the end of 31 December Eastern; the server's wins)
const DAY = 86_400_000;
const BULBS = ["#ff3b3b", "#ffd23f", "#3bd1ff", "#9ee81f", "#c6f000", "#ffffff"];

export function sendmasOn(now = Date.now()) {
  const f = new URLSearchParams(location.search).get("xmas");
  return f === "1" || (f !== "0" && now >= SENDMAS.from && now < SENDMAS.to);
}
/** The world's side: true once (the banner's button sent the player in to hunt). */
export function takeHuntWish() {
  try {
    const v = sessionStorage.getItem("xmas.hunt") === "1";
    sessionStorage.removeItem("xmas.hunt");
    return v;
  } catch {
    return false;
  }
}

const pad = (n) => String(n).padStart(2, "0");
export const span = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), hh = Math.floor((s % 86400) / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  return d ? `${d}d ${pad(hh)}:${pad(mm)}:${pad(ss)}` : `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
};
/** "7:00 PM tonight", "7:00 PM Tue": a moment in the player's own time zone. */
export function localAt(ms) {
  const d = new Date(ms), today = new Date();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const same = d.toDateString() === today.toDateString();
  return same ? `${time} today` : `${time} ${d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}`;
}

/** Snow falling over the title (a 2D canvas: a few hundred flakes, still with reduced motion). */
function snowCanvas() {
  const c = h("canvas.sendmas-snow", { "aria-hidden": "true" });
  const ctx = c.getContext("2d");
  let flakes = [], w = 0, ht = 0, last = 0;
  const size = () => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    w = c.clientWidth || innerWidth;
    ht = c.clientHeight || innerHeight;
    c.width = Math.round(w * dpr);
    c.height = Math.round(ht * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(260, (w * ht) / 5200));
    flakes = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * ht, r: 0.8 + Math.random() * 2.6, v: 18 + Math.random() * 40, s: Math.random() * 6.28 }));
  };
  const draw = (t) => {
    ctx.clearRect(0, 0, w, ht);
    ctx.fillStyle = "#fff";
    for (const f of flakes) {
      ctx.globalAlpha = 0.35 + f.r / 5;
      ctx.beginPath();
      ctx.arc(f.x + Math.sin(t / 1300 + f.s) * 12, f.y, f.r, 0, 6.283);
      ctx.fill();
    }
  };
  const frame = (t) => {
    if (!c.isConnected) return;
    const dt = Math.min(0.05, (t - (last || t)) / 1000);
    last = t;
    for (const f of flakes) {
      f.y += f.v * dt;
      if (f.y > ht + 4) (f.y = -4), (f.x = Math.random() * w);
    }
    draw(t);
    requestAnimationFrame(frame);
  };
  const start = () => {
    size();
    if (reduced()) draw(0);
    else requestAnimationFrame(frame);
  };
  addEventListener("resize", () => c.isConnected && (size(), reduced() && draw(0)));
  return { el: c, start };
}

/** A string of lights sagging across the top of the screen (the New Year's too, in its own colors: newyear.js). */
export function lightString(bulbs = BULBS) {
  const n = 29, el = h("div.sendmas-lights", { "aria-hidden": "true" });
  const sag = (u) => Math.sin(((u * 4) % 1) * Math.PI) * 22; // four swags
  let d = "";
  for (let k = 0; k <= 120; k++) d += `${k ? "L" : "M"}${(k / 1.2).toFixed(2)} ${(sag(k / 120) + 2).toFixed(2)}`;
  el.innerHTML = `<svg viewBox="0 0 100 30" preserveAspectRatio="none"><path d="${d}" stroke="#2a2236" stroke-width="2" fill="none" vector-effect="non-scaling-stroke"/></svg>`;
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n;
    el.append(h("i", { style: `left:${(u * 100).toFixed(2)}%;top:${(sag(u) + 2).toFixed(1)}px;--c:${bulbs[i % bulbs.length]};animation-delay:${((i * 0.37) % 2.2).toFixed(2)}s` }));
  }
  return el;
}

/** Sendy's Santa hat: an SVG over the 3D canvas, kept on his head every frame. */
const HAT = `<svg viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="smh" x1="0" x2="1"><stop offset="0" stop-color="#ff4a5e"/><stop offset="0.6" stop-color="#e0203a"/><stop offset="1" stop-color="#a3102a"/></linearGradient></defs><path d="M17 80 Q 26 34 64 14 Q 86 4 93 30 Q 80 22 72 32 Q 66 52 84 80 Z" fill="url(#smh)"/><path d="M30 70 Q 40 40 64 22" stroke="#ff8a96" stroke-width="3" fill="none" stroke-linecap="round" opacity="0.6"/><rect x="9" y="71" width="82" height="19" rx="9.5" fill="#fbf6ff"/><rect x="9" y="81" width="82" height="9" rx="4.5" fill="#d9d2f0"/><circle cx="92" cy="32" r="8.5" fill="#fbf6ff"/><circle cx="90" cy="30" r="3.5" fill="#fff"/></svg>`;

/** The card, its snow, lights and gifts, and Sendy's hat; `onOver` is called once, as the hunt ends with the page open. */
export function sendmas({ wrap, stage, onHunt, onOver, signUpFirst = () => false }) {
  wrap.classList.add("sendmas");
  const snow = snowCanvas(), lights = lightString(), gifts = h("div.sendmas-gifts", { "aria-hidden": "true" }, ...[0, 1, 2, 3].map((i) => h(`i.g${i}`)));
  wrap.querySelector(".title-sky")?.append(snow.el, lights);
  requestAnimationFrame(() => snow.start());
  stage.append(gifts);

  // --- the banner ---------------------------------------------------------------------------------------------------
  let hunt = { start: SENDMAS.start / 1000, days: SENDMAS.days, ends: SENDMAS.ends / 1000, pool: [] }, spots = [], mine = null, pieces = {};
  const TIER = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Cosmic"];
  /** The wearable day d's present holds (the pool is in day order), shown with its icon. */
  function showPiece(d, lead) {
    const id = hunt.pool?.[d - 1], p = id && pieces[id];
    piece.hidden = !p;
    if (!p) return;
    if (pieceImg.dataset.id !== String(id)) (pieceImg.dataset.id = String(id)), (pieceImg.src = `img/wardrobe/${id}.png`), (pieceImg.style.visibility = "");
    pieceTxt.replaceChildren(lead, h("b", p.name), h("small", ` ${TIER[p.tier] ?? ""} · a new Christmas wearable`));
  }
  const advent = h("ol.sendmas-advent", { "aria-label": "The 25 days" });
  for (let d = 1; d <= SENDMAS.days; d++) advent.append(h("li", h("span", String(d))));
  const status = h("p.sendmas-status");
  const clock = h("b.sendmas-clock");
  const when = h("small.sendmas-when");
  const count = h("div.sendmas-count", { "aria-live": "off" }, h("span.sendmas-count-lbl"), clock, when);
  const hint = h("p.sendmas-hint");
  const pieceImg = h("img", { alt: "", width: 64, height: 64, loading: "lazy", onerror: (e) => (e.target.style.visibility = "hidden") });
  const pieceTxt = h("span");
  const piece = h("p.sendmas-piece", { hidden: true }, pieceImg, pieceTxt);
  const go = h("button.btn.verb-big.sendmas-go", { type: "button", "data-tip": "Go and hunt for today's present in the world", onclick: () => (wish(), onHunt?.()) }, "🎁 Hunt today's present");
  const card = h(
    "section.sendmas-card",
    { "aria-label": "25 Days of Sendmas" },
    h(
      "div.sendmas-in",
    h("p.sendmas-kicker", "🎄 Sendy's Present Hunt 🎄"),
    h("h2.sendmas-title.display", h("span", "25 Days of"), " ", h("em", "Sendmas")),
    h("p.sendmas-lead", "25 ", h("b", "Christmas wearables"), " hidden in the world until the year ends. Open them all, on any days, for the Sendmas Wrap."),
    advent,
    status,
    piece,
    count,
    hint,
    go,
    ),
  );
  const wish = () => {
    try {
      sessionStorage.setItem("xmas.hunt", "1");
    } catch {}
  };

  const dayAt = (ms) => {
    const s0 = hunt.start * 1000;
    return ms < s0 ? 0 : ms >= hunt.ends * 1000 ? hunt.days + 1 : Math.min(hunt.days, Math.floor((ms - s0) / DAY) + 1);
  };
  let shownDay = -1;
  function paint() {
    const now = Date.now(), day = dayAt(now), s0 = hunt.start * 1000;
    const allOut = day === hunt.days && now >= s0 + hunt.days * DAY; // the 25 days are over, their presents still there
    if (day !== shownDay && shownDay >= 0) setTimeout(() => load().catch(() => {}), 2500); // a new day: its hint
    shownDay = day;
    [...advent.children].forEach((li, i) => {
      const d = i + 1, got = Boolean((mine?.mask ?? 0) & (1 << i));
      li.className = got ? "got" : d < day || allOut ? "past" : d === day ? "today" : "soon";
      li.title = got ? `Day ${d}: opened` : d <= day ? `Day ${d}: out now` : `Day ${d}: ${localAt(s0 + (d - 1) * DAY)}`;
    });
    const lbl = count.querySelector(".sendmas-count-lbl");
    // (in full, and as the small screens' strip says it: engine.css)
    const both = (el, full, short) => {
      if (el.dataset.t === full) return;
      el.dataset.t = full;
      el.replaceChildren(h("span.sendmas-full", full), h("span.sendmas-short", short));
    };
    const say = (full, short) => both(lbl, full, short);
    queueMicrotask(() => (status.hidden = !status.textContent));
    if (day < 1) {
      status.textContent = ""; // (the countdown says it)
      say("The first present appears in", "Day 1 in");
      clock.textContent = span(s0 - now);
      when.textContent = `${localAt(s0)} your time`;
      hint.textContent = mine ? "💡 Day 1's hint arrives with the present. Be ready!" : "💡 Day 1's hint arrives with the present. Make your Send ID now (free) so you're ready to open it.";
      both(go, "🎁 Join the hunt", "🎁 Join in");
      showPiece(1, "Day 1's present holds ");
    } else if (allOut) {
      const found = mine ? countBits(mine.mask) : 0, all = found >= hunt.days;
      status.textContent = all ? `You've opened all ${hunt.days} presents!` : `All ${hunt.days} presents are out!${mine ? ` You've opened ${found}.` : ""}`;
      say("The hunt wraps in", "Wraps in");
      clock.textContent = span(hunt.ends * 1000 - now);
      when.textContent = `${localAt(hunt.ends * 1000)} your time`;
      hint.textContent = all ? "🎄 The Sendmas Wrap is yours: dress your Sendling in everything you found." : "💡 Every hint is in the hunt's list, in the world's Menu. Open them in any order.";
      const first = signUpFirst();
      first ? both(go, "🆔 Sign up free to hunt", "🆔 Sign up free") : all ? both(go, "🎄 Visit the Christmas world", "🎄 Visit") : both(go, "🎁 Hunt the presents", "🎁 Hunt now");
      go.dataset.tip = first ? "Hunting the presents needs a Send ID: sign up free first (no wallet)" : "Go into the world, where the presents are";
      piece.hidden = true;
    } else if (day <= hunt.days) {
      const today = spots.find((s) => s.day === day), opened = Boolean((mine?.mask ?? 0) & (1 << (day - 1)));
      const found = mine ? countBits(mine.mask) : 0;
      status.textContent = `Day ${day} of ${hunt.days}: today's present is out!${mine ? ` You've opened ${found}.` : " Every one stays until New Year."}`;
      const next = day < hunt.days ? s0 + day * DAY : hunt.ends * 1000;
      day < hunt.days ? say(`Day ${day + 1}'s present appears in`, `Day ${day + 1} in`) : say("The last present! The hunt wraps in", "Wraps in");
      clock.textContent = span(next - now);
      when.textContent = `${localAt(next)} your time`;
      hint.replaceChildren(opened ? "✅ You've opened today's present. " : "💡 Today's hint: ", h("q", opened ? (day < hunt.days ? "See you tomorrow for the next one!" : "Any you missed wait until the year ends.") : today?.hint ?? "Open the hunt in the world's Menu for it."));
      // (a present opens for a Send ID: a visitor without one is told the button signs up first)
      const first = signUpFirst();
      first ? both(go, "🆔 Sign up free to hunt", "🆔 Sign up free") : opened ? both(go, "🎄 Hunt the other days", "🎄 Hunt on") : both(go, "🎁 Hunt today's present", "🎁 Hunt now");
      go.dataset.tip = first ? "Hunting today's present needs a Send ID: sign up free first (no wallet)" : "Go and hunt for today's present in the world";
      showPiece(day, "Today's present holds ");
    } else {
      status.textContent = "Sendmas is wrapped: thank you for hunting!";
      lbl.textContent = "";
      clock.textContent = "";
      when.textContent = "";
      hint.textContent = "🎄 Dress your Sendling in everything you found, and see you next December.";
      go.textContent = "🌍 Visit the world";
      piece.hidden = true;
    }
  }
  const countBits = (m) => {
    let n = 0;
    for (let v = m >>> 0; v; v &= v - 1) n++;
    return n;
  };
  async function load() {
    const r = await rhApi("meta/presents");
    if (r?.hunt) hunt = { start: r.hunt.start, days: r.hunt.days, ends: r.hunt.ends ?? r.hunt.start + r.hunt.days * 86_400, pool: r.hunt.pool ?? [] };
    pieces = r?.pieces ?? {};
    spots = r?.spots ?? [];
    mine = r?.mine ?? null;
    paint();
  }
  paint();
  load().catch(() => {});
  const before = Date.now() < SENDMAS.ends;
  const tick = setInterval(() => {
    if (!card.isConnected) return clearInterval(tick);
    if (before && onOver && Date.now() >= SENDMAS.ends) return clearInterval(tick), onOver();
    paint();
  }, 1000);

  // --- Sendy's hat --------------------------------------------------------------------------------------------------
  let hatEl = null;
  function hat(sendy3d, canvas) {
    if (!sendy3d?.head) return;
    hatEl = h("div.sendmas-hat");
    hatEl.innerHTML = HAT;
    hatEl.hidden = true;
    stage.append(hatEl);
    const out = new Float32Array(4);
    const place = () => {
      if (!hatEl.isConnected) return;
      const r = sendy3d.head(out);
      if (r) {
        const cw = canvas.clientWidth, ch = canvas.clientHeight, ox = canvas.offsetLeft, oy = canvas.offsetTop;
        const tx = ox + r[0] * cw, ty = oy + r[1] * ch, mx = ox + r[2] * cw, my = oy + r[3] * ch;
        const dx = tx - mx, dy = ty - my, len = Math.hypot(dx, dy);
        if (len > 4) {
          const bx = tx - dx * 0.4, by = ty - dy * 0.4;
          hatEl.style.width = `${(len * 1.12).toFixed(1)}px`;
          hatEl.style.transform = `translate(${bx.toFixed(1)}px, ${by.toFixed(1)}px) rotate(${Math.atan2(dx, -dy).toFixed(3)}rad) translate(-50%, -82%)`;
          hatEl.hidden = false;
        }
      }
      requestAnimationFrame(place);
    };
    requestAnimationFrame(place);
  }

  return {
    card,
    hat,
    dispose() {
      clearInterval(tick);
      for (const el of [snow.el, lights, gifts, hatEl]) el?.remove();
      wrap.classList.remove("sendmas");
    },
  };
}
