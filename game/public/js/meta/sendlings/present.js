// The first Sendling, opened like a present (arrive.js, after a Send ID's first sign-up): a wrapped box bounces in
// with a tag for you, and one tap opens it: it rattles harder and harder as a light builds inside, then the lid bursts
// off in a flash, the view punches in, sparks fly and the sound hits. Out of the light comes the picking: ten mystery
// Sendlings shuffle while a bar follows the real steps (pickplan.js PICK_STEPS: the chain wraps and opens the box, the
// next block rolls the ten and their rarity (1–10), their looks come down, each is built in 3D), they settle one by one
// onto their looks and rarity, and the present picks one for you (its shiniest: the highest rarity) that hops out
// turning. Keep it or tap another; once it's yours, all its stats come up (statcard.js: its rarity rolling 1–10,
// its base Shine, Frenship, every skill), then four short cards say what a Sendling is, how you play together and
// what it needs from you. A slow step says so and a stuck one offers a retry: it never hangs. Skippable at every
// stage, with sound, and laid out for phones.
//
// The gift itself is the diamond's own (contracts/sendlings/SENDLINGS.md): sendlingClaimStarter (once per Send ID,
// for ever), sendlingOpen, the keeper's sendlingSettle (the block after the opening picks the ten), sendlingAdopt.
// Every step is a relayed move with no SEND. A tab closed mid-present leaves the box where it got to: the next arrival
// picks it up from there (launchplan.js arrival), and the 🎁 Toy Box in My Sendling always can.
import { h } from "../../ui.js";
import { SFX } from "../../sfx.js";
import { G } from "../../game.js";
import { rhName } from "../../sendrh/shell.js";
import { turntable } from "../social/wardrobe.js";
import * as C from "./chain.js";
import { bandOf, big, packColors, rarityOfShine, serialOf, settlesNow } from "./data.js";
import { looksData } from "./look.js";
import { createThumbs } from "./thumbs.js";
import { LEARN } from "./launchplan.js";
import { PICK_STEPS, STEP_IDS, pickProgress, presentPick, rollShare, settleRun, shineOfLevel, within } from "./pickplan.js";
import { choiceLevels, statsOf } from "./stats.js";
import { statCard } from "./statcard.js";
import { ELEMENTS } from "./elements.js";
import { num as n, sleep, reducedMotion as still } from "../../helpers.js";

const fmt = (v) => Number(v).toLocaleString("en-US");
/** A step's refusal, in words the player reads. */
const oops = (say, o = {}) => Object.assign(new Error(say), { say }, o);
const CHOICES = 10;
const QUIET = { quiet: true }; // (the loader shows each move: no toast or chime of their own; a failure still says so)

/** The first box waiting to be opened (sealed, opening or open), or null. */
async function waitingBox() {
  const ids = await C.idsOf();
  const infos = await Promise.all(ids.slice(0, 12).map((id) => C.infoOf(id)));
  return infos.find((v) => [1, 2, 3].includes(n(v.status))) ?? null;
}

// A Sendling's outline (an egg with a pointed top, little arms and feet) for the mystery shapes: dark with a light rim
// and a "?" until its look lands, then in its tint pack's colours (body, belly, tip) with eyes.
const SIL = `<svg class="fs-sil" viewBox="0 0 100 120" aria-hidden="true"><ellipse class="fs-sil-limb" cx="14" cy="77" rx="9" ry="5.5" transform="rotate(-28 14 77)"/><ellipse class="fs-sil-limb" cx="86" cy="77" rx="9" ry="5.5" transform="rotate(28 86 77)"/><ellipse class="fs-sil-limb" cx="38" cy="109" rx="10" ry="6"/><ellipse class="fs-sil-limb" cx="62" cy="109" rx="10" ry="6"/><path class="fs-sil-body" d="M50 5C61 20 82 40 82 70a32 32 0 0 1-64 0C18 40 39 20 50 5Z"/><path class="fs-sil-tip" d="M50 7C55 13 60 19 65 26Q50 20 35 26C40 19 45 13 50 7Z"/><ellipse class="fs-sil-belly" cx="50" cy="82" rx="20" ry="16"/><g class="fs-sil-eyes"><ellipse cx="40" cy="57" rx="8" ry="10"/><ellipse cx="60" cy="57" rx="8" ry="10"/><circle class="fs-sil-pupil" cx="41" cy="59" r="4"/><circle class="fs-sil-pupil" cx="59" cy="59" r="4"/></g><text class="fs-sil-q" x="50" y="80" font-size="46">?</text></svg>`;

