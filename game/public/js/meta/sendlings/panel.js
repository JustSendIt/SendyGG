// The 🧸 My Sendling sheet (Menu → My Sendling, or the HUD's 🧸 pill): everything a player does with the Sendling
// they play as, in the world, one sheet deep (so every button is within three clicks of the front door):
//
//   🎁 Toy Box       claim the free one (every Send ID, once); open a box; wait for the block that settles it (the
//                    game server's keeper settles every opened box; past a short wait you may settle it yourself);
//                    the ten choices as small 3D pictures with their traits and Shine; adopt one
//   🧸 Sendlings     every Sendling you hold: play as one, name it
//   👕 Dress         its sixteen slots (ten named, six spare), what you have to put on (wardrobe items, a two-handed
//                    toy filling both hands, and Season Hall items, which fit head, face, back and trail), on and off,
//                    saved looks
//   🌀 Element       its element (its box's), the element gear it shows and its skill tree: a branch to pick at each
//                    tier its level reaches, every 10 levels (elementview.js, ELEMENTS.md)
//   💛 Care          its Frenship (a point each day you play and earn XP: no button), feed it a treat: a little show
//                    on the turntable and on you in the world
//   (the top)        its level, the level it started at, base Shine, Frenship and the Sendlands' thirteen skills
//                    with what its wearables add (stats.js, SENDLINGSTATS.md)
//   🔗 More          the steering bar (hud.js: slots and the Pocket while you walk) and every Sendling Isle place's
//                    2D Play tab: the Hatchery, the Fitting Room, the Pocket, the Loom, the workshop, prize draws,
//                    the rally, rentals, offers
//
// Every move is a real transaction through the game's path (sendlings/chain.js): relayed for a signed-in Send ID,
// else the wallet's; a staked adoption is always the wallet's (it moves SEND).
import { clear, h, setDisabled } from "../../ui.js";
import { errorBox } from "../../engine/oops.js";
import { G, me } from "../../game.js";
import { LOCATIONS } from "../../engine/locations.js";
import { isGuest, signUp } from "../../engine/guest.js";
import { RH, onRh, rhIsRelayable, rhNudge, rhSignedIn, rhRelayOff } from "../../sendrh/rh.js";
import { fmtSend } from "../../screens/kit.js";
import { ownerDesksHere } from "../../engine/meta.js";
import { Menu } from "../menu.js";
import { P } from "../../state.js";
import { turntable } from "../social/wardrobe.js";
import * as C from "./chain.js";
import { SLOT_ICON, bandOf, big, nameRefusal, packColors, rarityOfShine, serialOf, settlesNow, validSendlingName } from "./data.js";
import { elementTree } from "./elementview.js";
import { ELEMENTS, gearTitle } from "./elements.js";
import { looksData } from "./look.js";
import { FRENSHIP_RULE, choiceLevels, frenshipText, playOf, skillsEl, statsOf } from "./stats.js";
import { wardrobeView } from "./wardrobe-view.js";
import { onArrived } from "./arrived.js";
import { createThumbs } from "./thumbs.js";
import { sendmasCard, sendmasProgress } from "../sendmas.js";
import { celebrate, refresh as refreshMine } from "./index.js";
import { fmtN as int } from "../../engine/fmt.js";
import { num as n } from "../../helpers.js";

const TRAITS = ["Energy", "Grit", "Moxie", "Brains"];
const TRAIT_ICON = ["⚡", "🪨", "😎", "🧠"];
const TREAT_ICON = { 1: "🍪", 2: "🎂", 3: "🍬", 4: "🍭" };
/** The treats as the game names them (the chain's names say Friendship: it is Frenship now). */
const TREAT_NAMES = { 1: "Small XP Treat", 2: "Big XP Treat", 3: "Small Frenship Treat", 4: "Big Frenship Treat" };
/** The 2D Play tabs this sheet links to: every place on Sendling Isle, by module (a world without one shows why). */
const LINKS = [
  ["sendling", "🥚", "The Hatchery", "Toy Boxes for SEND, skill points, hero jobs, Fuel, the Send-off"],
  ["wardrobe", "🪞", "The Fitting Room", "The shop, the mirror's sixteen slots, outfit sets, saved looks, lending your pieces"],
  ["sendlingPocket", "👛", "The Pocket", "ERC-20s your Sendling carries: put them in, take them out"],
  ["dayCare", "🏡", "Sendling Day Care", "Away for a while? It's looked after every 12 hours while it stays, so its Frenship holds (no XP: that's for playing)"],
  ["workshop", "🔧", "Toy Workshop", "Recycle wardrobe copies into materials, build new ones, crack Capsule Eggs"],
  ["prizeDraw", "🎟️", "Prize Draws", "Enter your earned Prize Tickets in the owner's draws"],
  ["rally", "🏁", "Rarity Rally", "Submit your Sendling's Shine, Frenship and XP to the season's boards"],
  ["rental", "🤝", "Borrow a Buddy", "Rent a Sendling to play, or list yours for rent"],
  ["offers", "💰", "Bazaar Offers", "Bid on a Sendling or an item, or accept a bid on yours"],
  ["loom", "🧵", "The Loom", "The owner's desk: weave new wardrobe kinds and their slots, sets, prices, mints"],
];
const placeFor = (mod) => (LOCATIONS[mod] ? mod : Object.keys(LOCATIONS).find((id) => LOCATIONS[id].mod === mod) ?? null);
/** The module a linked place needs on this world (the Loom is the wardrobe's owner desk). */
const modOf = (id) => LOCATIONS[id]?.mod ?? id;

