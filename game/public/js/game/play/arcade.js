// The Send Arcade (SendRH.com's name for its games): Just Spin It and Send Chess played free here, the Send Arcade's eleven
// games on SendRH.com, and Sendy Universe's own games (Just Spin It: rhArcade, contracts/sendrh/ARCADE.md).
// One tab at a time (sendrh/directory.js tabs), as SendRH.com's Arcade hub shows its games. Its words follow SendRH.com's
// Arcade rule (owner 2026-11-30): plays and sends, never gambling words (a rocket line, a chance, a miss).
//   🎰 Just Spin It    the machine, its paytable and the stops checker (below)
//   ♟️ Send Chess      a free board: play Sendy, or two of you on one screen (game/chess/board.js)
//   🕹️ Send Arcade     the eleven games, from the game server's list (game/sendrh/links.json "arcade"), each opening
//                      SendRH.com's Arcade in a new tab: they're played with the Send Power on your SendRH.com account
//   💎 Sendy Universe  this game's own: Send Golf, the sports, Send Racing, Send Skiing, Send Surfing, Send Climbing, Send Royale and the Send Colosseum (their own pages)
//   The machine       three reels on the site's 20-stop strip; each spin is a free eth_call
//                     of the pure rhSpin(seed) with a seed from crypto.getRandomValues
//   The paytable      the site's lines, their points and their exact chances (rhSpinPaytable)
//   Check any stops   what three reel stops score (rhSpinStops)
// Nothing is sent, stored or paid: a spin is free, unlimited, private and worth
// nothing. The score lives in this browser only (localStorage "slots:v1").
import { fnId, quietly, view } from "../../game.js";
import { SFX } from "../../sfx.js";
import { master } from "../../state.js";
import { clear, h, toast } from "../../ui.js";
import { live as kitLive, refuse } from "../../screens/kit.js";
import { burst, countUp, floatText, pulse, shake } from "../../engine/juice.js";
import { reducedMotion } from "../../engine/loop.js";
import { grid, rewards, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { linkOf, links, outLink, tabs } from "../../sendrh/directory.js";
import { chessTable } from "../chess/board.js";
import { randomHex32 as randomSeed } from "../../helpers.js";

const live = (draw, tag) => {
  let el = null;
  el = kitLive(quietly(async (e) => (el && !el.isConnected ? undefined : draw(e))), tag);
  return el;
};

const SYM = ["🚀", "💎", "🔔", "🍇", "🍊", "🍋", "🍒"];
const SYM_NAME = ["rocket", "diamond", "bell", "grapes", "orange", "lemon", "cherry"];
const LINES = ["🚀🚀🚀 rocket line", "💎💎💎", "🔔🔔🔔", "🍇🍇🍇", "🍊🍊🍊", "🍋🍋🍋", "🍒🍒🍒", "any two 🚀", "🍒🍒 on reels 1–2", "🍒 on reel 1"];
// the site's machine (P/slots.js 62-65), used only until the chain's own rhSpinPaytable answers
const SITE_STRIP = [6, 5, 2, 4, 0, 3, 6, 1, 5, 4, 2, 3, 6, 5, 0, 4, 3, 2, 6, 1];
const LOOPS = 6;
const KEY = "slots:v1";

const st = { strip: SITE_STRIP, offsets: [0, 7, 13], pos: [0, 0, 0], busy: false, resetAt: 0, day: 0 };
const reelSym = (reel, k) => st.strip[(k + st.offsets[reel]) % 20];

// --- the score: this browser only -------------------------------------------------------------------
const clamp = (n) => Math.max(0, Math.min(1e12, Math.floor(Number(n) || 0)));
function readScore() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { spins: clamp(s.spins), score: clamp(s.score), jackpots: clamp(s.jackpots), best: clamp(s.best) };
  } catch {
    return { spins: 0, score: 0, jackpots: 0, best: 0 };
  }
}
function addScore(points, jackpot) {
  const s = readScore(); // re-read first, so two tabs add up
  s.spins = clamp(s.spins + 1);
  s.score = clamp(s.score + points);
  if (jackpot) s.jackpots = clamp(s.jackpots + 1);
  s.best = clamp(Math.max(s.best, points));
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
  return s;
}
function resetScore() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

