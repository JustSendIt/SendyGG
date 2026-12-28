// The NPC dialogue box: a JRPG text box over the world. The NPC's portrait
// (neutral, happy, talk: its mouth moves while the words come), its name, a
// typewriter with chiptune blips in a voice of its own, the conversation so far,
// and a field to answer in. Replies stream from POST /api/rh/npc/<id>/talk as
// Server-Sent Events ({d} words, {reset} "clear what was shown", {done, mood,
// brain}). A small badge says honestly which brain answered. "What I remember
// about you" lists the NPC's notes on you, with Forget (GET / DELETE /memory).
// Limits come back in words. Walk away, press Esc or ✕ to close.
//
// It is not a `.dlg` (that would freeze you in place): you can walk off, and
// the world hands Esc to it while it is open (`.meta-talk.open`).
//
// A land's NPC (npcs.json home.land: a Sendling dressed for its work) has no portrait of its own: the Sendling's,
// turned to its colours. It greets you as the land's, and its brain answers from the land's own knowledge.
import { NET } from "../../chain.js";
import { did } from "../../engine/did.js";
import { SEE } from "../../vr/see.js";
import { SIGN_UP_LABEL, SIGN_UP_TIP } from "../../engine/guest-words.js";
import { SFX, audioCore } from "../../sfx.js";
import { getManifest } from "../assets.js";

const MAX_Q = 500; // the server's limit (meta/npc/routes.mjs QUESTION_MAX)
const LEAVE = 6; // metres: walk this far from the NPC and the box closes
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const button = (cls, html, tip, onclick) => {
  const b = el("button", cls);
  b.type = "button";
  b.innerHTML = html;
  b.setAttribute("data-tip", tip);
  b.setAttribute("aria-label", tip);
  b.addEventListener("click", onclick);
  return b;
};
const hash01 = (s) => {
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) / 4294967295;
};
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const fill = (node, ...kids) => node.replaceChildren(...kids.filter(Boolean));

