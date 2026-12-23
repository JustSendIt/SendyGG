// The Summoning Circle: Merlina's ring of runes, where listed accounts call a hero for free
// (or for the drop's price), and a Scroll drop calls a paladin.
//   The circle           every drop, who is on its list and who has answered; your sigil
//                        checked on chain (heroDropVerify), then the ritual itself
//                        (heroDropClaim, or heroDropClaimPaladin for a drop named "Scroll")
//   Kindred spirits      listed characters answer the call with their own proofs (sent by them)
//   Merlina's grimoire   the owner opens a drop for some of the cast, rewrites its list, or seals it
// A drop stores only a Merkle root. The proofs are rebuilt here from the cast:
// the list is whichever set of characters gives that root.
import { C, NET, ethAmount, formatUnits } from "../../chain.js";
import { CAST, me } from "../../game.js";
import { P } from "../../state.js";
import { SFX } from "../../sfx.js";
import { clear, h } from "../../ui.js";
import { bal, eventOf, isOwner, live, refuse, TOKEN } from "../../screens/kit.js";
import { burst, flash, floatText, reveal, shake } from "../../engine/juice.js";
import { grid, presets, rewards, say, station, useCss, verb } from "../../engine/ui-game.js";
import { CLASSES, allowlistOf, castCanPay, castTx, freeName, has, merkle, n, tx, v } from "../../screens/kingdom/common.js";
import { CLASS_LOOK, castName, fmt, goBtn, heroArt, heroSvg, isMe, layout, ownerDesk, pickHero, sleep, sting, wei } from "./hero.js";

const PALADIN = 3;
const ZERO_ROOT = "0x" + "0".repeat(64);
const CAST_NAMES = ["Hero", "Rocket", "Grabby", "Jitters", "Gemstone", "Hayseed", "Merlina", "Hodlpepe"];
const NAMES = ["Seraph", "Valor", "Aurel", "Oriel", "Solace", "Lumen", "Halcyon", "Gideon", "Astra", "Elara"];
const short = (hex) => `${String(hex).slice(0, 8)}…${String(hex).slice(-4)}`;

/** Every drop with its list (rebuilt from the cast), who has claimed, and where the player stands. */
async function drops() {
  const count = n(await v("HeroDropFacet", "heroDropCount"));
  // newest first, every drop read at once
  return Promise.all(
    Array.from({ length: count }, (_, k) => count - k).map(async (id) => {
      const d = await v("HeroDropFacet", "heroDropGet", [BigInt(id)]);
      const open = BigInt(d.merkleRoot) !== 0n;
      const members = open ? allowlistOf(d.merkleRoot) : null;
      const proof = members ? merkle(members).proof(me()) : null;
      const [claimed, mineClaimed, verified] = await Promise.all([
        members ? Promise.all(members.map((a) => v("HeroDropFacet", "heroDropClaimed", [BigInt(id), a]))) : [],
        v("HeroDropFacet", "heroDropClaimed", [BigInt(id), me()]),
        proof ? v("HeroDropFacet", "heroDropVerify", [BigInt(id), me(), proof]) : false,
      ]);
      return { id, d, open, scroll: d.name === "Scroll", members, claimed, mineClaimed, proof, verified };
    }),
  );
}

let chosen = null; // the drop the ritual form is set to

export default {
  hostWho: 6,
  async host() {
    const list = await drops().catch(() => []);
    const mine = list.find((x) => x.open && x.verified && !x.mineClaimed);
    if (mine) return `The circle knows your name. Drop "${mine.d.name}" is waiting for you: step in and call your hero.`;
    if (!list.length) return "The circle is cold. Only the diamond's owner can open a drop. Open one in my grimoire and name who may come.";
    return "No drop is calling you right now. Watch the circle, or ask the owner to put you on a list.";
  },
  intro: [
    { who: 6, text: "This is the Summoning Circle. A drop is a list of names; each name may call one hero here, once." },
    { who: 6, text: "The chain keeps only the list's Merkle root. When you step in, your proof is checked against it, and the circle answers only those on the list." },
    { act: "point", text: "And a drop called \"Scroll\" doesn't call an ordinary hero: it calls a paladin, thirteen in every stat." },
  ],

  async ready() {
    if (!has("heroDrop")) return null;
    const list = await drops();
    const waiting = list.filter((x) => x.open && x.verified && !x.mineClaimed);
    return waiting.length ? { count: waiting.length, text: `A summoning awaits you at the Circle (${waiting[0].d.name})` } : null;
  },

  async play(root, ctx) {
    useCss("css/play/hero.css");
    useCss("css/play/heroDrop.css");
    root.append(...layout(null, [circleStation(ctx), kindredStation(ctx)], ownerDesk(grimoireStation())));
  },
};