export default {
  host: "Step right up! Just Spin It: three reels, the site's own strip, and a rocket line of three rockets. Spin as much as you like: it's free here, it's private, and the score is just for fun.",
  intro: [
    { who: 1, text: "Sendy here, keeper of the arcade. Pull the lever and the reels spin." },
    { who: 1, text: "Every spin asks the contract's own rules with a fresh random seed, as a free read. Nothing is sent, nothing is stored: all you get is points on this screen." },
    { act: "point", text: "Three rockets on the middle line is the rocket line: a 1 in 1,000 chance. Any two rockets score too. Send Chess is free here too, and the Send Arcade's eleven games, played with Send Power, are a tab away." },
  ],
  ready: () => null, // always open, nothing to collect

  play(root) {
    useCss("css/play/arcade.css");
    const banner = h("div.pl-arcade-banner", { role: "note" }, h("b", "🆓 Free, unlimited, private."), h("span", " Each spin is a read of the contract's pure rhSpin with a seed from your browser: nothing is sent, nothing is stored on-chain, nothing changes hands. The score stays in this browser and is worth nothing."));
    const m = machine();
    let chess = null;
    const T = tabs(
      [
        { id: "spin", label: "🎰 Just Spin It", tip: "Pull the lever: free here, nothing is sent", view: () => h("div.stack", banner, grid(m.station, paytable(), checker())) },
        { id: "chess", label: "♟️ Send Chess", tip: "Play Sendy, or two of you on one screen: free here, nothing is sent", view: () => (setTimeout(() => chess.board.scrollIntoView({ block: "nearest" }), 120), grid(chessStation((chess ??= chessTable())))) },
        { id: "send", label: "🕹️ Send Arcade", tip: "SendRH.com's eleven games, played with the Send Power on your SendRH.com account", view: () => grid(sendArcade()) },
        { id: "universe", label: "💎 Sendy Universe", tip: "Play each other: Send Golf, the sports, Racing, Skiing, Surfing, Climbing, Royale and the Colosseum", view: () => grid(universeGames()) },
      ],
      { label: "The Send Arcade's games", start: "spin", cls: "pl-arcade-tabs" },
    );
    root.append(T.el);
    return () => (chess?.stop(), m.cleanup?.());
  },
};

