// Sendy's tour of the About page. He walks you through it a piece at a time:
// a glowing frame shows where to look, his speech card says what it is, and at
// the interactive stops he waits for you to do the thing (press play on a video,
// answer a question, switch to the White paper) before going on. The first full
// tour pays a small reward. Esc or Skip ends it at any point.
import { SFX } from "../sfx.js";
import { DEFAULT_NAME, P, save } from "../state.js";
import { h } from "../ui.js";
import { showGuideSection } from "./about.js";
import { GUIDE as ALL } from "./about-content.js";
import { toCome } from "./holidays.js";
import { burst, reveal, typewriter } from "./juice.js";
import { reducedMotion } from "./loop.js";
import { equipped } from "./meta.js";
import { sendy2d } from "./sendy2d.js";

const GUIDE = ALL.filter((s) => !toCome(s)); // (as the guide itself: about.js)

let running = null;

/** Sendy's stops in Sendy's Universe, the 3D world (by Guide section; a section not here gets its title and line). */
const WORLD = {
  world: [
    { sel: "#guide-world .guide-section-head", act: "cheer", text: "🌐 First, the world you walk in: Sendy Universe! The Crystal Palace in the middle, eight districts round it, and a building at every crossing. Press E at a glowing door, M for the Menu." },
    { sel: "#guide-world .guide-cards", act: "point", text: "Cards like these take you straight into the world: Go → walks you back, and Open opens that part of it, like the Menu's list of places." },
  ],
  flight: [{ sel: "#guide-flight .guide-video-wrap", act: "twirl", text: "🚀 I'm a rocket and so are you! Double-tap Space to fly. This video blasts off a launch pad, through the sky race's ring, up into space and onto the Send Moon." }],
  sea: [{ sel: "#guide-sea .guide-section-head", act: "bliss", text: "🌊 All round the land is the sea: swim, dive, boop a Moon Jelly, say gm to the Guppies, and meet the four sea folk. Running out of air never hurts." }],
  islands: [{ sel: "#guide-islands .guide-section-head", act: "grin", text: "🌸 The sun keeps your own clock, the grass parts round your feet, and 17 kinds of quirks wait to be poked. Try the DO NOT PRESS button. Or, you know, don't." }],
  together: [{ sel: "#guide-together .guide-section-head", act: "wave", text: "💬 You're never alone out there: other players live, a chat you can hide, and meme characters with brains of their own. Walk up to me at the Crystal Palace and ask me anything!" }],
  party: [{ sel: "#guide-party .guide-video-wrap", act: "cheer", text: "🎉 AirDrop Parties: SEND falls from the sky on little parachutes, and you catch a drop just by walking over it. It lands in your AirDrop wallet on the diamond." }],
};