// --- the circle -------------------------------------------------------------------------------------
function circleStation(ctx) {
  const ring = h(
    "div.pl-heroDrop-ring",
    { "aria-hidden": "true" },
    h("div.pl-heroDrop-rune.r1", { html: runes(14, 46) }),
    h("div.pl-heroDrop-rune.r2", { html: runes(9, 32) }),
    h("div.pl-heroDrop-core"),
  );
  const riser = h("div.pl-heroDrop-riser");
  const altar = h("div.pl-heroDrop-altar", ring, riser);

  let cls = 0;
  let male = true;
  const nameIn = h("input.pl-hero-namein", { maxlength: 10, placeholder: "Hero's name", "aria-label": "Hero name", "data-tip": "3 to 10 characters, unique across every hero" });
  const suggest = h("button.chip.btnlike", { type: "button", "data-tip": "Suggests a free name (checked with heroNameAvailable)", onclick: async () => ((nameIn.value = await freeName(NAMES[(Math.random() * NAMES.length) | 0]).catch(() => "Seraph")), SFX.play("tap")) }, "🎲 Suggest");
  const classRow = h("div.pl-hero-classes", { role: "radiogroup", "aria-label": "Class" });
  const lookRow = h("div.row", { role: "radiogroup", "aria-label": "Look" });
  const draw = () => {
    const scroll = chosen?.scroll;
    clear(
      classRow,
      scroll
        ? h("div.pl-heroDrop-paladin", heroArt({ heroClass: PALADIN, male, id: 11 }, { size: 64, label: false }), h("div.stack", h("b", "🛡️ A paladin"), h("small.dim", "A Scroll drop calls a paladin: 13 in every stat. The class is fixed.")))
        : [0, 1, 2].map((i) =>
            h(
              "button.pl-hero-class",
              { type: "button", role: "radio", "aria-checked": String(i === cls), "data-tip": `${CLASSES[i].name}: ${CLASSES[i].blurb}`, style: `--cls:${CLASS_LOOK[i].glow}`, onclick: () => ((cls = i), SFX.play("select"), draw()) },
              heroArt({ heroClass: i, male, id: 3 + i }, { size: 56, label: false }),
              h("b", CLASSES[i].name),
            ),
          ),
    );
    clear(
      lookRow,
      [
        [true, "♂ Male"],
        [false, "♀ Female"],
      ].map(([m, label]) => h("button.chip.btnlike", { type: "button", role: "radio", "aria-checked": String(male === m), "aria-pressed": String(male === m), "data-tip": "The hero's picture (male or female art)", onclick: () => ((male = m), SFX.play("select"), draw()) }, label)),
    );
  };
  draw();

  const list = live(async () => {
    const all = await drops();
    const mineOpen = all.filter((x) => x.open && x.verified && !x.mineClaimed);
    if (!chosen || !all.some((x) => x.id === chosen.id)) chosen = mineOpen[0] ?? all[0] ?? null;
    else chosen = all.find((x) => x.id === chosen.id);
    ring.classList.toggle("is-hot", Boolean(mineOpen.length));
    draw();
    // the ritual shows only when the chosen drop will answer you; with nothing to answer,
    // the next useful thing is opening a drop (the owner's) right here
    const ok = Boolean(chosen?.open && chosen?.verified && !chosen?.mineClaimed);
    // the ritual is always on show: when the circle won't answer you it says why (a hidden one left this station with
    // nothing but the owner's verb, and Sendy Universe takes owner-only stations away: nobody saw the circle at all)
    canCall(ok, !all.length ? "No drop is open yet: the diamond's owner opens one and names who may come" : !chosen ? "Pick a drop first" : chosen.mineClaimed ? `You already answered drop #${chosen.id}: one hero a name` : !chosen.open ? `Drop #${chosen.id} is sealed, so nobody can answer it` : `You're not on drop #${chosen.id}'s list`);
    quick.hidden = Boolean(mineOpen.length);
    hint.hidden = ok || !mineOpen.length;
    // a player who isn't the owner can't open a drop: the owner's verb stays (its refusal is the lesson),
    // and the big button walks to the altar, where anyone calls a hero
    const owner = isOwner();
    quick.classList.toggle("verb-big", owner);
    quick.classList.toggle("btn-gold", owner);
    quick.classList.toggle("btn-ghost", !owner);
    toHall.hidden = owner || Boolean(mineOpen.length);
    if (!all.length) return say(6, `No drop has ever been opened. ${isOwner() ? "Open one for you and two friends with the button below, or write your own list at the Owner's desk." : "Only the diamond's owner can open one."}`);
    const leaf = await v("HeroDropFacet", "heroDropLeaf", [me()]);
    return h(
      "div.stack",
      h("small.mute", { "data-tip": "heroDropLeaf: the hash of your address that every list is built from" }, `Your sigil (heroDropLeaf): ${short(leaf)}`),
      h(
        "div.pl-heroDrop-drops",
        all.map((x) => {
          const status = x.mineClaimed ? ["✅ You answered this call", "green"] : !x.open ? ["🔒 Sealed", "red"] : x.verified ? ["✨ Your sigil glows: you're on the list", "gold"] : ["Not on this list", ""];
          return h(
            `button.pl-heroDrop-drop${x.scroll ? ".is-scroll" : ""}${chosen?.id === x.id ? ".is-chosen" : ""}`,
            { type: "button", "aria-pressed": String(chosen?.id === x.id), "data-tip": `Sets the ritual to drop #${x.id}`, onclick: () => ((chosen = x), SFX.play("select"), list.redraw()) },
            h("div.pl-heroDrop-drophead", h("b", `${x.scroll ? "📜" : "🔮"} ${x.d.name || "Drop"} #${x.id}`), h("span.chip.ice", x.d.price > 0n ? `${fmt(x.d.price, 4)} ETH` : "Free")),
            x.members
              ? h(
                  "div.pl-heroDrop-faces",
                  x.members.map((a, k) => {
                    const i = C.accounts.findIndex((y) => y.toLowerCase() === a.toLowerCase());
                    return h(`span.pl-heroDrop-face${x.claimed[k] ? ".done" : ""}`, { title: `${castName(i)}${x.claimed[k] ? " has answered" : " hasn't answered yet"}` }, CAST[i]?.emoji ?? "👤", x.claimed[k] ? h("i", "✓") : null);
                  }),
                )
              : h("small.dim", x.open ? "A list made outside the cast" : "Nobody can answer a sealed drop"),
            h(`span.chip${status[1] ? "." + status[1] : ""}`, status[0]),
            h("small.dim", `${n(x.d.claims)} answered · root ${short(x.d.merkleRoot)}`),
          );
        }),
      ),
    );
  });

  const callTip = "heroDropClaim(drop, proof, name, male, class): calls one hero for you from the chosen drop, checked against its Merkle root. A drop named \"Scroll\" uses heroDropClaimPaladin and calls a paladin.";
  const callBtn = verb(
    "Claim my hero",
    callTip,
    async () => {
      const x = chosen;
      if (!x) throw refuse("Choose a drop first");
      const name = nameIn.value.trim();
      if (!name) throw refuse("Name the hero you're calling (3 to 10 characters), or press 🎲 Suggest");
      if (!x.proof) throw refuse(`You're not on drop #${x.id}'s list, so there is no proof to show the circle`);
      const eth = await bal(TOKEN.ETH);
      const value = eth >= x.d.price ? 0n : x.d.price;
      ring.classList.add("is-casting");
      SFX.play("magic");
      let r;
      try {
        r = x.scroll ? await tx("HeroDropFacet", "heroDropClaimPaladin", [BigInt(x.id), x.proof, name, male], { value }) : await tx("HeroDropFacet", "heroDropClaim", [BigInt(x.id), x.proof, name, male, BigInt(cls)], { value });
      } catch (e) {
        ring.classList.remove("is-casting");
        shake(altar, 10, 380);
        SFX.play("error-soft");
        throw e;
      }
      const e = eventOf(r, "HeroDropClaimed");
      const heroId = n(e?.heroId);
      const klass = x.scroll ? PALADIN : cls;
      await summon(altar, riser, { heroClass: klass, male, id: heroId, name });
      ring.classList.remove("is-casting");
      sting("achievement");
      await reveal({ title: name, subtitle: `${CLASSES[klass].name} · called from ${x.d.name} #${x.id}`, icon: heroSvg({ heroClass: klass, male, id: heroId }), rarity: x.scroll ? "legendary" : "epic", note: x.scroll ? "13 in every stat" : "A new hero answers to you" });
      if (heroId) pickHero(heroId);
      nameIn.value = await freeName(NAMES[(Math.random() * NAMES.length) | 0]).catch(() => "");
      ctx.host(6, `${name} rises from the circle${x.scroll ? ", a paladin in full gold" : ""}. Treat them well.`);
      return r;
    },
    { icon: "🔮", big: true, kind: "gold", fn: ["HeroDropFacet.heroDropClaim", "HeroDropFacet.heroDropClaimPaladin"], step: "k-drop", xp: 50, sound: "launch", done: "The circle answered" },
  );
  const friends = [P.player ?? 0, 1, 6].filter((i, k, a) => a.indexOf(i) === k && C.accounts[i]);
  const quick = verb(
    "Open a drop for you and two friends",
    `heroDropCreate(root, "Founders", 0): opens a free drop whose list is you, Sendy and Merlina (the Merkle root of those three).${isOwner() ? "" : " Only the owner may: the contract will refuse you."}`,
    async () => {
      const r = await tx("HeroDropFacet", "heroDropCreate", [merkle(friends.map((i) => C.accounts[i])).root, "Founders", 0n]);
      const id = n(eventOf(r, "HeroDropCreated")?.dropId);
      if (id) chosen = { id };
      ctx.host(6, "The circle wakes. Your name is on its list: step in and call your hero.");
      return r;
    },
    { icon: "📖", big: true, kind: "gold", fn: "HeroDropFacet.heroDropCreate", step: "k-drop", xp: 30, sound: "magic", fx: "magic", done: "A new drop opens in the circle" },
  );
  const hint = h("p.dim", "Pick a drop marked ✨ to step into the circle.");
  const toHall = goBtn("hero", "Get a hero at Hero Hall", "Only the diamond's owner opens drops and writes their lists. Anyone can call a hero at Hero Hall's altar (heroMint, paid in ETH).", { icon: "🪄", big: true });
  const canCall = (ok, why) => {
    callBtn.disabled = !ok;
    if (ok) callBtn.removeAttribute("title"), delete callBtn.dataset.why;
    else (callBtn.title = why), (callBtn.dataset.why = why);
  };
  toHall.hidden = true;
  canCall(false, "Reading the circle's drops");
  hint.hidden = true;
  // a free name is ready, so the ritual can go at once
  freeName(NAMES[(Math.random() * NAMES.length) | 0]).then((nm) => !nameIn.value && (nameIn.value = nm)).catch(() => {});

  return station({
    icon: "🔮",
    title: "The summoning circle",
    desc: "Choose a drop, name the hero, and step in. The circle checks your proof against the drop's root on chain: one hero per name on the list, once.",
    wide: true,
    glow: true,
    children: [h("div.pl-heroDrop-top", altar, h("div.stack", classRow, lookRow, h("div.row.pl-hero-namerow", nameIn, suggest))), list],
    actions: [callBtn, toHall, quick, hint],
  });
}

