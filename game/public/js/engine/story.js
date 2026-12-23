// The story the player plays through: eight chapters (the last one Send Town) and five side chapters
// over the campaign's steps (each a real call on the chain), Sendy's dialogue
// box, the current objective with "Go" (walk there, spotlight the control),
// and chapter rewards. Steps come from campaign.js; this file gives them a
// chapter, a building and the words. The world is built before anyone plays,
// so the story is about using it; the side chapters about cutting and the
// crown play on the player's own pocket diamond.
import { campaign, settleCampaign } from "../campaign.js";
import { C } from "../chain.js";
import { CAST, walletless } from "../game.js";
import { SFX } from "../sfx.js";
import { P, gainXP, save, stepDone } from "../state.js";
import { equipped, hidesOwnerFns } from "./meta.js";
import { h, toast } from "../ui.js";
import { openFor } from "./front.js";
import { burst, reveal, spotlight, typewriter } from "./juice.js";
import { sendy2d } from "./sendy2d.js";
import { go as goRoute } from "../nav.js";

let Music = null;
import("./music.js").then((m) => (Music = m.Music)).catch(() => {});

// --- chapters ------------------------------------------------------------------------------
export const CHAPTERS = [
  {
    id: "spark",
    title: "Welcome to Send",
    reward: { title: "Spark-Keeper", shards: 40 },
    steps: ["faucet", "deposit", "loupe", "hallmarks", "void"],
    intro: [
      { act: "wave", text: "Hey, {name}! I'm Sendy. All of Sendy Universe runs on one diamond: the Send diamond, already built, and every building is a part of it." },
      { act: "point", text: "Grab some test $SEND from the faucet at the Ledger Bank and put it in the vault. Then come up to the Forge and look the diamond over: its faces, its hallmarks, and the void." },
    ],
  },
  {
    id: "kingdom",
    title: "The Kingdom Rises",
    reward: { title: "Hero of the Realm", shards: 80 },
    steps: ["k-hero", "k-pot", "k-quest", "k-quest-end", "k-fight", "k-train", "k-wake"],
    intro: [
      { act: "cheer", text: "West of the Peak lies the Kingdom. Mint a hero, fill the royal treasury, and send them out for gold." },
    ],
  },
  {
    id: "arms",
    title: "Arms and Arenas",
    reward: { title: "Champion", shards: 80 },
    steps: ["k-shop", "k-equip", "k-craft", "k-treasure", "k-arena", "k-settle", "k-daily", "k-drop", "k-market"],
    intro: [
      { act: "vee", text: "Gear up at the store and the smithy, trade treasures, then take your hero to the Colosseum. The crowd pays winners in SEND." },
    ],
  },
  {
    id: "valley",
    title: "Send Valley",
    reward: { title: "Valley Trader", shards: 80 },
    steps: ["f-lp", "f-swap", "f-fees", "f-twap", "f-referral"],
    intro: [
      { act: "sendit", text: "East, across the river: Send Valley's markets and mills, all trading SEND and ETH. Pour some liquidity into the pool, then trade." },
    ],
  },
  {
    id: "harvest",
    title: "The Harvest",
    reward: { title: "Valley Farmer", shards: 80 },
    steps: ["f-stake", "f-farm", "f-vote", "f-bribe", "f-revenue", "f-pol"],
    intro: [
      { act: "point", text: "Lock SEND at the Temple to earn and to vote, plant your market shares in the Fields, and decide where the harvest goes." },
    ],
  },
  {
    id: "council",
    title: "The Council",
    reward: { title: "Councillor", shards: 70 },
    steps: ["f-grant", "f-bounty", "f-premium", "f-drop"],
    intro: [
      { act: "grin", text: "Your locked SEND is a voice. The Council funds grants, the Billboard pays for the best meme, and the Gallery launches new collections." },
    ],
  },
  {
    id: "finance",
    title: "High Finance",
    reward: { title: "Tycoon", shards: 90 },
    steps: ["f-curve", "f-ladder", "f-nftpool", "f-nftloan", "f-card"],
    intro: [
      { act: "sendit", text: "The big leagues: a rocket that launches treasury SEND, a lighthouse for patient lockers, a pawn shop and a bank that lends against your heroes." },
    ],
  },
  {
    id: "town",
    title: "Send Town",
    reward: { title: "Townie", shards: 100 },
    steps: ["rh-join", "rh-signin", "rh-checkin", "rh-post", "rh-follow", "rh-community", "rh-call", "rh-ghost", "rh-season"],
    intro: [
      { act: "cheer", text: "Psst, {name}: Sendy Universe has a town now. Send Town is SendRH.com on the diamond: every post, like, follow, call and check-in is a real call on the chain." },
      { act: "point", text: "Start with your Send ID: one step with your wallet, or an email account. Sign in once, and your taps there are relayed for you, with no pop-ups." },
      { act: "wink", text: "Oh, and keep your eyes open. A hundred ghosts are hiding all over Sendy Universe." },
    ],
  },
  {
    id: "lab",
    title: "The Cutting Lab",
    side: true,
    reward: { title: "Facet Cutter", shards: 60 },
    steps: ["pocket", "lab-add", "lab-power", "lab-echo", "lab-replace", "lab-remove", "lab-init", "lab-multi", "lab-atomic"],
    intro: [
      { act: "peek", text: "Want to see how a diamond changes? Only its owner can cut the Send diamond, so let's forge you one of your own: a pocket diamond, one transaction, built from the world's own core facets." },
      { act: "point", text: "Then in the Lab we practice on it: add a gem, upgrade it, chip it off, and watch a botched cut undo itself." },
    ],
  },
  {
    id: "crown",
    title: "The Crown",
    side: true,
    reward: { title: "Crown Bearer", shards: 70 },
    steps: ["crown-nominate", "crown-accept", "crown-back", "raid"],
    intro: [
      { act: "wink", text: "Whoever wears a diamond's crown can change it. Lend me your pocket diamond's crown, take it back, and then show Rugger the Send diamond's walls hold." },
    ],
  },
  {
    id: "legends",
    title: "Legends",
    side: true,
    reward: { title: "Legend of Send", shards: 150 },
    steps: ["immutable", "seal"],
    intro: [
      { act: "bliss", text: "The last secrets: forge a diamond whose heart can't be cut out, and seal one so nobody can ever change it." },
    ],
  },
  {
    id: "frontier",
    title: "The Wild Frontier",
    side: true,
    reward: { title: "Frontier Scout", shards: 90 },
    steps: ["fr-sequencer", "fr-vesting", "fr-airdrop", "fr-lockVault", "fr-rugEscrow", "fr-aggregator", "fr-auction", "fr-crier", "fr-stats"],
    intro: [
      { act: "sendit", text: "South, over the bridges: the Frontier! A neon boomtown of side features, every building open." },
      { act: "point", text: "Start at the Sequencer Beacon, then plant SEND that ripens, drop it from the tower, lock it, and keep a launch honest in escrow." },
    ],
  },
  {
    id: "boomtown",
    title: "Boomtown Finance",
    side: true,
    reward: { title: "Boomtown Banker", shards: 110 },
    steps: ["fr-lending", "fr-lendVault", "fr-bnpl", "fr-restaking", "fr-harvest", "fr-stream", "fr-positionMarket", "fr-bazaar", "fr-feeLocker"],
    intro: [
      { act: "grin", text: "The Frontier's money row: a credit union, an NFT loan vault, layaway, a shrine that compounds your stake, a silo, a river of ETH, and markets for relics and NFTs." },
    ],
  },
];