/** The stops of the tour. wait: { sel, event } pauses until the player does it. */
function stops() {
  const guide = [
    { sel: ".about-title", act: "wave", text: "Welcome to the About page, {name}! I'll walk you through it. You can press Next, or just do what I point at." },
    { sel: ".about-tabs", act: "point", text: "Two ways to learn Sendy Universe: the Guide (that's me, with videos and quizzes) and the White paper (the formal version). We start with the Guide." },
    { sel: ".guide-progress", act: "grin", text: "Your progress lives here. Read every section and get every question right, and you earn the Scholar of Send reward." },
    { sel: ".guide-nav, .guide-picks", act: "point", text: "Every part of Sendy Universe has a section, the 3D world and Send Town included. Pick any of these to jump straight to it." },
    { sel: ".guide-news", act: "cheer", text: "What's new sums up the past week in a line or two, and Read more opens the full log, every change by day. Nobody types it: each update writes it from what it shipped, so it can't go out of date." },
    { sel: "#guide-welcome .guide-video-wrap", act: "cheer", text: "Most sections start with a short video. Press play on this one, and I'll wait!", wait: { sel: "#guide-welcome video", event: "play" }, done: "Nice. Videos have captions too, so you can watch with the sound off." },
    { sel: "#guide-welcome .guide-quiz", act: "wink", text: "And each one ends with a quick question. Pick an answer!", wait: { sel: "#guide-welcome .guide-quiz-opt", event: "click" }, done: "That's the idea. Right or wrong, the answer tells you why.", already: "And each one ends with a quick question. You got this one right already, so it stays answered: the green one, with the why under it." },
    { sel: "#guide-welcome .guide-cards", act: "point", text: "These cards are real places. Go → walks you to the building, where everything you do is real." },
    { sel: "#guide-testnet .guide-section-head", act: "peek", text: "🌐 Next, where you play: Robinhood Chain Testnet with your own wallet, or the practice chain with its time machine. This section shows where the free test ETH and $SEND come from." },
  ];
  // a quick fly-through of the other sections; Send Town's and the Sendlings' get one stop each, and Sendy's Universe
  // (the 3D world) gets his own words for each of its sections
  const acts = ["point", "grin", "vee", "wink", "twirl", "bliss"];
  for (const s of GUIDE.slice(2)) {
    if (WORLD[s.id]) {
      guide.push(...WORLD[s.id]);
      continue;
    }
    if ((s.part === "town" && s.id !== "town") || (s.part === "sendlings" && s.id !== "sendlings")) continue;
    if (s.id === "town") {
      const n = GUIDE.filter((x) => x.part === "town").length;
      guide.push({ sel: "#guide-town .guide-section-head", act: "cheer", text: `🏙️ And then Send Town: SendRH.com on the diamond, in ${n} sections. Send IDs, XP and Send Power, the Wall and friends, communities, calls, Rocket Run, the ghost hunt, and what stays on the website.` });
      continue;
    }
    if (s.id === "sendlings") {
      const n = GUIDE.filter((x) => x.part === "sendlings").length;
      guide.push({ sel: "#guide-sendlings .guide-section-head", act: "vee", text: `🐣 Then the Sendlings, in ${n} sections: your own character on the chain, its Fitting Room and sixteen slots, its Pocket of ERC-20s, the Toy Workshop, Prize Draws, the Rarity Rally and Borrow a Buddy.` });
      continue;
    }
    guide.push({ sel: `#guide-${s.id} .guide-section-head`, act: acts[guide.length % acts.length], text: `${s.icon} ${s.title}: ${s.line}` });
  }
  return [
    ...guide,
    { sel: ".about-tab[data-tab='paper']", act: "peek", text: "Now the grown-up version. Click the White paper tab!", wait: { sel: ".about-tab[data-tab='paper']", event: "click" } },
    { sel: ".paper-head", act: "bliss", text: "The White paper: the same system written formally, like a document you'd hand to an engineer or an investor." },
    { sel: ".paper-toc", act: "point", text: "The contents. Every section is a click away." },
    { sel: ".paper-abstract", act: "grin", text: "The abstract: the whole thing in one paragraph." },
    { sel: ".paper-table", act: "cheer", text: "These tables aren't typed by hand: they're counted live from the contracts, so they're always true." },
    { sel: "#paper-sendrh > h2", act: "wink", text: "Send Town's part: how accounts, the relay and the words work, and what stays on SendRH.com." },
    { sel: "#paper-party > h2", act: "cheer", text: "AirDrop Parties, the grown-up way: who can catch, how the game server credits a catch on-chain, and why nobody's key can touch your AirDrop wallet." },
    { sel: "#paper-deploy > h2", act: "point", text: "And how the whole world gets onto the testnet: one recipe, a script that resumes where it stopped, and who holds which key." },
    { sel: "#paper-client > h2", act: "vee", text: "And the 3D world underneath: the moves the server checks, the sky race, the characters' brains, and updates that never reset anyone's world." },
    { sel: "#paper-changes > h2", act: "grin", text: "The change log: the same dated list as What's new, compiled from the platform itself." },
    { sel: ".paper-print", act: "wave", text: "You can print it, or save it as a PDF. That's the tour! Come back any time." },
  ];
}