/** The ritual: the ring flares, the hero rises out of it. */
async function summon(altar, riser, hero) {
  flash("rgba(185,140,255,.5)", 520);
  burst(altar, { kind: "magic", count: 60 });
  clear(riser, heroArt(hero, { size: 120, pose: "win" }));
  riser.classList.remove("up");
  void riser.offsetWidth;
  riser.classList.add("up");
  floatText(altar, hero.name, { kind: "crit", big: true });
  await sleep(1300);
}

/** Rune glyphs around a circle (SVG). */
function runes(count, r) {
  const glyphs = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ";
  const t = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const x = 50 + Math.cos(a) * r;
    const y = 50 + Math.sin(a) * r;
    t.push(`<text font-size="7" x="${x.toFixed(1)}" y="${y.toFixed(1)}" transform="rotate(${((a * 180) / Math.PI + 90).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})">${glyphs[(i * 5) % glyphs.length]}</text>`);
  }
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="${r + 5}" fill="none" stroke="currentColor" stroke-width=".8" opacity=".7"/><circle cx="50" cy="50" r="${r - 5}" fill="none" stroke="currentColor" stroke-width=".5" opacity=".5"/>${t.join("")}</svg>`;
}

// --- kindred spirits: the cast answer too -------------------------------------------------------------
function kindredStation(ctx) {
  const body = live(async () => {
    const all = await drops();
    const rows = [];
    for (const x of all) {
      if (!x.open || !x.members) continue;
      x.members.forEach((a, k) => {
        if (x.claimed[k] || isMe(a)) return;
        const i = C.accounts.findIndex((y) => y.toLowerCase() === a.toLowerCase());
        if (i < 0 || i === (P.player ?? 0)) return;
        rows.push(
          h(
            "div.pl-heroDrop-kin",
            h("span.pl-heroDrop-kinface", CAST[i].emoji),
            h("div.stack", h("b", castName(i)), h("small.dim", `On ${x.d.name} #${x.id}'s list`)),
            verb(`${castName(i)} answers`, `${castName(i)} steps into the circle with their own proof (${x.scroll ? "heroDropClaimPaladin" : "heroDropClaim"}, sent by them${x.d.price > 0n ? `, paying ${fmt(x.d.price, 6)} ETH` : ""})`, async () => {
              castCanPay(i, x.d.price, "this drop");
              const nm = await freeName(CAST_NAMES[i] ?? "Hero");
              const proof = merkle(x.members).proof(a);
              const r = x.scroll
                ? await castTx(i, "HeroDropFacet", "heroDropClaimPaladin", [BigInt(x.id), proof, nm, i !== 6], { value: x.d.price, label: `calls ${nm} from the circle` })
                : await castTx(i, "HeroDropFacet", "heroDropClaim", [BigInt(x.id), proof, nm, i !== 6, BigInt([0, 1, 1, 2, 0, 0, 2, 0][i] ?? 0)], { value: x.d.price, label: `calls ${nm} from the circle` });
              ctx.host(6, `${castName(i)} calls ${nm}. The circle remembers every name.`);
              return r;
            }, { icon: "✨", kind: "ghost", xp: 10, sound: "magic", fx: "magic", done: `${castName(i)} answered the call` }),
          ),
        );
      });
    }
    return rows.length ? h("div.pl-heroDrop-kins", rows.slice(0, 6)) : say(6, "Nobody else is waiting at the circle.");
  });
  return station({ icon: "✨", title: "Kindred spirits", desc: "Everyone on a drop's list may answer it, each with their own proof. Watch the list's faces fill in.", wide: true, children: [body] });
}