// --- the machine --------------------------------------------------------------------------------------
function machine() {
  const reels = [0, 1, 2].map((r) => {
    const strip = h("div.pl-arcade-strip");
    const win = h("div.pl-arcade-reel", { role: "img", "aria-label": `Reel ${r + 1}` }, strip);
    return { r, strip, win, cells: [] };
  });
  const fill = () => {
    for (const reel of reels) {
      reel.cells = [];
      const cells = [];
      for (let k = 0; k < 20 * LOOPS; k++) {
        const c = h("span.pl-arcade-cell", { "data-sym": SYM_NAME[reelSym(reel.r, k % 20)] }, SYM[reelSym(reel.r, k % 20)]);
        reel.cells.push(c);
        cells.push(c);
      }
      clear(reel.strip, cells);
      place(reel, st.pos[reel.r] + 20, false);
    }
  };
  const cellH = () => parseFloat(getComputedStyle(reels[0].win).getPropertyValue("--cell")) || 76;
  /** Puts cell `index` of a reel on the payline (the middle row), animated or not. */
  function place(reel, index, ms) {
    reel.index = index;
    const y = -(index - 1) * cellH();
    reel.strip.style.transition = ms ? `transform ${ms}ms cubic-bezier(0.12, 0.72, 0.18, 1.06)` : "none";
    reel.strip.style.transform = `translateY(${y}px)`;
  }
  const marquee = h("div.pl-arcade-marquee", h("span.pl-arcade-bulbs", { "aria-hidden": "true" }), h("b", "JUST SPIN IT"), h("span.pl-arcade-bulbs", { "aria-hidden": "true" }));
  const banner = h("div.pl-arcade-win", { role: "status", "aria-live": "polite" }, "Pull the lever!");
  const sr = h("div.sr-only", { "aria-live": "polite" });
  const scoreBox = h("div.pl-arcade-scores");
  const drawScore = (s = readScore()) =>
    clear(
      scoreBox,
      stat({ label: "Spins", value: s.spins.toLocaleString("en-US"), icon: "🎰", tip: "Spins in this browser" }),
      stat({ label: "Score", value: s.score.toLocaleString("en-US"), icon: "⭐", kind: "gold", tip: "Points in this browser only (localStorage slots:v1): worth nothing" }),
      stat({ label: "Rocket lines", value: s.jackpots.toLocaleString("en-US"), icon: "🚀", kind: "green", tip: "Three rockets on the middle line" }),
      stat({ label: "Best spin", value: s.best.toLocaleString("en-US"), icon: "🏅", tip: "Your best single spin" }),
    );
  drawScore();
  const onStorage = (e) => {
    if (e.key === KEY) drawScore();
  };
  addEventListener("storage", onStorage);

  const lever = h("button.pl-arcade-lever", { type: "button", "aria-label": "Pull the lever", "data-tip": "Pull the lever: the same as Spin", "data-fn": "RhArcadeViewFacet.rhSpin" }, h("span.pl-arcade-knob", { "aria-hidden": "true" }));
  const spinBtn = h("button.btn.btn-primary.verb.verb-big.pl-arcade-spin", { type: "button", "data-tip": "Spins the reels: a fresh 32-byte seed from crypto.getRandomValues, then an eth_call of the pure RhArcadeViewFacet.rhSpin(seed). Free and unlimited: no transaction, no wallet.", "data-fn": "RhArcadeViewFacet.rhSpin", "data-step": "rh-spin" }, h("span.verb-icon", { "aria-hidden": "true" }, "🎰"), h("span.verb-label", "SPIN"));
  const resetBtn = h("button.chip.btnlike", { type: "button", "data-tip": "Clears this browser's score. Tap twice within 4 seconds; not while the reels spin." }, "Reset score");
  resetBtn.addEventListener("click", () => {
    if (st.busy) return toast("Not while the reels spin.", { kind: "gold" });
    const t = Date.now();
    if (t - st.resetAt > 4000) {
      st.resetAt = t;
      resetBtn.textContent = "Tap again to reset";
      setTimeout(() => (resetBtn.textContent = "Reset score"), 4000);
      return;
    }
    st.resetAt = 0;
    resetScore();
    drawScore();
    resetBtn.textContent = "Reset score";
    toast("Score cleared.");
  });
  const cabinet = h("div.pl-arcade-cabinet", marquee, h("div.pl-arcade-window", reels.map((r) => r.win), h("i.pl-arcade-payline", { "aria-hidden": "true" })), lever);

  async function spin() {
    if (st.busy) return;
    st.busy = true;
    spinBtn.disabled = true;
    lever.classList.add("is-pulled");
    SFX.play("click");
    clear(banner, "Spinning…");
    banner.className = "pl-arcade-win";
    for (const reel of reels) reel.cells.forEach((c) => c.classList.remove("is-lit"));
    const motion = !reducedMotion();
    try {
      const seed = randomSeed();
      // the result is drawn before the animation, as on the site: the reels then land on it
      const v = await view("RhArcadeViewFacet", "rhSpin", [seed]);
      master(fnId("RhArcadeViewFacet", "rhSpin"), null, 0);
      const stops = [...v.stops].map(Number);
      const pay = Number(v.pay);
      const points = Number(v.points);
      const lit = Number(v.lit);
      const tense = Boolean(v.tense);
      const t0 = 1150;
      for (const reel of reels) {
        // jump back to the second loop (no animation), then roll forward at least two whole loops
        const cur = reel.index % 20;
        place(reel, 20 + cur, false);
        reel.strip.getBoundingClientRect();
        const target = 20 * (LOOPS - 2) + stops[reel.r];
        const ms = motion ? t0 + reel.r * 520 + (reel.r === 2 && tense ? 1700 : 0) : 0;
        reel.win.classList.toggle("is-spinning", motion);
        place(reel, target, ms);
        st.pos[reel.r] = stops[reel.r];
      }
      if (motion) {
        const stopsAt = reels.map((r) => t0 + r.r * 520 + (r.r === 2 && tense ? 1700 : 0));
        await Promise.all(
          reels.map(
            (reel, i) =>
              new Promise((res) =>
                setTimeout(() => {
                  reel.win.classList.remove("is-spinning");
                  SFX.play("tap");
                  if (i === 1 && tense) {
                    reels[2].win.classList.add("is-tense");
                    SFX.play("reveal");
                    clear(banner, "🚀🚀 … one more rocket!");
                  }
                  res();
                }, stopsAt[i]),
              ),
          ),
        );
        reels[2].win.classList.remove("is-tense");
      }
      for (const reel of reels) if (lit & (1 << reel.r)) reel.cells[reel.index]?.classList.add("is-lit");
      const s = addScore(points, pay === 1);
      const line = pay ? LINES[pay - 1] : null;
      sr.textContent = `${stops.map((k, r) => SYM_NAME[reelSym(r, k)]).join(", ")}. ${points ? `${line}: ${points} points.` : "A miss."}`;
      if (points) {
        const tier = pay === 1 ? "is-jackpot" : points >= 25 ? "is-big" : "is-small";
        banner.className = `pl-arcade-win ${tier}`;
        clear(banner, h("b", pay === 1 ? "🚀 ROCKET LINE! 🚀" : line), " ", h("span.pl-arcade-pts", "+0"));
        countUp(banner.querySelector(".pl-arcade-pts"), 0, points, { ms: Math.min(1600, 300 + points * 2), format: (n) => `+${Math.round(n).toLocaleString("en-US")}` });
        SFX.play(pay === 1 ? "levelup" : points >= 25 ? "achievement" : "coins", { count: Math.min(12, 2 + Math.round(points / 10)) });
        if (motion) {
          burst(spinBtn, { kind: pay === 1 ? "confetti" : "coins", count: pay === 1 ? 70 : points >= 25 ? 36 : 14 });
          if (pay === 1) shake(cabinet, 8, 500);
        }
        floatText(scoreBox, `+${points}`, { kind: pay === 1 ? "crit" : "gain", big: pay === 1 });
        setTimeout(() => banner.classList.remove("is-jackpot", "is-big", "is-small"), pay === 1 ? 7000 : points >= 25 ? 3600 : 1800);
      } else {
        clear(banner, "A miss this time. Spin again!");
      }
      drawScore(s);
      pulse(scoreBox, 1.04);
    } catch (e) {
      clear(banner, h("span.bad", `The machine jammed: ${e.decoded?.text ?? e.message ?? e}`));
    } finally {
      st.busy = false;
      spinBtn.disabled = false;
      lever.classList.remove("is-pulled");
    }
  }
  spinBtn.addEventListener("click", spin);
  lever.addEventListener("click", spin);
  // the machine's own strip and turns, from the chain
  quietly(() => view("RhArcadeViewFacet", "rhSpinPaytable"))()
    .then((p) => {
      st.strip = [...p.strip].map(Number);
      st.offsets = [...p.offsets].map(Number);
      fill();
    })
    .catch(() => fill());
  fill();
  const station_ = station({
    icon: "🎰",
    title: "Just Spin It",
    desc: "Three reels, the middle line scores, and only the best line counts. Every stop is equally likely: no weighting, no near-miss shaping.",
    wide: true,
    glow: true,
    children: [cabinet, banner, h("div.pl-arcade-controls", spinBtn), scoreBox, h("div.row", resetBtn), sr],
  });
  return { station: station_, cleanup: () => removeEventListener("storage", onStorage) };
}

