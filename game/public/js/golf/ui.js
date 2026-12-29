// Send Golf's screens (UNIVERSE.md §4 "Send Golf"): the lobby (your caddy from the NPCs, your 14 clubs, solo or a
// group by its code, the leaderboard), the hole card, the wind and the distances, the club and the shot's shape and
// spin, the caddy's word, the swing (Swipe, the default: pull down on the course and push up through the ball, swipe.js;
// Easy: hold and let go; Pro: the expert three clicks, go, power, then the accuracy window: early hooks, late slices,
// missing it mishits), the scorecard, the hole's map, the board. Keyboard, gamepad (main.js) and touch.
import { SEE, keyed } from "../vr/see.js";
import { crisp, paintPatches } from "../crisp.js";
import { hide } from "../onpage.js";
import { VP, onPref } from "../vr/prefs.js";
import { SPANS } from "../results/rank.js";
import { PARTY_LINE } from "../party/stakes.js";
import { getManifest, loadManifest } from "../meta/assets.js";
import { BAG_MAX, CLUB, CLUBS, DEFAULT_BAG, powerFor, reach } from "./physics.js";
import { createSwipe } from "./swipe.js";
import { setUiHidden } from "../engine/hideui.js";
import { cupHere } from "../party/cuppass.js";
import { findParty, goParty, inviteButton, invitedTo, copyCode } from "../meta/invites.js";
import { audioButton } from "../engine/audiobtn.js";
import { brief, lobbyCard, lockOf, takeFocus } from "../engine/lobbycard.js";
import { holdFocus, keepFocus, trapFocus } from "../engine/focus.js";
import { CODE_EXAMPLE, CODE_LEN, CODE_WORDS, PARTY_LOCKED, readCode } from "../partycode.js";

const LIES = { tee: "Tee", fairway: "Fairway", first: "First cut", rough: "Rough", deep: "Deep rough", bunker: "Bunker", green: "Green", fringe: "Fringe", water: "Water" };
const h = (tag, attrs = {}, ...kids) => {
  const [name, ...cls] = tag.split(".");
  const el = document.createElement(name);
  if (cls.length) el.className = cls.join(" ");
  for (const [k, v] of Object.entries(attrs ?? {})) k.startsWith("on") ? el.addEventListener(k.slice(2), v) : v != null && el.setAttribute(k, v);
  for (const k of kids.flat()) k != null && el.append(k instanceof Node ? k : String(k));
  return el;
};
const rel = (n) => (n === 0 ? "E" : n > 0 ? `+${n}` : String(n));
const holesOf = (n, all = "18 holes") => (n === 9 ? "The front 9" : n < 9 ? `${n} holes` : all);

