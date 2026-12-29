// The fun on the way's part of the world's HUD layer: the season pill (season,
// week, days left), the shard and star counters, Sendy's little text box for
// in-world beats (non-blocking: it never takes the controls), and the star
// banner. All page text at the text floor; no three.js here.
import { h } from "../../ui.js";
import { ICON } from "../icons.js";
import { flyTo, pulse, typewriter } from "../../engine/juice.js";
import { reducedMotion } from "../../engine/loop.js";
import { play } from "./sounds.js";

export const GEM_SVG = `<svg class="fun-gem" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.6 19.6 9 12 22.4 4.4 9Z" fill="#7fd0ff" stroke="#141a12" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 1.6 14.6 9 12 22.4 9.4 9Z" fill="#d8f4ff"/><path d="M4.4 9h15.2" stroke="#141a12" stroke-width="1.3"/></svg>`;
export const STAR_SVG = `<svg class="fun-star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.8l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 16.7l-6.1 3.5 1.5-6.8L2.2 8.8l6.9-.7z" fill="#ffb340" stroke="#141a12" stroke-width="1.6" stroke-linejoin="round"/><circle cx="10" cy="11.2" r="1.15" fill="#141a12"/><circle cx="14" cy="11.2" r="1.15" fill="#141a12"/></svg>`;

export function createFunHud(layer, { onSeason, onShards, onStars }) {
  const season = h("button.fun-pill.fun-season", { type: "button", hidden: true, "data-tip": "The Season Pass", "aria-label": "Season Pass", onclick: () => onSeason?.() }, h("span.fun-pill-icon", { "aria-hidden": "true" }, ICON.season), h("b.fun-season-n"), h("span.fun-season-w"), h("small.fun-season-left"));
  const shards = h("button.fun-pill.fun-shards", { type: "button", "data-tip": "World shards: found around the world and popped from Send Blocks (the game's own, never tokens). Open your shards and secrets", "aria-label": "World shards: open your shards and secrets", onclick: () => onShards?.() }, h("span.fun-pill-icon", { html: GEM_SVG }), h("b.fun-n", "0"));
  const stars = h("button.fun-pill.fun-stars", { type: "button", "data-tip": "Stars: one for every placed shard of a region, one for every Glitchling of a type, and the stars floating in space", "aria-label": "Stars: open your shards and secrets", onclick: () => onStars?.() }, h("span.fun-pill-icon", { html: STAR_SVG }), h("b.fun-n", "0"));
  // ONE column under the minimap. The Sendling's 🧸 pill, its 👕 Slots and the 🎉 AirDrop pill each make a column of their
  // own when this one is slow to come (a land or the Moon loading); a second column at the same spot stacked its pills on
  // top of theirs, so this one takes theirs in (and merges any spare) in the column's order: 🧸 👕 season 💎 ⭐ 🎉
  const cols = [...layer.querySelectorAll(":scope > .fun-hud")];
  const bar = cols[0] ?? h("div.fun-hud");
  for (const extra of cols.slice(1)) bar.append(...extra.childNodes), extra.remove();
  const party = bar.querySelector(":scope > .party-pill");
  party ? party.before(season, shards, stars) : bar.append(season, shards, stars);
  if (!bar.isConnected) layer.append(bar);

  // --- Sendy's text box: a portrait, typed words, maybe a button ---------------------------------------
  const sayText = h("p.fun-say-text");
  const sayActs = h("div.fun-say-acts");
  const sayImg = h("img.fun-say-face", { alt: "", src: "/img/meta/portraits/sendy-happy.png", width: 64, height: 64 });
  const sayBox = h("div.fun-say", { role: "status", "aria-live": "polite" }, sayImg, h("div.fun-say-body", h("b.fun-say-who", "Sendy"), sayText, sayActs), h("button.fun-say-x", { type: "button", "aria-label": "Dismiss", "data-tip": "Dismiss", onclick: () => hideSay() }, "✕"));
  layer.append(sayBox);
  const phone = matchMedia("(max-width: 760px), (pointer: coarse)");
  let sayT = 0, typing = null;
  function hideSay() {
    clearTimeout(sayT);
    typing?.skip?.();
    sayBox.classList.remove("on");
  }
  /** Sendy says `text` for `ms` (a portrait and who can change); actions: [[label, fn, tip]]. */
  function say(text, { who = "Sendy", face = "/img/meta/portraits/sendy-happy.png", ms = 6500, actions = [] } = {}) {
    clearTimeout(sayT);
    typing?.skip?.();
    sayImg.src = face;
    sayBox.querySelector(".fun-say-who").textContent = who;
    sayActs.replaceChildren(...actions.map(([label, fn, tip]) => h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": tip ?? label, onclick: () => (hideSay(), fn()) }, label)));
    sayBox.classList.add("on");
    typing = typewriter(sayText, text, { cps: 55, onChar: (i) => i % 4 === 0 && play("blip", { felt: false }) });
    // a phone: a shorter stay (time to read it, no more), and a tap anywhere on it (but its buttons) clears it
    const small = phone.matches;
    sayT = setTimeout(hideSay, small ? Math.min(ms, 3000) + text.length * 30 : ms + text.length * 18);
  }
  sayBox.addEventListener("pointerdown", (e) => phone.matches && !e.target.closest("button") && hideSay());

  // --- the star banner ------------------------------------------------------------------------------------
  const bannerStar = h("span.fun-banner-star", { html: STAR_SVG });
  const banner = h("div.fun-banner", { role: "status", "aria-live": "polite" }, bannerStar, h("b.fun-banner-title"), h("small.fun-banner-sub"));
  layer.append(banner);
  let bannerT = 0;
  /** The banner's words (its own drawn star only when there's no 3D one popping over you). */
  function starBanner(title, sub, { drawn = true } = {}) {
    bannerStar.hidden = !drawn;
    banner.querySelector(".fun-banner-title").textContent = title;
    banner.querySelector(".fun-banner-sub").textContent = sub;
    banner.classList.remove("on");
    void banner.offsetWidth;
    banner.classList.add("on");
    clearTimeout(bannerT);
    bannerT = setTimeout(() => banner.classList.remove("on"), 3600);
  }

  const setN = (el, n) => {
    const b = el.querySelector(".fun-n");
    const s = String(n);
    if (b.textContent !== s) {
      b.textContent = s;
      if (!reducedMotion()) pulse(el, 1.15);
    }
  };

  return {
    el: bar,
    shardsEl: shards,
    starsEl: stars,
    setCounts({ shards: s, stars: st }) {
      if (s != null) setN(shards, s);
      if (st != null) setN(stars, st);
    },
    /** words: clock.seasonWords() (null hides the pill). */
    setSeason(words) {
      season.hidden = !words;
      if (!words) return;
      season.querySelector(".fun-season-n").textContent = words.season;
      season.querySelector(".fun-season-w").textContent = words.week;
      season.querySelector(".fun-season-left").textContent = words.left;
      season.dataset.tip = words.tip;
      season.setAttribute("aria-label", `${words.label}: open the Season Pass`);
    },
    /** Shards (or a star) fly from a screen point to their counter. */
    fly(kind, from, count = 3) {
      return flyTo(from, kind === "star" ? stars : shards, { icon: kind === "star" ? STAR_SVG : GEM_SVG, count: Math.min(8, count), ms: 750 });
    },
    say,
    hideSay,
    starBanner,
    dispose() {
      bar.remove();
      sayBox.remove();
      banner.remove();
    },
  };
}
