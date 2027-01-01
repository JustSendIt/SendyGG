// The New Year on sendy.gg/ (January 2027; the owner, 2026-12-31: "replace the whole thing with this new scavenger hunt
// and promote it on the landing page like we were with the 25 days of sendmas"): fireworks over a midnight sky, a string
// of gold lights, Sendy in a party hat and the New Year Hunt's card, where the Sendmas card stood (engine/home.js, the
// same layout: css/engine.css .sendmas, its look .newyear). The card has the 14 days and the prize, a clock to the next
// piece in the player's own time, today's hint once it is out (the server's GET, which never tells a day still to come),
// and two ways in: the hunt (meta/newyear.js opens its board) and the 10-minute fireworks (meta/fireworks/).
//
// Up from the second Sendmas ends (holidays.js) until January is over in New York; ?newyear=1 puts it up any day,
// ?newyear=0 never.
//
//   if (newyearOn()) { const s = newyear({ wrap, stage, onHunt, onShow }); ...; s.hat(sendy3d, canvas); ... s.dispose(); }
import { rhApi } from "../sendrh/rh.js";
import { h } from "../ui.js";
import { reducedMotion as reduced } from "../helpers.js";
import { JANUARY_ENDS, NEW_YEAR, newYearNear, newYearOut } from "./holidays.js";
import { lightString, localAt, span } from "./sendmas.js";

/** The hunt (lib/seeds/presents.ts NEW_YEAR_2027: day 1 as 2027 starts in New York, until February does); the card's days too. */
export const NEWYEAR = { start: NEW_YEAR, days: 14, ends: JANUARY_ENDS };
const DAY = 86_400_000;
const WISH = "newyear.go";

const flag = (is, now) => {
  const f = new URLSearchParams(location.search).get("newyear");
  return f === "1" || (f !== "0" && is(now));
};
/** Whether its card is up (and everything else of it out). */
export const newyearOn = (now = Date.now()) => flag(newYearOut, now);
/** Whether the world sets it up: from a day before, out of sight until its second (meta/world.js). */
export const newyearReady = (now = Date.now()) => flag(newYearNear, now);
/** What the front page sent the player into the world for ("hunt", "show" or null), once. */
export function takeNewYearWish() {
  try {
    const v = sessionStorage.getItem(WISH);
    sessionStorage.removeItem(WISH);
    return v === "hunt" || v === "show" ? v : null;
  } catch {
    return null;
  }
}
const wish = (v) => {
  try {
    sessionStorage.setItem(WISH, v);
  } catch {}
};