/** The building each step happens in (for "Go"). */
const LOC = {
  faucet: "ledger", deposit: "ledger", loupe: "forge", hallmarks: "forge", void: "forge", pocket: "lab",
  raid: "watchtower", seal: "crown", immutable: "crown",
  "k-hero": "hero", "k-pot": "hero", "k-train": "train", "k-wake": "train", "k-quest": "quest", "k-quest-end": "quest", "k-fight": "monster", "k-shop": "shop", "k-equip": "equip",
  "k-craft": "craft", "k-treasure": "treasure", "k-arena": "arena", "k-settle": "arena", "k-daily": "arena", "k-drop": "heroDrop", "k-market": "market",
  "f-swap": "amm", "f-lp": "amm", "f-stake": "staking", "f-farm": "farm", "f-vote": "gauge", "f-bribe": "bribe", "f-curve": "curve", "f-referral": "referral",
  "f-fees": "feeRouter", "f-revenue": "revenue", "f-pol": "pol", "f-twap": "twap", "f-grant": "grant", "f-bounty": "bounty", "f-drop": "drop",
  "f-premium": "premium", "f-ladder": "ladder", "f-nftpool": "market", "f-nftloan": "nftLoan", "f-card": "uri",
  // the Frontier's markets are the Send Marketplace now
  "fr-auction": "market", "fr-bnpl": "market", "fr-positionMarket": "market", "fr-bazaar": "market",
  // Send Town (the place ids every Send Town worker uses)
  "rh-join": "idoffice", "rh-signin": "idoffice", "rh-checkin": "power", "rh-post": "wall", "rh-follow": "plaza", "rh-community": "halls", "rh-call": "calls", "rh-ghost": "ghosts", "rh-season": "season",
};
export const stepLoc = (s) => LOC[s.id] ?? (s.id.startsWith("fr-") ? s.id.slice(3) : s.id.startsWith("lab-") ? "lab" : s.id.startsWith("crown-") ? "crown" : "map");