// --- the paytable -----------------------------------------------------------------------------------------
function paytable() {
  const box = live(async () => {
    const p = await view("RhArcadeViewFacet", "rhSpinPaytable");
    const outcomes = Number(p.outcomes);
    const pts = [...p.points].map(Number);
    const hits = [...p.hits].map(Number);
    const total = pts.reduce((a, x, i) => a + x * hits[i], 0);
    return h(
      "div.stack",
      h(
        "table.pl-arcade-table",
        h("thead", h("tr", h("th", "Middle line"), h("th", "Points"), h("th", "Chance"))),
        h("tbody", pts.map((x, i) => h(`tr${i === 0 ? ".is-jackpot" : ""}`, h("td", LINES[i]), h("td", x.toLocaleString("en-US")), h("td", { "data-tip": `${hits[i]} of ${outcomes.toLocaleString("en-US")} outcomes` }, `1 in ${(outcomes / hits[i]).toLocaleString("en-US", { maximumFractionDigits: 1 })}`)))),
      ),
      rewards([
        { icon: "🎯", text: `Any line: ${p.wins} of ${outcomes.toLocaleString("en-US")} outcomes (1 in ${(outcomes / Number(p.wins)).toFixed(2)})` },
        { icon: "⭐", text: `Average ${(total / outcomes).toFixed(2)} points a spin` },
      ]),
      h("div.pl-arcade-striprow", { "aria-label": "The strip" }, h("small.dim", "The strip (every reel, turned by "), h("small.dim", `${[...p.offsets].join(", ")} stops):`), h("div.pl-arcade-mini", [...p.strip].map((s) => h("span", { "data-tip": SYM_NAME[Number(s)] }, SYM[Number(s)])))),
    );
  });
  return station({ icon: "📜", title: "The paytable", desc: "The site's lines and their exact chances, counted over all 8,000 outcomes by the contract itself (rhSpinPaytable). Only the first line that matches scores.", children: [box] });
}