let sheet = null;

export function openSendlingSheet({ focus = null, slot = null } = {}) {
  sheet?.close?.();
  // the turntable, slots and meters are the social layer's (meta-social.css), which may not have started yet
  for (const href of ["/css/meta-social.css", "/css/meta-sendlings.css"]) if (!document.querySelector(`link[href="${href}"]`)) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href }));
  const cleanups = [];
  const st = { mine: null, ids: [], infos: [], pick: null, thumbs: null, snaps: new Map(), waits: new Map(), tick: null, slot: Number.isInteger(slot) ? slot : null };
  const status = h("p.sl-status", { role: "status", "aria-live": "polite" });
  const say = (t) => (status.textContent = t ?? "");

  // --- the stage: your Sendling turning (or the choice you're looking at) -------------------------------------
  const tt = turntable({ colors: null, size: [300, 320] });
  tt.el.classList.add("sl-turn");
  const sum = h("div.sl-sum");
  const top = h("div.sl-top", h("div.sl-stage", tt.el), sum);
  const showOnStage = async (look) => tt.dress(look);

  // --- the sections ---------------------------------------------------------------------------------------------
  const sec = (cls, title, sub) => {
    const body = h("div.sl-sec-body");
    const el = h(`section.sl-sec.${cls}`, h("h3.meta-soc-h", title, sub ? h("small", ` · ${sub}`) : null), body);
    return { el, body };
  };
  const box = sec("sl-box", "🎁 Toy Box", "one free for every Send ID");
  const mine = sec("sl-mine", "🧸 Your Sendlings", "the one you play as is you in the world");
  const dress = sec("sl-dress", "👕 Wardrobe", "every slot in one place; what it wears goes with it");
  const elem = sec("sl-elem", "🌀 Element", "its gear and skill tree: an upgrade every 10 levels");
  const care = sec("sl-care", "💛 Care", "Frenship and treats");
  const more = sec("sl-more", "🔗 More", "the rest of the Sendlings, in Play");
  const jump = (s) => () => s.el.scrollIntoView({ block: "start", behavior: "instant" });
  const nav = h(
    "nav.meta-soc-jump.sl-jump",
    { "aria-label": "Sections" },
    [
      [box, "🎁 Toy Box", "Claim, open and adopt"],
      [mine, "🧸 Sendlings", "Play as one, name it"],
      [dress, "👕 Wardrobe", "Every slot, your items and colors"],
      [elem, "🌀 Element", "Its element gear: pick a skill-tree upgrade every 10 levels"],
      [care, "💛 Care", "Its Frenship, feed it a treat"],
      [more, "🔗 More", "The steering bar and every Sendling place"],
    ].map(([s, label, tip]) => h("button.chip.btnlike", { type: "button", "data-tip": tip, onclick: jump(s) }, label)),
  );
  const body = h("div.sl-sheet", nav, top, status, box.el, mine.el, dress.el, elem.el, care.el, more.el);

  const pnl = Menu.panel({
    id: "sendling",
    title: "🧸 My Sendling",
    wide: true,
    body,
    onClose: () => {
      for (const f of cleanups) f();
      clearInterval(st.tick);
      st.thumbs?.dispose();
      tt.dispose();
      sheet = null;
    },
  });
  sheet = pnl;

  // --- reading ----------------------------------------------------------------------------------------------------
  async function read() {
    st.mine = await refreshMine();
    st.ids = C.hasSendlings() && RH.account > 0 ? await C.idsOf() : [];
    st.infos = await Promise.all(st.ids.map((id) => C.infoOf(id)));
  }
  // one redraw at a time; one asked for meanwhile runs right after (and its caller waits for that one)
  let drawing = null, again = false;
  function redraw() {
    if (drawing) {
      again = true;
      return drawing.then(() => drawing);
    }
    drawing = (async () => {
      try {
        await read();
        // each section draws on its own: one that can't read says so and the rest still draw
        const one = (s, fn) => fn().catch((e) => s.body.replaceChildren(errorBox("Couldn't read this part", "Try again in a moment.", { detail: e.shortMessage ?? e.message ?? e, retry: () => redraw() })));
        await Promise.all([drawTop().catch(() => {}), one(box, drawBox), one(mine, drawMine), one(dress, drawDress), one(elem, drawElem), one(care, drawCare), one(more, async () => drawMore())]);
        if (/^Reading|^Couldn't/.test(status.textContent)) say("");
      } catch (e) {
        say(`Couldn't read your Sendlings: ${e.shortMessage ?? e.message ?? e}`);
      } finally {
        drawing = null;
        if (again && sheet === pnl) {
          again = false;
          redraw();
        }
      }
    })();
    return drawing;
  }
  const after = async (r, then) => {
    if (r) {
      await redraw();
      then?.(r);
    }
    return r;
  };

  // a gate for every section: the world's module, an account, a Send ID
  function gate(el) {
    if (!C.hasSendlings()) return el.replaceChildren(h("p.dim", "This world's diamond has no Sendlings yet.")), true;
    if (isGuest()) {
      el.replaceChildren(h("p", "A Sendling belongs to a Send ID. Sign up free (no wallet) and your free Toy Box waits for you."), h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Make your free account and Send ID: one screen, no wallet needed", onclick: signUp }, "🆔 Sign up free"));
      return true;
    }
    if (!(RH.account > 0)) {
      el.replaceChildren(h("p", "A Sendling belongs to a Send ID: get yours at the ID Office, free, then claim your free Toy Box here."), h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Warp to the ID Office's door", onclick: () => (pnl.close(), window.meta?.warp?.({ place: "idoffice" })) }, "⤳ Get your Send ID"));
      return true;
    }
    return false;
  }
  const active = () => st.mine?.active ?? 0n;
  const activeInfo = () => st.infos.find((v) => big(v.id) === active()) ?? st.mine?.info ?? null;

  // --- the top: the stage and the summary -----------------------------------------------------------------------
  async function drawTop() {
    const v = activeInfo();
    const L = await looksData();
    if (!v || !st.mine?.look) {
      if (!st.pick) await showOnStage({ loadout: await C.seasonLoadout().catch(() => ({})), colors: window.metaSocial?.players.me.colors ?? null, sendling: null });
      // (the next step beside the stage, in view: a guest's free sign-up, else the Toy Box)
      const next = isGuest()
        ? h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Make your free account and Send ID: one screen, no wallet needed", onclick: signUp }, "🆔 Sign up free")
        : h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Claim it, open it, adopt one", onclick: jump(box) }, "🎁 Your free Toy Box");
      sum.replaceChildren(h("b.sl-name", "No Sendling yet"), h("p.dim", "You play as Sendy's own look. Claim your free Toy Box, open it and adopt one of the ten inside: then it's you, on the chain and in the world."), next);
      return;
    }
    if (!st.pick) await showOnStage({ loadout: await C.seasonLoadout().catch(() => ({})), sendling: st.mine.look });
    const shape = L ? bandOf(L.eyeShape.bands, n(v.traits[4])) : null;
    const colour = L ? bandOf(L.eyeColour.bands, n(v.traits[5])) : null;
    const pal = packColors(L, n(v.tint));
    const xpSpan = Math.max(1, n(v.nextLevelXp) - n(v.levelXp));
    const [s, pl] = await Promise.all([statsOf(v.id), playOf(v.id)]);
    const kit = await import("../../screens/kit.js");
    const now = await kit.now().catch(() => Date.now() / 1000);
    clear(
      sum,
      h("div.sl-namerow", h("b.sl-name", v.name), h("span.sl-lv", `Lv ${int(v.level)}`), s ? h("small.dim", { "data-tip": "Its rarity (rolled 1 to 10 in its Toy Box): it sets its base Shine" }, `rarity ★${s.baseLevel}`) : null),
      h(
        "div.sl-facts",
        h("span.chip", { "data-tip": `Shine Score: its base Shine ${int(v.baseShine)} plus ${int(v.wardrobeShine)} from what it wears` }, `✨ Shine ${int(v.shine)}`),
        h("span.chip", { "data-tip": `Base Shine (its base rarity score): 300 + 30 for each point of its rarity roll${s ? ` (★${s.baseLevel})` : ""}` }, `🌟 Base ${int(v.baseShine)}`),
        s?.element !== null && s?.element !== undefined && ELEMENTS[s.element] ? h("span.chip.sl-el-chip", { style: { "--el": ELEMENTS[s.element].palette.body }, "data-tip": `Its element, from its Toy Box: ${gearTitle(s.element, s.gearTier)}, gear tier ${s.gearTier}${s.toPick ? ` (${s.toPick} to pick in 🌀 Element)` : ""}` }, `${ELEMENTS[s.element].icon} ${ELEMENTS[s.element].name} · T${s.gearTier}`) : null,
        h("span.chip.sl-tint", { style: pal ? { "--a": pal.primary, "--b": pal.secondary, "--c": pal.accent } : {}, "data-tip": "Its tint pack: the colors it wears in the world" }, h("i", { "aria-hidden": "true" }), v.tintName),
        shape ? h("span.chip", { "data-tip": `Eye Shape ${n(v.traits[4])}: the ${shape.name} band` }, `👁️ ${shape.name}`) : null,
        colour ? h("span.chip", { "data-tip": `Eye Color ${n(v.traits[5])}: the ${colour.name} band` }, `🎨 ${colour.name} eyes`) : null,
      ),
      h("div.sl-traits", TRAITS.map((t, i) => h("span.sl-trait", { "data-tip": `${t}: ${n(v.shown[i])} shown (base ${n(v.base[i])}, with its tint pack and skill points ${n(v.traits[i])}, plus what it wears)` }, h("i", { "aria-hidden": "true" }, TRAIT_ICON[i]), h("small", t), h("b", int(v.shown[i]))))),
      meterEl("Frenship", n(v.friendship), Math.max(30, n(v.friendship)), s ? frenshipText(s, pl, now) : `${int(v.friendship)}`, FRENSHIP_RULE, "pink"),
      n(v.level) >= 99 ? meterEl("Level 99", 1, 1, `${int(v.xp)} XP`, "The top level") : meterEl(`Level ${int(v.level)}`, n(v.xp) - n(v.levelXp), xpSpan, `${int(v.xp)} / ${int(v.nextLevelXp)} XP`, "XP: from play, treats and a share of all the XP you earn (ride-along)"),
      s ? skillsEl(s) : null,
    );
  }

  // --- 🎁 Toy Box ----------------------------------------------------------------------------------------------
  async function drawBox() {
    if (gate(box.body)) return;
    const a = st.mine?.account;
    const kids = [];
    if (a && !a.starterClaimed) {
      kids.push(
        h(
          "div.sl-cta",
          h("p", "Every Send ID gets one Toy Box, free, for ever. Ten Sendlings are inside, and the one you adopt is you: your look in the world, on the chain."),
          h(
            "button.btn.btn-gold.sl-big",
            {
              type: "button",
              "data-tip": "sendlingClaimStarter(): your one free Toy Box (no SEND: just the move)",
              "data-fn": "SendlingFacet.sendlingClaimStarter",
              onclick: async () => after(await C.claimStarter(), () => say("A sealed Toy Box is yours: open it next.")),
            },
            "🎁 Claim my free Toy Box",
          ),
        ),
      );
    }
    const boxes = st.infos.filter((v) => [1, 2, 3].includes(n(v.status)));
    for (const v of boxes) kids.push(await boxCard(v));
    if (!kids.length) kids.push(h("p.dim", a?.starterClaimed ? "No Toy Box waiting: your free one is claimed. More come from the Toy Shop." : ""));
    const shop = placeFor("sendling");
    kids.push(h("small.dim.sl-note", "More Toy Boxes are sold for SEND at the Toy Shop (all of it to the Send treasury). ", shop ? h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "The Sendlings' Play tab: the Toy Shop and every detail", onclick: () => toPlace(shop) }, "🛒 Toy Shop") : null));
    box.body.replaceChildren(...kids);
  }

  async function boxCard(v) {
    const id = big(v.id);
    const s = n(v.status);
    const head = h("div.sl-boxhead", h("span.sl-boxico", { "aria-hidden": "true" }, s === 1 ? "🎁" : s === 2 ? "🎲" : "📦"), h("div", h("b", `Toy Box #${serialOf(id)}`), h("small.dim", s === 1 ? "Sealed" : s === 2 ? "Opening: the next block picks the ten" : "Open: pick one")));
    if (s === 1) {
      return h("div.sl-boxcard", head, h("button.btn.btn-primary", { type: "button", "data-tip": "sendlingOpen(id): commits to this block; the block after it fixes the ten inside (nobody chooses them)", "data-fn": "SendlingFacet.sendlingOpen", onclick: async () => after(await C.openBox(id), () => say("Opened: waiting for the next block to settle it…")) }, "📦 Open it"));
    }
    if (s === 2) return h("div.sl-boxcard", head, waitEl(v));
    // opened: the ten choices
    const L = await looksData();
    const choices = [...(await C.choicesOf(id))];
    const starts = await choiceLevels(id); // the level each one starts at (1–10): it sets its base Shine
    // a box whose opening lapsed (re-armed) gives one Sendling: the lowest-Shine of the ten (sendlingInfo.forced)
    const forced = n(v.forced ?? 255);
    if (forced !== 255 && st.pick?.box !== id) st.pick = { box: id, choice: forced };
    st.thumbs ??= createThumbs();
    const grid = h("div.sl-choices", { role: "listbox", "aria-label": "The ten Sendlings in this box" });
    const pickBar = h("div.sl-pickbar");
    const drawPick = () => {
      const c = st.pick?.box === id ? choices[st.pick.choice] : null;
      for (const t of grid.children) t.setAttribute("aria-selected", String(Number(t.dataset.choice) === st.pick?.choice && st.pick?.box === id));
      if (!c) return pickBar.replaceChildren(h("small.dim", "Tap one to see it turning above, then adopt it."));
      const stake = big(c.minFuel);
      const pack = L?.tintPacks?.[n(c.tint)]?.name ?? `Tint ${n(c.tint)}`;
      clear(
        pickBar,
        h(
          "button.btn.btn-primary.sl-big",
          {
            type: "button",
            "data-tip": stake ? `sendlingAdopt(id, ${n(c.choice)}): stakes ${fmtSend(stake, 0)} from your wallet as its Fuel (back in full at a Send-off): your wallet signs` : `sendlingAdopt(id, ${n(c.choice)}): this one becomes yours, and the one you play as if you play as none (no stake from this box: no SEND)`,
            "data-fn": "SendlingFacet.sendlingAdopt",
            onclick: async () => {
              const r = await C.adopt(id, n(c.choice), stake > 0n);
              st.pick = null;
              await after(r, () => {
                say("Adopted! That's you now: look at yourself in the world.");
                nav.scrollIntoView({ block: "start", behavior: "instant" }); // the turntable: your new Sendling
                celebrate("pat");
              });
            },
          },
          `💛 Adopt #${n(c.choice) + 1} (${pack})`,
        ),
        stake ? h("small.dim", `Stakes ${fmtSend(stake, 0)} as its Fuel.`) : null,
      );
    };
    choices.forEach((c, i) => {
      if (forced !== 255 && i !== forced) return; // not this box's to give
      const pack = L?.tintPacks?.[n(c.tint)]?.name ?? `Tint ${n(c.tint)}`;
      const shape = L ? bandOf(L.eyeShape.bands, n(c.traits[4])).name : "";
      const colour = L ? bandOf(L.eyeColour.bands, n(c.traits[5])).name : "";
      const pic = h("span.sl-thumb", { "aria-hidden": "true" });
      const tile = h(
        `button.sl-choice.rar-${rarityOfShine(n(c.shine))}`,
        {
          type: "button",
          role: "option",
          "data-choice": String(i),
          "aria-selected": "false",
          "data-tip": `#${i + 1}: ${pack}, ${shape} eyes in ${colour}.${starts ? ` Starts at level ${starts[i].level}.` : ""} ${TRAITS.map((t, k) => `${t} ${n(c.traits[k])}`).join(", ")}. Base Shine ${int(c.shine)}.`,
          onclick: () => {
            st.pick = { box: id, choice: i };
            showOnStage({ sendling: { id: 1, tint: n(c.tint), eyeShape: n(c.traits[4]), eyeColour: n(c.traits[5]), worn: [] } });
            drawPick();
          },
        },
        pic,
        h("b", `#${i + 1} · ${starts ? `Lv ${starts[i].level} · ` : ""}✨ ${int(c.shine)}`),
        h("small", pack),
        h("small.sl-eyes", `${shape} · ${colour}`),
        h("span.sl-mini", TRAITS.map((t, k) => h("i", { title: t }, `${TRAIT_ICON[k]}${n(c.traits[k])}`))),
      );
      grid.append(tile);
      // each picture is drawn once a sheet (a redraw moves the same canvas into the new tile)
      const key = `${id}:${i}`;
      if (!st.snaps.has(key)) st.snaps.set(key, st.thumbs.snap({ tint: n(c.tint), eyeShape: n(c.traits[4]), eyeColour: n(c.traits[5]) }));
      st.snaps.get(key).then((cv) => cv && pic.replaceChildren(cv));
    });
    drawPick();
    const lapsed = forced === 255 ? null : h("p.dim", { "data-tip": "sendlingInfo.forced: the box's opening lapsed and was re-armed, so it gives this one choice (the lowest-Shine of the ten its new seed shows): letting a roll lapse never pays" }, `Its opening lapsed and was re-armed: this box gives one Sendling, #${forced + 1}.`);
    return h("div.sl-boxcard.is-open", head, lapsed, grid, pickBar);
  }

  /** An opening box: the block it waits for, the keeper's settle, and (after a short wait) a settle of your own. */
  function waitEl(v) {
    const id = big(v.id);
    const line = h("small.dim", `Committed at block ${int(v.commitBlock)}; it settles from block ${int(v.settleFrom)}.`);
    const own = h("button.btn.btn-ghost.btn-sm", { type: "button", hidden: true, "data-tip": "sendlingSettle(id): anyone may, once the block after the opening is in (the game server's keeper does it for everyone)", "data-fn": "SendlingFacet.sendlingSettle", onclick: async () => after(await C.settleBox(id)) }, "🎲 Settle it now");
    const el = h("div.sl-wait", h("span.sl-spin", { "aria-hidden": "true" }), h("div", h("b", "The next block's hash picks the ten…"), line), own);
    const key = String(id);
    if (!st.waits.has(key)) {
      const w = { since: Date.now(), tried: false, nudgedAt: 0 };
      st.waits.set(key, w);
      const poll = async () => {
        if (sheet !== pnl || st.waits.get(key) !== w) return;
        try {
          const info = await C.infoOf(id);
          if (n(info.status) !== 2) {
            st.waits.delete(key);
            return void redraw();
          }
          const clk = await C.blockClock();
          const head = clk.n;
          const ready = settlesNow(clk, info.settleFrom); // (a transaction lands in head + 1, or at head on a parent-chain clock)
          line.textContent = ready ? `Block ${int(head)}: settling now…` : `Block ${int(head)} of ${int(info.settleFrom)}: waiting for the chain to move…`;
          const waited = Date.now() - w.since;
          own.hidden = waited < 12_000;
          // on a parent-chain clock (Robinhood Chain) block.number is the latest block's parent block, which nothing
          // renews on an idle chain: after a while, ask the server for a block (rate-limited there), then read again (#35)
          if (!ready && clk.parent && waited >= 20_000 && Date.now() - w.nudgedAt >= 20_000 && rhSignedIn()) {
            w.nudgedAt = Date.now();
            await rhNudge();
          }
          // the keeper settles every box; if it hasn't in a while and the relay can do it for free, do it yourself
          if (ready && waited > 15_000 && !w.tried && !G.busy && rhSignedIn() && !rhRelayOff() && (await rhIsRelayable("SendlingFacet", "sendlingSettle"))) {
            w.tried = true;
            const r = await C.settleBox(id);
            if (r) return void (st.waits.delete(key), redraw());
          }
        } catch {}
        setTimeout(poll, 1500);
      };
      setTimeout(poll, 800);
    }
    return el;
  }

  // --- 🧸 Your Sendlings ------------------------------------------------------------------------------------------
  async function drawMine() {
    if (gate(mine.body)) return;
    const L = await looksData();
    const list = st.infos.filter((v) => n(v.status) === 4);
    if (!list.length) return mine.body.replaceChildren(h("p.dim", "None yet: adopt one from a Toy Box."));
    const nameIn = h("input.sl-namein", { type: "text", maxlength: 25, placeholder: "A name, 1–25 characters", "aria-label": "A name for the Sendling you play as", "data-tip": "Unique in any case; letters, digits, spaces and plain punctuation only (no quotes or backslash, no leading @, no “sendrh”)" });
    const act = active();
    const rows = list.map((v) => {
      const pal = packColors(L, n(v.tint));
      const on = big(v.id) === act;
      return h(
        `li.sl-row${on ? ".is-on" : ""}`,
        h("span.meta-soc-sw", { style: pal ? { "--a": pal.primary, "--b": pal.secondary, "--c": pal.accent } : {}, "aria-hidden": "true" }),
        h("span.sl-rowtxt", h("b", v.name), h("small", `Lv ${int(v.level)} · ✨ ${int(v.shine)} · ${v.tintName}${v.rented ? " · rented" : ""}`)),
        on
          ? h("span.sl-playing", "▶ You play as it")
          : h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": `sendlingSetActive: play as ${v.name} (its look is yours in the world)`, "data-fn": "SendlingCareFacet.sendlingSetActive", onclick: async () => after(await C.setActive(v.id)) }, "▶ Play as it"),
      );
    });
    const cur = list.find((v) => big(v.id) === act);
    mine.body.replaceChildren(
      h("ul.sl-rows", rows),
      cur
        ? h(
            "div.row.wrap.sl-namebar",
            h("label.field", h("span", `Name ${cur.named ? "(rename) " : ""}${cur.name}`), nameIn),
            h(
              "button.btn.btn-ghost.btn-sm",
              {
                type: "button",
                "data-tip": "sendlingName(id, name): unique, 1–25 characters; it shows on your nameplate",
                "data-fn": "SendlingCareFacet.sendlingName",
                onclick: async () => {
                  const name = nameIn.value.trim();
                  if (!name) return say("Type a name first.");
                  const RULE = "1–25 characters of letters, digits, spaces and plain punctuation; no quotes or backslash, no space at either end or two in a row, no leading @, no “sendrh”";
                  if (!validSendlingName(name)) return say(`“${name}” breaks the name rule: ${RULE}.`);
                  // as sendlingName checks it for this Send ID and this Sendling (T16): taken, blocked, cleared by its own moderator wallet, or held for another
                  const [free, why] = await C.nameAvailableFor(name, cur.id).catch(() => [false, 255]);
                  if (!free) return say(nameRefusal(why, name, [3, 4, 5].includes(Number(why)) ? await C.nameHeldFor(name).catch(() => 0n) : 0n));
                  await after(await C.nameIt(cur.id, name), () => say(`Hello, ${name}! Everyone around you sees the name now.`));
                },
              },
              "🏷️ Name it",
            ),
          )
        : h("p.dim", "You play as none of them: pick one above."),
    );
  }

  // --- 👕 Wardrobe: the one place to dress ---------------------------------------------------------------------------
  // wardrobe-view.js draws it (the launch pad's Dress the same): every slot at once, press one and the list shows only
  // what fits it, its saved looks under it. No colours here: a Sendling's look is its own, from its Toy Box.
  /** The running hunt's count towards its prize (../sendmas.js: the Sendmas Wrap, the 2027 Firework Wings), at the wardrobe's top until it is over; null for none. */
  const sendmasEl = async () => sendmasCard(await Promise.resolve(sendmasProgress()).catch(() => null), { signedIn: Boolean(RH.account) });
  async function drawDress() {
    if (gate(dress.body)) return;
    const v = activeInfo();
    if (!v || !st.mine?.look || !C.hasWardrobe()) return drawAccountLook();
    const id = big(v.id);
    const view = await wardrobeView(id, { say, after, state: st });
    dress.body.replaceChildren(...[await sendmasEl()].filter(Boolean), view.grid, view.listHead, view.list, h("h4.sl-h4", "Saved looks"), view.looksEl);
  }

  /** The wardrobe without a Sendling: the Send ID's own Season Hall look (seasonEquip) and your colours. */
  async function drawAccountLook() {
    const W = await import("../social/wardrobe.js");
    const state = await W.wardrobe(Number(RH.account)).catch(() => ({ live: false, loadout: {}, owned: [] }));
    const nudge = h("p.dim", C.hasWardrobe() ? "Adopt your free Sendling (the Toy Box above) and every slot is yours to dress, the 🛞 Vehicle wrap's too. Until then you wear your Send ID's Season Hall items:" : "This world has no Wardrobe module: you wear your Send ID's Season Hall items.");
    const wearIt = async (slot, itemId, label) => after(await W.equip(slot, itemId, label), () => window.metaSocial?.sendLook?.());
    const grid = h(
      "div.meta-ward-slots.sl-slots",
      W.SLOTS.map((s) => {
        const it = state.owned.find((x) => x.id === state.loadout[s]);
        return h(
          `div.meta-ward-slot.sl-slot${it ? ".is-worn" : ""}`,
          h("small.meta-ward-slotname", `${W.SLOT_ICON[s]} ${W.SLOT_NAME[s]}`),
          it?.icon ? h("span.meta-ward-ico", h("img", { src: `/${String(it.icon).replace(/^\//, "")}`, alt: "", width: 40, height: 40, loading: "lazy" })) : h("span.meta-ward-ico.is-empty", "—"),
          h("small.meta-ward-nm", it ? it.name : "Empty"),
          it ? h("button.meta-ward-off", { type: "button", "data-tip": `seasonEquip: take off ${it.name}`, "data-fn": "SeasonsFacet.seasonEquip", onclick: () => wearIt(s, 0, `🧺 Take off ${it.name}`) }, "Take off") : null,
        );
      }),
    );
    const list = state.owned.length
      ? h(
          "ul.meta-ward-list.sl-items",
          state.owned.map((it) =>
            h(
              `li.meta-ward-item.rar-${it.rarity}${state.loadout[it.slot] === it.id ? ".is-on" : ""}`,
              h("span.meta-ward-ico", it.icon ? h("img", { src: `/${String(it.icon).replace(/^\//, "")}`, alt: "", width: 44, height: 44, loading: "lazy" }) : W.SLOT_ICON[it.slot]),
              h("span.meta-ward-txt", h("b", it.name), h("small", `${W.SLOT_NAME[it.slot]} · ${it.rarity} · S${it.season} W${it.week}${it.bought ? " · bought" : ""}`)),
              state.loadout[it.slot] === it.id ? h("span.meta-ward-wearing", "✓ Wearing") : h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": `seasonEquip: wear ${it.name}; everyone around you sees it`, "data-fn": "SeasonsFacet.seasonEquip", onclick: () => wearIt(it.slot, it.id, `👕 Wear ${it.name}`) }, "Wear"),
            ),
          ),
        )
      : h("p.dim", state.live ? "No Season Hall items yet: claim them at Season Hall as your season XP grows." : "");
    dress.body.replaceChildren(...[await sendmasEl()].filter(Boolean), nudge, grid, list, await coloursEl(null));
  }

  /** Your three colours: the wheel or a hex for each, a live preview, presets (social/wardrobe.js colorPicker). */
  async function coloursEl(sendlingName) {
    const W = await import("../social/wardrobe.js");
    const players = window.metaSocial?.players;
    const start = players?.me?.colors ?? P.meta3d?.colors ?? null;
    const picker = W.colorPicker({
      start,
      canSave: RH.account > 0,
      saveNote: "Saved on this device. With a Send ID, everyone around you sees your colors.",
      onPreview: (c) => (sendlingName ? null : tt.setColors(c), players?.previewColors?.(c)),
      onSave: async (c) => {
        const r = await W.saveColors(c, { account: window.metaSocial?.link?.you && !window.metaSocial.link.you.guest ? Number(RH.account) : 0 });
        players?.setMine?.({ colors: c });
        return r;
      },
    });
    return h(
      "div.sl-colours",
      h("h4.sl-h4", "🎨 Your colors"),
      sendlingName ? h("p.dim.sl-note", `${sendlingName}'s tint pack colors it in the world; these are yours for when you play as no Sendling, and the start of your ski gear.`) : null,
      picker,
    );
  }

  // --- 🌀 Element -----------------------------------------------------------------------------------------------------
  async function drawElem() {
    if (gate(elem.body)) return;
    const v = activeInfo();
    if (!v || !st.mine?.look) return elem.body.replaceChildren(h("p.dim", "Play as a Sendling to see its element and grow its gear."));
    if (!C.hasElements()) return elem.body.replaceChildren(h("p.dim", "This world's diamond has no elements yet."));
    const id = big(v.id);
    const s = await statsOf(id);
    if (!s || s.element === null) return elem.body.replaceChildren(h("p.dim", "Couldn't read its element just now."));
    const look = st.mine.look;
    const loadout = await C.seasonLoadout().catch(() => ({}));
    // pointing at a branch tries that tier's gear on the turntable; leaving puts its own back
    const onPreview = (t, b) => !st.pick && showOnStage({ loadout, sendling: t ? { ...look, gear: t, style: b } : look }).catch(() => {});
    const onPick = async (t, b, power) => {
      const r = await C.pickElement(id, t, b, power);
      if (r) hearts(tt.el, ELEMENTS[s.element]?.icon ?? "✨");
      await after(r, () => say(`${v.name}'s gear grew: ${power}.`));
    };
    const set = C.hasElementSets() ? await C.elementSetOf(id).catch(() => null) : null;
    elem.body.replaceChildren(elementTree(s, { name: v.name, canPick: rhSignedIn() || Boolean(me()), onPick, onPreview, set: set && { given: Boolean(set.given) }, onWear: () => jump(dress)() }));
  }

  // --- 💛 Care --------------------------------------------------------------------------------------------------------
  async function drawCare() {
    if (gate(care.body)) return;
    const v = activeInfo();
    if (!v || !st.mine?.look) return care.body.replaceChildren(h("p.dim", "Play as a Sendling to feed it and grow its Frenship."));
    const id = big(v.id);
    const pl = await playOf(id);
    const relayed = rhSignedIn() && !rhRelayOff();
    const from = relayed ? st.mine.account.vault : me();
    const { list, held } = await C.treatsHeld(from).catch(() => ({ list: [], held: {} }));
    // Frenship comes from playing (no button): a point each day the player earns XP with it as theirs
    const fren = h("div.sl-frenship", { "data-tip": FRENSHIP_RULE }, h("b", `💛 ${pl ? pl.frenship : int(v.friendship)} Frenship`), h("small.dim", pl ? (pl.playedToday ? "Today's play counted ✓" : pl.falling ? "Falling 1 a day: play and earn XP to stop it" : "Play anywhere and earn XP today for a point") : "A point each day you play and earn XP"), pl?.streakDays ? h("small.dim", `🔥 ${pl.streakDays}-day play streak: every 7th day earns a Prize Ticket`) : null);
    const treats = (list.length ? list : [1, 2, 3, 4].map((k) => ({ kind: k, name: TREAT_NAMES[k] }))).map((tr) => {
      tr = { ...tr, name: TREAT_NAMES[n(tr.kind)] ?? tr.name };
      const k = n(tr.kind);
      const have = held[k] ?? 0n;
      const b = h(
        "button.btn.btn-ghost.btn-sm.sl-treat",
        {
          type: "button",
          "data-fn": "SendlingJobsFacet.sendlingFeedTreat",
          "data-tip": have ? `sendlingFeedTreat: feed one ${tr.name} (${n(tr.xp) ? `+${int(tr.xp)} XP` : `+${int(tr.friendship)} Frenship`}); 3 treats a day` : `You have no ${tr.name}: treats come from the owner's events and the Prize Draws`,
          onclick: async () => {
            const r = await C.feed(id, k, tr.name);
            if (r) {
              tt.avatar?.gesture("Talk", 1.2);
              hearts(tt.el, TREAT_ICON[k] ?? "😋");
              celebrate("treat");
            }
            await after(r);
          },
        },
        `${TREAT_ICON[k] ?? "🍪"} ${tr.name} ×${have}`,
      );
      setDisabled(b, !have || n(v.treatsToday) >= 3);
      return b;
    });
    const stay = st.mine?.care;
    care.body.replaceChildren(
      ...(stay ? [h("p.sl-note.sl-daycare", `🏡 ${v.name} is at the Day Care until ${new Date(stay.until * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}: looked after, so its Frenship doesn't fall while it stays (care adds none: only play does).`)] : []),
      h("div.sl-carerow", fren, h("small.dim", `Treats today ${int(v.treatsToday)} of 3`)),
      h("div.row.wrap.sl-treats", treats),
      h("small.dim.sl-note", `${v.name} also rides along on everything you do: a share of all the XP you earn anywhere becomes its XP${n(v.rideXp) ? ` (${int(v.rideXp)} XP waiting to settle)` : ""}.`),
    );
  }

  // --- 🔗 More -------------------------------------------------------------------------------------------------------
  function drawMore() {
    const bar = h(
      "button.btn.btn-ghost.sl-link",
      { type: "button", "data-tip": "Close this sheet and open the Sendling bar on the world: its slots and its Pocket, while you keep walking", onclick: () => (pnl.close(true), import("./hud.js").then((m) => m.openSendlingHud())) },
      h("span", { "aria-hidden": "true" }, "🎮"),
      h("span", h("b", "Dress while you walk"), h("small", "The Sendling bar: slots and the Pocket, without stopping")),
    );
    if (!C.hasSendlings()) setDisabled(bar, true);
    more.body.replaceChildren(
      h(
        "div.sl-links",
        bar,
        // (the Loom is an owner's desk: the Playground's alone, engine/meta.js ownerDesksHere)
        LINKS.filter(([mod]) => mod !== "loom" || ownerDesksHere()).map(([mod, icon, label, tip]) => {
          const place = placeFor(mod);
          const b = h("button.btn.btn-ghost.sl-link", { type: "button", "data-tip": place ? `${tip} (opens its Play tab)` : `${tip}: its place isn't on this world's map yet`, onclick: () => place && toPlace(place) }, h("span", { "aria-hidden": "true" }, icon), h("span", h("b", label), h("small", tip)));
          if (!place || !(P.world?.modules?.[modOf(place)] || mod === "offers")) setDisabled(b, true);
          return b;
        }),
      ),
    );
  }
  function toPlace(place) {
    pnl.close(true);
    Menu.openPlace(place);
  }

  // first draw, then keep up with sign-ins
  say("Reading your Sendlings…");
  redraw().then(() => {
    const target = { box, mine, dress, care, more }[focus];
    // (opened at a slot: from that slot's row, so what fits it shows under the slots, not below the fold)
    const row = focus === "dress" && st.slot != null ? dress.el.querySelector(".sl-slot.is-picked") : null;
    (row ?? target?.el)?.scrollIntoView({ block: "start", behavior: "instant" });
  });
  cleanups.push(onRh(() => redraw()), onArrived(() => redraw())); // (a gift may land with the sheet open)
  return pnl;
}

/** A meter: label, a bar and its words. */
function meterEl(label, value, max, text, tip, kind = "") {
  const k = Math.max(0, Math.min(1, max > 0 ? value / max : 0));
  return h(`div.meta-me-meter.sl-meter${kind ? `.is-${kind}` : ""}`, { "data-tip": tip }, h("small", h("b", label), ` ${text}`), h("span.meta-me-bar", h("i", { style: { width: `${Math.round(k * 100)}%` } })));
}

/** Little emoji floating up over the turntable. */
function hearts(stage, icon) {
  for (let i = 0; i < 6; i++) {
    const e = h("span.sl-heart", { "aria-hidden": "true", style: { left: `${30 + Math.random() * 40}%`, animationDelay: `${i * 0.12}s` } }, icon);
    stage.append(e);
    setTimeout(() => e.remove(), 1800 + i * 120);
  }
}