const COLORS = ["#ffd23f", "#c6f000", "#ffffff", "#ff5b4d", "#4db8ff", "#b58cff", "#ffb340", "#5dffb0"];
/** Fireworks over the page (a 2D canvas behind everything; a still picture of a few bursts with reduced motion). */
function skyShow() {
  const c = h("canvas.sendmas-snow", { "aria-hidden": "true" });
  const ctx = c.getContext("2d");
  let w = 0, ht = 0, dpr = 1, last = 0, nextAt = 0, raf = 0;
  const rockets = [], sparks = [];
  const R = Math.random, pick = (l) => l[Math.floor(R() * l.length)];
  const size = () => {
    dpr = Math.min(2, devicePixelRatio || 1);
    w = c.clientWidth || innerWidth;
    ht = c.clientHeight || innerHeight;
    c.width = Math.round(w * dpr);
    c.height = Math.round(ht * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  function burst(x, y, big = 1) {
    const kind = pick(["ball", "ball", "ring", "willow", "star"]), col = pick(COLORS), col2 = pick(COLORS);
    const n = kind === "ring" ? 44 : kind === "star" ? 60 : 72, v0 = (kind === "willow" ? 95 : 130) * big * Math.min(1.25, 0.6 + w / 1800);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const r = kind === "ball" ? Math.sqrt(R()) : kind === "willow" ? 0.35 + R() * 0.65 : kind === "star" ? 0.55 + 0.45 * Math.abs(((i / n) * 10) % 2 - 1) : 1;
      sparks.push({ x, y, vx: Math.cos(a) * v0 * r, vy: Math.sin(a) * v0 * r - 12, life: 0, max: (kind === "willow" ? 2.3 : 1.35) * (0.8 + R() * 0.4), col: kind === "willow" ? "#ffcf6b" : i % 3 ? col : col2, g: kind === "willow" ? 62 : 46, s: 1.1 + R() * 1.1 });
    }
  }
  const step = (dt) => {
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.y += r.vy * dt;
      r.x += r.vx * dt;
      r.vy += 120 * dt;
      if (r.y <= r.top || r.vy > -40) burst(r.x, r.y, r.big), rockets.splice(i, 1);
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i], k = Math.exp(-1.7 * dt);
      s.life += dt;
      s.vx *= k;
      s.vy = s.vy * k + s.g * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.life > s.max) sparks.splice(i, 1);
    }
  };
  const draw = (fade) => {
    ctx.globalCompositeOperation = "destination-out"; // (what was there fades: the trails)
    ctx.fillStyle = `rgba(0,0,0,${fade})`;
    ctx.fillRect(0, 0, w, ht);
    ctx.globalCompositeOperation = "lighter";
    for (const r of rockets) (ctx.globalAlpha = 0.9), (ctx.fillStyle = "#ffe9b0"), ctx.fillRect(r.x - 1, r.y - 1, 2, 5);
    for (const s of sparks) {
      const q = 1 - s.life / s.max;
      ctx.globalAlpha = Math.min(1, q * 1.6);
      ctx.fillStyle = s.col;
      ctx.fillRect(s.x - s.s / 2, s.y - s.s / 2, s.s, s.s);
    }
    ctx.globalAlpha = 1;
  };
  const frame = (t) => {
    if (!c.isConnected) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.04, (t - (last || t)) / 1000);
    last = t;
    if (t > nextAt && !document.hidden) {
      nextAt = t + 420 + R() * 900;
      const top = ht * (0.08 + R() * 0.34);
      rockets.push({ x: w * (0.04 + R() * 0.92), y: ht + 6, top, vx: (R() - 0.5) * 50, vy: -Math.sqrt(2 * 120 * (ht - top)) - 40, big: 0.8 + R() * 0.7 });
    }
    step(dt);
    draw(0.12);
  };
  const still = () => {
    rockets.length = sparks.length = 0;
    for (const [x, y, b] of [[0.12, 0.2, 1.2], [0.42, 0.1, 0.9], [0.7, 0.16, 1.1], [0.93, 0.3, 1]]) burst(w * x, ht * y, b);
    for (let i = 0; i < 26; i++) step(0.02), draw(0.05);
  };
  const start = () => {
    size();
    reduced() ? still() : (raf = requestAnimationFrame(frame));
  };
  const resized = () => c.isConnected && (size(), reduced() && still());
  addEventListener("resize", resized);
  return { el: c, start, stop: () => (cancelAnimationFrame(raf), removeEventListener("resize", resized)) };
}

/** Sendy's party hat: an SVG over the 3D canvas, kept on his head every frame. */
const HAT = `<svg viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="nyh" x1="0" x2="1"><stop offset="0" stop-color="#3a4326"/><stop offset="0.45" stop-color="#1a2010"/><stop offset="1" stop-color="#070904"/></linearGradient><clipPath id="nyc"><path d="M50 6 L80 80 Q50 93 20 80 Z"/></clipPath></defs><path d="M50 6 L80 80 Q50 93 20 80 Z" fill="url(#nyh)"/><g clip-path="url(#nyc)"><path d="M12 50 Q50 66 88 44 L88 53 Q50 76 12 60 Z M22 26 Q50 40 78 22 L78 28 Q50 47 22 33 Z" fill="#ffc53a"/><circle cx="38" cy="73" r="3.4" fill="#c6f000"/><circle cx="62" cy="74" r="3.4" fill="#c6f000"/><circle cx="50" cy="47" r="3" fill="#fff"/><circle cx="58" cy="37" r="2.4" fill="#c6f000"/></g><path d="M18 79 Q50 94 82 79 Q84 86 80 88 Q50 101 20 88 Q16 86 18 79 Z" fill="#ffc53a"/><g stroke="#c6f000" stroke-width="3.4" stroke-linecap="round"><path d="M50 9 L50 -4 M50 9 L40 -1 M50 9 L60 -1 M50 9 L36 8 M50 9 L64 8"/></g><circle cx="50" cy="8" r="5" fill="#eaff7a"/></svg>`;

const countBits = (m) => {
  let n = 0;
  for (let v = m >>> 0; v; v &= v - 1) n++;
  return n;
};