// --- check any stops --------------------------------------------------------------------------------------
function checker() {
  const ins = [0, 1, 2].map((r) => {
    const sel = h("select", { "aria-label": `Reel ${r + 1} stop`, "data-tip": `Which of the 20 stops reel ${r + 1} lands on` });
    for (let k = 0; k < 20; k++) sel.append(h("option", { value: String(k) }, `${k}: ${SYM[reelSym(r, k)]}`));
    sel.value = String([4, 4, 4][r]);
    return sel;
  });
  const redrawOpts = () =>
    ins.forEach((sel, r) => {
      const v = sel.value;
      clear(sel, Array.from({ length: 20 }, (_, k) => h("option", { value: String(k) }, `${k}: ${SYM[reelSym(r, k)]}`)));
      sel.value = v;
    });
  quietly(() => view("RhArcadeViewFacet", "rhSpinPaytable"))().then((p) => {
    st.strip = [...p.strip].map(Number);
    st.offsets = [...p.offsets].map(Number);
    redrawOpts();
  }).catch(() => {});
  const out = h("div.pl-arcade-check", { "aria-live": "polite" });
  return station({
    icon: "🔎",
    title: "Check any stops",
    desc: "Pick where each reel lands and ask the contract what it scores (rhSpinStops). The machine uses the same rule for every spin: each reel's stop is keccak256(seed, reel) mod 20.",
    children: [h("div.row.wrap", ins.map((s, r) => h("label.field", `Reel ${r + 1}`, s))), out],
    actions: [
      verb("Ask the machine", "RhArcadeViewFacet.rhSpinStops([a, b, c]): what these three stops score. A free read.", async () => {
        const stops = ins.map((s) => Number(s.value));
        if (stops.some((k) => !(k >= 0 && k < 20))) throw refuse("Each stop is 0 to 19.");
        const v = await view("RhArcadeViewFacet", "rhSpinStops", [stops]);
        const pay = Number(v.pay);
        clear(out, h("div.pl-arcade-line", [...v.symbols].map((s) => h("span", SYM[Number(s)]))), h("p", pay ? `${LINES[pay - 1]}: ${v.points} points` : "A miss.", v.tense ? " (two rockets first: the third reel would be held for the drama)" : ""));
        return Number(v.points);
      }, { icon: "🔎", kind: "ghost", fn: "RhArcadeViewFacet.rhSpinStops", xp: 2, sound: "select", done: "The machine answered", float: (p) => (p ? `${p} points` : "a miss"), floatKind: "info" }),
    ],
  });
}

/** Send Chess's free board, and the way to SendRH.com's, where members play each other. */
const chessStation = (table) =>
  station({
    icon: "♟️",
    title: "Send Chess",
    desc: "Play Sendy, or pass the screen between two of you. Free, and nothing is sent.",
    wide: true,
    children: [table.el],
    actions: [outLink("Play other people", "Opens SendRH.com's Send Arcade in a new tab: Send Chess against other members for Send Power, or against other visitors with a free stack", "arcade", { game: "chess" })],
  });