export function createUI({ C, api, state, byHand = () => false, onStart, onSwing, onClub, onCaddy, onAim, onAimPin, onShape, onSpin, onQuit, board }) {
  const root = document.getElementById("ui");
  const el = {};
  let meter = { ph: "idle", p: 0, power: 0 }, took = null, tries = 0, aimTouch = 0, newsT = 0, toastT = 0, modal = null, modalFree = null, read = null, caddyId = "sendy", target = null;
  let wait = ""; // in a party, why it isn't your turn ("" when it is)
  const store = (k, v) => {
    try {
      return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v);
    } catch {
      return null;
    }
  };
  // Swipe (the default): pull down on the course for how far, push straight up through the ball to hit (swipe.js).
  // Easy: hold SWING for how far, let go to hit. Pro: the three clicks (go, power, the accuracy window).
  const MODES = ["swipe", "easy", "pro"], MODE_NAME = { swipe: "Swipe", easy: "Easy", pro: "Pro" };
  let mode = MODES.includes(store("send.golf.meter")) ? store("send.golf.meter") : "swipe";
  let sw = null, swCur = 0; // the swipe being swung, and how far back the club is right now (0 to 1.1)

  // --- the lobby ------------------------------------------------------------------------------------------------------
  async function lobby() {
    await loadManifest().catch(() => {});
    const B = await board().catch(() => ({}));
    const caddies = B.course?.caddies?.length ? B.course.caddies : Object.keys(getManifest().npcs ?? {}).map((id) => ({ id, name: id }));
    const bag = new Set(DEFAULT_BAG);
    caddyId = caddies.find((c) => c.id === "sendy")?.id ?? caddies[0]?.id ?? "sendy";
    const portrait = (id) => getManifest().npcs?.[id]?.portraits?.happy ?? null;
    // (the picked one's name stands over the pictures, so all of them fit without a list to scroll)
    const cads = h("div.gf-caddies", { role: "group", "aria-label": "Your caddy" }), cadName = h("b.gf-caddy-name", { "aria-live": "polite" });
    const drawCaddies = () => {
      cadName.textContent = caddies.find((c) => c.id === caddyId)?.name ?? "";
      keepFocus(cads, () => cads.replaceChildren(...caddies.map((c) => h("button.gf-caddy", { type: "button", "data-tip": `Pick ${c.name} as your caddy`, "aria-label": c.name, "aria-pressed": String(c.id === caddyId), onclick: () => ((caddyId = c.id), drawCaddies()) }, portrait(c.id) ? h("img", { src: `/${portrait(c.id)}`, alt: "" }) : "🧢"))));
    };
    drawCaddies();
    const bagEl = h("div.gf-bag", { role: "group", "aria-label": "Your clubs" }), bagNote = h("p.gf-dim");
    const drawBag = () => {
      keepFocus(bagEl, () => bagEl.replaceChildren(...CLUBS.map((c) => h("button.gf-club", { type: "button", "data-tip": `Add or remove the ${c.name} from your bag`, "aria-pressed": String(bag.has(c.id)), title: c.name, onclick: () => (bag.has(c.id) ? bag.delete(c.id) : bag.size < BAG_MAX && bag.add(c.id), drawBag()) }, c.id))));
      bagNote.textContent = `${bag.size} of ${BAG_MAX} clubs (the rules' limit).`;
    };
    drawBag();
    // a party's code: six letters, typed in any case, with spaces or dashes (partycode.js)
    const norm = readCode;
    const asked = (() => {
      try {
        return cupHere()?.party ?? norm(new URLSearchParams(location.search).get("party"));
      } catch {
        return "";
      }
    })();
    const code = h("input.gf-input.gf-code", { placeholder: CODE_EXAMPLE, "aria-label": "Party code", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", enterkeyhint: "go", value: asked });
    const NOTE = "Got a Fren's code? Type it and tap Join. Or start a party and share its code.";
    const groupNote = h("p.gf-dim", { "aria-live": "polite" }, NOTE);
    // one line about the code in the box: a new code, a paste or a refused join puts the last code's words away
    const note = (t = NOTE) => groupNote.textContent !== t && (groupNote.textContent = t);
    const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t); // (the server's words begin a sentence here)
    const err = h("p.gf-dim.gf-err", { "aria-live": "assertive" });
    // the parties you were in on this device (main.js keeps them): joining one takes you back to your own round
    const mine = (() => {
      try {
        return JSON.parse(store("send.golf.parties") ?? "{}") ?? {};
      } catch {
        return {};
      }
    })();
    /** What a party code leads to, in words (who's in it, or why it can't be joined). */
    const peek = async (c) => {
      try {
        const g = await api("group", { code: c }), on = (g.people ?? g.members).filter((m) => m.state !== 2);
        const tap = mine[c] ? "Tap Join to pick up where you left off." : g.started ? "Tap Join to tee off and play along." : "Tap Join.";
        return !on.length && !mine[c] ? `No party has the code ${c}: check the letters.` : g.locked && !mine[c] ? `🔒 Party ${c} is locked. Ask the host to unlock it.` : g.result?.done ? `Party ${c} has finished its round.` : mine[c] || g.open ? `Party ${c}${g.started ? ` is out on the course${g.hole != null ? ` (hole ${g.hole + 1})` : ""}` : ""}: ${on.map((m) => m.name).join(", ")} (${on.length} of 8, ${g.holes === 9 ? "the front 9" : "18 holes"}). ${tap}` : `Party ${c} is full.`;
      } catch (e) {
        // a locked party answers a newcomer's look with 409 and the lock's words (nothing more to see)
        return e.status === 409 && e.message === PARTY_LOCKED && !mine[c] ? `🔒 Party ${c} is locked. Ask the host to unlock it.` : "";
      }
    };
    // 18 holes or the front 9 (for a party you start; joining, you play the party's)
    let holes = 18;
    const seg = h("div.gf-seg", { role: "group", "aria-label": "How many holes" });
    const drawSeg = () => keepFocus(seg, () => seg.replaceChildren(...[[18, "18 holes"], [9, "Front 9"]].map(([n, t]) => h("button.gf-btn.sm", { type: "button", "data-tip": `Play ${t.toLowerCase()}`, "aria-pressed": String(holes === n), onclick: () => ((holes = n), drawSeg()) }, t))));
    drawSeg();
    const begin = async (o, btn) => {
      btn.disabled = true;
      btn.title = "Starting the round…";
      err.textContent = "";
      try {
        await onStart({ bag: [...bag], caddy: caddyId, holes, ...o });
      } catch (e) {
        err.textContent = cap(e.message);
        note();
        btn.disabled = false;
        btn.removeAttribute("title");
      }
    };
    const joinBtn = h("button.gf-btn", { type: "button", "data-tip": "Join the party with this code" }, "Join");
    const join = async () => {
      const c = norm(code.value);
      if (c.length !== CODE_LEN) return (err.textContent = CODE_WORDS);
      // another game's party (one code space): on to its page, straight into its room
      const P = await findParty(c).catch(() => null);
      if (P && P.game !== "golf") return goParty(P.href, P.open);
      return begin({ group: c, join: true }, joinBtn);
    };
    joinBtn.onclick = join;
    code.oninput = async () => {
      const c = norm(code.value);
      if (code.value !== c) code.value = c;
      err.textContent = "";
      note();
      if (c.length === CODE_LEN) {
        const P = await findParty(c).catch(() => null);
        if (P && P.game !== "golf" && norm(code.value) === c) return void note(`Party ${c} is a ${P.label} party: tap Join to go to it.`);
        const t = await peek(c);
        if (t && norm(code.value) === c) note(t);
      }
    };
    code.onkeydown = (e) => e.key === "Enter" && (e.preventDefault(), join());
    // a code pasted in joins at once
    code.onpaste = (e) => {
      const c = norm(e.clipboardData?.getData("text") ?? "");
      if (c.length !== CODE_LEN) return;
      e.preventDefault();
      code.value = c;
      err.textContent = "";
      note();
      join();
    };
    const startBtn = h("button.gf-btn", { type: "button", "data-tip": "Start a party and get a code to share" }, "＋ Start a party");
    startBtn.onclick = async () => {
      err.textContent = "";
      try {
        await begin({ group: (await api("newgroup")).code }, startBtn);
      } catch (e) {
        err.textContent = cap(e.message);
      }
    };
    const go = h("button.gf-btn.primary", { type: "button", "data-tip": "Start your round on the course" }, asked ? "⛳ Play solo" : "⛳ Tee off");
    go.onclick = () => begin({ group: null }, go);
    // here for a party (an invite's Join, a code typed in another game): one tap joins
    let inviteBox = "";
    if (asked) {
      const b = h("button.gf-btn.primary", { type: "button", "data-tip": "Join the party you were invited to" }, `👥 Join party ${asked}`), who = h("p.gf-dim", {}, "Looking for it…");
      b.onclick = () => begin({ group: asked, join: true }, b);
      inviteBox = h("div.gf-box.gf-invite", {}, h("h2", {}, `You're invited to party ${asked}`), who, b);
      // (an invite's Join: straight in, as soon as this box is on the page)
      const straight = (n = 0) => (b.isConnected ? !b.disabled && b.onclick() : n < 40 && setTimeout(() => straight(n + 1), 250));
      if (invitedTo(asked)) setTimeout(straight, 0);
      findParty(asked).then((P) => P.game !== "golf" && goParty(P.href, P.open)).catch(() => {}); // (another game's code: its page)
      peek(asked).then((t) => t && (who.textContent = t));
    }
    // the last party you were in here (you left it, or closed its page): one tap takes you back where you left off
    let backBox = "";
    const last = Object.entries(mine).sort((a, b) => b[1].at - a[1].at)[0];
    if (last && last[0] !== asked) {
      const [c, p] = last, b = h("button.gf-btn.primary", { type: "button", "data-tip": "Go back to the party you left" }, `↩ Rejoin party ${c}`), say = h("p.gf-dim", {}, "Looking for your round…");
      b.onclick = () => begin({ group: c, join: true, back: true }, b);
      backBox = h("div.gf-box.gf-invite", { hidden: "" }, h("h2", {}, `Back to party ${c}?`), say, b);
      api("state", { round: p.id, token: p.token })
        .then((r) => {
          if (r.state === 1 || (r.state === 0 && r.here)) return; // finished, or another page here is playing it
          say.textContent = r.go ? `You were on hole ${r.hole + 1} (${r.strokes ? `${r.strokes} played` : "on the tee"}). Pick up where you left off.` : "You were in its room before it teed off.";
          backBox.hidden = false;
        })
        .catch(() => {});
    }
    const rows = (B.board ?? []).slice(0, 10).map((r) => h("li", {}, `${r.name} · ${r.best} (${rel(r.best - (B.course?.par ?? 72))})`));
    // a head, four panes side by side (tabs on a phone) and a foot with the tee-off in view (engine/lobbycard.js)
    el.lobby = lobbyCard({
      id: "golf.lobby",
      head: [h("h1.gf-title", {}, "⛳ Send Golf"), h("p.gf-dim", {}, `Eighteen holes, par ${B.course?.par ?? 72}, every one a Send name. Real flight, wind and greens: alone, or with your Frens.`)],
      panes: [
        { id: "play", label: "👥 Party", name: "Play with Frens", kids: [inviteBox, backBox, h("div.gf-box.gf-partybox", {}, h("h2", {}, "👥 Play with Frens"), h("div.gf-row", {}, code, joinBtn, h("span.gf-dim", {}, "or"), startBtn), h("p.gf-dim", {}, PARTY_LINE), groupNote), err] },
        { id: "caddy", label: "🧢 Caddy", name: "Your caddy", kids: [h("div.gf-box", {}, h("h2", {}, "🧢 Your caddy: ", cadName), h("p.gf-dim.gf-more", {}, "They walk the course with you and call the club."), cads)] },
        { id: "bag", label: "🏌️ Bag", name: "Your bag", kids: [h("div.gf-box", {}, h("h2", {}, "🏌️ Your bag"), bagEl, bagNote)] },
        {
          id: "board",
          label: "🏆 Board",
          name: "The best rounds",
          kids: [h("div.gf-box", {}, h("h2", {}, "🏆 Best rounds"), rows.length ? h("ol.gf-board", {}, rows) : h("p.gf-dim", {}, "No full rounds yet: be the first."), B.me?.best ? h("p.gf-dim", {}, `Your best: ${B.me.best}`) : h("p.gf-dim", {}, B.me ? "Finish 18 to post a score." : "Sign in with a Send ID to post scores; guests play too."))],
        },
      ],
      foot: [go, seg, h("a.gf-btn", { href: "/world", "data-tip": "Leave golf and go back to Sendy Universe", "aria-label": "Back to the Universe" }, brief("←", " Back to the Universe"))],
    });
    root.append(el.lobby);
    takeFocus(el.lobby);
  }
  function lobbyOff() {
    el.lobby?.remove();
    el.lobby = null;
    hudBuild();
    labelIdle();
    setTimeout(() => coach(false), 900);
  }

  // --- the HUD --------------------------------------------------------------------------------------------------------
  function hudBuild() {
    if (el.hole) return;
    el.hole = h("div.gf-hole.gf-panel", { role: "status" });
    el.wind = h("div.gf-wind.gf-panel", {}, h("i", { "aria-hidden": "true" }, "↑"), h("span"));
    el.dist = h("div.gf-dist.gf-panel");
    el.say = h("div.gf-caddy-say.gf-panel", { role: "status" });
    el.tools = h(
      "div.gf-tools",
      {},
      (el.partyBtn = h("button.gf-btn.sm.gf-partybtn", { type: "button", hidden: "", onclick: () => partyModal(), "data-tip": "See the standings and whose turn it is", "aria-label": "Your party: the standings and whose turn" }, "👥")),
      h("button.gf-btn.sm", { type: "button", onclick: () => card(), "data-tip": "Open the scorecard (Tab)", "aria-label": "Scorecard (Tab)" }, "📋"),
      h("button.gf-btn.sm", { type: "button", onclick: () => map(), "data-tip": "Open the hole map (M)", "aria-label": "The hole's map (M)" }, "🗺️"),
      h("button.gf-btn.sm", { type: "button", onclick: () => boardModal(), "data-tip": "See the best scores on the leaderboard", "aria-label": "Leaderboard" }, "🏆"),
      h("button.gf-btn.sm", { type: "button", onclick: () => coach(true), "data-tip": "Show how to swing", "aria-label": "How to swing" }, "?"),
      audioButton({ className: "gf-btn sm" }), // 🎵 music, 🔊 game sounds, 🔇 mute all: the same on every page (engine/audiobtn.js)
      h("button.gf-btn.sm", { type: "button", onclick: () => setUiHidden(true), "data-tip": "Hide the buttons (U)", "aria-label": "Hide the buttons (U): the 👁 in the corner brings them back" }, "🙈"),
      h("button.gf-btn.sm", { type: "button", onclick: () => onQuit(), "data-tip": "Leave the course", "aria-label": "Leave the course" }, "✕"),
    );
    el.club = h("b");
    el.shape = h("button.gf-btn.sm", { type: "button", "data-tip": "Change the shot shape: fade, straight or draw", onclick: () => onShape() });
    el.spin = h("button.gf-btn.sm", { type: "button", "data-tip": "Change the spin: less, normal or more", onclick: () => onSpin() });
    el.fill = h("i.fill");
    el.cur = h("i.cur");
    el.mark = h("i.mark", { hidden: "" });
    el.mlabel = h("span.gf-meter-label", {}, "");
    el.over = h("i.over");
    el.notch = h("i.notch", { hidden: "" });
    el.tnotch = h("i.notch.tap", { hidden: "" });
    // Easy: press and hold, let go; Pro: three presses
    el.swingBtn = h("button.gf-swing", {
      type: "button",
      "data-tip": "Swing: hold to set the power, let go to hit (Space)",
      "aria-label": "Swing: hold to choose how far, let go to hit (Space)",
      // (Swipe's own swing is on the course; this button stays the hold-and-let-go for anyone who'd rather press)
      onpointerdown: (e) => (e.preventDefault(), mode === "pro" ? click() : hold()),
      onpointerup: () => mode !== "pro" && letGo(),
      onpointercancel: () => mode !== "pro" && letGo(),
      onkeydown: (e) => (e.key === " " || e.key === "Enter") && e.preventDefault(),
    }, "SWING");
    el.mode = h("button.gf-btn.sm", { type: "button", onclick: () => setMode(MODES[(MODES.indexOf(mode) + 1) % MODES.length]), "data-tip": "Change how you swing: Swipe (pull down, push up), Easy (hold and let go) or Pro (three presses)", "aria-label": "How you swing: Swipe, Easy or Pro" });
    const aimPress = (d) => ({ onpointerdown: (e) => ((aimTouch = d), e.preventDefault()), onpointerup: () => (aimTouch = 0), onpointerleave: () => (aimTouch = 0), onpointercancel: () => (aimTouch = 0) });
    el.bar = h(
      "div.gf-bar",
      {},
      h(
        "div.gf-left",
        {},
        h("div.gf-clubpick.gf-panel", {}, h("button.gf-btn.sm", { type: "button", onclick: () => onClub(-1), "data-tip": "Pick a longer club (Q)", "aria-label": "Longer club (Q)" }, "‹"), el.club, h("button.gf-btn.sm", { type: "button", onclick: () => onClub(1), "data-tip": "Pick a shorter club (E)", "aria-label": "Shorter club (E)" }, "›")),
        h("div.gf-shot", {}, el.shape, el.spin, h("button.gf-btn.sm", { type: "button", onclick: () => onCaddy(), "data-tip": "Ask your caddy for advice (C)", "aria-label": "Ask your caddy (C)" }, "🧢 Caddy"), el.mode),
      ),
      (el.meter = h("div.gf-meter", { "aria-hidden": "true" }, h("i.zone"), el.over, h("i.full"), el.fill, el.notch, el.tnotch, el.mark, el.cur, el.mlabel)),
      h(
        "div.gf-right",
        {},
        h(
          "div.gf-aim",
          {},
          h("button.gf-btn.sm", { type: "button", "aria-label": "Aim left (←)", "data-tip": "Aim to the left (left arrow; hold to turn faster)", ...aimPress(1) }, "◀"),
          h("button.gf-btn.sm", { type: "button", "aria-label": "Aim at the pin (P)", "data-tip": "Aim straight at the pin (P)", onclick: () => onAimPin?.() }, "⛳"),
          h("button.gf-btn.sm", { type: "button", "aria-label": "Aim right (→)", "data-tip": "Aim to the right (right arrow; hold to turn faster)", ...aimPress(-1) }, "▶"),
        ),
        el.swingBtn,
      ),
    );
    el.news = h("div.gf-news", { "aria-live": "polite" });
    // the swipe's guide: where you pressed (the ball line), how far back is full, the stroke as you make it
    const NS = "http://www.w3.org/2000/svg", svg = (tag, attrs = {}) => {
      const e = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      return e;
    };
    el.guide = svg("svg", { class: "gf-guide", "aria-hidden": "true" });
    el.gTrack = svg("line", { class: "track" });
    el.gFull = svg("line", { class: "full" });
    el.gBall = svg("line", { class: "ball" });
    el.gTrail = svg("polyline", { class: "trail" });
    el.gDot = svg("circle", { class: "dot", r: "11" });
    el.gText = svg("text", { class: "say" });
    el.guide.append(el.gTrack, el.gFull, el.gBall, el.gTrail, el.gDot, el.gText);
    el.guide.style.display = "none";
    el.toast = h("div.gf-toast.gf-panel", { hidden: "" });
    root.append(el.guide, el.hole, el.wind, el.dist, el.say, el.tools, el.bar, el.news, el.toast);
    document.querySelector(".ab-corner")?.remove(); // (the page Menu's corner 🔊 when it came first: golf's own is in its row)
  }
  function hud() {
    const S = state(), r = S.round;
    if (!r || !el.hole) return;
    const hole = C.holes[r.hole], par = r.par;
    el.hole.replaceChildren(h("b", {}, hole.title), h("span", {}, `Par ${hole.par} · ${hole.length} m · shot ${r.strokes + 1} · ${rel(par)} after ${r.scores.length}`));
    const w = r.wind, ws = Math.hypot(w.x, w.z), wa = Math.atan2(w.x, w.z) - S.aim; // the wind's way relative to your aim
    el.wind.firstChild.style.transform = `rotate(${(-wa * 180) / Math.PI + 180}deg)`;
    el.wind.lastChild.textContent = `${ws.toFixed(1)} m/s · ${Math.round(ws * 3.6)} km/h`;
    const b = S.ball, d = b ? Math.hypot(hole.pin.x - b.x, hole.pin.z - b.z) : 0;
    el.dist.replaceChildren(h("div", {}, `To the pin: ${d < 30 ? d.toFixed(1) : Math.round(d)} m`), read ? h("div", {}, `Plays: ${read.plays} m`) : "", h("div", {}, `Lie: ${LIES[b?.lie] ?? "—"}`));
    const c = CLUB.get(S.club);
    el.club.replaceChildren(c?.name ?? S.club, h("small", {}, c?.id === "P" ? "up to 30 m" : `${c?.carry} m carry`));
    el.shape.textContent = ["Fade", "Straight", "Draw"][S.shape + 1];
    el.spin.textContent = ["Less spin", "Normal spin", "More spin"][S.spin + 1];
    el.swingBtn.disabled = S.busy || r.state !== 0 || !!wait || partnersSwing();
    // (a disabled button takes no pointer events: its native title is what says why)
    el.swingBtn.title = !el.swingBtn.disabled ? "" : wait || (S.busy ? "The ball is still moving" : r.state !== 0 ? "This round is over" : `${r.partner?.name ?? "Your partner"} swings this shot`);
  }
  function caddy(r, id, say) {
    read = r;
    caddyId = id;
    const n = getManifest().npcs?.[id], img = n?.portraits?.talk ?? n?.portraits?.happy;
    const club = CLUB.get(r.club)?.name ?? r.club;
    el.say.replaceChildren(img ? h("img", { src: `/${img}`, alt: "" }) : "", h("p", {}, h("b", {}, `${id[0].toUpperCase()}${id.slice(1)}: `), r.club === "P" ? `Putter. ${r.why}.` : `${club}. ${r.why}.`));
    el.say.hidden = false;
    if (say) el.say.animate?.([{ transform: "scale(1.04)" }, { transform: "scale(1)" }], 250);
  }

  function news(text, s = 2) {
    if (!el.news) return;
    el.news.textContent = text;
    el.news.classList.add("on");
    newsT = s;
  }
  // --- the meter ------------------------------------------------------------------------------------------------------
  const putting = () => state().club === "P";
  /** Teamed, and it's your partner's swing (the server's word, from your last shot or the party's). */
  const partnersSwing = () => {
    const r = state().round;
    return Boolean(r?.partner && r.next && r.next !== r.id);
  };
  const canSwing = () => {
    const S = state();
    return S.round && !S.busy && S.round.state === 0 && !wait && !partnersSwing();
  };
  /** How far the meter at power p sends the ball (level and still), for the label and the ring. */
  const reachOf = (p) => {
    const S = state();
    return reach(S.club, S.ball?.lie === "tee" ? "tee" : S.ball?.lie ?? "fairway", p);
  };
  function setMode(m) {
    mode = m;
    store("send.golf.meter", m);
    meter = { ph: "idle", p: 0, power: 0 };
    swipeCancel();
    labelIdle();
    news(SEE.on ? how() : m === "swipe" ? "Swipe: pull down on the course, push up to hit" : m === "easy" ? "Easy: hold SWING, let go to hit" : "Pro: go · power · accuracy", 2.4);
  }
  /** In VR there's no course to drag on: the club's in your hand, or your arm's pull is the swing, or your trigger is. */
  const how = () => (byHand() ? "Club behind the ball · hold the trigger · swing" : mode === "swipe" && VP.arms === "on" ? "Hold the trigger · pull back · swing through" : mode === "easy" ? "Hold the trigger · let go to hit" : "Trigger: go · power · accuracy");
  function labelIdle() {
    if (!el.mlabel) return;
    el.mode.textContent = `Swing: ${MODE_NAME[mode]}`;
    el.mode.hidden = el.swingBtn.hidden = byHand(); // (the club's in your hand: there's nothing to press)
    el.meter.classList.toggle("pro", mode === "pro" && !byHand());
    el.mlabel.textContent = wait ? `⏳ ${wait}` : SEE.on ? how() : mode === "swipe" ? (coarse() ? "Pull ↓ on the course · push ↑ to hit" : "Drag ↓ on the course · push ↑ to hit") : mode === "easy" ? "Hold SWING · let go to hit" : "SWING: go · power · accuracy";
    el.swingBtn.textContent = wait ? "WAIT" : "SWING";
  }
  for (const ev of ["vr:on", "vr:off"]) addEventListener(ev, () => meter.ph === "idle" && labelIdle());
  onPref(() => SEE.on && meter.ph === "idle" && labelIdle());
  const coarse = () => matchMedia?.("(pointer: coarse)").matches;
  // Easy: hold, and the power climbs (the ring on the course moves out with it); let go and it's hit
  function hold() {
    if (!canSwing() || meter.ph !== "idle") return;
    meter = { ph: "hold", p: 0, power: 0 };
    el.swingBtn.textContent = "LET GO";
  }
  function letGo() {
    if (meter.ph !== "hold") return;
    // past full it gets wild: a hook or a slice, more the further past
    const over = Math.max(0, meter.p - 1), acc = over > 0 ? (Math.random() < 0.5 ? -1 : 1) * (0.6 + over * 25) : 0;
    fire(Math.max(0.1, meter.p), acc);
  }
  // Pro: go, power, then the accuracy window
  function click() {
    if (!canSwing()) return;
    if (meter.ph === "idle") return void (meter = { ph: "up", p: 0, power: 0 });
    if (meter.ph === "up") return void ((meter.power = meter.p), (meter.ph = "down"));
    if (meter.ph === "down") {
      const win = putting() ? 0.08 : 0.035, acc = Math.max(-3, Math.min(3, -meter.p / win));
      fire(meter.power, acc);
    }
  }
  // Swipe: the course is the trackball (main.js passes the press on): pull down, push up through where you started
  /** The pull for full power: a quarter of the screen's height, within reach of a thumb. */
  const swipeFull = () => Math.max(110, Math.min(240, innerHeight * 0.26));
  function swipeStart(x, y, t, { follow = 0, full = swipeFull() } = {}) {
    if (mode !== "swipe" || !canSwing() || meter.ph !== "idle") return false;
    sw = createSwipe({ full, follow, putt: putting() });
    sw.start(x, y, t);
    sw.stick = follow > 0;
    swCur = 0;
    meter = { ph: "back", p: 0, power: 0 };
    el.guide.style.display = sw.stick ? "none" : "";
    el.guide.classList.remove("done", "off", "pure", "ok");
    el.gTrail.setAttribute("points", `${x},${y}`);
    guideAt(x, y, full);
    el.gText.textContent = "";
    return true;
  }
  function guideAt(x, y, full) {
    const m = sw?.marks ?? { x0: x, y0: y };
    const set = (e, a) => Object.entries(a).forEach(([k, v]) => e.setAttribute(k, v));
    set(el.gTrack, { x1: m.x0, y1: m.y0 - 46, x2: m.x0, y2: m.y0 + full * 1.1 });
    set(el.gFull, { x1: m.x0 - 22, y1: m.y0 + full, x2: m.x0 + 22, y2: m.y0 + full });
    set(el.gBall, { x1: m.x0 - 34, y1: m.y0, x2: m.x0 + 34, y2: m.y0 });
    set(el.gDot, { cx: x, cy: y });
    set(el.gText, { x: m.x0 + 30, y: Math.min(y, m.y0 + full * 1.1) + 6 }); // (beside the finger: the foot of a phone's pull can sit under the caddy's card)
  }
  function swipeMove(x, y, t) {
    if (!sw) return;
    const r = sw.move(x, y, t), m = sw.marks, full = swipeFull();
    swCur = Math.max(0, Math.min(1.1, (y - m.y0) / full));
    if (!r) {
      meter.p = sw.back;
      meter.ph = sw.phase === "through" ? "through" : "back";
    }
    if (!sw.stick) {
      const pts = el.gTrail.getAttribute("points").split(" ").slice(-40);
      el.gTrail.setAttribute("points", [...pts, `${Math.round(x)},${Math.round(y)}`].join(" "));
      guideAt(x, y, full);
      if (!r) el.gText.textContent = sw.phase === "through" ? "" : `${putting() ? `${reachOf(meter.p).total.toFixed(1)} m` : `${Math.round(reachOf(meter.p).carry)} m`}${meter.p > 1 ? " · too far!" : ""}`;
    }
    if (r) swipeDone(r);
  }
  function swipeEnd(x, y, t) {
    if (!sw) return null;
    const r = sw.end(x, y, t);
    if (r?.cancel) {
      news("Push up through the ball to hit", 1.6);
      swipeCancel();
    } else if (r) swipeDone(r);
    else swipeCancel();
    return r;
  }
  function swipeCancel() {
    sw = null;
    swCur = 0;
    if (meter.ph === "back" || meter.ph === "through") meter = { ph: "idle", p: 0, power: 0 };
    if (el.guide) el.guide.style.display = "none";
    if (el.mlabel && meter.ph === "idle") labelIdle();
  }
  function swipeDone(r) {
    const stick = sw?.stick;
    sw = null;
    swCur = 0;
    if (!stick) {
      el.guide.classList.add("done", r.pure ? "pure" : Math.abs(r.acc) > 1 ? "off" : "ok");
      el.gText.textContent = r.how;
      setTimeout(() => el.guide.classList.contains("done") && (el.guide.style.display = "none"), 1100);
    }
    fire(r.power, r.acc, r.how);
  }
  function fire(power, acc, said = null) {
    meter.ph = "idle";
    const d = reachOf(power), how = said ?? (mode === "pro" ? (Math.abs(acc) < 0.35 ? "Pure!" : Math.abs(acc) > 1 ? "Mishit!" : acc < 0 ? "Early: left" : "Late: right") : power > 1 ? "Too hard: wild!" : "Clean");
    el.mlabel.textContent = `${Math.round(Math.min(power, 1.1) * 100)}% · ${how}`;
    el.swingBtn.textContent = "SWING";
    onSwing(power, acc);
  }
  function frameMeter(dt) {
    if (!el.fill) return;
    if (meter.ph === "hold") meter.p = Math.min(1.1, meter.p + dt / (putting() ? 1.8 : 1.4));
    else if (meter.ph === "back" || meter.ph === "through") {
      // (the swipe sets the power as you pull: swipeMove)
    } else if (meter.ph === "up") {
      meter.p += dt / (putting() ? 1.4 : 0.85);
      if (meter.p >= 1.1) (meter.p = 1.1), (meter.power = 1.1), (meter.ph = "down");
    } else if (meter.ph === "down") {
      meter.p -= dt / (putting() ? 1.0 : 0.7);
      if (meter.p < -0.15) fire(meter.power, 3.2); // never pressed in the window: a mishit
    }
    // (took: the swing you just made by hand, beside your caddy's mark for a moment)
    if (took && (took.t -= dt) <= 0 && !state().flight) (took = null), labelIdle();
    const x = (p) => `${12 + 80 * Math.max(-0.15, Math.min(1.1, p))}%`;
    const on = took || meter.ph !== "idle", p = took ? took.p : meter.ph === "down" ? meter.power : meter.p;
    if (on && !took) SEE.hum?.("charge", 0.15 + 0.7 * p, true);
    el.cur.style.left = x(took ? took.p : on ? meter.p : 0);
    el.fill.style.width = on ? `${80 * Math.max(0, Math.min(1.1, p))}%` : "0";
    el.fill.classList.toggle("hot", on && p > 1);
    hide(el.mark, meter.ph !== "down");
    if (meter.ph === "down") el.mark.style.left = x(meter.power);
    // the caddy's mark (the power for how the shot plays), and a tapped target's
    const S = state(), lie = S.ball?.lie === "tee" ? "tee" : S.ball?.lie ?? "fairway";
    const want = read && read.club === S.club ? (S.club === "P" ? read.dist + 0.35 : read.plays) : null;
    hide(el.notch, want == null);
    if (want != null) el.notch.style.left = x(powerFor(S.club, lie, want));
    hide(el.tnotch, !target);
    if (target) el.tnotch.style.left = x(powerFor(S.club, lie, target));
    if (meter.ph === "hold" || meter.ph === "back") {
      const d = reachOf(meter.p);
      el.mlabel.textContent = `${meter.p > 1 ? "Too hard! " : ""}${putting() ? `${d.total.toFixed(1)} m` : `${Math.round(d.carry)} m`} · ${meter.ph === "hold" ? "let go" : SEE.on ? "swing through" : "push ↑ to hit"}`;
    } else if (meter.ph === "through") el.mlabel.textContent = "Through the ball ↑";
    else if (meter.ph === "up") el.mlabel.textContent = "Power…";
    else if (meter.ph === "down") el.mlabel.textContent = "Accuracy: press in the white";
  }
  /** The how-to card: the first time on the course, and the ? button. */
  function coach(force = false) {
    // (the swipe swing is new: everyone sees this card once more, whatever they saw before)
    // (and once more in VR, where your arm is the swing)
    const once = byHand() ? "send.golf.coached.hand" : SEE.on ? "send.golf.coached.vr" : "send.golf.coached.swipe";
    if (!force && store(once)) return;
    if (!force && el.room) return void setTimeout(() => coach(false), 1500); // not over a party's room: once it tees off
    store(once, "1");
    const step = (n, t, d) => h("div.gf-step", {}, h("b", {}, n), h("div", {}, h("strong", {}, t), h("p.gf-dim", {}, d)));
    openModal(
      "🏌️ How to swing",
      h(
        "div.gf-steps",
        {},
        ...(byHand() ? [
        step("1", "Aim", `${keyed("A D")}: turn along the course. The dotted arc is the ball's flight and 🎯 is where it lands; the glowing ⛳ is the pin.`),
        step("2", "Set the club", `The ball is at your feet, the flag on your ${VP.hand === "left" ? "right" : "left"}. Rest the club behind the ball: it fits itself to your height.`),
        step("3", "Swing", `Hold your ${VP.hand} trigger, draw the club back and swing it through the ball. The faster the club, the further it goes; straight through flies straight.`),
        h("p.gf-dim", {}, "Without the trigger it's a practice swing. Your caddy picks the club; squeeze a grip and let go to change it. On the green, a gentle stroke rolls it. Rather press? ☰, VR view, Use your arms: Off."),
        ] : SEE.on && !(mode === "swipe" && VP.arms === "on") ? [
        step("1", "Aim", `${keyed("A D")}: turn along the course. The dotted arc is the ball's flight and 🎯 is where it lands; the glowing ⛳ is the pin.`),
        step("2", "Swing", mode === "easy" ? `Hold your ${VP.hand} trigger and the power climbs: 🎯 moves out with it. Let go to hit.` : `Press your ${VP.hand} trigger to start, and again at the power you want: the caddy's 🧢 mark on the meter is the right distance.`),
        ...(mode === "easy" ? [] : [step("3", "Hit it straight", "Press once more as the meter comes back to its line. Early or late, it hooks or slices.")]),
        h("p.gf-dim", {}, "Your caddy picks the club; squeeze a grip and let go to change it. Rather swing your arm? ☰, VR view, Use your arms: On, and Swing: Swipe."),
        ] : SEE.on ? [
        step("1", "Aim", `${keyed("A D")}: turn along the course. The dotted arc is the ball's flight and 🎯 is where it lands; the glowing ⛳ is the pin.`),
        step("2", "Pull back", `Hold your ${VP.hand} trigger and draw your hand back like a club: the further you draw it, the further the ball goes. 🎯 moves out as you go.`),
        step("3", "Swing through", "Swing your hand forward past where you started. Straight flies straight; a slow swing comes up short. The ball is on your right side, the flag to your left."),
        h("p.gf-dim", {}, "Your caddy picks the club; squeeze a grip and let go to change it. On the green, draw back a little for a short putt. Arms tired? ☰, VR view, Use your arms: Off, and it's the button swing."),
        ] : [
        step("1", "Aim", "Drag sideways on the course to turn, or tap the spot you want (◀ ⛳ ▶ and the arrow keys work too). The dotted arc is the ball's flight and 🎯 is where it lands; the glowing ⛳ is the pin."),
        step("2", "Pull back", "Press on the course and pull down: the further you pull, the further it goes. 🎯 moves out as you pull; the caddy's 🧢 mark on the meter is the right distance."),
        step("3", "Push through", "Push straight up past where you pressed. Straight up flies straight; drifting left hooks it, right slices it; a slow push comes up short."),
        h("p.gf-dim", {}, "Your caddy picks the club; ‹ › changes it. On the green, pull back a little for a short putt. Rather press a button? Swing: Easy is hold and let go (Space works in both); Swing: Pro is the three presses."),
        ]),
        h("button.gf-btn.primary", { type: "button", "data-tip": "Close this and start playing", onclick: closeModal }, "Got it"),
      ),
    );
  }

  // --- the scorecard, the map, the board ------------------------------------------------------------------------------
  // a window over the round (engine/focus.js): focus goes in, Tab stays in, the round behind is inert, focus comes back
  function closeModal() {
    modal?.remove();
    modal = null;
    modalFree?.();
    modalFree = null;
  }
  function openModal(title, body) {
    closeModal();
    const close = h("button.gf-btn.sm", { type: "button", onclick: closeModal, "data-tip": "Close this window (Esc)", "aria-label": "Close (Esc)" }, "✕");
    modal = h("div.gf-modal", { role: "dialog", "aria-modal": "true", "aria-label": title, onclick: (e) => e.target === modal && closeModal() }, h("div.gf-modal-card.gf-panel", {}, h("div.gf-row", { style: "justify-content:space-between" }, h("h2.gf-title", {}, title), close), body));
    root.append(modal);
    modalFree = trapFocus(modal, { initial: ".gf-btn.primary", onEscape: closeModal, keep: ".gf-toast" });
  }
  /** The scorecard: opened by its button or Tab (no mode), shown at the round's end (true), redrawn after a shot if it's open ("refresh"). */
  function card(mode) {
    const S = state(), r = S.round, final = mode === true || (mode === "refresh" && modal?.dataset.final === "1"), side = r?.lead ?? r?.id;
    if (!r || (mode === "refresh" && modal?.dataset.kind !== "card")) return;
    const rows = [{ name: "Par", scores: C.holes.map((x) => x.par) }, { name: "You", scores: r.scores, me: true }, ...(S.group?.members ?? []).filter((m) => m.id !== side).map((m) => ({ name: m.label ?? m.name, scores: m.scores }))];
    const half = (from) => h(
      "table.gf-card",
      {},
      h("tr", {}, h("th", {}, "Hole"), ...C.holes.slice(from, Math.min(from + 9, r.holes)).map((x) => h("th", {}, x.n)), h("th", {}, from ? "In" : "Out")),
      ...rows.map((row) => h("tr", {}, h("th", {}, row.name), ...C.holes.slice(from, Math.min(from + 9, r.holes)).map((x, k) => {
        const v = row.scores[from + k];
        const cls = row.name === "Par" || v == null ? "" : v < x.par ? "under" : v > x.par ? "over" : "";
        return h(`td${cls ? `.${cls}` : ""}`, {}, v ?? "");
      }), h("td", {}, row.scores.slice(from, Math.min(from + 9, r.holes)).reduce((a, v) => a + (v ?? 0), 0) || ""))),
    );
    const total = r.scores.reduce((a, v) => a + v, 0);
    const G = S.group, names = (ids) => G.standings.filter((x) => ids.includes(x.id)).map((x) => (x.id === side ? "You" : x.name));
    const won = G?.result?.done ? names(G.result.winners) : null;
    const party = G?.standings?.length > 1
      ? h(
          "div.gf-box",
          {},
          h("h2", {}, won ? (won.length > 1 ? `🏆 A tie: ${won.join(" and ")}` : `🏆 ${won[0]} ${won[0] === "You" ? "win" : "wins"}!`) : `👥 Party ${G.code}: the standings`),
          h("ol.gf-board", {}, G.standings.map((x) => h("li", {}, `${x.id === side ? "You" : x.name} · ${x.strokes} (${rel(x.par)})${x.done ? "" : ` · thru ${x.thru}`}`))),
          !won && r.state === 1 ? h("p.gf-dim", {}, "Waiting for the others to finish…") : "",
        )
      : "";
    const body = h("div", {}, party, h("div.gf-scroll", {}, half(0), r.holes > 9 ? half(9) : ""), h("p.gf-dim", {}, r.state === 1 ? `Round over: ${total} (${rel(r.par)}). ${r.holes < 18 ? "Only full rounds go on the board." : r.account ? "Your score is on the board if it's your best." : "Sign in with a Send ID to post scores."}` : `${total} through ${r.scores.length} (${rel(r.par)})`), final && !cupHere() ? h("div.gf-row", {}, h("button.gf-btn.primary", { type: "button", "data-tip": "Play another round", onclick: () => (window.SendyPad?.hop(), location.reload()) }, "Play again"), h("a.gf-btn", { href: "/world", "data-tip": "Leave golf and go back to Sendy Universe" }, "← Back to the Universe")) : "");
    openModal("📋 Scorecard", body);
    modal.dataset.kind = "card";
    modal.dataset.final = final ? "1" : "";
  }
  const mapCache = new Map(); // the ground by hole and size, the last two kept
  function map() {
    const S = state(), hole = C.holes[S.round.hole], cv = h("canvas.gf-map", { width: "520", height: "624" });
    const xs = hole.line.map((p) => p.x), zs = hole.line.map((p) => p.z);
    const x0 = Math.min(...xs) - 55, x1 = Math.max(...xs) + 55, z0 = Math.min(...zs) - 30, z1 = Math.max(...zs) + 30;
    const k = Math.min(520 / (x1 - x0), 624 / (z1 - z0)), X = (x) => (x - x0) * k, Z = (z) => (hole.north ? (z - z0) * k : (z1 - z) * k);
    const col = { tee: [87, 181, 72], fairway: [78, 166, 64], first: [67, 153, 58], rough: [58, 133, 49], deep: [47, 111, 40], green: [98, 199, 90], fringe: [86, 185, 78], bunker: [228, 208, 156], water: [47, 123, 184], ob: [40, 70, 40] };
    openModal(`🗺️ ${hole.title}`, h("div", {}, cv, h("p.gf-dim", {}, "Rings every 50 m from your ball; the dashed line is your aim; the white dot the pin.")));
    crisp(cv, () => {
      // drawn in a 520 × 624 picture's units, at the dots it's shown with
      const g = cv.getContext("2d"), W = cv.width, H = cv.height, u = W / 520, key = `${hole.n}:${W}x${H}`;
      let img = mapCache.get(key);
      if (!img) {
        img = g.createImageData(W, H);
        paintPatches(img.data, W, H, (i, j) => {
          const x = x0 + (i + 0.5) / u / k, z = hole.north ? z0 + (j + 0.5) / u / k : z1 - (j + 0.5) / u / k;
          return col[C.lieAt(x, z)] ?? col.deep;
        });
        if (mapCache.size > 1) mapCache.delete(mapCache.keys().next().value);
        mapCache.set(key, img);
      }
      g.putImageData(img, 0, 0);
      g.setTransform(u, 0, 0, u, 0, 0);
      drawOver(g);
    });
    function drawOver(g) {
    g.fillStyle = "#1e4d1a";
    for (const t of C.treesNear((x0 + x1) / 2, (z0 + z1) / 2, Math.max(x1 - x0, z1 - z0))) g.beginPath(), g.arc(X(t.x), Z(t.z), t.cr * k, 0, 7), g.fill();
    const b = S.ball;
    g.strokeStyle = "rgba(255,255,255,0.8)";
    g.setLineDash([6, 5]);
    g.beginPath();
    g.moveTo(X(b.x), Z(b.z));
    g.lineTo(X(b.x + Math.sin(S.aim) * 250), Z(b.z + Math.cos(S.aim) * 250));
    g.stroke();
    g.setLineDash([]);
    g.strokeStyle = "rgba(255,255,255,0.35)";
    for (let r = 50; r < 600; r += 50) g.beginPath(), g.arc(X(b.x), Z(b.z), r * k, 0, 7), g.stroke();
    g.fillStyle = "#ffffff";
    g.beginPath(), g.arc(X(b.x), Z(b.z), 5, 0, 7), g.fill();
    g.fillStyle = "#f4f6f0";
    g.beginPath(), g.arc(X(hole.pin.x), Z(hole.pin.z), 5, 0, 7), g.fill();
    }
  }
  /** The board: each Send ID's best full 18, today, this week or all time (results/rank.js SPANS). */
  async function boardModal(span = "all") {
    const B = await board(span).catch(() => ({}));
    const par = B.course?.par ?? 72;
    const tabs = h("div.gf-row", { role: "group", "aria-label": "Which board" }, SPANS.map((t) => h(`button.gf-btn.sm${span === t.id ? ".primary" : ""}`, { type: "button", "data-tip": `The best rounds ${t.id === "all" ? "of all time" : t.id === "week" ? "this week (from Monday, UTC)" : "today (UTC)"}`, "aria-pressed": String(span === t.id), onclick: () => boardModal(t.id) }, t.name)));
    openModal("🏆 Send Golf's best rounds", h("div", {}, tabs, (B.board ?? []).length ? h("ol.gf-board", {}, (B.board ?? []).map((r) => h("li", {}, `${r.name} · ${r.best} (${rel(r.best - par)}) · ${r.rounds} round${r.rounds > 1 ? "s" : ""}`))) : h("p.gf-dim", {}, span === "all" ? "No full rounds yet." : `No full rounds ${span === "today" ? "today" : "this week"} yet.`)));
  }
  function toastNow(text) {
    if (!el.toast) return;
    el.toast.textContent = text;
    el.toast.hidden = false;
    toastT = 3;
  }
  /** A little Sendling in a party colour, for the room's list. */
  const sendling = (color) => {
    const sp = document.createElement("span");
    sp.className = "gf-sendling";
    sp.innerHTML = `<svg viewBox="0 0 40 46" width="36" height="42" aria-hidden="true"><ellipse cx="20" cy="27" rx="15" ry="18" fill="${color}"/><ellipse cx="14" cy="23" rx="4" ry="5" fill="#fff"/><ellipse cx="26" cy="23" rx="4" ry="5" fill="#fff"/><circle cx="15" cy="24" r="2" fill="#101a06"/><circle cx="27" cy="24" r="2" fill="#101a06"/><path d="M14 33q6 5 12 0" stroke="#101a06" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`;
    return sp;
  };
  /** The party's room before the round: who's in (live, as they join and leave), each one's Ready, the code to share.
   *  The server starts the round when everyone there is ready. */
  function room(g, me, colors, { stk, ready, anyway = null, onReady, onAnyway, onLeave, onTeam, onLock }) {
    if (!el.room) {
      el.roomLock = h("span.gf-lock-at");
      el.roomList = h("ul.gf-room");
      el.roomReady = h("button.gf-btn.primary.gf-ready", { type: "button", "data-tip": "Tell the party you are ready to play", onclick: () => el.roomReady.act?.() });
      el.roomAnyway = h("button.gf-btn", { type: "button", hidden: "", "data-tip": "Start the round without the players who are not ready", onclick: () => el.roomAnyway.act?.() }, "▶ Start without them");
      el.roomSay = h("p.gf-dim", { "aria-live": "polite" });
      el.roomStake = h("div");
      el.roomIn = h("span.gf-lockin");
      el.roomNote = h("p.gf-dim");
      // a head with the code, the sides in a pane that scrolls inside itself, and a foot with Ready in view
      el.room = lobbyCard({
        id: "golf.room",
        head: [
          h("div.gf-row", {}, h("h1.gf-title", {}, "👥 Your party"), h("span.gf-code-big", { "aria-label": `Party code ${g.code.split("").join(" ")}` }, g.code), h("button.gf-btn.sm", { type: "button", "data-tip": "Copy the code to send to your Frens", onclick: () => copyCode(g.code, (t) => (el.roomNote.textContent = t)) }, "📋 Copy code"), inviteButton(g.code, { className: "gf-btn sm", label: "📨 Invite" }), el.roomLock),
          el.roomNote,
          h("p.gf-dim", {}, `${holesOf(g.holes, "All 18 holes")}, scores kept against each other. Frens join with the code. The round starts when everyone here is ready.`),
          h("details.gf-fold", {}, h("summary", { "data-tip": "Show how a party round works" }, "How a party round works"), h("p.gf-dim", {}, "Up to eight play on four sides; past four, teams of two share a ball and take turns swinging it. The round starts when everyone here taps Ready (or after a wait, without whoever isn't), then sides take turns: the farthest from the pin plays first. Anyone can join while it plays, and come back to their own round if they leave.")),
        ],
        panes: [{ id: "sides", label: "👥 Players", kids: [el.roomStake, el.roomList] }],
        foot: [el.roomSay, el.roomIn, el.roomReady, el.roomAnyway, h("button.gf-btn", { type: "button", "data-tip": "Leave the party and go back to the lobby", onclick: () => onLeave() }, "Leave party")],
      });
      root.append(el.room);
      takeFocus(el.room, { main: true }); // (you pressed Start a party or Join: the keyboard goes on to Ready)
    }
    if (g.stake && g.stake.kind !== "free") anyway = null; // (playing for something: everyone locks in first)
    el.roomReady.act = onReady;
    el.roomReady.textContent = g.started ? "⛳ Tee off and play along" : ready ? "✓ Ready · tap to undo" : "✋ I'm ready";
    el.roomAnyway.act = onAnyway;
    el.roomAnyway.hidden = !(anyway === 0 && onAnyway);
    el.roomReady.setAttribute("aria-pressed", String(ready));
    // the sides, each a player or a team of two: Sendlings, names, each one's Ready; Team up / Go solo
    const on = g.people.filter((p) => p.state !== 2), sides = on.filter((p) => !p.team), meP = on.find((p) => p.id === me), led = on.some((p) => p.team === me);
    const state1 = (p) => (p.ready ? "✓ Ready" : p.here ? "Not ready yet" : "Gone quiet");
    // what it plays for (party/stakes.js): the box, and locking in before Ready counts
    const stake = { stake: g.stake, stakes: g.stakes, host: g.host === me, guest: !meP?.sendId, blocked: false, inn: Boolean(meP?.locked), lockers: on.filter((p) => p.locked).length, code: g.code };
    const box = g.started ? null : stk?.box(stake), lockIn = g.started ? null : stk?.button(stake);
    if (el.roomStake.firstChild !== box) el.roomStake.replaceChildren(...(box ? [box] : []));
    keepFocus(el.roomIn, () => el.roomIn.replaceChildren(...(lockIn ? [lockIn] : [])));
    el.roomReady.hidden = Boolean(lockIn);
    // the party's lock (the host's toggle; "Locked" for everyone else): engine/lobbycard.js lockOf
    keepFocus(el.roomLock, () => el.roomLock.replaceChildren(lockOf({ locked: g.locked, host: g.host === me, onLock }) ?? ""));
    // (redrawn on every poll: the keyboard stays on the button it was on)
    const backToList = holdFocus(el.roomList);
    el.roomList.replaceChildren(
      ...sides.map((sd, k) => {
        const mate = on.find((p) => p.team === sd.id), who = mate ? [sd, mate] : [sd];
        const canTeam = !mate && sd.id !== me && !led && meP?.team !== sd.id;
        return h(
          "li",
          {},
          ...who.map(() => sendling(colors[k % colors.length])),
          h("span.gf-room-name", {}, who.map((p) => (p.id === me ? `${p.name} (you)` : p.name)).join(" & ")),
          h(`span.gf-room-state${who.every((p) => p.ready) ? ".ok" : ""}`, {}, who.map(state1).join(" · ")),
          canTeam && onTeam ? h("button.gf-btn.sm", { type: "button", "data-tip": "Share a ball with this player and take turns", onclick: () => onTeam(sd.id) }, "Team up") : "",
          meP?.team === sd.id && sides.length < 4 && onTeam ? h("button.gf-btn.sm", { type: "button", "data-tip": "Stop sharing a ball and play on your own", onclick: () => onTeam(0) }, "Go solo") : "",
        );
      }),
    );
    backToList();
    const waiting = on.filter((m) => !m.ready && m.here).map((m) => (m.id === me ? "you" : m.name));
    el.roomSay.textContent = `${on.length} of 8 players · ${sides.length} of 4 sides. ` + (g.started ? "The party has teed off: tap Tee off to join it on the course." : sides.length < 2 && stk?.staked(stake) ? `It takes two sides: ${on.length < 2 ? "share the code with Frens." : "one of you goes solo, or another Fren joins."}` : on.length < 2 && !ready ? "Share the code with Frens, or tap Ready to play on your own." : waiting.length ? `Waiting for ${waiting.join(", ")} to be ready.${anyway > 0 ? ` You can start without them in ${Math.ceil(anyway / 1000)} s.` : anyway === 0 ? " Or start without them." : ""}` : "Everyone's ready: teeing off…");
  }
  function roomOff() {
    el.room?.remove();
    el.room = null;
  }
  /** The party panel: each member's colour, name, hole, score and where their ball is; whose turn it is. */
  /** The party, as it plays: whose turn it is (on the meter and the swing button), and a 👥 button at the top with your
   *  place that opens the standings (nothing over the course while anyone plays). */
  let party = null;
  function group(g, me, colors) {
    if (!el.partyBtn) return;
    party = { g, me, colors };
    const r = state().round;
    const awayNames = g.members.filter((m) => g.away?.includes(m.id)).map((m) => (m.id === me ? "you" : m.label ?? m.name));
    const was = wait;
    // whose swing: the server's word for you (g.turn: it judges your shot the same way), so you're never held up by
    // a party you've fallen behind or one that has gone quiet; your partner's turn as your round has it
    const t = g.turn === undefined ? (g.hole != null && r.hole > g.hole ? { wait: true } : g.away && !g.away.includes(me) ? { turn: awayNames.join(" or "), many: awayNames.length > 1 } : null) : g.turn;
    wait = r.state !== 0 ? "" : t?.wait ? "Waiting for your party to hole out" : t?.turn ? `${t.turn} ${t.many ? "are" : "is"} away: they play first` : r.partner && r.next && r.next !== r.id ? `${r.partner.name} swings this one: you take turns` : "";
    if (was && !wait && r.state === 0) toastNow("Your turn!");
    if (meter.ph === "idle") labelIdle();
    hud();
    const pos = (g.standings ?? []).findIndex((x) => x.id === me), n = (g.standings ?? []).length;
    el.partyBtn.textContent = pos >= 0 && n > 1 ? `👥 ${pos + 1}/${n}` : "👥";
    el.partyBtn.hidden = false;
    if (modal?.dataset.kind === "party") partyModal();
  }
  function partyModal() {
    if (!party) return;
    const { g, me, colors } = party;
    const where = (m) => {
      if (m.state === 1) return `done · ${m.total}`;
      if (m.state === 2) return "left";
      const d = Math.hypot(C.holes[m.hole].pin.x - m.ball.x, C.holes[m.hole].pin.z - m.ball.z);
      return `thru ${m.scores.length} · ${m.ball.lie === "tee" ? "on the tee" : m.ball.lie === "green" ? `${d.toFixed(1)} m putt` : `${Math.round(d)} m to go`}`;
    };
    const rows = g.members
      .map((m, k) => ({ m, k, pos: (g.standings ?? []).findIndex((x) => x.id === m.id) }))
      .sort((a, b) => (a.pos < 0 ? 99 : a.pos) - (b.pos < 0 ? 99 : b.pos))
      .map(({ m, k, pos }) => h("div.gf-mate", {}, h("i", { style: `background:${colors[k % colors.length]}` }), h("span", {}, `${pos >= 0 ? `${pos + 1}. ` : ""}${m.id === me ? (m.partner ? `You (${m.label})` : "You") : m.label ?? m.name} · ${rel(m.par)} · ${where(m)}`), g.away?.includes(m.id) && m.state === 0 ? h("em", {}, " ▶ up") : ""));
    openModal(`👥 Party ${g.code}`, h("div", {}, h("p.gf-dim", {}, `${holesOf(g.holes)}: the standings, to par. ▶ plays next (the farthest from the pin).`), ...rows, h("div.gf-row", {}, h("button.gf-btn.sm", { type: "button", "data-tip": "Copy the code to send to your Frens", onclick: () => copyCode(g.code, toastNow) }, "📋 Copy code"))));
    modal.dataset.kind = "party";
  }

  return {
    lobby,
    lobbyOff,
    hud,
    caddy,
    card,
    group,
    room,
    roomOff,
    /** A pad's A, or a headset's trigger: Easy's hold and let go, else the meter's presses. */
    padDown: () => (mode === "easy" ? hold() : click()),
    padUp: () => mode === "easy" && letGo(),
    /** The pad's gone (its battery, out of range) with its button down or its stick pulled: no swing, start again. */
    padLost() {
      if (sw?.stick) swipeCancel();
      if (meter.ph !== "hold") return;
      meter = { ph: "idle", p: 0, power: 0 };
      el.swingBtn.textContent = "SWING";
      labelIdle();
    },
    clubStep: (d) => onClub(d),
    aimHeld: () => aimTouch,
    news,
    toast(text) {
      toastNow(text);
    },
    key(e) {
      if (e.key === "Escape" && modal) return closeModal();
      if (!state().round) return;
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        if (!e.repeat) mode === "pro" ? click() : hold();
      }
      else if (e.key === "q" || e.key === "[") onClub(-1);
      else if (e.key === "e" || e.key === "]") onClub(1);
      else if (e.key === "c") onCaddy();
      else if (e.key === "s") onShape();
      else if (e.key === "d") onSpin();
      else if (e.key === "m") map();
      else if (e.key === "p") onAimPin?.();
      else if (e.key === "Tab" && !document.querySelector(".vr-card")) e.preventDefault(), modal ? closeModal() : card(); // (on the VR view's card Tab goes from button to button)
    },
    keyUp(e) {
      if ((e.key === " " || e.key === "Enter") && mode !== "pro") letGo();
    },
    /** The meter now: { phase, power } (main.js: the backswing and the ring). */
    meterNow: () => ({ phase: meter.ph, power: meter.ph === "down" ? meter.power : meter.p, mode, club: sw ? swCur : null }),
    /** The swipe swing (main.js passes on a press that pulls down on the course, and the gamepad's right stick). */
    swipeStart,
    swipeMove,
    swipeEnd,
    swipeCancel,
    get swiping() {
      return Boolean(sw);
    },
    get swipeMode() {
      return mode === "swipe";
    },
    /** By hand (VR, hands.js): is the ball yours to hit now; it's away; a swing without the trigger, and what it would have done. */
    get ready() {
      return Boolean(canSwing());
    },
    struck(r) {
      meter = { ph: "idle", p: 0, power: 0 };
      took = { p: r.power, t: 2.6 };
      if (el.mlabel) el.mlabel.textContent = `${Math.round(r.power * 100)}% · ${r.how}`;
      news(r.how, 1.4);
    },
    tried(r) {
      const goes = (p) => reachOf(p)[putting() ? "total" : "carry"], m = (n) => (putting() ? `${n.toFixed(1)} m` : `${Math.round(n)} m`), want = read && read.club === state().club ? (putting() ? read.dist : read.plays) : null;
      took = { p: r.power, t: 3.2 };
      news(`Practice: ${m(goes(r.power))}${want ? `, it needs ${want > goes(1) ? "a full swing" : m(want)}` : ""}`, 2.6);
      if (el.mlabel) el.mlabel.textContent = `${m(goes(r.power))} · ${r.how}`;
      if (tries++ < 2) toastNow(`Hold your ${VP.hand} trigger to hit the ball`);
    },
    /** A spot tapped on the course: its distance (the meter's tap mark), or null. */
    setTarget(d) {
      target = d;
    },
    coach,
    frame(dt) {
      frameMeter(dt);
      if (newsT > 0 && (newsT -= dt) <= 0) el.news?.classList.remove("on");
      if (toastT > 0 && (toastT -= dt) <= 0 && el.toast) el.toast.hidden = true;
    },
  };
}
