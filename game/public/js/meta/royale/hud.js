// Send Royale's HUD (/css/royale.css): the lobby card (solo, duo, squad; a party code; Play), and in a match your health
// and shield, your five slots and what's in them, your gear, who's left and your kills, the zone's clock, the kill feed,
// hit markers, where a hurt came from, the drop's hint, the island's map (M: the zone now and next, the
// rocket's line, you and your team), and the results. Thin gilt rules and pearl panels: a touch of the Crystal Palace.
// Nothing here allocates per frame; each part writes only when what it shows changed.
import { hide } from "../../onpage.js";
import { SEE } from "../../vr/see.js";
import { VP } from "../../vr/prefs.js";
import { AMMO, GUNS, ITEMS, RARITY, RARITY_COLOR } from "./arsenal.js";
import { ROYALE } from "./rules.js";
import { ITEM_KEYS } from "./heal.js";
import { MODES as ARENA_MODES, MODE_IDS as ARENA_MODE_IDS } from "./modes.js";
import { ARENAS, ARENA_IDS } from "./arenas/index.js";

const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};
// how you went out, when nobody did it (the server's word for it)
const HOW = { zone: "The zone got you", time: "Time ran out on you", left: "You left the match", vehicle: "A burning vehicle got you" };
const RIDE_ICON = { bike: "🚲", moto: "🏍️", atv: "🚙", sled: "🛷", jetski: "🚤", car: "🚗" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const mmss = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0")}`;
const HEALS = ["bandage", "medkit", "shieldcell", "shieldjar", "crystalbrew"];

export function createRoyaleHud({ layer, hud, map, arena = false }) {
  const SIZE = Array.isArray(map.size) ? map.size[0] : map.size; // (the island's square, m)
  if (!document.querySelector('link[href="/css/royale.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/royale.css" }));
  const root = el("div", "ry");
  layer.append(root);
  const on = {}; // the page's handlers: play(mode, opts), cancel(), party(), join(code), unparty(), again(mode, opts), use(id), slot(i)

  // ---- the lobby card ----
  const card = el("section", "ry-card");
  card.setAttribute("aria-label", "Send Royale");
  card.innerHTML = `<h2>Send Royale</h2>
    <div class="ry-kind" role="group" aria-label="Game"><button data-k="br" aria-pressed="true" data-tip="100 players, one island, one winner">Battle Royale</button><button data-k="arena" aria-pressed="false" data-tip="Five a side on hand-built maps">Arenas</button></div>
    <p class="ry-lede"></p>
    <div class="ry-modes" role="group" aria-label="Mode"><button data-m="solo" aria-pressed="true" data-tip="Every one for themselves">Solo</button><button data-m="duo" aria-pressed="false" data-tip="Teams of two">Duo</button><button data-m="squad" aria-pressed="false" data-tip="Teams of four">Squad</button></div>
    <div class="ry-ar" hidden>
      <div class="ry-amodes" role="group" aria-label="Arena mode">${ARENA_MODE_IDS.map((id) => `<button data-a="${id}" aria-pressed="false" data-tip="${esc(ARENA_MODES[id].name)}">${esc(ARENA_MODES[id].short)}</button>`).join("")}</div>
      <p class="ry-ablurb"></p>
      <div class="ry-aopts"><label class="ry-amap"><span>Map</span><select aria-label="Map"><option value="any">Any map</option>${ARENA_IDS.map((id) => `<option value="${id}">${esc(ARENAS[id].name)}</option>`).join("")}</select></label>
      <label class="ry-afill" data-tip="Off: just your party, two or more of you"><input type="checkbox" checked> Fill with NPCs</label></div>
    </div>
    <div class="ry-party"><button class="ry-mk" type="button" data-tip="Get a code your friends can join">Make a party</button><form class="ry-join"><input name="code" maxlength="8" placeholder="Code" aria-label="Party code" autocomplete="off"><button type="submit" data-tip="Join a friend's party">Join</button></form></div>
    <p class="ry-pcode" hidden></p>
    <button class="ry-play" type="button" data-tip="Find a match">Play</button>
    <p class="ry-status" role="status"></p>
    ${arena
      ? `<p class="ry-keys ry-keys-touch">Right stick aims · AUTO shoots when you're on a foe · 🔫 on both sides, drag it to aim · 🎯 sights · 🔄 reload · E pick up, plant, defuse</p>
    <p class="ry-keys ry-keys-mouse">WASD move · Mouse aim · Click or F shoot · Right click or Q sights · R reload · 1–5 weapons · E pick up · hold E plant or defuse · Tab scoreboard · K kit · Space jump · V first person · Controller: RT shoot, LT sights</p>`
      : `<p class="ry-keys ry-keys-touch">Right stick aims · AUTO shoots when you're on a foe · 🔫 on both sides, drag it to aim · ❤️ heal · 🛡 shield · E pick up and ride · ⤒ jump, twice with a jetpack: fly · Gold button: drop, glider open or away</p>
    <p class="ry-keys ry-keys-mouse">WASD move · Mouse aim · Click or F shoot · Right click or Q sights · Z heal · X shield · R reload · 1–5 weapons · E pick up, open, ride · Space jump, drop, put your glider away; twice with a jetpack: fly · V first person · M map · Controller: RT shoot, LT sights, D-pad heals</p>`}`;
  root.append(card);
  // what's picked is kept in this tab (a match's start reloads the page: Play again queues the same one): the game
  // (battle royale or arenas), the battle royale's mode, the arena's mode, its map and whether to fill
  const PICK_KEY = "sendy.royale.pick", MODES = ["solo", "duo", "squad"];
  const pick = { kind: arena ? "arena" : "br", br: "solo", arena: "tdm", map: arena ? (map.id ?? "any") : "any", fill: true };
  let queued = false, partyKey = null;
  try { Object.assign(pick, JSON.parse(sessionStorage.getItem(PICK_KEY) ?? "{}")); } catch {}
  if (arena) pick.kind = "arena";
  // a link that names a map (/arenas?map=subway) picks it; back from a match (…&match=) keeps what you picked ("Any map")
  const asked = new URLSearchParams(globalThis.location?.search ?? "");
  if (arena && asked.get("map") && !asked.has("match") && ARENAS[asked.get("map")]) pick.map = asked.get("map");
  const mode = () => (pick.kind === "arena" ? pick.arena : pick.br);
  const opts = () => (pick.kind === "arena" ? { map: pick.map, fill: pick.fill } : {});
  function showPick() {
    if (!MODES.includes(pick.br)) pick.br = "solo";
    if (!ARENA_MODES[pick.arena]) pick.arena = "tdm";
    if (pick.map !== "any" && !ARENAS[pick.map]) pick.map = "any";
    try { sessionStorage.setItem(PICK_KEY, JSON.stringify(pick)); } catch {}
    const ar = pick.kind === "arena";
    card.querySelectorAll(".ry-kind button").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.k === pick.kind)));
    card.querySelector(".ry-modes").hidden = ar;
    card.querySelector(".ry-ar").hidden = !ar;
    card.querySelector(".ry-lede").textContent = ar ? "Five a side. Eleven ways to win." : "100 drop in. One walks out.";
    card.querySelectorAll(".ry-modes button").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.m === pick.br)));
    card.querySelectorAll(".ry-amodes button").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.a === pick.arena)));
    const M = ARENA_MODES[pick.arena];
    card.querySelector(".ry-ablurb").innerHTML = `<b>${esc(M.name)}</b> ${esc(M.blurb)}`;
    card.querySelector(".ry-amap select").value = pick.map;
    card.querySelector(".ry-afill input").checked = pick.fill;
  }
  showPick();
  const repick = () => { showPick(); if (queued) on.play?.(mode(), opts()); }; // (in line already: in line for the new pick)
  card.querySelectorAll(".ry-kind button").forEach((b) => b.addEventListener("click", () => ((pick.kind = b.dataset.k), repick())));
  card.querySelectorAll(".ry-modes button").forEach((b) => b.addEventListener("click", () => ((pick.br = b.dataset.m), repick())));
  card.querySelectorAll(".ry-amodes button").forEach((b) => b.addEventListener("click", () => ((pick.arena = b.dataset.a), repick())));
  card.querySelector(".ry-amap select").addEventListener("change", (e) => ((pick.map = e.target.value), repick()));
  card.querySelector(".ry-afill input").addEventListener("change", (e) => ((pick.fill = e.target.checked), repick()));
  card.querySelector(".ry-play").addEventListener("click", () => (queued ? on.cancel?.() : on.play?.(mode(), opts())));
  card.querySelector(".ry-mk").addEventListener("click", () => on.party?.());
  card.querySelector(".ry-join").addEventListener("submit", (e) => {
    e.preventDefault();
    const v = e.target.code.value.trim();
    if (v) on.join?.(v);
  });

  // ---- in a match ----
  const top = el("div", "ry-top", `<span class="ry-left"></span><span class="ry-kills"></span><span class="ry-zone"></span>`);
  const feed = el("ol", "ry-feed");
  feed.setAttribute("aria-live", "polite");
  const vit = el("div", "ry-vitals", `<div class="ry-bar ry-sh"><span></span></div><div class="ry-bar ry-hp"><span></span></div><b class="ry-num"></b>`);
  const slotsEl = el("ol", "ry-slots");
  for (let i = 0; i < 5; i++) {
    const li = el("li", "ry-slot", `<i>${i + 1}</i><b></b><small></small>`);
    li.addEventListener("click", () => on.slot?.(i)); // (a tap or a click picks it, as 1–5 do)
    slotsEl.append(li);
  }
  const items = el("div", "ry-items");
  for (const id of HEALS) {
    const b = el("button", "ry-item", `<i>${ITEM_KEYS[id]}</i><b>${esc(ITEMS[id].name)}</b><small></small>`);
    b.dataset.id = id;
    b.type = "button";
    b.dataset.tip = `Use it (${ITEM_KEYS[id]})`;
    b.hidden = true;
    b.addEventListener("click", () => on.use?.(id));
    items.append(b);
  }
  // your jetpack: its tank, and what to press (jetpack.js); by touch ⤒ wears it too
  const jetEl = el("div", "ry-jet", `<b aria-hidden="true">🚀</b><div class="ry-bar" role="meter" aria-label="Jetpack fuel" aria-valuemin="0" aria-valuemax="100"><span></span></div><small></small>`);
  // the vehicle you're on: its shield, in the jetpack's place
  const rideEl = el("div", "ry-jet ry-ride", `<b aria-hidden="true"></b><div class="ry-bar" role="meter" aria-label="Vehicle shield" aria-valuemin="0" aria-valuemax="100"><span></span></div><small></small>`);
  // inside a burning vehicle's blast: get out of it, and how long you have
  const fireEl = el("p", "ry-fire");
  fireEl.setAttribute("role", "status");
  // the two keys that matter in a fight, either side of your bars: Z your health, X your shield, and how many you have
  // (by touch the ❤️ and 🛡 buttons wear the count: quick())
  const quick = {};
  for (const [kind, key, glyph, word] of [["hp", "Z", "❤️", "Heal"], ["sh", "X", "🛡", "Shield"]]) {
    const b = (quick[kind] = el("button", `ry-quick ry-quick-${kind}`, `<i>${key}</i><b>${glyph}</b><small></small>`));
    b.type = "button";
    b.setAttribute("aria-label", word);
    b.dataset.tip = `${word} with your best (${key}); press again to stop`;
    b.addEventListener("click", () => on.use?.(kind));
  }
  const hint = el("p", "ry-hint");
  // the drop's one button (Space, ⤒ or a tap on it): out of the hatch, the glider open, or put away; what's under you below it
  const dropEl = el("button", "ry-drop", `<b></b><small></small>`);
  dropEl.type = "button";
  dropEl.dataset.tip = "Drop, open your glider or put it away (Space)";
  dropEl.addEventListener("click", () => on.drop?.());
  const using = el("div", "ry-using", `<b></b><div class="ry-bar"><span></span></div>`);
  const hitX = el("div", "ry-hitx");
  const hurtEl = el("div", "ry-hurt");
  const arrow = el("div", "ry-arrow");
  const outside = el("div", "ry-outside");
  const results = el("section", "ry-results");
  results.setAttribute("role", "dialog");
  results.setAttribute("aria-label", "Your match");
  const mapEl = el("div", "ry-map", `<canvas width="720" height="720" aria-label="The island's map"></canvas><p>Tap or press M to close</p>`);
  root.append(top, feed, vit, quick.hp, quick.sh, slotsEl, items, jetEl, rideEl, fireEl, hint, dropEl, using, hitX, hurtEl, arrow, outside, results, mapEl);
  for (const e of [top, feed, vit, quick.hp, quick.sh, slotsEl, items, jetEl, rideEl, fireEl, hint, dropEl, using, results, mapEl]) e.hidden = true;
  mapEl.addEventListener("click", () => (mapEl.hidden = true));

  // ---- the island's map: the land and the names once (at the screen's own dots), the zone and you each time it's open ----
  const land = document.createElement("canvas"), sheet = document.createElement("canvas");
  let rough = false, fine = 0, sheetKey = "";
  /** The land, FINE dots a side: every third row and column at once, the rest a few milliseconds a frame while the big map's open. */
  const FINE = 1080;
  function paintLand(g, from, to, step) {
    const img = g.createImageData(FINE, to - from), k = SIZE / FINE;
    for (let j = from; j < to; j += step) for (let i = 0; i < FINE; i += step) {
      const x = i * k, z = j * k, h = map.heightAt(x, z);
      let r, gg, b;
      if (h < 0) [r, gg, b] = [40 + h * 0.2, 90 + h * 0.3, 140];
      else if (map.placeAt?.(x, z)) [r, gg, b] = [228, 222, 210];
      else if (map.roadAt?.(x, z)) [r, gg, b] = [150, 140, 128];
      else if (h < 2.2) [r, gg, b] = [222, 205, 160];
      else if (h > 118) [r, gg, b] = [238, 240, 244];
      else { const s = Math.min(1, h / 120); [r, gg, b] = [70 + 70 * s, 130 - 10 * s, 70 + 30 * s]; }
      for (let dj = 0; dj < step && j + dj < to; dj++) for (let di = 0; di < step && i + di < FINE; di++) {
        const o = ((j + dj - from) * FINE + i + di) * 4;
        img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = b; img.data[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, from);
  }
  function drawBase(all = true) {
    if (!rough) (land.width = land.height = FINE), paintLand(land.getContext("2d"), 0, FINE, 3), (rough = true);
    if (!all || fine >= FINE) return;
    const g = land.getContext("2d");
    for (const t0 = performance.now(); fine < FINE && performance.now() - t0 < 4; fine += 2) paintLand(g, fine, Math.min(FINE, fine + 2), 1);
  }
  /** Land and names, W css pixels wide at R dots each: the bigger places first, a name that would cover another left out. */
  function drawSheet(W, R) {
    sheet.width = sheet.height = Math.round(W * R);
    const g = sheet.getContext("2d"), s = W / SIZE, put = [], rank = { city: 0, town: 1, landmark: 2, poi: 3, hamlet: 4 };
    g.imageSmoothingQuality = "high";
    g.drawImage(land, 0, 0, sheet.width, sheet.height);
    g.setTransform(R, 0, 0, R, 0, 0);
    g.textAlign = "center";
    g.lineJoin = "round";
    for (const p of [...map.places].sort((a, b) => (rank[a.kind] ?? 3) - (rank[b.kind] ?? 3))) {
      const px = Math.max(p.kind === "hamlet" ? 11 : 12, Math.round(W / (p.kind === "hamlet" ? 60 : 46)));
      g.font = `600 ${px}px system-ui, sans-serif`;
      const w = g.measureText(p.name).width / 2 + 2, x = Math.max(w + 2, Math.min(W - w - 2, p.x * s)), y = p.z * s;
      if (put.some((q) => Math.abs(q.x - x) < q.w + w && Math.abs(q.y - y) < (q.px + px) * 0.55)) continue;
      put.push({ x, y, w, px });
      g.strokeStyle = "rgba(10,8,20,0.7)", (g.lineWidth = 3), g.strokeText(p.name, x, y);
      g.fillStyle = p.kind === "city" ? "#ffffff" : "#f1ecff";
      g.fillText(p.name, x, y);
    }
  }
  const cv = mapEl.querySelector("canvas");
  function drawMap(st) {
    drawBase();
    const W = cv.clientWidth || 720, R = Math.min(3, Math.max(1, devicePixelRatio || 1)), dots = Math.round(W * R), key = `${dots}|${fine >= FINE ? 1 : 0}`;
    if (key !== sheetKey) (sheetKey = key), drawSheet(W, R);
    if (cv.width !== dots) cv.width = cv.height = dots;
    const g = cv.getContext("2d"), s = W / SIZE, X = (x) => x * s, Y = (z) => z * s;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(sheet, 0, 0);
    g.setTransform(R, 0, 0, R, 0, 0);
    if (st.rocket) {
      g.strokeStyle = "rgba(226,182,90,0.9)";
      g.setLineDash([10, 8]);
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(X(st.rocket.from[0]), Y(st.rocket.from[1]));
      g.lineTo(X(st.rocket.to[0]), Y(st.rocket.to[1]));
      g.stroke();
      g.setLineDash([]);
    }
    if (st.zone) {
      g.lineWidth = 3;
      g.strokeStyle = "#ffffff";
      g.beginPath();
      g.arc(X(st.zone.x), Y(st.zone.z), st.zone.r * s, 0, Math.PI * 2);
      g.stroke();
      if (st.zone.next) {
        g.strokeStyle = "#e2b65a";
        g.setLineDash([8, 6]);
        g.beginPath();
        g.arc(X(st.zone.next.x), Y(st.zone.next.z), st.zone.next.r * s, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
      }
    }
    for (const m of st.mates ?? []) { g.fillStyle = "#7fd4ff"; g.beginPath(); g.arc(X(m.x), Y(m.z), 6, 0, Math.PI * 2); g.fill(); }
    if (st.me) {
      g.save();
      g.translate(X(st.me.x), Y(st.me.z));
      g.rotate(-st.me.yaw);
      g.fillStyle = "#ffffff";
      g.strokeStyle = "#17191d";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(0, 11); g.lineTo(-7, -7); g.lineTo(0, -3); g.lineTo(7, -7); g.closePath();
      g.fill();
      g.stroke();
      g.restore();
    }
  }

  // ---- the minimap: the zone now (white) and next (gold dashes) ----
  // in the drop: the whole island under you, the ship's line, the ring you can still reach and the spot you'd come down on
  let mini = null, dropMap = null, jumpBtn = null;
  const offMini = hud?.layers?.add?.({
    labels(g, v) {
      const M = dropMap;
      if (!M) return;
      drawBase(false);
      const k = v.S / 2 / M.r, X = (x) => v.S / 2 + (x - v.you.x) * k, Y = (z) => v.S / 2 + (z - v.you.z) * k, dot = (x, z, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(X(x), Y(z), r * v.dpr, 0, Math.PI * 2); g.fill(); };
      const sea = Math.min(0, map.heightAt(0, 0)); // (past the picture's edge, the same sea)
      g.fillStyle = `rgb(${40 + sea * 0.2},${90 + sea * 0.3},140)`;
      g.fillRect(0, 0, v.S, v.S);
      g.imageSmoothingEnabled = true;
      g.drawImage(land, X(0), Y(0), SIZE * k, SIZE * k);
      for (const p of map.places) if (p.kind === "city" || p.kind === "town") dot(p.x, p.z, p.kind === "city" ? 4 : 2.6, "rgba(255,255,255,0.9)");
      if (M.route) {
        g.strokeStyle = "rgba(198,240,0,0.95)";
        g.lineWidth = 2 * v.dpr;
        g.setLineDash([5 * v.dpr, 4 * v.dpr]);
        g.beginPath();
        g.moveTo(X(M.route.from[0]), Y(M.route.from[1])), g.lineTo(X(M.route.to[0]), Y(M.route.to[1]));
        g.stroke();
        g.setLineDash([]);
      }
      g.strokeStyle = "#ffd27a";
      g.lineWidth = 2 * v.dpr;
      g.beginPath();
      g.arc(v.S / 2, v.S / 2, Math.max(2, M.reach * k), 0, Math.PI * 2);
      g.stroke();
      if (Math.hypot(M.x - v.you.x, M.z - v.you.z) * k > 9 * v.dpr) dot(M.x, M.z, 4, "#c6f000");
    },
    ground(g, v) {
      if (!mini?.zone) return;
      const Z = mini.zone;
      g.lineWidth = Math.max(1.5, 2 * v.dpr);
      g.strokeStyle = "rgba(255,255,255,0.95)";
      g.beginPath();
      g.arc(v.x(Z.x), v.y(Z.z), Math.max(2, Z.r * v.ppm), 0, Math.PI * 2);
      g.stroke();
      if (Z.next) {
        g.strokeStyle = "rgba(226,182,90,0.95)";
        g.setLineDash([6 * v.dpr, 5 * v.dpr]);
        g.beginPath();
        g.arc(v.x(Z.next.x), v.y(Z.next.z), Math.max(2, Z.next.r * v.ppm), 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
      }
    },
  });

  const last = {};
  const put = (k, v, fn) => { if (last[k] !== v) (last[k] = v), fn(v); };
  let hitT = 0, hurtT = 0, arrowT = 0;
  const H = {
    on,
    root,
    /** What's picked: { kind, br, arena, map, fill } (the arena page's Play again reads it). */
    get pick() {
      return { ...pick, mode: mode(), opts: opts() };
    },
    /** The lobby: { show, queued, people, at, now, busy, party: { code, members, host, you } | null, status } */
    lobby(L) {
      card.hidden = !L.show;
      if (!L.show) return;
      queued = Boolean(L.queued);
      const play = card.querySelector(".ry-play");
      play.textContent = queued ? "Cancel" : "Play";
      play.classList.toggle("on", queued);
      const pc = card.querySelector(".ry-pcode");
      pc.hidden = !L.party;
      // (drawn again only when it changes: redrawn every frame, its Leave button would never take a click)
      const key = L.party ? JSON.stringify([L.party.code, L.party.members.map((m) => m.name), L.party.host === L.party.you]) : "";
      if (key !== partyKey) {
        partyKey = key;
        pc.innerHTML = L.party ? `Party <b>${esc(L.party.code)}</b> · ${L.party.members.map((m) => esc(m.name)).join(", ")}${L.party.host === L.party.you ? "" : " · the host starts it"} <button type="button" class="ry-unparty" data-tip="Leave this party">Leave</button>` : "";
        pc.querySelector(".ry-unparty")?.addEventListener("click", () => on.unparty?.());
      }
      card.querySelector(".ry-mk").hidden = Boolean(L.party);
      card.querySelector(".ry-status").textContent = L.status ?? "";
    },
    match(onIt) {
      for (const e of [top, vit, slotsEl, items, feed]) e.hidden = !onIt;
      if (!arena) quick.hp.hidden = quick.sh.hidden = !onIt; // (an arena has nothing to heal with)
      if (!onIt) for (const e of [hint, dropEl, using]) e.hidden = true;
    },
    vitals(hp, sh) {
      put("hp", hp, (v) => (vit.querySelector(".ry-hp > span").style.transform = `scaleX(${Math.max(0, v) / ROYALE.health})`));
      put("sh", sh, (v) => (vit.querySelector(".ry-sh > span").style.transform = `scaleX(${Math.max(0, v) / ROYALE.shield})`));
      put("num", `${hp}|${sh}`, () => (vit.querySelector(".ry-num").textContent = `${Math.max(0, Math.round(hp))}${sh > 0 ? ` + ${Math.round(sh)}` : ""}`));
      put("low", hp < 30, (v) => vit.classList.toggle("low", v));
      put("whole", hp >= ROYALE.health && !(sh > 0), (v) => vit.classList.toggle("whole", v));
    },
    slots(slots, cur, ammo, mags) {
      const key = JSON.stringify([slots, cur, ammo, mags]);
      put("slots", key, () => {
        [...slotsEl.children].forEach((li, i) => {
          const s = slots[i], G = s && GUNS[s.id];
          li.classList.toggle("cur", i === cur);
          li.style.setProperty("--rar", s ? RARITY_COLOR[s.rarity ?? 0] : "transparent");
          li.querySelector("b").textContent = G ? G.name : "";
          li.querySelector("small").textContent = G ? `${mags[i] ?? s.mag} / ${ammo[G.ammo] ?? 0}` : "";
          li.title = G ? `${G.name} (${RARITY[s.rarity ?? 0]}): ${AMMO[G.ammo].name}` : "Empty";
        });
      });
    },
    /** The jetpack: { k (0..1 of its tank), left (s), state: ready | fly | low | fill | empty, word }, or null (none). */
    jet(j) {
      put("jet", j ? `${j.state}|${j.word}` : "", () => {
        jetEl.hidden = !j;
        jumpBtn ??= document.querySelector(".meta-touch .meta-jump");
        if (jumpBtn) j ? (jumpBtn.dataset.jet = j.state === "fly" || j.state === "low" ? `${j.left} s` : "🚀") : delete jumpBtn.dataset.jet;
        if (!j) return;
        jetEl.dataset.state = j.state;
        jetEl.querySelector("small").textContent = j.word;
      });
      if (j) put("jetk", Math.round(j.k * 100), (v) => ((jetEl.querySelector(".ry-bar > span").style.transform = `scaleX(${v / 100})`), jetEl.querySelector(".ry-bar").setAttribute("aria-valuenow", v)));
    },
    /** The vehicle you ride: { kind, sh: what's left of its shield (0 … 100) }, or null (on foot). */
    ride(r) {
      put("ride", r ? `${r.kind}|${r.sh}` : "", () => {
        rideEl.hidden = !r;
        if (!r) return;
        rideEl.dataset.state = r.sh <= 35 ? "low" : "ready";
        rideEl.querySelector("b").textContent = RIDE_ICON[r.kind] ?? "🚗";
        rideEl.querySelector("small").textContent = `Shield ${r.sh}`;
        rideEl.querySelector(".ry-bar > span").style.transform = `scaleX(${r.sh / 100})`;
        rideEl.querySelector(".ry-bar").setAttribute("aria-valuenow", r.sh);
      });
    },
    /** You're inside a burning vehicle's blast: the seconds left to get out of it, or null; down: yours has just broken. */
    fire(n, down = false) {
      put("fire", n == null ? "" : `${n}${down}`, () => ((fireEl.hidden = n == null), n != null && ((fireEl.innerHTML = `🔥 ${down ? "Vehicle down! Run!" : "Get clear!"} <b>${n}</b>`), fireEl.classList.toggle("last", n < 6))));
    },
    items(have) {
      put("items", JSON.stringify(have), () => {
        for (const b of items.children) {
          const n = have[b.dataset.id] ?? 0;
          b.hidden = !n;
          b.querySelector("small").textContent = `×${n}`;
        }
      });
    },
    /** The heal and shield keys: `q` is heal.js quick(); `btn` the touch button for it; `busy` what's being used; `pad` a gamepad has the controls. */
    quick(kind, q, btn, busy, pad) {
      const mine = Boolean(busy) && (busy === "crystalbrew" ? q.id === busy : ITEMS[busy]?.kind === (kind === "hp" ? "heal" : "shield"));
      put(`q-${kind}`, `${q.n}|${q.ready}|${q.want}|${mine}|${Boolean(pad)}|${SEE.on}`, () => {
        for (const b of [quick[kind], btn]) {
          if (!b) continue;
          b.classList.toggle("none", !q.n);
          b.classList.toggle("want", q.want && !mine);
          b.classList.toggle("busy", mine);
          b.dataset.n = q.n ? `×${q.n}` : "";
        }
        quick[kind].querySelector("small").textContent = q.n ? `×${q.n}` : "0";
        quick[kind].querySelector("i").textContent = SEE.on ? ((kind === "hp") === (VP.hand !== "left") ? "L3" : "R3") : pad ? (kind === "hp" ? "◀" : "▶") : kind === "hp" ? "Z" : "X";
      });
    },
    left(n, kills) {
      put("left", n, (v) => (top.querySelector(".ry-left").textContent = `${v} left`));
      put("kills", kills, (v) => (top.querySelector(".ry-kills").textContent = `${v} ${v === 1 ? "kill" : "kills"}`));
    },
    zone(text) {
      put("zone", text, (v) => (top.querySelector(".ry-zone").textContent = v));
    },
    outside(on2) {
      put("outside", Boolean(on2), (v) => (outside.classList.toggle("on", v), (SEE.rim.out = v)));
    },
    hint(html) {
      put("hint", html ?? "", (v) => ((hint.hidden = !v), (hint.innerHTML = v)));
    },
    /** In the drop, the minimap is the island's: { r (m, middle to edge), reach, x, z (the spot), route }, or null. */
    dropMap(o) { dropMap = o; },
    /** The drop's button: { main, sub, can } (can: it does something now), or null: you're down. The rest of the HUD steps aside for it. */
    drop(o) {
      put("drop", o ? `${o.main}|${o.sub}|${o.can}` : "", () => {
        dropEl.hidden = !o;
        root.classList.toggle("up", Boolean(o)); // (nothing to shoot, heal or carry yet: css/royale.css)
        if (!o) return;
        dropEl.disabled = !o.can;
        dropEl.querySelector("b").innerHTML = o.main;
        dropEl.querySelector("small").textContent = o.sub;
      });
    },
    using(label, frac) {
      hide(using, !label);
      if (!label) return;
      put("usingL", label, (v) => (using.querySelector("b").textContent = v));
      using.querySelector(".ry-bar > span").style.transform = `scaleX(${Math.max(0, Math.min(1, frac))})`;
    },
    hit(head) {
      hitX.className = `ry-hitx on${head ? " head" : ""}`;
      hitT = 0.18;
      SEE.rim.hit = head ? 2 : 1;
    },
    /** A hurt: from `ang` (rad, 0 straight ahead, clockwise), or null (the zone). */
    hurt(ang) {
      hurtT = 0.45;
      hurtEl.classList.add("on");
      Object.assign(SEE.rim, { hurt: 1, from: ang });
      if (ang == null) return;
      arrow.style.transform = `translate(-50%, -50%) rotate(${ang}rad) translateY(-120px)`;
      arrow.classList.add("on");
      arrowT = 1.2;
    },
    feed(html) {
      const li = el("li", null, html);
      feed.prepend(li);
      while (feed.children.length > 5) feed.lastChild.remove();
      setTimeout(() => li.remove(), 9000);
    },
    results(r) {
      results.hidden = !r;
      root.classList.toggle("ended", Boolean(r)); // (your slots and gear go with you: css/royale.css)
      if (!r) return;
      const how = r.by ? `Out to ${esc(r.by)}` : HOW[r.how] ?? "";
      results.innerHTML = `<h2>${r.place === 1 ? "Last one standing!" : r.wait ? "You're out: your team fights on" : `#${r.place} of ${r.of}`}</h2>
        <p>${r.kills} ${r.kills === 1 ? "kill" : "kills"} · ${r.dmg} damage${r.xp ? ` · +${r.xp} XP` : ""}</p>
        ${r.place === 1 ? "" : `<p class="ry-by">${how}</p>`}
        <button type="button" class="ry-again" data-tip="Straight into the next match, the same mode">Play again</button>`;
      results.querySelector(".ry-again").addEventListener("click", () => on.again?.(mode(), opts()));
    },
    get mapOpen() {
      return !mapEl.hidden;
    },
    map(open, st) {
      hide(mapEl, !open);
      if (open) drawMap(st);
    },
    mini(st) {
      mini = st;
    },
    update(dt) {
      if (hitT > 0 && (hitT -= dt) <= 0) hitX.className = "ry-hitx";
      if (hurtT > 0 && (hurtT -= dt) <= 0) hurtEl.classList.remove("on");
      if (arrowT > 0 && (arrowT -= dt) <= 0) arrow.classList.remove("on");
    },
    dispose() {
      SEE.rim.out = false;
      offMini?.();
      root.remove();
    },
  };
  return H;
}
export { mmss };
