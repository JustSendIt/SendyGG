// Send Royale Arenas' own HUD (arena-game.js), on top of Send Royale's (hud.js: your health, your slots, the kill feed,
// hit markers, where a hurt came from, the hint, the lobby card): the score (your team's against theirs, or you against
// the leader), the round and its clock; what to do now (the objective); a banner as a round starts and ends; the kits to
// pick from (in the freeze, or while you wait to come back); "Back in 3"; the scoreboard (hold Tab, or its button); the
// map's plan on the minimap with the objectives and your team; and the results. Thin gilt rules on pearl, as the rest.
import { KITS, MODES } from "./modes.js";
import { GUNS } from "./arsenal.js";

const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const mmss = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0")}`;
export const TEAM_COLOR = { mine: "#7fd4ff", theirs: "#ff8a5c", none: "#f4f1ea" };

export function createArenaHud({ H, hud, map, mode }) {
  const M = MODES[mode], root = H.root;
  root.classList.add("ry-arena");
  const score = el("div", "ar-score", `<b class="ar-mine"></b><span class="ar-mid"><i class="ar-mode"></i><strong class="ar-clock"></strong><small class="ar-round"></small></span><b class="ar-theirs"></b>`);
  const goal = el("p", "ar-goal");
  const banner = el("div", "ar-banner", `<b></b><small></small>`);
  const back = el("p", "ar-back");
  const kits = el("section", "ar-kits", `<h3>Pick your kit</h3><div class="ar-kitrow"></div><p class="ar-kitnote"></p>`);
  const boardBtn = el("button", "ar-boardbtn", "📋");
  boardBtn.type = "button";
  boardBtn.setAttribute("aria-label", "Scoreboard");
  boardBtn.dataset.tip = "Scoreboard (hold Tab)";
  const board = el("section", "ar-board");
  board.setAttribute("aria-label", "Scoreboard");
  const results = el("section", "ar-results");
  results.setAttribute("role", "dialog");
  results.setAttribute("aria-label", "Your match");
  root.append(score, goal, banner, back, kits, boardBtn, board, results);
  for (const e of [score, goal, banner, back, kits, boardBtn, board, results]) e.hidden = true;
  const on = {}; // kit(id), again(), lobby(), board(open)
  const row = kits.querySelector(".ar-kitrow");
  for (const k of KITS) {
    const b = el("button", "ar-kit", `<b>${esc(k.name)}</b><small>${esc(k.guns.map((g) => GUNS[g]?.name ?? g).join(" + "))}</small>`);
    b.type = "button";
    b.dataset.k = k.id;
    b.addEventListener("click", () => on.kit?.(k.id));
    row.append(b);
  }
  boardBtn.addEventListener("click", () => on.board?.(board.hidden));

  // ---- the minimap: the map's plan (drawn once), the objectives and your team (each draw) ----
  const [W, D] = map.size, PPM = 3;
  const plan = document.createElement("canvas");
  plan.width = W * PPM;
  plan.height = D * PPM;
  {
    const g = plan.getContext("2d");
    g.fillStyle = "rgba(40,36,30,0.55)";
    g.fillRect(0, 0, plan.width, plan.height);
    for (const o of [...map.solids].sort((a, b) => a.y1 - b.y1)) {
      const t = Math.min(1, o.y1 / 6);
      g.fillStyle = o.y1 < 1.3 ? "rgba(200,190,170,0.75)" : `rgba(${238 - 50 * t},${232 - 50 * t},${222 - 50 * t},0.95)`;
      g.fillRect(o.minX * PPM, o.minZ * PPM, (o.maxX - o.minX) * PPM, (o.maxZ - o.minZ) * PPM);
    }
  }
  let live = { marks: [], mates: [] };
  const offLayer = hud?.layers?.add?.({
    ground(g, v) {
      g.save();
      g.imageSmoothingEnabled = true;
      g.globalAlpha = 0.92;
      g.drawImage(plan, v.x(0), v.y(0), W * v.ppm, D * v.ppm);
      g.globalAlpha = 1;
      for (const m of live.marks) {
        const x = v.x(m.x), y = v.y(m.z);
        if (m.r) { g.strokeStyle = m.color; g.lineWidth = 2 * v.dpr; g.beginPath(); g.arc(x, y, Math.max(4 * v.dpr, m.r * v.ppm), 0, Math.PI * 2); g.stroke(); }
        if (m.label) {
          g.font = `700 ${Math.round(12 * v.dpr)}px system-ui, sans-serif`;
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.fillStyle = "rgba(15,14,12,0.8)";
          g.beginPath(); g.arc(x, y, 8 * v.dpr, 0, Math.PI * 2); g.fill();
          g.fillStyle = m.color;
          g.fillText(m.label, x, y + 0.5);
        } else if (!m.r) { g.fillStyle = m.color; g.beginPath(); g.arc(x, y, 4 * v.dpr, 0, Math.PI * 2); g.fill(); }
      }
      g.fillStyle = TEAM_COLOR.mine;
      for (const p of live.mates) { g.beginPath(); g.arc(v.x(p.x), v.y(p.z), 3.5 * v.dpr, 0, Math.PI * 2); g.fill(); }
      g.restore();
    },
  });

  const last = {};
  const put = (k, v, fn) => { if (last[k] !== v) (last[k] = v), fn(v); };
  let bannerT = 0;
  return {
    on,
    match(onIt) {
      for (const e of [score, goal, boardBtn]) e.hidden = !onIt;
      if (!onIt) for (const e of [banner, back, kits, board]) e.hidden = true;
      last.back = last.kitsShow = last.boardShow = undefined;
    },
    /** The score: teams ({ mine, theirs }) or alone ({ me, top, topName }); the clock (s) and the round. */
    score(s) {
      put("mine", s.mine ?? s.me, (v) => (score.querySelector(".ar-mine").textContent = v ?? ""));
      put("theirs", s.theirs ?? s.top, (v) => (score.querySelector(".ar-theirs").textContent = v ?? ""));
      put("mode", M.short, (v) => (score.querySelector(".ar-mode").textContent = v));
      put("clock", mmss(s.clock), (v) => (score.querySelector(".ar-clock").textContent = v));
      put("round", s.round ?? "", (v) => ((score.querySelector(".ar-round").textContent = v), root.classList.toggle("ar-rounds", Boolean(v))));
      put("alone", s.me != null, (v) => score.classList.toggle("alone", v)); // (everyone alone: you, and the leader)
      put("topName", s.topName ?? "", (v) => (score.querySelector(".ar-theirs").title = v ? `Leader: ${v}` : ""));
    },
    goal(text) {
      put("goal", text ?? "", (v) => ((goal.hidden = !v), (goal.textContent = v)));
    },
    banner(text, sub = "", s = 2.6) {
      banner.querySelector("b").textContent = text;
      banner.querySelector("small").textContent = sub;
      banner.hidden = false;
      bannerT = s;
    },
    back(sec) {
      put("back", sec == null ? "" : Math.ceil(sec), (v) => ((back.hidden = v === ""), (back.textContent = v === "" ? "" : `Back in ${v}`)));
    },
    kits(show, current, note = "") {
      put("kitsShow", Boolean(show), (v) => (kits.hidden = !v));
      put("kit", current, (v) => row.querySelectorAll(".ar-kit").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.k === v))));
      put("kitNote", note, (v) => (kits.querySelector(".ar-kitnote").textContent = v));
    },
    /** The scoreboard: rows [{ name, team: "mine"|"theirs"|null, kills, deaths, score, obj, you, bot, alive }]. */
    board(open, rows = [], head = "") {
      put("boardShow", Boolean(open), (v) => (board.hidden = !v));
      if (!open) return;
      const key = JSON.stringify([rows, head]);
      put("board", key, () => {
        const table = (list, cls, title) => `<div class="ar-col ${cls}"><h3>${esc(title)}</h3><table><thead><tr><th scope="col">Player</th><th scope="col" title="Takedowns">K</th><th scope="col" title="Times down">D</th><th scope="col">Score</th></tr></thead><tbody>${list.map((r) => `<tr class="${r.you ? "you" : ""}${r.alive === false ? " down" : ""}"><td>${esc(r.name)}${r.bot ? " <small>bot</small>" : ""}</td><td>${r.kills}</td><td>${r.deaths}</td><td>${r.score}</td></tr>`).join("")}</tbody></table></div>`;
        const mine = rows.filter((r) => r.team === "mine"), theirs = rows.filter((r) => r.team === "theirs"), alone = rows.filter((r) => r.team == null);
        board.innerHTML = `<p class="ar-boardhead">${esc(head)}</p>${alone.length ? table(alone, "", "Everyone") : `${table(mine, "mine", "Your team")}${table(theirs, "theirs", "Them")}`}`;
      });
    },
    marks(st) {
      live = st;
    },
    /** The end: { won, draw, line, sc, kills, deaths, score, xp } (null: none). */
    results(r) {
      results.hidden = !r;
      if (!r) return;
      results.innerHTML = `<h2>${r.draw ? "A draw" : r.won ? "Victory!" : "Defeat"}</h2>
        <p class="ar-final">${esc(r.line ?? "")}</p>
        <p>${r.kills} ${r.kills === 1 ? "takedown" : "takedowns"} · ${r.deaths} down · score ${r.score}${r.xp ? ` · +${r.xp} XP` : ""}</p>
        <div class="ar-endbtns"><button type="button" class="ry-again" data-tip="Straight into the next match, the same mode">Play again</button><button type="button" class="ar-lobby" data-tip="Pick another mode or map">Lobby</button></div>`;
      results.querySelector(".ry-again").addEventListener("click", () => on.again?.());
      results.querySelector(".ar-lobby").addEventListener("click", () => on.lobby?.());
    },
    update(dt) {
      if (bannerT > 0 && (bannerT -= dt) <= 0) banner.hidden = true;
    },
    dispose() {
      offLayer?.();
      for (const e of [score, goal, banner, back, kits, boardBtn, board, results]) e.remove();
      root.classList.remove("ry-arena", "ar-rounds");
    },
  };
}