// --- the Send Arcade: SendRH.com's eleven games ----------------------------------------------------------------
/** SendRH.com's Arcade games (its hub's names and lines, from the game server's links.json): each opens its Arcade. */
function sendArcade() {
  const list = h("ul.rhd-games", { "aria-label": "The Send Arcade's games" });
  links()
    .then((L) => {
      const a = (L.links ?? []).find((x) => x.id === "arcade");
      clear(list, (a?.games ?? []).map((g) => h("li", outGame(g))));
    })
    .catch(() => {});
  return station({
    icon: "🕹️",
    title: "Send Arcade on SendRH.com",
    desc: "SendRH.com's eleven games, played with the Send Power on your SendRH.com account: Send Power is SendRH.com's alone, so they're played there. No account? A free stack lets you try them. Every game is in beta.",
    tags: [{ text: "🌐 SendRH.com", kind: "ice", tip: "Opens SendRH.com's Arcade in a new tab" }],
    wide: true,
    children: [list],
    actions: [outLink("The whole Arcade", "Opens SendRH.com's Arcade hub in a new tab: All games, Send Arcade and Sendy Universe", "arcade", {}, "btn-primary")],
  });
}
const outGame = (g) => {
  const a = h("a.rhd-game", { href: "https://sendrh.com/arcade", target: "_blank", rel: "noopener noreferrer", "data-tip": `Opens ${g.name} in SendRH.com's Send Arcade, in a new tab` }, h("span", { "aria-hidden": "true" }, g.icon), h("span", h("b", `${g.name} ↗`), h("small", g.line)));
  linkOf("arcade", { game: g.key }).then((href) => (a.href = href)).catch(() => {});
  return a;
};

// --- Sendy Universe's own games ---------------------------------------------------------------------------------
/** This game's own games, as SendRH.com's Arcade lists them (its 💎 Sendy Universe tab), each on its own page here. */
const UNIVERSE_GAMES = [
  ["golf", "⛳", "Send Golf", "Golf · 18 holes, real ball flight and an NPC caddy; solo or up to 8"],
  ["soccer", "⚽", "Send Soccer", "Soccer · 11 a side, with offside, fouls and penalties"],
  ["football", "🏈", "Send Football", "Football · 11 a side, plays and defenses called in the huddle"],
  ["basketball", "🏀", "Send Hoops", "Basketball · 5 a side, with fouls and free throws"],
  ["baseball", "⚾", "Send Slugger", "Baseball · 9 a side on a full-size field, with a power meter for every pitch"],
  ["hockey", "🏒", "Send Hockey", "Ice hockey · 6 a side with a goalie, icing and offside"],
  ["tennis", "🎾", "Send Tennis", "Tennis · singles or doubles, with real ball drag and lets"],
  ["volleyball", "🏐", "Send Volley", "Volleyball · 6 a side, three touches and rally scoring"],
  ["bowling", "🎳", "Send Bowling", "Bowling · 1 to 4 a side, taking turns on four lanes"],
  ["racing", "🏎️", "Send Racing", "Racing · up to 8 on ten tracks round the world, with NPC racers"],
  ["skiing", "🎿", "Send Skiing", "Ski races, park tricks, a ski jump, ice sleds, skating, curling and snow cross · up to 8, with NPCs"],
  ["surfing", "🏄", "Send Surfing", "Surfing · up to 8 on the same waves at ten spots, with tubes, airs and NPC surfers"],
  ["climbing", "🧗", "Send Climbing", "Climbing races · up to 8 on ten walls, with leaps, falling rocks and NPC climbers"],
  ["colosseum", "⚔️", "The Send Colosseum", "Fights · parties of players and NPCs, rounds, hazards and a board"],
  ["royale", "🪂", "Send Royale", "Battle royale · 100 on a new island, loot, vehicles and a shrinking zone"],
];
function universeGames() {
  return station({
    icon: "💎",
    title: "Sendy Universe's games",
    desc: "Played right here, free, each on a page of its own: start a party, share its code and play each other with Send Power, or with practice $SEND and ETH. Or play NPCs.",
    wide: true,
    children: [h("ul.rhd-games", { "aria-label": "Sendy Universe's games" }, UNIVERSE_GAMES.map(([page, icon, name, line]) => h("li", h("button.rhd-game", { type: "button", "data-tip": `Opens ${name} on its own page`, onclick: () => location.assign(`/${page}`) }, h("span", { "aria-hidden": "true" }, icon), h("span", h("b", name), h("small", line))))))],
  });
}