/** Starts the tour (or restarts it). */
export function startAboutTour() {
  running?.end(true);
  const list = stops();
  let i = 0;
  let typing = null;
  let follow = 0;
  let waitOff = null;
  const frame = h("div.tour-frame", { "aria-hidden": "true" });
  const face = h("div.tour-face");
  const text = h("p.tour-text", { "aria-live": "polite" });
  const count = h("small.tour-count");
  const next = h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Next stop (Enter)" }, "Next ▶");
  const back = h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Previous stop" }, "◀");
  const skip = h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "End the tour (Esc)" }, "Skip");
  const card = h("div.tour-card", { role: "dialog", "aria-label": "Sendy's tour" }, face, h("div.tour-body", h("b.tour-name.display", "Sendy"), text, h("div.tour-actions", count, back, skip, next)));
  document.body.append(frame, card);
  requestAnimationFrame(() => card.classList.add("open"));
  SFX.play("open");

  // one line at a time: a skipped line finishes before the next starts (else the old one writes over it)
  const say = async (line) => {
    if (typing) {
      typing.skip();
      await typing;
    }
    typing = typewriter(text, line, { cps: 70, onChar: () => SFX.play("type") });
  };
  const findEl = async (sel) => {
    const part = /^#guide-([\w-]+)/.exec(sel);
    if (part) showGuideSection(part[1]); // (the guide shows one part at a time: the one this section is in opens first)
    for (let t = 0; t < 40; t++) {
      const el = [...document.querySelectorAll(sel)].find((e) => e.offsetParent !== null);
      if (el) return el;
      await new Promise((r) => setTimeout(r, 150));
    }
    return null;
  };
  const place = (el) => {
    const r = el.getBoundingClientRect();
    const pad = 8;
    Object.assign(frame.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
    // the speech card sits on the side of the screen the target isn't on
    card.classList.toggle("top", r.top + r.height / 2 > innerHeight * 0.55);
  };
  const show = async () => {
    waitOff?.();
    waitOff = null;
    clearInterval(follow);
    const s = list[i];
    count.textContent = `${i + 1}/${list.length}`;
    back.disabled = i === 0;
    const el = await findEl(s.sel);
    if (!running || running.i !== i) return;
    if (el) {
      el.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "center" });
      frame.classList.add("on");
      place(el);
      follow = setInterval(() => el.isConnected && place(el), 120);
    } else frame.classList.remove("on");
    face.replaceChildren();
    const sendy = sendy2d(96);
    face.append(sendy.el);
    sendy.play(s.act ?? equipped().emote ?? "wave");
    // a question already answered right can't be picked again (its answers are disabled): nothing to wait for
    const opts = s.already ? [...document.querySelectorAll(s.wait.sel)] : [];
    const answered = opts.length > 0 && opts.every((b) => b.disabled);
    await say((answered ? s.already : s.text).replaceAll("{name}", P.name || DEFAULT_NAME));
    if (!running || running.i !== i) return;
    const waits = s.wait && !answered;
    next.textContent = i === list.length - 1 ? "Finish ✓" : waits ? "Skip this ▶" : "Next ▶";
    next.classList.toggle("btn-ghost", Boolean(waits));
    next.classList.toggle("btn-primary", !waits);
    if (answered) return;
    if (s.wait) {
      const target = await findEl(s.wait.sel);
      if (target && running?.i === i) {
        const fire = () => {
          if (running?.i !== i) return;
          SFX.play("quest-complete");
          burst(target, { kind: "stars", count: 16 });
          if (s.done) {
            say(s.done);
            next.textContent = "Next ▶";
            next.classList.add("btn-primary");
            next.classList.remove("btn-ghost");
          } else setTimeout(() => go(1), 450);
        };
        // listen on the document so a re-drawn target (a new page, a redrawn quiz) still counts
        const handler = (e) => (e.target.closest?.(s.wait.sel) || e.target.matches?.(s.wait.sel)) && fire();
        document.addEventListener(s.wait.event, handler, true);
        waitOff = () => document.removeEventListener(s.wait.event, handler, true);
      }
    }
  };
  const go = (d) => {
    i = Math.max(0, Math.min(list.length - 1, i + d));
    running.i = i;
    SFX.play("tab");
    show();
  };
  const end = (quiet) => {
    if (!running) return;
    running = null;
    waitOff?.();
    clearInterval(follow);
    removeEventListener("keydown", onKey, true);
    card.classList.remove("open");
    frame.remove();
    setTimeout(() => card.remove(), 260);
    if (!quiet) SFX.play("close");
  };
  const finish = async () => {
    const first = !P.about?.toured;
    P.about ??= { seen: {}, quiz: {}, toured: false };
    P.about.toured = Date.now();
    if (first) P.shards += 30;
    save();
    end(true);
    SFX.play("achievement");
    if (first) await reveal({ title: "Tour complete", subtitle: "Sendy showed you everything", icon: "🗺️", rarity: "rare", note: "+30 💎 shards" });
  };
  const onKey = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      end();
    } else if (e.key === "Enter" && !e.target.closest?.("input, textarea, select, button, .guide-quiz")) {
      e.preventDefault();
      i === list.length - 1 ? finish() : go(1);
    }
  };
  next.onclick = () => (i === list.length - 1 ? finish() : go(1));
  back.onclick = () => go(-1);
  skip.onclick = () => end();
  addEventListener("keydown", onKey, true);
  running = { i, end };
  show();
}