function story() {
  P.story ??= { intros: {}, chapters: {}, titles: [], title: null };
  return P.story;
}

/** Chapters with their live steps and done state. */
export function chapters() {
  const all = campaign();
  const byId = new Map(all.map((s) => [s.id, s]));
  return CHAPTERS.map((c, i) => {
    const steps = c.steps
      .map((id) => byId.get(id))
      .filter((s) => s && !(s.ownerOnly && hidesOwnerFns())) // owner-only steps don't block other players (the testnet, sendy.gg's shared world), nor anyone past the Playground
      .map((s) => ({ ...s, loc: stepLoc(s) }));
    const done = steps.filter((s) => s.done()).length;
    return { ...c, n: i + 1, steps, done, complete: done === steps.length };
  });
}

/** The first unfinished step and its chapter (null when the story is over). */
export function objective() {
  const all = chapters();
  // a player signed in to Send Town with email only (no wallet) plays Send Town first: the rest of the realm moves money
  if (walletless()) {
    const town = all.find((c) => c.id === "town");
    const s = town?.steps.find((x) => !x.done());
    if (s) return { chapter: town, step: s };
  }
  for (const c of all) {
    const s = c.steps.find((x) => !x.done());
    if (s) return { chapter: c, step: s };
  }
  return null;
}

// --- dialogue -------------------------------------------------------------------------------
let box = null;
let queue = Promise.resolve();
let hushNow = null; // the conversation on screen's own Skip
// tucked away (the ▾ button, or on its own on a phone): the box is a small "💬 Sendy" bubble that opens it again. Nothing
// waits on a tucked conversation (go() spotlights straight away), and keys don't turn its pages
const phone = matchMedia("(max-width: 760px), (pointer: coarse)");
export const DLG_TUCK_MS = 7000; // a phone tucks the box this long after a line has finished, untouched
let tucked = false;
const tuckWaiters = new Set();
const untilRead = () => (tucked ? Promise.resolve() : Promise.race([queue, new Promise((r) => tuckWaiters.add(r))]));

function speaker(who) {
  if (who === undefined || who === "sendy") return { name: "Sendy", sendy: true, voice: 0 };
  if (typeof who === "number") return { name: CAST[who].name(), emoji: CAST[who].emoji, voice: who };
  return { voice: 3, ...who };
}

/**
 * Shows lines in the dialogue box, one after another. A line is a string
 * (Sendy speaks) or { who: "sendy" | cast index | { name, emoji }, text, act }.
 * Resolves when the player has read (or skipped) them all.
 */
export function say(lines) {
  const list = [lines].flat().map((l) => (typeof l === "string" ? { text: l } : l));
  queue = queue.then(() => show(list));
  return queue;
}