/** The present's own sparks and confetti (the page's confetti draws under this screen): a canvas over it, busy only while they fly. */
function sparkField(cv) {
  const ctx = cv.getContext("2d");
  const COLS = ["#c6f000", "#f4f6f0", "#f4f6f0", "#b9f6d2", "#ffd23a"]; // (pink only as the odd accent)
  let parts = [];
  let raf = 0;
  let dpr = 1;
  // sized to the canvas itself, and cleared whole each frame (a part left uncleared smears the sparks into streaks)
  const fit = () => {
    dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.round((cv.clientWidth || innerWidth) * dpr), hh = Math.round((cv.clientHeight || innerHeight) * dpr);
    if (cv.width !== w || cv.height !== hh) Object.assign(cv, { width: w, height: hh });
  };
  const clear = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  fit();
  addEventListener("resize", fit);
  const star = (r) => {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4, rr = i % 2 ? r * 0.3 : r;
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
  };
  function tick() {
    clear();
    parts = parts.filter((p) => p.life > 0);
    for (const p of parts) {
      p.vx *= p.drag;
      p.vy = p.vy * p.drag + p.g;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      p.life -= p.decay;
      ctx.save();
      ctx.globalAlpha = Math.min(1, p.life * 1.6);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.col;
      if (p.star) {
        ctx.globalCompositeOperation = "lighter";
        star(p.size * (0.55 + 0.45 * Math.sin(p.rot * 3) ** 2));
      } else {
        ctx.scale(1, Math.cos(p.rot * 2.3));
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      }
      ctx.restore();
    }
    if (parts.length) raf = requestAnimationFrame(tick);
    else {
      raf = 0;
      clear();
    }
  }
  return {
    burst(x, y, { count = 120, power = 1, up = 4 } = {}) {
      if (still() || document.hidden) return;
      fit();
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2, sp = power * (2.5 + Math.random() * 9), isStar = Math.random() < 0.4;
        parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - up * power, g: isStar ? 0.05 : 0.2, drag: isStar ? 0.95 : 0.985, rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.35, life: 1, decay: 0.007 + Math.random() * 0.012, size: 5 + Math.random() * (isStar ? 8 : 6), star: isStar, col: Math.random() < 0.07 ? "#ff2bd6" : COLS[(Math.random() * COLS.length) | 0] });
      }
      raf ||= requestAnimationFrame(tick);
    },
    stop() {
      cancelAnimationFrame(raf);
      raf = 0;
      parts = [];
      removeEventListener("resize", fit);
    },
  };
}

/**
 * Plays the present. Resolves { adopted: id } once a Sendling is yours, or { adopted: null } when skipped or stopped
 * (the box keeps where it got to).
 */