/** A chiptune blip in the NPC's voice: a square wave whose pitch is the NPC's own. */
function blip(base) {
  if (!SFX.on || document.hidden || document.documentElement.classList.contains("motion-off")) return;
  const core = audioCore();
  if (!core) return;
  try {
    const { ctx, sfx } = core;
    const t = ctx.currentTime + 0.004;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "square";
    o.frequency.setValueAtTime(base * (0.94 + Math.random() * 0.12), t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.022, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    o.connect(g);
    g.connect(sfx);
    o.start(t);
    o.stop(t + 0.06);
  } catch {}
}

export function createTalk({ meta, npcs, who, toIdOffice }) {
  const histories = new Map(); // npc id -> [{ who: "you" | "npc", text }] (this visit to the world)
  const S = { n: null, abort: null, queue: "", shown: "", streaming: false, typing: 0, flap: 0, mood: "neutral", brain: null, voice: 520 };

  // --- the box ----------------------------------------------------------------------------------------
  const box = el("section", "meta-talk");
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "false");
  box.hidden = true;
  const portrait = el("div", "meta-talk-portrait");
  const img = el("img");
  img.alt = "";
  img.decoding = "async";
  portrait.append(img);
  const nameEl = el("b", "meta-talk-name");
  const titleEl = el("small", "meta-talk-title");
  const badge = el("span", "meta-talk-brain");
  const memBtn = button("meta-talk-tool", `<span aria-hidden="true">🧠</span><span class="meta-talk-tool-txt"> What I remember</span>`, "What this NPC remembers about you", () => toggleMemory());
  const closeBtn = button("meta-talk-x", "✕", "Close (Esc)", () => close());
  const head = el("header", "meta-talk-head");
  const names = el("div", "meta-talk-names");
  names.append(nameEl, titleEl);
  head.append(names, badge, memBtn, closeBtn);
  const hist = el("div", "meta-talk-hist");
  hist.setAttribute("aria-label", "The conversation so far");
  const text = el("p", "meta-talk-text");
  text.setAttribute("aria-live", "polite");
  const cursor = el("span", "meta-talk-more", "▼");
  cursor.setAttribute("aria-hidden", "true");
  const form = el("form", "meta-talk-ask");
  const input = el("input", "meta-talk-input");
  input.type = "text";
  input.maxLength = MAX_Q;
  input.autocomplete = "off";
  input.enterKeyHint = "send";
  const count = el("small", "meta-talk-count");
  const say = el("button", "meta-talk-say");
  say.type = "submit";
  say.innerHTML = `Say <span aria-hidden="true">▶</span>`;
  say.setAttribute("data-tip", "Say it (Enter)");
  form.append(input, count, say);
  const note = el("p", "meta-talk-note");
  note.hidden = true;
  const mem = el("div", "meta-talk-mem");
  mem.hidden = true;
  const main = el("div", "meta-talk-main");
  main.append(head, hist, text, mem, form, note);
  box.append(portrait, main);
  document.body.append(box);

  // the box stays above the on-screen keyboard (the visual viewport says where it ends) and the phone's
  // bottom dock, and below the HUD: its bottom and its height are worked out here, in layout pixels
  const vv = window.visualViewport;
  const fitKeyboard = () => {
    const kb = vv ? Math.max(0, innerHeight - vv.height - vv.offsetTop) : 0;
    const dock = document.querySelector(".hud-menu");
    const dockH = dock && getComputedStyle(dock).position === "fixed" ? dock.getBoundingClientRect().height : 0;
    const bottom = kb > 40 ? kb + 6 : dockH ? dockH + 8 : 16;
    const top = Math.max(0, document.querySelector(".hud")?.getBoundingClientRect().bottom ?? 68) + 10 + (innerWidth <= 560 ? 52 : 0); // a phone's portrait sits on the box's top edge
    box.style.setProperty("--talk-bottom", `${Math.round(bottom)}px`);
    box.style.setProperty("--talk-max", `${Math.max(220, Math.round(innerHeight - bottom - top))}px`);
  };
  vv?.addEventListener("resize", fitKeyboard);
  vv?.addEventListener("scroll", fitKeyboard);
  addEventListener("resize", fitKeyboard);
  fitKeyboard();

  // --- portraits ------------------------------------------------------------------------------------
  const faces = (id) => {
    const p = getManifest().npcs?.[id]?.portraits ?? {};
    const f = (k) => `/${(p[k] ?? `img/meta/portraits/${id}-${k}.png`).replace(/^\//, "")}`;
    return { neutral: f("neutral"), happy: f("happy"), talk: f("talk") };
  };
  /** A land NPC's portrait: the Sendling's, its lime turned to the NPC's own colour (its dress's primary). */
  const LIME_HUE = 84; // (the Sendling portrait's body, #9ee81f)
  function tintFor(n) {
    const c = n.dress?.colors?.primary;
    const m = /^#?([0-9a-f]{6})$/i.exec(c ?? "");
    if (!n.home?.land || !m) return "";
    const v = parseInt(m[1], 16), r = (v >> 16) / 255, g = ((v >> 8) & 255) / 255, b = (v & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    // the hue turned, the saturation and the brightness brought to the colour's own (the lime is very bright: a deep
    // violet comes out pale unless it's darkened by how much less light it gives)
    const sat = max ? d / max : 0, luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return `hue-rotate(${Math.round(h * 60 - LIME_HUE)}deg) saturate(${Math.max(0.4, Math.min(1.8, sat * 1.8)).toFixed(2)}) brightness(${Math.max(0.5, Math.min(1.15, Math.sqrt(luma / 0.79))).toFixed(2)}) drop-shadow(0 6px 8px rgba(0, 0, 0, 0.45))`;
  }
  function face(k) {
    if (!S.n) return;
    const src = S.faces[k] ?? S.faces.neutral;
    if (img.dataset.k !== k) {
      img.src = src;
      img.dataset.k = k;
      portrait.dataset.mood = k;
    }
  }

  // --- the typewriter -------------------------------------------------------------------------------
  function tick() {
    if (!S.n) return;
    if (S.queue.length) {
      // faster when a lot is waiting, so a long reply never lags far behind the stream
      const n = Math.max(1, Math.min(8, Math.round(S.queue.length / 40) + 1));
      const add = S.queue.slice(0, n);
      S.queue = S.queue.slice(n);
      S.shown += add;
      text.firstChild.textContent = S.shown;
      if (/\S/.test(add) && ++S.typing % 2 === 0) blip(S.voice);
      if (performance.now() - S.flap > 110) {
        S.flap = performance.now();
        face(img.dataset.k === "talk" ? "neutral" : "talk");
      }
      npcs.setSpeaking(S.n.id, true);
    } else if (!S.streaming) {
      face(S.mood === "happy" ? "happy" : "neutral");
      npcs.setSpeaking(S.n.id, false);
      cursor.hidden = false;
      clearInterval(S.timer);
      S.timer = 0;
      if (S.pendingDone) {
        S.pendingDone();
        S.pendingDone = null;
      }
    }
  }
  function startTyping() {
    cursor.hidden = true;
    if (!S.timer) S.timer = setInterval(tick, 28);
  }
  /** Shows a whole line at once (a click on the text skips the typing). */
  function skip() {
    if (!S.queue) return;
    S.shown += S.queue;
    S.queue = "";
    text.firstChild.textContent = S.shown;
  }
  text.append(document.createTextNode(""), cursor);
  text.addEventListener("click", skip);

  function speak(line, mood = "neutral") {
    S.shown = "";
    S.queue = line;
    S.mood = mood;
    text.firstChild.textContent = "";
    startTyping();
  }

  // --- the conversation so far ----------------------------------------------------------------------
  /** The lines before the one in the text box (skipLast: the last line is the reply being shown there). */
  function drawHist(skipLast = true) {
    const h = histories.get(S.n.id) ?? [];
    const rows = skipLast ? h.slice(0, -1) : h;
    hist.replaceChildren(
      ...rows.map((x) => {
        const p = el("p", `meta-talk-line is-${x.who}`);
        p.append(el("b", null, x.who === "you" ? "You" : S.n.name), " ", x.text);
        return p;
      }),
    );
    hist.hidden = !rows.length;
    hist.scrollTop = hist.scrollHeight;
  }
  const remember = (whoSaid, line) => {
    const h = histories.get(S.n.id) ?? [];
    h.push({ who: whoSaid, text: line });
    while (h.length > 24) h.shift();
    histories.set(S.n.id, h);
  };

  function setBadge(brain) {
    S.brain = brain;
    const claude = brain === "claude";
    badge.className = `meta-talk-brain is-${claude ? "claude" : "offline"}`;
    badge.textContent = claude ? "Claude brain" : "offline brain";
    badge.setAttribute("data-tip", claude ? "Answers come from Claude, with what this NPC knows about the platform" : who().guest ? "Guests get the offline brain: the guidebook version, from the platform's own docs" : "The offline brain: answers from the platform's own docs, no model call");
  }
  function setNote(msg, kind = "warn") {
    note.textContent = msg ?? "";
    note.hidden = !msg;
    note.dataset.kind = kind;
  }

  // --- asking -----------------------------------------------------------------------------------------
  async function ask(q) {
    const n = S.n;
    if (!n || S.streaming) return;
    setNote(null);
    remember("you", q);
    drawHist(false);
    S.streaming = true;
    say.disabled = true;
    input.value = "";
    count.textContent = "";
    speak("", "talk");
    text.classList.add("is-thinking");
    const abort = (S.abort = new AbortController());
    let got = "";
    let done = null;
    try {
      const res = await fetch(`/api/rh/npc/${n.id}/talk${NET.q}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: q }), credentials: "same-origin", signal: abort.signal });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw Object.assign(new Error(j.error ?? `HTTP ${res.status}`), { status: res.status });
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        buf += dec.decode(value, { stream: true });
        let at;
        while ((at = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, at);
          buf = buf.slice(at + 2);
          for (const line of chunk.split("\n")) {
            if (!line.startsWith("data:")) continue;
            let ev;
            try {
              ev = JSON.parse(line.slice(5).trim());
            } catch {
              continue;
            }
            if (S.n !== n) return;
            if (ev.reset) {
              got = "";
              S.shown = "";
              S.queue = "";
              text.firstChild.textContent = "";
            }
            if (typeof ev.d === "string") {
              text.classList.remove("is-thinking");
              got += ev.d;
              S.queue += ev.d;
              startTyping();
            }
            if (ev.done) done = ev;
          }
        }
      }
    } catch (e) {
      if (abort.signal.aborted || S.n !== n) return;
      text.classList.remove("is-thinking");
      const msg =
        e.status === 429
          ? `${cap(e.message)}. You can ask about 12 things a minute.`
          : e.status === 409
            ? "You're already talking to someone (maybe in another window): finish that first."
            : e.status === 400
              ? `${cap(e.message)}.`
              : e.status
                ? `${n.name} couldn't answer just now (${e.message}). Try again in a moment.`
                : "The line dropped before the answer came. Try again in a moment.";
      setNote(msg);
      S.streaming = false;
      say.disabled = false;
      S.queue = "";
      speak(e.status === 429 ? "Phew, one thing at a time! Give me a moment." : "Hmm, I lost my train of thought. Ask me again?", "neutral");
      histories.get(n.id)?.pop(); // the question didn't land
      drawHist(false);
      return;
    } finally {
      if (S.abort === abort) S.abort = null;
    }
    if (S.n !== n) return;
    text.classList.remove("is-thinking");
    S.streaming = false;
    say.disabled = false;
    const mood = done?.mood ?? "neutral";
    S.mood = mood;
    if (done?.brain) setBadge(done.brain);
    if (got) remember("npc", got.trim());
    startTyping();
    S.pendingDone = () => {
      npcs.mood(n.id, mood);
      drawHist();
    };
  }
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return input.focus();
    if (S.queue) skip();
    ask(q);
  });
  input.addEventListener("input", () => {
    const left = MAX_Q - input.value.length;
    count.textContent = left <= 60 ? String(left) : "";
  });

  // --- what it remembers about you --------------------------------------------------------------------
  async function toggleMemory(force) {
    const on = force ?? mem.hidden;
    mem.hidden = !on;
    memBtn.setAttribute("aria-pressed", String(on));
    if (!on || !S.n) return;
    const n = S.n;
    mem.replaceChildren(el("p", "meta-talk-mem-h", `What ${n.name} remembers about you`), el("p", "meta-talk-dim", "Reading…"));
    const w = who();
    if (!w.account) {
      fill(
        mem,
        el("p", "meta-talk-mem-h", `What ${n.name} remembers about you`),
        el("p", "meta-talk-dim", w.guest && w.hasId ? "Sign in to your Send ID and NPCs can remember what you tell them (and forget it when you ask)." : "Nothing: guests aren't remembered. With a Send ID, NPCs keep short notes about you that you can read here and wipe with one press."),
        // (a guest with no account: the one sign-up; an account with no Send ID yet: the ID Office)
        w.hasId ? null : w.noAccount ? button("meta-talk-cta", SIGN_UP_LABEL, SIGN_UP_TIP, () => (close(), w.signUp())) : button("meta-talk-cta", "⤳ ID Office", "Warp to the ID Office's door, where your Send ID is made", () => (close(), toIdOffice())),
      );
      return;
    }
    try {
      const r = await fetch(`/api/rh/npc/${n.id}/memory${NET.q}`, { credentials: "same-origin" });
      const j = await r.json().catch(() => ({}));
      if (S.n !== n || mem.hidden) return;
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      const notes = j.notes ?? [];
      const list = el("ul", "meta-talk-notes");
      for (const x of notes) list.append(el("li", null, x.text));
      const forget = button("meta-talk-forget", `<span aria-hidden="true">🧽</span> Forget all of it`, `${n.name} forgets every note about you`, async () => {
        forget.disabled = true;
        try {
          const d = await fetch(`/api/rh/npc/${n.id}/memory${NET.q}`, { method: "DELETE", credentials: "same-origin" });
          const k = await d.json().catch(() => ({}));
          if (!d.ok) throw new Error(k.error ?? `HTTP ${d.status}`);
          list.replaceChildren();
          forget.remove();
          mem.append(el("p", "meta-talk-ok", k.forgot ? `Done: ${n.name} forgot ${k.forgot} note${k.forgot === 1 ? "" : "s"} about you.` : `Done: ${n.name} had nothing to forget.`));
        } catch (e) {
          forget.disabled = false;
          mem.append(el("p", "meta-talk-err", `That didn't work (${e.message}). Try again.`));
        }
      });
      fill(
        mem,
        el("p", "meta-talk-mem-h", `What ${n.name} remembers about you`),
        notes.length ? list : el("p", "meta-talk-dim", `Nothing yet. ${n.name} keeps short notes about what you like and how you're doing, never keys or personal details.`),
        notes.length ? forget : null,
        el("p", "meta-talk-dim meta-talk-small", "These notes are the game's own, kept on this server for this NPC only."),
      );
    } catch (e) {
      mem.replaceChildren(el("p", "meta-talk-mem-h", `What ${n.name} remembers about you`), el("p", "meta-talk-err", `Couldn't read it (${e.message}).`));
    }
  }

  // --- the talk camera: you turn to the NPC, the view swings over your shoulder and looks a little down,
  // so the two of you stand above the box (put back as it was when the box closes) ---------------------
  const TALK = { pitch: 0.5, dist: 6.6, side: 0.45 };
  function camIn(n) {
    const p = meta.player.pos;
    const yaw = Math.atan2(n.pos.x - p.x, n.pos.z - p.z);
    meta.snapTo([p.x, p.y, p.z], yaw);
    const cs = meta.cam.state;
    S.cam = { pitch: cs.pitch, dist: cs.dist };
    cs.pitch = TALK.pitch;
    cs.dist = Math.min(cs.dist, TALK.dist);
    meta.cam.face(yaw + Math.PI + TALK.side);
    document.documentElement.classList.add("meta-talking");
  }
  function camOut() {
    document.documentElement.classList.remove("meta-talking");
    const cs = meta.cam.state;
    if (S.cam && cs.pitch === TALK.pitch) cs.pitch = S.cam.pitch; // unless you moved the camera yourself meanwhile
    if (S.cam && cs.dist === Math.min(S.cam.dist, TALK.dist)) cs.dist = S.cam.dist;
    S.cam = null;
  }

  // --- open and close ---------------------------------------------------------------------------------
  function open(n) {
    if (S.n === n) return focusField();
    if (S.n) close(true);
    S.n = n;
    did("talk", n.id); // (a daily quest counts each character once)
    S.faces = faces(n.home?.land ? "sendling" : n.id);
    img.style.filter = tintFor(n);
    S.voice = 320 + hash01(n.id) * 520;
    for (const k of ["neutral", "happy", "talk"]) new Image().src = S.faces[k]; // ready before the mouth moves
    img.dataset.k = "";
    face("neutral");
    nameEl.textContent = n.name;
    titleEl.textContent = n.title ?? "";
    box.setAttribute("aria-label", `Talking with ${n.name}`);
    const w = who();
    setBadge(w.guest ? "offline" : npcs.brain);
    input.placeholder = `Ask ${n.name} something…`;
    input.setAttribute("aria-label", `Ask ${n.name} something`);
    setNote(w.guest ? (w.hasId ? "Sign in to your Send ID for the full brain: guests get the guidebook version." : "Guests get the guidebook version: a Send ID gets the full brain and NPCs that remember you.") : null, "info");
    toggleMemory(false);
    npcs.setTalking(n.id, true);
    camIn(n);
    box.hidden = false;
    fitKeyboard();
    requestAnimationFrame(() => box.classList.add("open"));
    const h = histories.get(n.id) ?? [];
    const last = h[h.length - 1];
    if (last?.who === "npc") {
      // back again: the last thing they said, at once
      S.shown = last.text;
      S.queue = "";
      text.firstChild.textContent = S.shown;
      cursor.hidden = false;
      drawHist(true);
    } else {
      drawHist(false);
      speak(n.home?.land ? `${cap(n.called ?? n.name)} here, ${n.title ?? "at your service"}! Ask me anything about the Sendlands.` : `${n.name} here, ${n.title ?? "at your service"}! Ask me anything about Sendy Universe.`, "happy");
    }
    if (!matchMedia("(pointer: coarse)").matches && !SEE.on) focusField(); // (a headset's keyboard comes up with the focus: only when you pick the box)
  }
  function focusField() {
    setTimeout(() => input.focus({ preventScroll: true }), 30);
  }
  input.addEventListener("focus", () => setTimeout(fitKeyboard, 350)); // after the keyboard has come up
  function close(quiet = false) {
    const n = S.n;
    if (!n) return;
    S.abort?.abort();
    S.abort = null;
    clearInterval(S.timer);
    S.timer = 0;
    S.n = null;
    S.queue = "";
    S.streaming = false;
    S.pendingDone = null;
    say.disabled = false;
    npcs.setTalking(n.id, false);
    npcs.setSpeaking(n.id, false);
    camOut();
    box.classList.remove("open");
    box.hidden = true;
    input.blur();
    if (!quiet) meta.host.focus({ preventScroll: true });
  }
  box.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });
  // Esc with the focus in the world (the world leaves it to an open .meta-talk)
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && S.n && !e.defaultPrevented) {
      e.preventDefault();
      close();
    }
  });

  return {
    open,
    close,
    get openId() {
      return S.n?.id ?? null;
    },
    /** Every frame: walking away closes it. */
    update() {
      const n = S.n;
      if (!n) return;
      const p = meta.player.pos;
      if (Math.hypot(p.x - n.pos.x, p.z - n.pos.z) > LEAVE || !n.e) close();
    },
    els: { box },
  };
}