function show(list) {
  return new Promise((resolve) => {
    box?.remove();
    const portrait = h("div.dlg-portrait");
    const name = h("div.dlg-name.display");
    const text = h("p.dlg-text", { "aria-hidden": "true" }); // (typed a letter at a time: for the eyes)
    const said = h("p.sr-only", { "aria-live": "polite" }); // (the same line, whole, for a screen reader)
    const next = h("button.btn.btn-primary.btn-sm.dlg-next", { type: "button", "data-tip": "Next (Enter or Space)" }, "Next ▶");
    const skip = h("button.btn.btn-ghost.btn-sm.dlg-skip", { type: "button", "data-tip": "Skip the conversation (Esc)" }, "Skip");
    const tuck = h("button.dlg-tuck", { type: "button", "data-tip": "Tuck Sendy away (the 💬 bubble brings him back)", "aria-label": "Tuck the conversation away" }, "▾");
    const pill = h("button.dlg-pill", { type: "button", "data-tip": "Sendy has more to say: tap to read on", "aria-label": "Open the conversation" }, "💬 Sendy");
    box = h("div.dlg", { role: "dialog", "aria-label": "Conversation" }, portrait, h("div.dlg-body", name, text, said, h("div.dlg-actions", skip, next)), tuck, pill);
    document.body.append(box);
    tucked = false;
    const opening = box;
    requestAnimationFrame(() => opening.classList.add("open")); // the box may already be closing (a quick skip)
    Music?.duck(true);
    const mine = box;
    let i = 0;
    let typing = null;
    let typed = false;
    let closed = false;
    let tuckT = null;
    const setTucked = (on) => {
      clearTimeout(tuckT);
      tucked = on;
      mine.classList.toggle("dlg-min", on);
      if (on) {
        for (const r of tuckWaiters) r();
        tuckWaiters.clear();
      }
    };
    // a phone: tucked once the line is read and left alone a while
    const tuckLater = () => {
      clearTimeout(tuckT);
      if (phone.matches) tuckT = setTimeout(() => !closed && setTucked(true), DLG_TUCK_MS);
    };
    const close = () => {
      if (closed) return; // a double press on the last line closes this box once, and never the next one
      closed = true;
      if (hushNow === close) hushNow = null;
      clearTimeout(tuckT);
      if (box === mine) tucked = false;
      removeEventListener("keydown", onKey);
      mine.classList.remove("open");
      setTimeout(() => mine.remove(), 250);
      if (box === mine) box = null;
      Music?.duck(false);
      resolve();
    };
    const line = () => {
      const l = list[i];
      const sp = speaker(l.who);
      name.textContent = sp.name;
      portrait.replaceChildren();
      if (sp.sendy) {
        const sendy = sendy2d(112);
        portrait.append(sendy.el);
        const act = l.act ?? (i === 0 ? equipped().emote : null); // he greets you with the emote you picked
        if (act) sendy.play(act);
      } else {
        portrait.append(h("div.dlg-emoji", sp.emoji ?? "🙂"));
      }
      next.textContent = i === list.length - 1 ? "Got it ✓" : "Next ▶";
      typed = false;
      const line = l.text.replaceAll("{name}", P.name || "Sender");
      said.textContent = line;
      typing = typewriter(text, line, { cps: 60, onChar: () => SFX.play("type") });
      typing.then(() => ((typed = true), tuckLater()));
    };
    const advance = () => {
      if (closed) return;
      if (!typed) {
        typing.skip();
        return;
      }
      i++;
      if (i >= list.length) close();
      else line();
    };
    const onKey = (e) => {
      if (mine.classList.contains("dlg-min")) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        advance();
      } else if (e.key === "Escape") close();
    };
    next.onclick = advance;
    skip.onclick = close;
    tuck.onclick = () => setTucked(true);
    pill.onclick = () => (setTucked(false), typed && tuckLater());
    text.addEventListener("click", advance);
    addEventListener("keydown", onKey);
    hushNow = close;
    line();
  });
}

/** Ends the conversation on screen, as its Skip does: you walked out of the place it was about (main.js). */
export function hush() {
  hushNow?.();
}

// --- objectives and "Go" ----------------------------------------------------------------
let navigate = (loc) => (goRoute(loc === "map" ? "map" : `loc/${loc}`));
export function setNavigator(fn) {
  navigate = fn;
}

/** Walks to the step's building and spotlights the control that does it. */
export async function go(step) {
  const loc = step.loc ?? stepLoc(step);
  navigate(loc, step); // the 3D world shows a beacon and keeps the step, to spotlight it once you're in
  for (let tries = 0; tries < 30; tries++) {
    await new Promise((r) => setTimeout(r, 200));
    await untilRead(); // a first visit's welcome plays first; the spotlight comes after "Got it" (or once it's tucked away)
    let target = findTarget(step, { unfold: tries >= 10 });
    if (target) {
      // a building draws its stations as their reads come in: let it settle, so the spotlight lands on the
      // control that stays (a redrawn station replaces it; a station drawn above may add an earlier match)
      for (let k = 0; k < 4; k++) {
        await new Promise((r) => setTimeout(r, 450));
        const again = findTarget(step);
        if (!again || again === target) break;
        target = again;
      }
      spotlight(target, step.title, { refind: () => findTarget(step) });
      return;
    }
    // a step that can also be done elsewhere (the HUD's Send ID chip) points there when the building has nothing to press
    const alt = tries >= 12 && step.fallback ? [...document.querySelectorAll(step.fallback)].find(shown) : null;
    if (alt) {
      spotlight(alt, step.title, { refind: () => [...document.querySelectorAll(step.fallback)].find(shown) });
      return;
    }
    // nothing to press for it yet (no hero for a quest, no Send ID for a post): the building's signpost
    // to what comes first is tagged with that earlier step, so point there and say so
    const pre = tries >= 18 ? prerequisite(step) : null;
    if (pre) {
      spotlight(pre.el, `First: ${pre.step.title}`, { refind: () => prerequisite(step)?.el });
      return;
    }
  }
}