// --- Merlina's grimoire (owner) -------------------------------------------------------------------------
function castToggles(preset, label) {
  const on = new Set(preset);
  const row = h("div.cast-pick", { role: "group", "aria-label": label });
  const draw = () =>
    clear(
      row,
      CAST.map((c, i) => h("button.cast-chip", { type: "button", role: "checkbox", "aria-checked": String(on.has(i)), "data-tip": `${on.has(i) ? "Takes" : "Puts"} ${c.name()} ${on.has(i) ? "off" : "on"} the list`, onclick: () => (on.has(i) ? on.delete(i) : on.add(i), SFX.play("select"), draw()) }, h("span", c.emoji), h("small", i === (P.player ?? 0) ? "You" : c.name()))),
    );
  draw();
  return { el: row, read: () => [...on].sort().map((i) => C.accounts[i]).filter(Boolean) };
}

function grimoireStation() {
  const me0 = P.player ?? 0;
  const dname = h("input", { value: "Founders", maxlength: 32, "aria-label": "Drop name", "data-tip": "The drop's name. Name it \"Scroll\" and it calls paladins (heroDropClaimPaladin)" });
  const price = h("input", { type: "number", min: 0, step: "any", value: "0", "aria-label": "Price in ETH", "data-tip": "ETH per claim, paid to the treasury (0 = free)" });
  const newList = castToggles([me0, 1, 6], "On the new drop's list");
  const editId = h("input", { type: "number", min: 1, step: 1, value: "1", "aria-label": "Drop number", "data-tip": "Which drop to rewrite or seal" });
  const editList = castToggles([me0, 1, 2, 6], "The drop's new list");
  const owner = isOwner();
  const only = owner ? "" : " Only the owner may: the contract will refuse you.";
  return station({
    icon: "📖",
    title: "Merlina's grimoire",
    desc: "The owner writes the lists. A new drop names who may answer; a list can be rewritten (those who answered stay answered) or the drop sealed.",
    tags: [owner ? { text: "👑 Your grimoire", kind: "gold" } : { text: "👑 Owner only", kind: "red", tip: "Only the diamond's owner may open, rewrite or seal drops" }],
    wide: true,
    children: [
      h("div.pl-heroDrop-page", h("span.kicker", "A new drop"), h("div.pl-heroDrop-fields", h("label.field", "Name", dname), h("label.field", "Price (ETH)", price)), h("div.row", presets(dname, [["Founders", "Founders"], ["📜 Scroll", "Scroll"]]), presets(price, [["Free", "0"], ...[0.005, 0.016].map((x) => [`${formatUnits(ethAmount(x), 18)} ETH`, formatUnits(ethAmount(x), 18)])])), h("span.kicker", "Who may answer"), newList.el),
      h("div.pl-heroDrop-page", h("span.kicker", "Rewrite or seal a drop"), h("div.pl-heroDrop-fields", h("label.field", "Drop #", editId)), newListHint(), editList.el),
    ],
    actions: [
      verb("Open the drop", `heroDropCreate(root, name, price): builds the Merkle root of the chosen names and opens the drop.${only}`, async () => {
        const who = newList.read();
        if (!who.length) throw refuse("Put at least one name on the list");
        const r = await tx("HeroDropFacet", "heroDropCreate", [merkle(who).root, dname.value.trim() || "Drop", wei(price, "ETH amount")]);
        const id = n(eventOf(r, "HeroDropCreated")?.dropId);
        if (id) chosen = { id };
        return r;
      }, { icon: "📖", kind: "gold", fn: "HeroDropFacet.heroDropCreate", xp: 30, sound: "magic", fx: "magic", done: "A new drop opens in the circle" }),
      verb("Rewrite the list", `heroDropSetRoot(drop, root): replaces that drop's list with the names chosen above. Those who already answered stay answered.${only}`, () => {
        const who = editList.read();
        if (!who.length) throw refuse("Put at least one name on the list, or seal the drop");
        return tx("HeroDropFacet", "heroDropSetRoot", [BigInt(Number(editId.value || 0)), merkle(who).root]);
      }, { icon: "✍️", kind: "ghost", fn: "HeroDropFacet.heroDropSetRoot", xp: 20, sound: "stamp", done: "The list is rewritten" }),
      verb("Seal the drop", `heroDropSetRoot(drop, 0): sets the root to zero, so nobody can answer.${only}`, () => tx("HeroDropFacet", "heroDropSetRoot", [BigInt(Number(editId.value || 0)), ZERO_ROOT]), { icon: "🔒", kind: "danger", fn: "HeroDropFacet.heroDropSetRoot", xp: 10, sound: "close", done: "The drop is sealed" }),
    ],
  });
}
const newListHint = () => h("small.dim", "The circle shows a list only when it is made of the cast, so the proofs can be rebuilt here.");