export function playPresent() {
  for (const href of ["/css/launch.css", "/css/meta-social.css"]) if (!document.querySelector(`link[href="${href}"]`)) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href }));
  return new Promise((resolve) => {
    let alive = true;
    let stage = "wrap"; // wrap → burst → load → settle → pick → adopting → reveal → learn
    const cleanups = [];
    const status = h("p.fs-status", { role: "status", "aria-live": "polite" });
    const say = (t) => (status.textContent = t ?? "");
    const skip = h("button.btn.btn-ghost.fs-skip", { type: "button", "data-tip": "Skip the show: open it now" }, "Skip ⏭");
    const stageEl = h("div.fs-stage");
    const caption = h("div.fs-caption");
    const cam = h("div.fs-cam", { "data-stage": stage }, stageEl, caption, status);
    const toStage = (s) => {
      stage = s;
      cam.dataset.stage = s; // (wide screens lay the picking out side by side: launch.css)
    };
    const flash = h("div.fs-flash", { "aria-hidden": "true" });
    const sparkCv = h("canvas.fs-sparks", { "aria-hidden": "true" });
    const raysBg = h("div.fs-raysbg", { "aria-hidden": "true" }, h("i.fs-rays"));
    const wrap = h("div.fs-present", { role: "dialog", "aria-modal": "true", "aria-label": "Your first Sendling" }, h("div.fs-sky", { "aria-hidden": "true" }), raysBg, cam, flash, sparkCv, skip);
    document.body.append(wrap);
    document.documentElement.classList.add("on-present");
    requestAnimationFrame(() => wrap.classList.add("in"));
    const sparks = sparkField(sparkCv);
    cleanups.push(() => sparks.stop());
    // the light rays turn behind whatever is being shown (the box, the pick, the Sendling): a fixed layer of their own,
    // so their size never makes the screen scroll
    let raysAt = null;
    const placeRays = () => {
      if (!raysAt?.isConnected) return;
      const r = raysAt.getBoundingClientRect();
      raysBg.style.setProperty("--rx", `${Math.round(r.left + r.width / 2)}px`);
      raysBg.style.setProperty("--ry", `${Math.round(r.top + r.height / 2)}px`);
    };
    const rays = (el) => {
      raysAt = el;
      placeRays();
      raysBg.classList.toggle("on", Boolean(el));
    };
    addEventListener("resize", placeRays);
    wrap.addEventListener("scroll", placeRays, { passive: true });
    cleanups.push(() => removeEventListener("resize", placeRays));
    /** The camera punch: the whole view kicks in and settles. */
    const punch = () => {
      cam.classList.remove("punch");
      void cam.offsetWidth; // (restart it)
      cam.classList.add("punch");
    };

    const finish = (adopted = null) => {
      if (!alive) return;
      alive = false;
      for (const f of cleanups) f();
      wrap.classList.remove("in");
      wrap.classList.add("out");
      document.documentElement.classList.remove("on-present");
      setTimeout(() => wrap.remove(), 450);
      resolve({ adopted });
    };
    // Esc is the Skip button's, before the world's controls take it for the Menu (they leave other keys while this shows)
    const onKey = (e) => {
      if (e.key !== "Escape" || document.querySelector(".fx-reveal")) return; // (a card over it takes its own Esc)
      e.preventDefault();
      e.stopImmediatePropagation();
      skip.click();
    };
    addEventListener("keydown", onKey, true);
    cleanups.push(() => removeEventListener("keydown", onKey, true));

    // --- 1. the wrapped box: bounces in (the chain wraps it meanwhile); one tap opens it --------------------------------
    const handle = rhName() || "you";
    let tapped;
    const tap = new Promise((r) => (tapped = r)); // (the box opens on the chain at the tap: the loader follows it)
    const present = h(
      "button.fs-box",
      { type: "button", "aria-label": "Your present: tap it to open it", "data-tip": "Open your present" },
      h("i.fs-glow", { "aria-hidden": "true" }),
      h("i.fs-shadow", { "aria-hidden": "true" }),
      h("span.fs-body", { "aria-hidden": "true" }, h("i.fs-ribbon-v"), h("i.fs-ribbon-h")),
      h("i.fs-seam", { "aria-hidden": "true" }),
      h("span.fs-lid", { "aria-hidden": "true" }, h("i.fs-ribbon-v"), h("span.fs-bow", h("i"), h("i"), h("b"))),
      h("span.fs-tag", { "aria-hidden": "true" }, h("small", "To"), h("b", handle), h("small", "from Sendy 💚")),
    );
    present.onclick = () => openUp();
    // a card already over everything (a new Send ID's own, engine/juice.js reveal) goes first: the box drops in once
    // it's closed, so the one tap is the present's
    (async () => {
      await sleep(350);
      while (alive && stage === "wrap" && document.querySelector(".fx-reveal")) await sleep(200);
      if (!alive || stage !== "wrap") return;
      stageEl.append(present, h("span.fs-hint", { "aria-hidden": "true" }, "👆 Tap to open"));
      caption.replaceChildren(h("h2.fs-title.display", "A present for you!"), h("p.fs-text", "Welcome to Sendy Universe. Every new player gets one, free, for ever: tap it to open it."));
      SFX.play("powerup");
    })();

    /** One tap: a light builds inside as it rattles harder, then the lid bursts off (flash, punch, sparks, the hit). */
    async function openUp(quick = false) {
      if (stage !== "wrap" || !alive) return;
      toStage("burst");
      tapped();
      present.setAttribute("aria-disabled", "true");
      const fast = quick || still();
      caption.querySelector(".fs-text")?.replaceChildren("Here it comes…");
      if (!fast) {
        SFX.play("gift-charge");
        present.classList.add("charge");
        await sleep(950);
        if (!alive) return;
      }
      rays(present);
      present.classList.add("burst");
      SFX.play("gift-burst");
      flash.classList.add("on");
      punch();
      try {
        navigator.vibrate?.([24, 50, 36]);
      } catch {}
      const r = present.isConnected ? present.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 3, width: 0, height: 0 };
      sparks.burst(r.left + r.width / 2, r.top + r.height * 0.32, { count: 150, power: 1.15 });
      skip.textContent = "Later ✕";
      skip.dataset.tip = "Close: your Toy Box keeps where it got to, in 🧸 My Sendling";
      await sleep(fast ? 120 : 760);
      if (alive) mountLoader();
    }

    // --- 2. the picking: the real steps, as they happen ---------------------------------------------------------------
    // S: the step running now (its index; PICK_STEPS.length once all are done), how far it is (0–1), what it says,
    // whether it's slow, what went wrong; offered (the ones on offer, once their looks are in); ready (all done).
    const S = { at: 0, frac: 0, note: "", slow: false, bad: null, offered: null, ready: null };
    const inflight = {}; // a move still on its way: a retry waits for it, never sends a second
    // a move waits a moment for the game's one-at-a-time lock (act(): another move in flight, a raid on the world),
    // rather than be refused with "One thing at a time" and fail its step
    const once = (k, f) => (inflight[k] ??= Promise.resolve().then(async () => {
      for (const t = Date.now(); G.busy && alive && Date.now() - t < 20_000; ) await sleep(250);
      return f();
    }).finally(() => delete inflight[k]));
    let runs = 0;
    let L = null; // sendling-looks.json: the tint packs the shuffle turns over, then the real looks
    looksData().then((x) => (L ??= x)).catch(() => {});
    let thumbs = null;
    let tt = null;
    const snaps = []; // the ten's 3D pictures as they're built
    cleanups.push(() => (tt?.dispose(), thumbs?.dispose()));

    /**
     * Runs step `id` (fn() → its result): the bar on it, a "slow" note after its slowMs, given up after giveUpMs. A
     * retry reads the steps already done again (where the chain has the box): those never take the bar back.
     */
    async function step(id, live, fn) {
      const k = STEP_IDS.indexOf(id);
      const def = PICK_STEPS[k];
      const again = k < S.at; // (done in an earlier run)
      if (live() && !again) {
        Object.assign(S, { at: k, frac: k === S.at ? S.frac : 0, note: def.hint, slow: false });
        paint();
      }
      const slowT = setTimeout(() => {
        if (!live()) return;
        S.slow = true;
        paint();
      }, def.slowMs);
      try {
        const r = await within(fn(), def.giveUpMs);
        if (live() && !again) {
          Object.assign(S, { at: k + 1, frac: 0, note: "", slow: false });
          paint();
        }
        return r;
      } finally {
        clearTimeout(slowT);
      }
    }

    /** Every step from where the chain has the box to its ten built; a retry runs it again from there. */
    async function pipeline() {
      const run = ++runs;
      const live = () => alive && run === runs;
      S.bad = null;
      paint();
      try {
        // the box: claimed (once per Send ID, for ever), then opened
        let v = await step("wrap", live, async () => {
          const w = await waitingBox();
          if (w) return w;
          const a = await C.accountOf();
          if (a.starterClaimed) return null;
          if (!(await once("claim", () => C.claimStarter(QUIET)))) throw oops("The chain didn't take the claim just now.");
          const got = await waitingBox();
          if (!got) throw oops("The new Toy Box isn't showing up yet.");
          return got;
        });
        if (!v) throw oops("This Send ID's free Toy Box was opened already: 🧸 My Sendling has what was in it.", { final: true });
        const id = big(v.id);
        await tap;
        v = await step("open", live, async () => {
          if (n(v.status) !== 1) return v;
          if (!(await once("open", () => C.openBox(id, QUIET)))) throw oops("The opening didn't go through.");
          return C.infoOf(id);
        });
        const box = await step("roll", live, () => rollWait(id, v, live));
        const [looks, rows, levels, elements] = await step("looks", live, () => Promise.all([looksData(), C.choicesOf(id), choiceLevels(id), C.hasElements() ? C.elementChoicesOf(id).then((r) => [...r].map(Number), () => null) : null]));
        L = looks ?? L;
        S.levels = levels; // (each choice's rolled rarity, 1–10, and base Shine; null on a world without the stats module)
        S.elements = elements; // (each choice's element, 0 Fire … 5 Ice; null on a world without the elements module)
        const forced = n(box.forced ?? 255);
        const offered = [...rows].map((c, i) => ({ c, i })).filter(({ i }) => forced === 255 || i === forced);
        if (!offered.length) throw oops("The box came back with nobody showing: try again.");
        S.offered = offered;
        if (live() && mounted) landing ??= land(offered);
        const pickK = presentPick(offered);
        await step("build", live, () => build(offered, pickK, live));
        if (!live()) return;
        S.ready = { id, box, offered, pickK, forced };
        paint();
        maybeReveal();
      } catch (e) {
        if (!live()) return;
        S.bad = { msg: e?.say ?? (e?.slow ? "This is taking far longer than it should: the chain may be busy." : "That didn't go through."), final: Boolean(e?.final) };
        if (!e?.say && !e?.slow) console.warn("present:", e?.message ?? e);
        paint();
        if (stage === "load") SFX.play("error-soft");
      }
    }

    /** Waits for the chain to roll box `v`'s ten (the keeper settles it; after 15 s, this tab may), the blocks to go on the bar. */
    async function rollWait(id, v, live) {
      const since = Date.now();
      let tried = false;
      let info = v;
      while (live()) {
        if (n(info.status) === 3) return info;
        if (n(info.status) !== 2) throw oops("The box isn't opening any more: try again.");
        const clk = await C.blockClock().catch(() => null);
        if (clk && live()) {
          const now = clk.parent ? clk.n : clk.n + 1; // (a settle sent now lands in the next block, or reads the parent chain's)
          const { frac, left } = rollShare({ commit: info.commitBlock, from: info.settleFrom, now });
          S.frac = Math.max(S.frac, frac);
          S.note = left ? `block ${fmt(now)} · rolls at ${fmt(info.settleFrom)}, ${left} to go` : "rolling now…";
          paint();
          if (!tried && Date.now() - since > 15_000 && settlesNow(clk, info.settleFrom)) {
            tried = true;
            S.note = "nudging it along from here…";
            paint();
            await once("settle", () => C.settleBox(id, QUIET)).catch(() => null);
          }
        }
        await sleep(1500);
        info = await C.infoOf(id).catch(() => info); // (one read that didn't answer: the next one will)
      }
      return info;
    }

    // the ten mystery shapes (they become the ten to pick from) and the big one in the middle
    const pods = [];
    const spot = h("div.fs-spot", { "aria-hidden": "true", html: SIL });
    const spotName = h("small.fs-spot-name", { "aria-hidden": "true" }, "Who's in there?");
    let shuffleT = 0;
    let mounted = false;
    let landing = null;
    let meter = null;
    let meterText = null;
    let meterNote = null;
    let stepsEl = null;
    let retryRow = null;

    function mountLoader() {
      toStage("load");
      mounted = true;
      rays(null);
      for (let k = 0; k < CHOICES; k++) pods.push(h("button.fs-choice.fs-cand", { type: "button", role: "option", "aria-selected": "false", "aria-disabled": "true", "aria-label": `Sendling ${k + 1}: still being picked`, "data-tip": "Still being picked: wait a moment", "data-k": String(k), style: { "--d": `${k * 55}ms` } }, h("span.fs-thumb", { "aria-hidden": "true", html: SIL }), h("small", "?")));
      stageEl.replaceChildren(h("div.fs-load", spot, spotName, h("div.fs-choices", { role: "listbox", "aria-label": "The Sendlings in your present" }, pods)));
      meter = h("div.fs-meter", { role: "progressbar", "aria-label": "Picking your Sendling", "aria-valuemin": "0", "aria-valuemax": "100" }, h("i.fs-meter-fill"));
      meterText = h("p.fs-meter-text");
      meterNote = h("p.fs-meter-note");
      stepsEl = h(
        "ol.fs-steps",
        PICK_STEPS.map((s) => h("li.fs-step", { "data-step": s.id }, h("span.fs-step-mark", { "aria-hidden": "true" }, s.icon), h("span.fs-step-label", s.label))),
      );
      const retry = h("button.btn.btn-primary.fs-retry", { type: "button", "data-tip": "Try that step again (a move still on its way is waited for, never sent twice)", onclick: () => (SFX.play("tap"), pipeline()) }, "↻ Try again");
      retryRow = h("div.fs-row.fs-retry-row", { hidden: true }, retry);
      caption.replaceChildren(h("h2.fs-title.display", "Picking your Sendling…"), meter, meterText, meterNote, stepsEl, retryRow);
      shuffleT = setInterval(shuffle, 130);
      cleanups.push(() => clearInterval(shuffleT));
      paint();
      if (S.offered) landing ??= land(S.offered); // (the chain beat the tap: they land straight away)
      maybeReveal();
    }

    /** The bar, the steps and the retry, from S. */
    function paint() {
      if (!mounted || !alive) return;
      const done = S.ready ? 100 : pickProgress(S.at, S.frac);
      const k0 = Math.min(S.at, PICK_STEPS.length - 1);
      const words = S.ready ? "Ready!" : S.bad ? `Stuck at: ${PICK_STEPS[k0].label}` : PICK_STEPS[k0].label;
      meter.style.setProperty("--pct", `${done}%`);
      meter.setAttribute("aria-valuenow", String(done));
      meter.setAttribute("aria-valuetext", `${done}%: ${words}`);
      meter.classList.toggle("bad", Boolean(S.bad));
      meterText.textContent = `${done}% · ${words}`;
      const note = S.ready ? "" : S.bad ? S.bad.msg : S.slow ? `${S.note || PICK_STEPS[k0].hint}: taking longer than usual, still going` : S.note || PICK_STEPS[k0].hint;
      meterNote.textContent = note;
      meterNote.className = `fs-meter-note${S.bad ? " bad" : S.slow ? " slow" : ""}`;
      PICK_STEPS.forEach((s, k) => {
        const li = stepsEl.children[k];
        const past = k < S.at || Boolean(S.ready);
        const now = k === S.at && !S.ready;
        li.className = `fs-step${past ? " done" : now ? (S.bad ? " now bad" : " now") : ""}`;
        li.querySelector(".fs-step-mark").textContent = past ? "✓" : now && S.bad ? "!" : s.icon;
      });
      retryRow.hidden = !S.bad || S.bad.final;
      say(S.bad ? (S.bad.final ? S.bad.msg : `${S.bad.msg} Your box keeps where it got to.`) : "");
      if (S.bad?.final) skip.textContent = "Close ✕";
    }

    /** While the chain picks: a light hops between the shapes and their names turn over (the tint packs any of them could be). */
    function shuffle() {
      if (document.hidden || stage !== "load") return;
      const packs = L?.tintPacks ?? [];
      const free = pods.filter((p) => !p.classList.contains("landed") && !p.classList.contains("gone"));
      for (const p of pods) p.classList.remove("lit");
      if (free.length) free[(Math.random() * free.length) | 0].classList.add("lit");
      if (!packs.length) return;
      const any = () => packs[(Math.random() * packs.length) | 0];
      for (const p of free) p.querySelector("small").textContent = any().name;
      const c = any(), eyes = L.eyeShape?.bands ?? [];
      spot.style.setProperty("--rim", c.Tint_Primary);
      spotName.textContent = `${c.name}${eyes.length ? ` · ${eyes[(Math.random() * eyes.length) | 0].name} eyes` : ""}?`;
    }

    const colorsOf = (c) => packColors(L, n(c.tint)) ?? { primary: "#9ee81f", secondary: "#f4f6f0", accent: "#00e5ff" };
    const packOf = (c) => L?.tintPacks?.find((p) => p.id === n(c.tint))?.name ?? `Tint ${n(c.tint)}`;
    const shapeOf = (c) => (L ? bandOf(L.eyeShape.bands, n(c.traits[4])).name : "");
    /** Choice i's rolled rarity, 1–10 (sendlingStatsChoicesOf: it starts at level 1 whatever it rolls), or 0 on a world without the stats module. */
    const levelOf = (i) => Number(S.levels?.[i]?.level ?? 0);
    /** Choice i's element (elements.js ELEMENTS row: sendlingElementChoicesOf), or null on a world without the elements module. */
    const elementOf = (i) => (S.elements ? (ELEMENTS[S.elements[i]] ?? null) : null);
    // (a choice's look wears its element's plain base gear, as it will once adopted: dress.js draws it)
    const lookOf = (c) => ({ sendling: { id: 1, tint: n(c.tint), eyeShape: n(c.traits[4]), eyeColour: n(c.traits[5]), worn: [], ...(S.elements ? { element: S.elements[n(c.choice)], gear: 0, style: 0 } : {}) } });
    /** Puts Sendling k's 3D picture over its shape, once both are there. */
    const showSnap = (k) => {
      const p = pods[k], cv = snaps[k];
      if (!p || !cv || p.classList.contains("built")) return;
      cv.className = "fs-real";
      p.querySelector(".fs-thumb").append(cv);
      p.classList.add("built");
    };

    /** Their looks are in: each shape lands on its own, one after another (a box that gives just one: the others go). */
    async function land(offered) {
      for (const p of pods.slice(offered.length)) {
        p.classList.add("gone");
        setTimeout(() => p.remove(), 400);
      }
      for (const [k, { c, i }] of offered.entries()) {
        const p = pods[k];
        if (!p || !alive) return;
        const col = colorsOf(c);
        p.style.setProperty("--p", col.primary);
        p.style.setProperty("--s", col.secondary);
        p.style.setProperty("--a", col.accent);
        p.classList.remove("lit");
        p.classList.add("landed", `rar-${rarityOfShine(n(c.shine))}`);
        p.querySelector("small").textContent = packOf(c);
        const lv = levelOf(i), el = elementOf(i);
        if (lv || el) p.append(h("b.fs-lv", { "aria-hidden": "true" }, [lv ? `★${lv}` : "", el?.icon ?? ""].filter(Boolean).join(" ")));
        p.setAttribute("aria-label", `#${i + 1}: ${packOf(c)}, ${shapeOf(c)} eyes${lv ? `, rarity ${lv} of 10` : ""}${el ? `, ${el.name}` : ""}`);
        showSnap(k);
        SFX.play("pick-land");
        if (!still()) await sleep(85);
      }
    }

    /** Builds each on the Sendling model (a small 3D picture each, over its shape) and the turntable with the present's pick. */
    async function build(offered, pickK, live) {
      thumbs ??= createThumbs({ w: 96, h: 112 });
      tt ??= turntable({ size: [260, 300] });
      tt.el.classList.add("fs-turn");
      const total = offered.length + 1;
      let built = 0;
      const tick = () => {
        built++;
        if (!live()) return;
        Object.assign(S, { frac: built / total, note: `${built} of ${total} built` });
        paint();
      };
      const jobs = offered.map(({ c }, k) =>
        within(thumbs.snap(lookOf(c).sendling), 15000)
          .then((cv) => {
            snaps[k] = cv;
            if (pods[k]?.classList.contains("landed")) showSnap(k);
          })
          .catch(() => null) // (its outline in its own colours stands in)
          .finally(tick),
      );
      jobs.push(
        within(tt.dress(lookOf(offered[pickK].c)), 20000)
          .catch(() => null)
          .finally(tick),
      );
      // one still building after the step's time comes in when it's done: the pick doesn't wait for the last
      await Promise.race([Promise.all(jobs), sleep(PICK_STEPS[STEP_IDS.indexOf("build")].giveUpMs - 1000)]);
    }

    /** Once every step is done and the loader is up: the shuffle settles on the present's pick and it hops out. */
    async function maybeReveal() {
      if (!S.ready || !mounted || stage !== "load" || !alive) return;
      toStage("settle");
      clearInterval(shuffleT);
      await landing;
      if (!alive) return;
      const { offered, pickK } = S.ready;
      for (const p of pods) p.classList.remove("lit");
      spotName.textContent = "…";
      if (offered.length > 1) {
        caption.querySelector(".fs-title").textContent = "The present is choosing…";
        for (const { k, ms } of settleRun(pickK, offered.length, still() ? 1 : 12)) {
          pods.forEach((p, j) => p.classList.toggle("lit", j === k));
          SFX.play("tap");
          await sleep(still() ? 0 : ms);
          if (!alive) return;
        }
      }
      pods[pickK].classList.add("picked");
      const r = spot.getBoundingClientRect();
      spot.replaceChildren(tt.el);
      rays(spot);
      spot.classList.add("is-turn");
      tt.el.classList.add("hop");
      SFX.play("rare");
      punch();
      sparks.burst(r.left + r.width / 2, r.top + r.height / 2, { count: 90, power: 0.8, up: 3 });
      pick();
    }

    // --- 3. the present's pick, or another of the ten ------------------------------------------------------------------
    let chosen = null;
    function pick() {
      toStage("pick");
      const { id, offered, pickK, forced } = S.ready;
      let dressed = pickK; // (the turntable has the present's pick on already)
      const go = h("button.btn.btn-primary.verb-big.fs-go", { type: "button", disabled: true, "data-tip": "sendlingAdopt: this one is yours (free: no SEND)", "data-fn": "SendlingFacet.sendlingAdopt" }, "💛 This one!");
      const surprise = h("button.btn.btn-ghost.fs-surprise", { type: "button", hidden: offered.length < 2, "data-tip": "Let the present pick again, at random" }, "🎲 Surprise me");
      const choose = (k, quiet = false) => {
        if (stage !== "pick") return;
        chosen = offered[k];
        pods.forEach((p, j) => p.setAttribute("aria-selected", String(j === k)));
        const lv = levelOf(chosen.i), el = elementOf(chosen.i);
        spotName.textContent = `${packOf(chosen.c)}${lv ? ` · ★${lv}` : ""}${el ? ` · ${el.icon} ${el.name}` : L ? ` · ${shapeOf(chosen.c)} eyes` : ""}`;
        if (k !== dressed) tt.dress(lookOf(chosen.c)).catch(() => {});
        dressed = k;
        go.disabled = false;
        go.textContent = `💛 This one! (${packOf(chosen.c)}${lv ? `, ★${lv}` : ""})`;
        if (!quiet) SFX.play("select");
      };
      offered.forEach((_, k) => {
        pods[k].removeAttribute("aria-disabled");
        pods[k].onclick = () => choose(k);
      });
      surprise.onclick = () => choose(Math.floor(Math.random() * offered.length));
      go.onclick = () => adopt(id, chosen);
      const c = offered[pickK].c;
      caption.replaceChildren(
        h("h2.fs-title.display", offered.length > 1 ? `It's ${/^[aeio]/i.test(packOf(c)) ? "an" : "a"} ${packOf(c)}!` : "A Sendling hopped out!"),
        h(
          "p.fs-text",
          offered.length > 1
            ? `Toy Box #${serialOf(id)} held ten, and the present picked its shiniest for you (${levelOf(offered[pickK].i) ? `rarity ${levelOf(offered[pickK].i)} of 10, ` : ""}${elementOf(offered[pickK].i) ? `${elementOf(offered[pickK].i).name}, ` : ""}${shapeOf(c)} eyes, ${rarityOfShine(n(c.shine))}). Keep it, or tap another to see it turning: the one you keep is you in the world.`
            : forced !== 255
              ? "This box gives just this one: say hello!"
              : "Say hello!",
        ),
        h("div.fs-row", surprise, go),
      );
      choose(pickK, true);
      go.focus({ preventScroll: true });
    }

    // --- 4. it's yours: the reveal ------------------------------------------------------------------------------------
    async function adopt(id, ch) {
      if (stage !== "pick" || !ch) return;
      toStage("adopting");
      say("Making it yours…");
      const lock = (on) => {
        for (const b of caption.querySelectorAll("button")) b.disabled = on;
        for (const p of pods) p.toggleAttribute("aria-disabled", on);
      };
      lock(true);
      const slowT = setTimeout(() => alive && say("Still making it yours: the chain is busy, hang on…"), 10000);
      // giving up never sends a second adoption: pressing again waits for the first one (once), or finds it landed
      const r = await within(
        once("adopt", () => C.adopt(id, n(ch.c.choice ?? ch.i), big(ch.c.minFuel) > 0n)),
        90000,
      ).catch(async (e) => (e?.slow && n((await C.infoOf(id).catch(() => ({}))).status) === 4 ? true : null));
      clearTimeout(slowT);
      if (!alive) return;
      if (!r) {
        toStage("pick");
        say(inflight.adopt ? "Still not through: press again to keep waiting for it." : "That didn't go through: try again in a moment.");
        lock(false);
        return;
      }
      say("");
      toStage("reveal");
      const info = await C.infoOf(id).catch(() => null);
      const name = info?.name || `Sendling #${serialOf(id)}`;
      if (info?.traits && n(info.choice) !== n(ch.c.choice ?? ch.i)) tt.dress({ sendling: C.lookOf(info, [], S.elements ? { element: S.elements[n(info.choice)], picked: [] } : null) }).catch(() => {}); // (the one the chain adopted)
      const shown = h("div.fs-reveal", tt.el);
      stageEl.replaceChildren(shown);
      wrap.scrollTop = 0;
      rays(shown); // (its box, not the turntable mid-hop)
      tt.el.classList.remove("hop");
      void tt.el.offsetWidth;
      tt.el.classList.add("hop");
      SFX.play("levelup");
      punch();
      sparks.burst(innerWidth / 2, innerHeight / 3, { count: 140 });
      window.metaSendlings?.refresh?.();
      skip.textContent = "Skip ⏭";
      skip.dataset.tip = "Skip the tips: on to the launch pad";
      const next = h("div.fs-row", h("button.btn.btn-primary.verb-big", { type: "button", "data-tip": "Go on to the next tip", onclick: () => learn(0, id) }, "Next ▶"));
      caption.replaceChildren(h("h2.fs-title.display", `Meet ${name}!`), h("p.fs-text", "That's you now: on the chain, and in the world everyone sees."), next);
      // all its stats, the moment the chain reads them: the rarity rolls, the Shine counts up, the skills come in
      const stats = await revealStats(id, info, ch);
      if (!stats || !alive || stage !== "reveal") return;
      const card = statCard(stats, { onLand: (lv, bigRoll) => landed(card, bigRoll) });
      next.before(card.el);
      await sleep(still() ? 0 : 500);
      if (alive && card.el.isConnected) card.play();
    }

    /**
     * All of the new Sendling's stats (stats.js statsOf: the chain's own, a few seconds at most), or what the box
     * already said about the one adopted (its rolled rarity and base Shine; level 1; every skill starts at 10; Frenship 0)
     * if that read doesn't answer. Null on a world without the stats module.
     */
    async function revealStats(id, info, ch) {
      if (!C.hasStats()) return null;
      const s = await within(statsOf(id), 8000).catch(() => null);
      if (s) return s;
      const k = info?.choice != null ? n(info.choice) : ch.i;
      const lv = Number(S.levels?.[k]?.level ?? 0);
      if (!lv) return null;
      const el = S.elements?.[k];
      return { baseLevel: lv, level: 1, xp: 0, baseShine: Number(S.levels[k].baseShine ?? shineOfLevel(lv)), skills: Array(13).fill(10), boosts: Array(13).fill(0), pats: 0, frenship: 0, ...(el != null ? { element: el, elementName: ELEMENTS[el]?.name ?? "", gearTier: 0 } : {}) };
    }

    /** The level roll lands: a high one bursts. */
    function landed(card, bigRoll) {
      if (!bigRoll || !alive) return;
      const r = card.el.querySelector(".fs-roll-num")?.getBoundingClientRect();
      if (r) sparks.burst(r.left + r.width / 2, r.top + r.height / 2, { count: 70, power: 0.7, up: 2 });
      punch();
    }

    // --- 5. what it is, how you play, what it needs ------------------------------------------------------------------
    function learn(k, id) {
      toStage("learn");
      const c = LEARN[k];
      const last = k === LEARN.length - 1;
      SFX.play("tap");
      caption.replaceChildren(
        h(
          "div.fs-card",
          { role: "group", "aria-label": `${k + 1} of ${LEARN.length}: ${c.title}` },
          h("span.fs-card-ico", { "aria-hidden": "true" }, c.icon),
          h("h3.fs-card-title", c.title),
          h("p.fs-text", c.text),
          h("div.fs-dots", { "aria-hidden": "true" }, LEARN.map((_, j) => h(`i${j === k ? ".on" : ""}`))),
        ),
        h(
          "div.fs-row",
          k ? h("button.btn.btn-ghost", { type: "button", "data-tip": "Go back to the last tip", onclick: () => learn(k - 1, id) }, "◀ Back") : null,
          h("button.btn.btn-primary.verb-big", { type: "button", "data-tip": last ? "Finish and enter Sendy Universe" : "Go on to the next tip", onclick: () => (last ? (SFX.play("launch"), finish(id)) : learn(k + 1, id)) }, last ? "🚀 Let's go!" : "Next ▶"),
        ),
      );
    }

    skip.onclick = () => {
      if (stage === "wrap") return void openUp(true); // (no show: straight to the picking)
      if (stage === "reveal" || stage === "learn") return finish(S.ready ? S.ready.id : null);
      finish(null);
    };
    pipeline(); // (the chain's part starts now: by the time the lid is off it's under way)
  });
}