/** A shown control in the building for a step not done yet, other than this one (what this one needs first). */
function prerequisite(step) {
  const open = new Map(chapters().flatMap((c) => c.steps).filter((s) => s.id !== step.id && !s.done()).map((s) => [s.id, s]));
  for (const el of document.querySelectorAll(".scene [data-step]")) {
    if (!shown(el)) continue;
    const s = el.dataset.step.split(/\s+/).map((id) => open.get(id)).find(Boolean);
    if (s) return { el, step: s };
  }
  return null;
}

// shown on the page: laid out, and not inside a closed fold (a closed <details> hides its content
// without taking it out of the layout tree, so offsetParent alone counts it as visible)
const folded = (e) => Boolean(e.closest("details:not([open]) > :not(summary)"));
const shown = (e) => e.offsetParent !== null && !folded(e);

function findTarget(step, { unfold = false } = {}) {
  const sel = [`[data-step~="${step.id}"]`];
  for (const [c, f] of step.pairs ?? []) sel.push(`[data-fn~="${c}.${f}"]`);
  for (const s of sel) {
    const el = [...document.querySelectorAll(s)].find(shown);
    if (el) return el;
  }
  if (!unfold) return null;
  // it is on the page but not on the building's simple card: open the whole page (engine/front.js)
  for (const s of sel) if ([...document.querySelectorAll(s)].some(openFor)) return [...document.querySelectorAll(s)].find(shown) ?? findTarget(step, { unfold });
  // the only control for it is in a closed fold (an owner's desk, a "more" section): open the fold
  for (const s of sel) {
    const el = [...document.querySelectorAll(s)].find((e) => folded(e) && e.closest("details").offsetParent !== null);
    if (el) {
      for (let d = el.closest("details:not([open])"); d; d = d.parentElement?.closest("details:not([open])")) d.open = true;
      return el;
    }
  }
  return null;
}

// --- progress: steps and chapters ---------------------------------------------------------
const listeners = new Set();
export function onStory(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Pays out finished steps (campaign XP) and finished chapters (a chest and a title). */
let checking = false;
export async function check() {
  if (checking) return;
  checking = true;
  try {
    await settle();
  } finally {
    checking = false;
  }
}
async function settle() {
  settleCampaign();
  const st = story();
  let finished = false;
  for (const c of chapters()) {
    if (c.complete && !st.chapters[c.id]) {
      st.chapters[c.id] = Date.now();
      if (!st.titles.includes(c.reward.title)) st.titles.push(c.reward.title);
      st.title = c.reward.title;
      P.shards += c.reward.shards;
      save();
      stepDone("chapter", c.id); // (told now: the reveal below waits on the player)
      Music?.sting("chapter");
      SFX.play("levelup");
      burst(null, { kind: "confetti", count: 90 });
      await reveal({ title: c.side ? "Side chapter complete" : `Chapter ${c.n} complete`, subtitle: c.title, icon: "👑", rarity: c.n >= 7 ? "legendary" : c.n >= 4 ? "epic" : "rare", note: `New title: ${c.reward.title} · +${c.reward.shards} 💎` });
      gainXP(150 + 50 * c.n);
      finished = true;
    }
  }
  for (const fn of listeners) fn();
  if (finished) await maybeIntro(); // the next chapter begins
}

/** The current chapter's intro, once. */
export async function maybeIntro() {
  const o = objective();
  if (!o) return;
  const st = story();
  if (st.intros[o.chapter.id]) return;
  st.intros[o.chapter.id] = Date.now();
  save();
  Music?.sting("chapter");
  toast(o.chapter.side ? `📖 Side chapter: ${o.chapter.title}` : `📖 Chapter ${o.chapter.n}: ${o.chapter.title}`, { kind: "gold", ms: 3600 });
  await say(o.chapter.intro);
}

export const Story = { CHAPTERS, chapters, objective, say, hush, go, check, maybeIntro, onStory, setNavigator, stepLoc };
export { C };
