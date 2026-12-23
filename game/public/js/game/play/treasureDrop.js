// The Sky Dock: Pepe's landing pad for treasure airdrops. Each drop hands a
// set number of one treasure to everyone on its list, once.
//   The sky              the drops as balloons; yours glow (treasureDropAll, treasureDropCanClaim)
//   The landing pad      catch the one you picked (treasureDropClaim), and watch the cast catch theirs
//   Your boarding pass   your leaf, and every drop's status for you
//   Owner's desk         (collapsed) launch control and the list desk
// Lists are on chain, or a Merkle root whose proofs are rebuilt here from the cast.
// Every verb is one real call on the private chain. The big glowing verb is
// always one that can work right now, or it says what to do first.
import { C } from "../../chain.js";
import { CAST, me } from "../../game.js";
import { clear, h } from "../../ui.js";
import { eventOf, live, refuse } from "../../screens/kit.js";
import { burst, floatText, pulse, reveal } from "../../engine/juice.js";
import { reducedMotion } from "../../engine/loop.js";
import { SFX } from "../../sfx.js";
import { grid, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { allowlistOf, castTx, isOwnerAddr, leafHex, merkle, n, treasureEmoji, tx, v } from "../../screens/kingdom/common.js";
import { sameText as same } from "../../helpers.js";

const LIST = 1;
const RARITY = ["common", "common", "rare", "epic", "legendary"];
const rarityOf = (rank) => RARITY[Math.min(4, n(rank))] ?? "common";
const short = (hex) => `${String(hex).slice(0, 8)}…${String(hex).slice(-6)}`;
const ownerTag = () =>
  isOwnerAddr()
    ? { text: "👑 You hold the crown", kind: "gold", tip: "You own the diamond, so launch control answers to you" }
    : { text: "👑 Owner only", kind: "red", tip: "Only the diamond's owner may launch drops. Try anyway: the contract refuses." };

/** Every drop, with its treasure, its list (on chain, or the cast subset behind the root), and your standing. */
async function manifest() {
  const [all, [claimed, listed], tlist] = await Promise.all([v("TreasureDropFacet", "treasureDropAll"), v("TreasureDropFacet", "treasureDropStatusOf", [me()]), v("TreasureFacet", "treasureSchemas")]);
  const tnames = new Map([...tlist].map((t) => [n(t.id), t]));
  return [...all].map((d, i) => {
    const isList = n(d.mode) === LIST;
    const members = isList ? null : allowlistOf(d.root);
    const onList = isList ? Boolean(listed[i]) : Boolean(members?.some((a) => same(a, me())));
    return { d, i, id: n(d.id), isList, members, onList, claimed: Boolean(claimed[i]), t: tnames.get(n(d.schemaId)), claimable: d.active && onList && !claimed[i] };
  });
}
const proofFor = (x, addr) => (x.isList ? [] : x.members ? merkle(x.members).proof(addr) : null);
/** Keeps the landing pad on a drop that exists: the newest one you can catch, else the newest open one. */
function settlePick(list) {
  if (list.some((x) => x.id === pick.drop)) return;
  pick.drop = (list.filter((x) => x.claimable).at(-1) ?? list.filter((x) => x.d.active).at(-1) ?? list.at(-1))?.id ?? 0;
}

/** Makes a verb the lead (big, bright, the story's target) or a plain one. */
function lead(btn, on, step) {
  btn.classList.toggle("verb-big", on);
  btn.classList.toggle("btn-gold", on);
  btn.classList.toggle("btn-ghost", !on);
  if (on && step) btn.dataset.step = step;
  else delete btn.dataset.step;
}
/** A big "do this first" button that walks somewhere (no transaction); set(null) hides it. */
function nextStep(step) {
  let go = null;
  const icon = h("span.verb-icon", { "aria-hidden": "true" });
  const label = h("span.verb-label");
  const b = h("button.btn.verb.btn-gold.verb-big", { type: "button", hidden: true, "data-tip": "What to do first", onclick: () => (SFX.play("select"), go?.()) }, icon, label);
  b.set = (o) => {
    b.hidden = !o;
    if (!o) return void delete b.dataset.step;
    go = o.go;
    icon.textContent = o.icon ?? "➡️";
    label.textContent = o.label;
    b.dataset.tip = o.tip;
    if (step) b.dataset.step = step;
    b.dataset.first = ""; // (as the page's main action, it is what to do first: engine/front.js)
  };
  return b;
}
/** The owner-only stations, folded into one desk at the bottom. */
function ownerDesk(...stations) {
  return h(
    "details.station.station-wide.pl-treasureDrop-desk",
    h(
      "summary",
      { "data-tip": "The owner-only levers of the Sky Dock: launch drops, add names, open and close them" },
      h("span.pl-treasureDrop-desk-title", "👑 Owner's desk"),
      h("small", isOwnerAddr() ? "You hold the crown: launch control and the list desk" : "Only the diamond's owner may use these. Try anyway: the contract refuses."),
    ),
    h("div.play-grid", stations),
  );
}

// the new balloon floats in: put it on the pad, wait for the sky to draw it, then make an entrance
async function arrive() {
  const id = n(await v("TreasureDropFacet", "treasureDropCount").catch(() => 0n));
  if (!id) return;
  pick.drop = id;
  repaint();
  let b = null;
  for (let k = 0; k < 40 && !b; k++) {
    await new Promise((r) => setTimeout(r, 100));
    b = document.querySelector(`.pl-treasureDrop-balloon[data-drop="${id}"]`);
  }
  if (!b) return;
  b.classList.add("is-new");
  b.scrollIntoView?.({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
  SFX.play("launch");
  setTimeout(() => (pulse(b, 1.2), burst(b, { kind: "sparks", count: 26 })), reducedMotion() ? 0 : 1000);
}

// The drop on the landing pad.
const pick = { drop: 0 };
const views = { sky: null, pad: null };
const repaint = () => (views.sky?.redraw(), views.pad?.redraw());

export default {
  hostWho: 7,
  host: async () => {
    const list = await manifest().catch(() => []);
    const mine = list.filter((x) => x.claimable).length;
    return mine ? `GM! ${mine} balloon${mine === 1 ? " is" : "s are"} floating over the dock with your name on ${mine === 1 ? "it" : "them"}. Catch!` : list.length ? "Nothing up there for you right now, fren. Keep an eye on the sky." : "Clear skies. When the crown launches a drop, the balloons come in right here.";
  },
  intro: [
    { who: 7, text: "Pepe the Hodler, dock master. I've caught every drop since genesis." },
    { who: 7, text: "A drop is a balloon full of one treasure. Everyone on its list may catch it once, and gets the same amount." },
    { act: "point", text: "Some lists live on chain. Others are just a Merkle root: your proof is rebuilt here from the cast, and treasureDropClaim checks it on chain." },
  ],

  /** The badge: a balloon with your name on it. */
  async ready() {
    const list = await manifest();
    const mine = list.filter((x) => x.claimable);
    return mine.length ? { count: mine.length, text: `${mine[0].d.amount} ${mine[0].t?.name ?? "treasure"} is waiting at the Sky Dock${mine.length > 1 ? ` (+${mine.length - 1} more)` : ""}` } : null;
  },

  play(root, ctx) {
    useCss("css/play/treasureDrop.css");
    const g = grid(sky(ctx), pass(), ownerDesk(launch(), listDesk()));
    g.classList.add("pl-treasureDrop-grid");
    root.append(g);
  },
};

// --- the sky and the landing pad: the main thing to do here -----------------------------------------------
function sky(ctx) {
  const air = (views.sky = live(async () => {
    const list = await manifest();
    if (!list.length) return h("div.pl-treasureDrop-air", h("div.pl-treasureDrop-empty", say(7, "Clear skies. The owner launches drops from launch control below.")));
    // the open ones first, newest first; then a few landed ones
    const shown = [...list.filter((x) => x.d.active).reverse(), ...list.filter((x) => !x.d.active).reverse()].slice(0, 8);
    settlePick(list);
    return h(
      "div.pl-treasureDrop-air",
      h("div.pl-treasureDrop-clouds", { "aria-hidden": "true" }),
      shown.map((x, k) =>
        h(
          `button.pl-treasureDrop-balloon${x.claimable ? ".is-mine" : ""}${x.claimed ? ".is-caught" : ""}${x.d.active ? "" : ".is-closed"}${x.id === pick.drop ? ".is-picked" : ""}`,
          {
            type: "button",
            style: { "--k": k },
            "data-drop": String(x.id),
            "aria-pressed": String(x.id === pick.drop),
            "data-tip": `${x.d.name || "Drop"} #${x.id}: ${x.d.amount} ${x.t?.name ?? "treasure"} per catch, ${x.d.claims} caught${x.claimable ? ". Yours to catch!" : x.claimed ? ". You caught it." : x.onList ? "" : ". You're not on its list."}`,
            onclick: (e) => {
              pick.drop = x.id;
              SFX.play("select");
              e.currentTarget.parentElement?.querySelectorAll(".pl-treasureDrop-balloon").forEach((el) => (el.classList.toggle("is-picked", el === e.currentTarget), el.setAttribute("aria-pressed", String(el === e.currentTarget))));
              repaint();
            },
          },
          h("span.pl-treasureDrop-envelope", { "aria-hidden": "true" }, x.claimed ? "✅" : "🎈"),
          h("span.pl-treasureDrop-rope", { "aria-hidden": "true" }),
          h(`span.pl-treasureDrop-crate.rarity-${rarityOf(x.t?.rank)}`, { "aria-hidden": "true" }, treasureEmoji(x.t?.name)),
          h("small.pl-treasureDrop-tag", `${x.d.name || "Drop"} · ×${x.d.amount}`),
        ),
      ),
      h("div.pl-treasureDrop-ground", { "aria-hidden": "true" }),
    );
  }));
  const pad = (views.pad = live(async () => {
    const list = await manifest();
    settlePick(list);
    const x = list.find((y) => y.id === pick.drop);
    const owner = isOwnerAddr();
    const mine = list.filter((y) => y.claimable);
    // the lead: catch when the balloon on the pad is yours; else the next thing that works
    lead(katch, Boolean(x?.claimable), "k-drop");
    quick.hidden = mine.length > 0 || !owner;
    next.set(
      x?.claimable
        ? null
        : mine.length
          ? { icon: "🎈", label: `Pick ${mine.at(-1).d.name || "the glowing balloon"}: it's yours →`, tip: "A balloon with your name on it is in the sky", go: () => ((pick.drop = mine.at(-1).id), repaint()) }
          : owner
            ? null
            : { icon: "⛏️", label: "Dig for gems at the Gate →", tip: "Only the diamond's owner launches treasure drops and writes their lists (try it at the Owner's desk: the contract refuses). A gem quest at the Adventurers' Gate brings back a Gem for anyone, and the Treasure Vault trades Gems up", go: () => ctx.go("quest", null, { pick: "gem" }) },
    );
    if (!x) return h("p.dim", "No balloons yet.");
    const proof = proofFor(x, me());
    // can you catch it, and who else is on the list (and did they catch it): all read at once
    const [can, rows] = await Promise.all([
      proof ? v("TreasureDropFacet", "treasureDropCanClaim", [x.d.id, me(), proof]) : false,
      Promise.all(
        CAST.map(async (_, k) => {
          const a = C.accounts[k];
          if (!a || same(a, me())) return null;
          const on = x.isList ? await v("TreasureDropFacet", "treasureDropIsListed", [x.d.id, a]) : Boolean(x.members?.some((m) => same(m, a)));
          return on ? { k, a, done: await v("TreasureDropFacet", "treasureDropHasClaimed", [x.d.id, a]) } : null;
        }),
      ),
    ]);
    const cast = rows.filter(Boolean);
    return h(
      "div.stack",
      h(
        "div.pl-treasureDrop-pad",
        h(`div.pl-treasureDrop-prize.rarity-${rarityOf(x.t?.rank)}`, { "aria-hidden": "true" }, treasureEmoji(x.t?.name)),
        h(
          "div.stack",
          h("b.pl-treasureDrop-name", `${x.d.name || "Drop"} #${x.id}`),
          h("div.row", h("span.chip.gold", `${x.d.amount} × ${x.t?.name ?? `treasure #${x.d.schemaId}`} each`), h(`span.chip.${x.d.active ? "green" : "red"}`, x.d.active ? "In the air" : "Closed"), h("span.chip", { "data-tip": x.isList ? "An on-chain list: every name is stored in the contract" : "A Merkle drop: only the root is stored; each catcher brings a proof" }, x.isList ? `📋 list of ${x.d.listed}` : "🌳 Merkle root"), h("span.chip", `${x.d.claims} caught`)),
          x.claimed
            ? h("p.pl-treasureDrop-ok", "✅ You caught this one.")
            : can
              ? h("p.pl-treasureDrop-ok", `🎟️ ${x.isList ? "Your name is on its list" : "Your proof checks out on chain"} (treasureDropCanClaim). Catch it!`)
              : h("p.dim", !x.d.active ? "This drop is closed." : x.onList ? "Something's off with your proof." : x.isList || x.members ? "You're not on this drop's list." : "This root isn't a list of the cast, so no proof can be built here."),
        ),
      ),
      cast.length
        ? h(
            "div.stack",
            h("span.kicker", "Also on the list"),
            h(
              "div.pl-treasureDrop-cast",
              cast.map((c) =>
                c.done || !x.d.active
                  ? h(`span.chip${c.done ? ".green" : ""}`, { "data-tip": c.done ? `${CAST[c.k].name()} caught it (treasureDropHasClaimed)` : `${CAST[c.k].name()} is listed but the drop is closed` }, `${CAST[c.k].emoji} ${CAST[c.k].name()}${c.done ? " ✓" : ""}`)
                  : verb(`${CAST[c.k].name()} catches`, `${CAST[c.k].name()} calls treasureDropClaim with their own ${x.isList ? "listing" : "proof"}`, () => castTx(c.k, "TreasureDropFacet", "treasureDropClaim", [x.d.id, proofFor(x, c.a) ?? []], { label: "catches a treasure drop" }), {
                      icon: CAST[c.k].emoji, kind: "ghost", fn: "TreasureDropFacet.treasureDropClaim", xp: 8, sound: "coin", done: `${CAST[c.k].name()} caught one`,
                      after: (_, b) => (burst(b, { kind: "stars", count: 16 }), floatText(b, `+${x.d.amount} ${treasureEmoji(x.t?.name)}`, { kind: "gain" })),
                    }),
              ),
            ),
          )
        : null,
    );
  }));

  const katch = verb(
    "Catch it!",
    "treasureDropClaim(dropId, proof): your treasures drop into the vault. Once per drop; on-chain lists need no proof, Merkle drops take the proof rebuilt here.",
    async () => {
      const list = await manifest();
      const x = list.find((y) => y.id === pick.drop);
      if (!x) throw refuse("Pick a balloon first");
      const proof = proofFor(x, me());
      const r = await tx("TreasureDropFacet", "treasureDropClaim", [x.d.id, proof ?? []], { label: `Catches ${x.d.name || "a drop"}` });
      return { r, x, amount: eventOf(r, "TreasureDropClaimed")?.amount ?? x.d.amount };
    },
    {
      icon: "🪂", big: true, kind: "gold", fn: "TreasureDropFacet.treasureDropClaim", xp: 30, sound: "coin", done: "Caught!",
      after: async ({ x, amount }) => {
        const b = document.querySelector(`.pl-treasureDrop-balloon[data-drop="${x.id}"]`);
        if (b && !reducedMotion()) await b.animate([{ transform: "translateY(0)" }, { transform: "translateY(60px) scale(1.15)", offset: 0.7 }, { transform: "translateY(80px) scale(0.6)", opacity: 0 }], { duration: 700, easing: "cubic-bezier(.4,0,.6,1)", fill: "forwards" }).finished.catch(() => {});
        burst(b ?? document.querySelector(".pl-treasureDrop-ground"), { kind: "stars", count: 40 });
        SFX.play("powerup");
        await reveal({ title: `${amount} × ${x.t?.name ?? "treasure"}`, subtitle: `From ${x.d.name || "a drop"}`, icon: treasureEmoji(x.t?.name), rarity: rarityOf(x.t?.rank), note: "In your Treasure Vault now" });
        repaint();
      },
    },
  );
  // nothing to catch: the owner can send one up right here, for themselves and two of the cast
  const quick = verb("Launch a drop for you and the cast", "treasureDropCreateList(Kyber Shard, 2, name, [you, Sendy, Pepe]): a balloon of 2 Kyber Shards each for you and two friends. Owner only.", async () => {
    const tlist = [...(await v("TreasureFacet", "treasureSchemas"))];
    const t = tlist.find((x) => /kyber/i.test(x.name)) ?? tlist[0];
    if (!t) throw refuse("The treasure catalog is empty");
    const accounts = [...new Set([me(), C.accounts[1], C.accounts[7]].filter(Boolean))];
    return tx("TreasureDropFacet", "treasureDropCreateList", [t.id, 2n, "Shard Rain", accounts], { label: "Launches a treasure drop" });
  }, { icon: "🎈", big: true, kind: "gold", fn: "TreasureDropFacet.treasureDropCreateList", step: "k-drop", xp: 20, sound: "launch", done: "Balloon launched", after: arrive });
  quick.hidden = true;
  const next = nextStep("k-drop");
  return station({
    icon: "🎈",
    title: "The sky over the dock",
    desc: "Every drop is a balloon. The glowing ones have your name on them: pick one and catch it. Then send the rest of the list up to catch theirs.",
    wide: true,
    glow: true,
    children: [air, pad],
    actions: [katch, quick, next],
  });
}

// --- your boarding pass: your leaf and your standing in every drop ------------------------------------------
function pass() {
  const body = live(async () => {
    const [leaf, count] = await Promise.all([v("TreasureDropFacet", "treasureDropLeaf", [me()]), v("TreasureDropFacet", "treasureDropCount")]);
    const mine = leafHex(me());
    const drops = await Promise.all(Array.from({ length: Math.min(n(count), 12) }, (_, i) => v("TreasureDropFacet", "treasureDropAt", [BigInt(n(count) - 1 - i)])));
    const [claimed, listed] = await v("TreasureDropFacet", "treasureDropStatusOf", [me()]);
    const caught = [...claimed].filter(Boolean).length;
    return h(
      "div.stack",
      h("div.pl-treasureDrop-stats", stat({ label: "Drops launched", value: String(count), icon: "🎈", tip: "treasureDropCount" }), stat({ label: "You caught", value: String(caught), icon: "🪂", kind: caught ? "green" : "", tip: "treasureDropStatusOf: the drops you have claimed" }), stat({ label: "On-chain lists you're on", value: String([...listed].filter(Boolean).length), icon: "📋", tip: "treasureDropStatusOf: on-chain lists with your name" })),
      h(
        "div.pl-treasureDrop-ticket",
        { "data-tip": "treasureDropLeaf(you): the hash of your address that Merkle drops are built from" },
        h("span", { "aria-hidden": "true" }, "🎟️"),
        h("div", h("b", "Your leaf"), h("code", short(leaf))),
        h(`span.chip.${same(leaf, mine) ? "green" : "red"}`, same(leaf, mine) ? "matches the proofs built here" : "does not match"),
      ),
      drops.length
        ? h(
            "div.pl-treasureDrop-log",
            drops.map((d) => {
              const i = n(d.id) - 1;
              return h("div.pl-treasureDrop-row", { "data-tip": `Drop #${d.id} (treasureDropAt)` }, h("b", `#${d.id} ${d.name || "Drop"}`), h("span.dim", `${d.amount} each · ${d.claims} caught`), h(`span.chip.${claimed[i] ? "green" : d.active ? "" : "red"}`, claimed[i] ? "caught" : d.active ? "in the air" : "closed"));
            }),
          )
        : null,
    );
  });
  return station({ icon: "🎟️", title: "Your boarding pass", desc: "Pepe's log of every drop and where you stand in each.", children: [body] });
}

/** Cast chips you can tick on and off; read() → their addresses. */
function castMulti(preset, label) {
  const on = new Set(preset);
  const row = h("div.cast-pick", { role: "group", "aria-label": label });
  const draw = () =>
    row.replaceChildren(
      ...CAST.map((c, i) =>
        C.accounts[i]
          ? h("button.cast-chip", { type: "button", role: "checkbox", "aria-checked": String(on.has(i)), "data-tip": `${on.has(i) ? "Take" : "Put"} ${c.name()} ${on.has(i) ? "off" : "on"} the list`, onclick: () => (on.has(i) ? on.delete(i) : on.add(i), SFX.play("select"), draw()) }, h("span", c.emoji), h("small", c.name()))
          : null,
      ).filter(Boolean),
    );
  draw();
  row.read = () => [...on].sort().map((i) => C.accounts[i]);
  return row;
}

// --- launch control: the owner sends up drops -----------------------------------------------------------
function launch() {
  const which = h("select", { "aria-label": "Treasure", "data-tip": "Which treasure the drop hands out" });
  const amt = h("input", { type: "number", min: 1, step: 1, value: "2", "aria-label": "Per catch", "data-tip": "How many each catcher gets" });
  const name = h("input", { type: "text", value: "Shard Rain", "aria-label": "Drop name", "data-tip": "The drop's name" });
  const who = castMulti([0, 1, 7], "On the list");
  const fill = live(async () => {
    const list = await v("TreasureFacet", "treasureSchemas");
    const keepV = which.value;
    clear(which, [...list].map((t) => h("option", { value: String(t.id) }, `${treasureEmoji(t.name)} ${t.name}`)));
    which.value = [...list].some((t) => String(t.id) === keepV) ? keepV : String([...list].find((t) => /kyber/i.test(t.name))?.id ?? list[0]?.id ?? "");
    return h("span");
  });
  fill.hidden = true;
  const args = () => {
    const accounts = who.read();
    if (!accounts.length) throw refuse("Put at least one character on the list");
    const a = Math.floor(Number(amt.value));
    if (!(a >= 1)) throw refuse("Per catch: at least 1");
    return { schema: BigInt(which.value || 0), amount: BigInt(a), name: name.value.trim() || "Drop", accounts };
  };

  return station({
    icon: "🚀",
    title: "Launch control",
    desc: "Fill a balloon with a treasure, pick who's on its list, and send it up. An on-chain list stores every name; a Merkle drop stores only the root.",
    tags: [ownerTag()],
    children: [fill, h("div.row", h("label.field", "Treasure", which), h("label.field", "Per catch", amt), h("label.field", "Name", name)), h("span.kicker", "On the list"), who],
    actions: [
      verb("Launch (on-chain list)", "treasureDropCreateList(schemaId, amount, name, accounts): a drop whose list is stored on chain. Owner only.", () => {
        const a = args();
        return tx("TreasureDropFacet", "treasureDropCreateList", [a.schema, a.amount, a.name, a.accounts]);
      }, { icon: "📋", kind: "gold", fn: "TreasureDropFacet.treasureDropCreateList", xp: 20, sound: "launch", done: "Balloon launched", after: arrive }),
      verb("Launch (Merkle root)", "treasureDropCreateMerkle(schemaId, amount, root, name): stores only the Merkle root of the list; catchers bring proofs. Owner only.", () => {
        const a = args();
        return tx("TreasureDropFacet", "treasureDropCreateMerkle", [a.schema, a.amount, merkle(a.accounts).root, a.name]);
      }, { icon: "🌳", kind: "ghost", fn: "TreasureDropFacet.treasureDropCreateMerkle", xp: 20, sound: "launch", done: "Balloon launched", after: arrive }),
    ],
  });
}

// --- the list desk: add names, open and close (owner) ------------------------------------------------------------
function listDesk() {
  const which = h("select", { "aria-label": "Drop", "data-tip": "An on-chain list drop to add names to" });
  const pickDrop = h("select", { "aria-label": "Drop to open or close", "data-tip": "Which drop to close or reopen" });
  const who = castMulti([3], "Add to the list");
  let drops = [];
  const toggle = verb("Close it", "treasureDropSetActive(dropId, active): stops anyone catching the picked drop, or lets them again. Owner only.", () => {
    const x = drops.find((y) => String(y.id) === pickDrop.value);
    if (!x) throw refuse("No drop is launched yet");
    return tx("TreasureDropFacet", "treasureDropSetActive", [x.d.id, !x.d.active]).then((r) => ({ r, x }));
  }, { icon: "🔒", kind: "ghost", fn: "TreasureDropFacet.treasureDropSetActive", xp: 8, sound: "close", done: "Drop switched", after: ({ x }, b) => floatText(b, x.d.active ? `Drop #${x.id} closed` : `Drop #${x.id} reopened`, { kind: "info" }) });
  const label = () => {
    const x = drops.find((y) => String(y.id) === pickDrop.value);
    toggle.querySelector(".verb-label").textContent = !x ? "Close it" : x.d.active ? `Close drop #${x.id}` : `Reopen drop #${x.id}`;
    toggle.querySelector(".verb-icon").textContent = x && !x.d.active ? "🔓" : "🔒";
  };
  pickDrop.addEventListener("change", label);
  const body = live(async () => {
    drops = await manifest();
    const lists = drops.filter((x) => x.isList);
    const keepV = which.value;
    clear(which, lists.length ? lists.map((x) => h("option", { value: String(x.id) }, `#${x.id} ${x.d.name || "Drop"}`)) : h("option", { value: "" }, "No on-chain list drops yet"));
    which.value = lists.some((x) => String(x.id) === keepV) ? keepV : String(lists.at(-1)?.id ?? "");
    const keepD = pickDrop.value;
    clear(pickDrop, drops.length ? [...drops].reverse().map((x) => h("option", { value: String(x.id) }, `#${x.id} ${x.d.name || "Drop"} (${x.d.active ? "open" : "closed"})`)) : h("option", { value: "" }, "No drops yet"));
    pickDrop.value = drops.some((x) => String(x.id) === keepD) ? keepD : String(drops.at(-1)?.id ?? "");
    label();
    return h("p.dim", drops.length ? `${drops.filter((x) => x.d.active).length} of ${drops.length} drops are in the air.` : "No drops yet.");
  });
  return station({
    icon: "🗂️",
    title: "The list desk",
    desc: "Close or reopen a drop, or add names to an on-chain list after launch (a Merkle root can't change: launch a new one instead).",
    tags: [ownerTag()],
    children: [body, h("label.field", "Drop", pickDrop), h("div.station-actions", toggle), h("h4.pl-treasureDrop-h", "Add names"), h("label.field", "On-chain list drop", which), who],
    actions: [
      verb("Add to the list", "treasureDropAddToList(dropId, accounts): adds names to an on-chain list drop (treasureDropGet checks it is one). Owner only.", async () => {
        if (!which.value) throw refuse("There's no on-chain list drop to add to: launch one first");
        const d = await v("TreasureDropFacet", "treasureDropGet", [BigInt(which.value)]);
        if (n(d.mode) !== LIST) throw refuse(`Drop #${d.id} uses a Merkle root, so its list can't grow`);
        const accounts = who.read();
        if (!accounts.length) throw refuse("Pick at least one character to add");
        return tx("TreasureDropFacet", "treasureDropAddToList", [d.id, accounts]);
      }, { icon: "➕", kind: "ghost", fn: ["TreasureDropFacet.treasureDropAddToList", "TreasureDropFacet.treasureDropGet"], xp: 12, sound: "success", done: "Added to the list" }),
    ],
  });
}