export function newyear({ wrap, stage, onHunt, onShow, signUpFirst = () => false }) {
  wrap.classList.add("sendmas", "newyear");
  const sky = skyShow(), lights = lightString(["#ffd23f", "#c6f000", "#ffffff", "#ffd23f", "#ffb340", "#c6f000"]), gifts = h("div.sendmas-gifts", { "aria-hidden": "true" }, ...[0, 1, 2, 3].map((i) => h(`i.g${i}`)));
  wrap.querySelector(".title-sky")?.append(sky.el, lights);
  requestAnimationFrame(() => sky.start());
  stage.append(gifts);

  // --- the card -----------------------------------------------------------------------------------------------------
  let hunt = { start: NEWYEAR.start / 1000, days: NEWYEAR.days, ends: NEWYEAR.ends / 1000, pool: [] }, spots = [], mine = null, pieces = {};
  const TIER = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Cosmic"];
  const days = h("ol.sendmas-advent.ny-days", { "aria-label": "The 14 days and the prize" });
  for (let d = 1; d <= NEWYEAR.days; d++) days.append(h("li", h("span", String(d))));
  const prize = h("li.ny-prize", { title: "All 14: the 2027 Firework Wings" }, h("img", { src: "img/wardrobe/470.png", alt: "The 2027 Firework Wings", width: 40, height: 40, loading: "lazy" }));
  days.append(prize);
  const status = h("p.sendmas-status");
  const clock = h("b.sendmas-clock");
  const when = h("small.sendmas-when");
  const count = h("div.sendmas-count", { "aria-live": "off" }, h("span.sendmas-count-lbl"), clock, when);
  const hint = h("p.sendmas-hint");
  const pieceImg = h("img", { alt: "", width: 64, height: 64, loading: "lazy", onerror: (e) => (e.target.style.visibility = "hidden") });
  const pieceTxt = h("span");
  const piece = h("p.sendmas-piece", { hidden: true }, pieceImg, pieceTxt);
  const go = h("button.btn.verb-big.sendmas-go", { type: "button", "data-tip": "Go and find today's piece in Sendy Universe", onclick: () => (wish("hunt"), onHunt?.()) }, "🎁 Hunt today's piece");
  const show = h("button.btn.ny-show", { type: "button", "aria-label": "Watch the fireworks", "data-tip": "Into Sendy Universe for the 10-minute New Year fireworks: play them any time in January", onclick: () => (wish("show"), onShow?.()) }, h("span", { "aria-hidden": "true" }, "🎇"), h("span.ny-show-l", " Watch the fireworks"));
  const card = h(
    "section.sendmas-card",
    { "aria-label": "The New Year Hunt" },
    h(
      "div.sendmas-in",
      h("p.sendmas-kicker", "🎆 Happy New Year 2027 🎆"),
      h("h2.sendmas-title.display", h("span", "New Year"), " ", h("em", "Hunt")),
      h("p.sendmas-lead", "14 pieces of a ", h("b", "New Year's outfit"), ", a new one hidden every day. Find them all in January for the super-rare ", h("b", "2027 Firework Wings"), "."),
      days,
      status,
      piece,
      count,
      hint,
      go,
      show,
    ),
  );

  /** The wearable day d's present holds (the pool is in day order), shown with its icon. */
  function showPiece(d, lead) {
    const id = hunt.pool?.[d - 1], p = id && pieces[id];
    piece.hidden = !p;
    if (!p) return;
    if (pieceImg.dataset.id !== String(id)) (pieceImg.dataset.id = String(id)), (pieceImg.src = `img/wardrobe/${id}.png`), (pieceImg.style.visibility = "");
    if (pieceTxt.dataset.t !== `${lead}${id}`) (pieceTxt.dataset.t = `${lead}${id}`), pieceTxt.replaceChildren(lead, h("b", p.name), h("small", ` ${TIER[p.tier] ?? ""}`));
  }
  /** Text in full, and as the small screens' strip says it (engine.css). */
  const both = (el, full, short = full) => {
    if (el.dataset.t === full) return;
    el.dataset.t = full;
    el.replaceChildren(h("span.sendmas-full", full), h("span.sendmas-short", short));
  };
  const text = (el, t) => el.textContent !== t && (el.textContent = t);
  const dayAt = (ms) => {
    const s0 = hunt.start * 1000;
    return ms < s0 ? 0 : ms >= hunt.ends * 1000 ? hunt.days + 1 : Math.min(hunt.days, Math.floor((ms - s0) / DAY) + 1);
  };
  let shownDay = -1;
  function paint() {
    const now = Date.now(), day = dayAt(now), s0 = hunt.start * 1000;
    const allOut = day === hunt.days && now >= s0 + hunt.days * DAY; // the 14 days are over, their presents still there
    if (day !== shownDay && shownDay >= 0) setTimeout(() => load().catch(() => {}), 1500 + Math.random() * 2500); // a new day: its hint
    shownDay = day;
    const found = mine ? countBits(mine.mask) : 0, all = found >= hunt.days, first = signUpFirst();
    [...days.children].slice(0, hunt.days).forEach((li, i) => {
      const d = i + 1, got = Boolean((mine?.mask ?? 0) & (1 << i));
      li.className = got ? "got" : d < day || allOut ? "past" : d === day ? "today" : "soon";
      li.title = got ? `Day ${d}: found` : d <= day ? `Day ${d}: out now` : `Day ${d}: ${localAt(s0 + (d - 1) * DAY)}`;
    });
    prize.classList.toggle("got", all);
    const lbl = count.querySelector(".sendmas-count-lbl");
    if (day < 1) {
      text(status, "");
      both(lbl, "The first piece appears in", "Starts in");
      text(clock, span(s0 - now));
      text(when, `${localAt(s0)} your time`);
      text(hint, "🎄 Last hours of Sendmas: its 25 presents vanish as the New Year Hunt begins.");
      both(go, "🎁 Join the hunt", "🎁 Join in");
      go.dataset.tip = first ? "Finding the pieces needs a Send ID: sign up free first (no wallet)" : "Into Sendy Universe, ready for the first piece";
      showPiece(1, "Day 1's piece: ");
    } else if (day > hunt.days) {
      text(status, "The New Year Hunt is over: thank you for playing!");
      both(lbl, "", "");
      text(clock, "");
      text(when, "");
      text(hint, "🎆 Dress your Sendling in everything you found.");
      both(go, "🌍 Visit the world", "🌍 Visit");
      piece.hidden = true;
    } else {
      const today = spots.find((s) => s.day === day), opened = Boolean((mine?.mask ?? 0) & (1 << (day - 1)));
      text(status, all ? `You've found all ${hunt.days}!` : allOut ? `All ${hunt.days} pieces are out!${mine ? ` You've found ${found}.` : ""}` : `Day ${day} of ${hunt.days}: a new piece is out!${mine ? ` You've found ${found}.` : " Each one stays all January."}`);
      const next = !allOut && day < hunt.days ? s0 + day * DAY : hunt.ends * 1000;
      !allOut && day < hunt.days ? both(lbl, `Day ${day + 1} appears in`, `Day ${day + 1} in`) : both(lbl, "The hunt ends in", "Ends in");
      text(clock, span(next - now));
      text(when, `${localAt(next)} your time`);
      const q = all ? "The 2027 Firework Wings are yours. Fly them over the show!" : allOut ? "Every hint is on the hunt's board, in the world's Menu." : opened ? "See you tomorrow for the next one!" : today?.hint ?? "Open the hunt's board in the world's Menu for it.";
      const lead = all ? "🪽 " : allOut ? "💡 " : opened ? "✅ You've found today's piece. " : "💡 Today's hint: ";
      if (hint.dataset.t !== lead + q) (hint.dataset.t = lead + q), hint.replaceChildren(lead, h("q", q));
      first ? both(go, "🆔 Sign up free to hunt", "🆔 Sign up free") : all ? both(go, "🌍 Into Sendy Universe", "🌍 Go in") : allOut ? both(go, "🎁 Hunt the pieces", "🎁 Hunt now") : opened ? both(go, "🎁 Hunt the other days", "🎁 Hunt on") : both(go, "🎁 Hunt today's piece", "🎁 Hunt now");
      go.dataset.tip = first ? "Finding the pieces needs a Send ID: sign up free first (no wallet)" : "Go and find it in Sendy Universe";
      allOut ? (piece.hidden = true) : showPiece(day, "Today's piece: ");
    }
    status.hidden = !status.textContent;
  }
  async function load() {
    const r = await rhApi("meta/presents");
    const on = r?.hunt?.id === "newyear-2027" ? r.hunt : null, H = on ?? (r?.next?.id === "newyear-2027" ? r.next : null);
    if (H) hunt = { start: H.start, days: H.days, ends: H.ends, pool: H.pool ?? [] };
    pieces = r?.pieces ?? {};
    spots = on ? r.spots ?? [] : [];
    mine = on ? r.mine ?? null : null;
    paint();
  }
  paint();
  load().catch(() => {});
  const tick = setInterval(() => (card.isConnected ? paint() : clearInterval(tick)), 1000);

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
          const bx = tx - dx * 0.34, by = ty - dy * 0.34;
          hatEl.style.width = `${(len * 0.92).toFixed(1)}px`;
          hatEl.style.transform = `translate(${bx.toFixed(1)}px, ${by.toFixed(1)}px) rotate(${(Math.atan2(dx, -dy) + 0.12).toFixed(3)}rad) translate(-50%, -84%)`;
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
      sky.stop();
      for (const el of [sky.el, lights, gifts, hatEl]) el?.remove();
      wrap.classList.remove("sendmas", "newyear");
    },
  };
}
