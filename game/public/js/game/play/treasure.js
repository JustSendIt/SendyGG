// The Treasure Vault: Diamond Dave's strongroom under the Kingdom. Every
// treasure in the realm is a ledger token, and the vault trades them up.
//   The vault           your treasures as loot (treasureSchemas, treasureBalancesOf)
//   The fusion altar    the swaps: burn three Kyber Shards, mint a Gravity Orb (treasureSwap)
//   Rival hoards        what each of the cast holds
//   The appraiser       look a treasure up by name (treasureFind, treasureSchema)
//   Owner's desk        (collapsed) the Royal Mint and the swap charters
// Every verb is one real call on the private chain. The big glowing verb is
// always one that can work right now, or it says what to do first.
import { C } from "../../chain.js";
import { CAST, me } from "../../game.js";
import { clear, h, toast } from "../../ui.js";
import { live, refuse } from "../../screens/kit.js";
import { burst, flash, floatText, pulse, reveal, shake } from "../../engine/juice.js";
import { reducedMotion } from "../../engine/loop.js";
import { SFX } from "../../sfx.js";
import { castPicker, grid, meter, presets, say, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { castTx, isOwnerAddr, n, treasureEmoji, tx, v } from "../../screens/kingdom/common.js";

const RARITY = ["common", "common", "rare", "epic", "legendary"];
const rarityOf = (rank) => RARITY[Math.min(4, n(rank))] ?? "common";
const RARITY_NAME = { common: "Common", rare: "Rare", epic: "Epic", legendary: "Legendary" };
const int = (input, label, min = 1) => {
  const x = Number(input.value);
  if (!Number.isFinite(x) || x < min || Math.floor(x) !== x) throw refuse(`${label}: a whole number of at least ${min}`);
  return BigInt(x);
};
const ownerTag = () =>
  isOwnerAddr()
    ? { text: "👑 You hold the crown", kind: "gold", tip: "You own the diamond, so these levers answer to you" }
    : { text: "👑 Owner only", kind: "red", tip: "Only the diamond's owner may pull these levers. Try anyway: the contract refuses, and that is the lesson." };

/** Every treasure with what `addr` holds of it. */
async function vaultOf(addr = me()) {
  const [list, held] = await Promise.all([v("TreasureFacet", "treasureSchemas"), v("TreasureFacet", "treasureBalancesOf", [addr])]);
  return [...list].map((t, i) => ({ id: n(t.id), ledgerId: t.ledgerId, rank: n(t.rank), name: t.name, have: held[i] ?? 0n }));
}
async function swapsWithNames() {
  const [swaps, vault] = await Promise.all([v("TreasureFacet", "treasureSwaps"), vaultOf()]);
  const byId = new Map(vault.map((t) => [t.id, t]));
  return { vault, byId, swaps: [...swaps].map((s) => ({ id: s.id, fromId: n(s.fromId), toId: n(s.toId), quantity: s.quantity, active: s.active, swapped: s.swapped, from: byId.get(n(s.fromId)), to: byId.get(n(s.toId)) })) };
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
const desk = { el: null };
function ownerDesk(...stations) {
  desk.el = h(
    "details.station.station-wide.pl-treasure-desk",
    h(
      "summary",
      { "data-tip": "The owner-only levers of the Treasure Vault: strike and mint treasures, write and close swaps" },
      h("span.pl-treasure-desk-title", "👑 Owner's desk"),
      h("small", isOwnerAddr() ? "You hold the crown: the Royal Mint and the swap charters" : "Only the diamond's owner may use these. Try anyway: the contract refuses."),
    ),
    h("div.play-grid", stations),
  );
  return desk.el;
}
const openDesk = () => {
  if (!desk.el) return;
  desk.el.open = true;
  desk.el.scrollIntoView?.({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });
};

// The appraiser shows whatever was last picked in the vault or looked up by name.
let appraise = null;
// Which swap the altar has on it.
let swapPick = null;

export default {
  hostWho: 4,
  host: async () => {
    const vault = await vaultOf().catch(() => []);
    const total = vault.reduce((a, t) => a + t.have, 0n);
    return total ? `Welcome back. You keep ${total} treasure${total === 1n ? "" : "s"} in my vault. Three of a kind on the altar makes something rarer.` : "The vault is open, and your shelf is empty. Quests, monsters and drops fill it; the altar trades three small things for one big one.";
  },
  intro: [
    { who: 4, text: "Diamond Dave again. Down here I keep the Kingdom's treasures: shards, scales, orbs. Each one is a token in the same ledger as your SEND." },
    { who: 4, text: "See the altar? Put three Kyber Shards on it and it burns them and mints a Gravity Orb. That's treasureSwap, and it's the only way up the ladder." },
    { act: "point", text: "Treasures come from gem quests, treasure monsters and the Sky Dock's drops. And whoever holds the crown can strike new ones at the Royal Mint." },
  ],

  /** The badge: enough of something to fuse. */
  async ready() {
    const { swaps } = await swapsWithNames();
    const can = swaps.filter((s) => s.active && s.from && s.quantity > 0n && s.from.have >= s.quantity);
    if (!can.length) return null;
    const s = can[0];
    return { count: can.length, text: `You have ${s.from.have} ${s.from.name}: fuse ${s.from.have / s.quantity} ${s.to?.name ?? "treasure"} at the altar` };
  },

  play(root, ctx) {
    useCss("css/play/treasure.css");
    const g = grid(altar(ctx), hoard(), rivals(), appraiser(), ownerDesk(royalMint(), charters()));
    g.classList.add("pl-treasure-grid");
    root.append(g);
  },
};

/** Where a treasure comes from, as a "go and get it" step: gem quests, the treasure monsters, or the Sky Dock's drops. */
function findIt(t, count, ctx) {
  const name = t?.name ?? "treasure";
  const k = count > 0n ? count : 1n;
  if (/^gem$/i.test(name)) return { icon: "⛏️", label: `Dig up ${k} more Gem${k === 1n ? "" : "s"}: the gem mine →`, tip: "A gem quest at the Adventurers' Gate brings back a Gem (questStartGem, then questEndGem)", go: () => ctx.go("quest", null, { pick: "gem" }) };
  if (/goblin|wisp|dragon/i.test(name)) return { icon: "🐉", label: `Win ${k} more ${name}: the treasure monsters →`, tip: "Treasure monsters in the Monster Lair drop it once a hero's luck meter fills", go: () => ctx.go("monster") };
  return { icon: "🎈", label: `Find ${k} more ${name}: the Sky Dock →`, tip: "The owner's treasure drops hand it out at the Sky Dock", go: () => ctx.go("treasureDrop") };
}

// --- the fusion altar: the main thing to do here -----------------------------------------------
function altar(ctx) {
  const times = h("input", { type: "number", min: 1, step: 1, value: "1", "aria-label": "How many to make", "data-tip": "How many of the output to make: each one burns the swap's quantity of the input" });
  const pickRow = h("div.pl-treasure-picks");
  const stage = h("div.pl-treasure-altar", { "aria-live": "polite" });
  let animating = false;
  let cur = null;
  const next = nextStep("k-treasure");
  const mintShort = verb("Mint my shortfall", "treasureMint(you, input, shortfall): the owner mints the input you're missing, so you can fuse. Owner only.", async () => {
    const { swaps } = await swapsWithNames();
    const s = swaps.find((x) => x.id === swapPick);
    if (!s) throw refuse("There is no swap on the altar");
    const want = s.quantity * int(times, "How many");
    const short = want > s.from.have ? want - s.from.have : 0n;
    if (!short) throw refuse(`You already hold enough ${s.from.name} for that`);
    return tx("TreasureFacet", "treasureMint", [me(), BigInt(s.fromId), short]);
  }, { icon: "👑", kind: "ghost", fn: "TreasureFacet.treasureMint", xp: 10, sound: "coin", fx: "gems", done: "Shortfall minted", after: (_, b) => floatText(b, "Now fuse!", { kind: "info" }) });
  mintShort.hidden = true;

  const paint = (s) => {
    if (animating) return;
    if (!s) {
      clear(stage, h("p.dim", "No swap is written yet. The owner writes swap charters below."));
      return;
    }
    const q = Math.min(6, n(s.quantity));
    clear(
      stage,
      h("div.pl-treasure-ins", Array.from({ length: q }, (_, i) => h("span.pl-treasure-in", { style: { "--i": i }, "aria-hidden": "true" }, treasureEmoji(s.from?.name)))),
      h("div.pl-treasure-core", { "aria-hidden": "true" }, h("span.pl-treasure-rune", "⚗️")),
      h(`div.pl-treasure-out.rarity-${rarityOf(s.to?.rank)}`, h("span", { "aria-hidden": "true" }, treasureEmoji(s.to?.name)), h("small", s.to?.name ?? `#${s.toId}`)),
      h("p.pl-treasure-eq", `${s.quantity} × ${s.from?.name ?? `#${s.fromId}`} → 1 × ${s.to?.name ?? `#${s.toId}`}`),
    );
  };

  const info = live(async () => {
    const { swaps } = await swapsWithNames();
    if (!swaps.length) {
      cur = null;
      paint(null);
      clear(pickRow);
      return h("span");
    }
    cur = swaps.find((s) => s.id === swapPick) ?? swaps.find((s) => s.active) ?? swaps[0];
    swapPick = cur.id;
    clear(
      pickRow,
      swaps.length > 1
        ? swaps.map((s) =>
            h(
              "button.chip.btnlike",
              { type: "button", "aria-pressed": String(s.id === cur.id), "data-tip": `Put swap #${s.id} on the altar: ${s.quantity} ${s.from?.name} for 1 ${s.to?.name}${s.active ? "" : " (closed)"}`, onclick: () => ((swapPick = s.id), info.redraw(), SFX.play("select")) },
              `${treasureEmoji(s.from?.name)}×${s.quantity} → ${treasureEmoji(s.to?.name)}${s.active ? "" : " 🔒"}`,
            ),
          )
        : null,
    );
    paint(cur);
    const have = cur.from?.have ?? 0n;
    const can = cur.quantity > 0n ? have / cur.quantity : 0n;
    // the lead: fuse when it can work; else what to do first
    const owner = isOwnerAddr();
    const short = have < cur.quantity ? cur.quantity - have : 0n;
    lead(fuse, cur.active && !short, "k-treasure");
    mintShort.hidden = !owner || !short || !cur.active;
    lead(mintShort, owner && short > 0n && cur.active, "k-treasure");
    mintShort.querySelector(".verb-label").textContent = short ? `Mint my shortfall: ${short} ${cur.from?.name ?? ""}` : "Mint my shortfall";
    // short of the input: a swap that makes it (fuse that first, or find its input), else where the input itself comes from
    const feeder = swaps.find((x) => x.active && x.id !== cur.id && x.toId === cur.fromId && x.from);
    const feedNow = feeder && feeder.quantity > 0n && feeder.from.have >= feeder.quantity;
    next.set(
      !cur.active
        ? owner
          ? { icon: "👑", label: "Reopen this swap at the Owner's desk", tip: "The swap is closed: open the Owner's desk below and reopen it (treasureSetSwapActive)", go: openDesk }
          : null
        : short && !owner
          ? feedNow
            ? { icon: treasureEmoji(feeder.from.name), label: `Fuse ${feeder.from.name} into ${cur.from?.name ?? "it"} first`, tip: `Swap #${feeder.id} turns ${feeder.quantity} ${feeder.from.name} into 1 ${cur.from?.name}: put it on the altar`, go: () => ((swapPick = feeder.id), info.redraw(), SFX.play("select")) }
            : findIt(feeder ? feeder.from : cur.from, feeder ? feeder.quantity * short - feeder.from.have : short, ctx)
          : null,
    );
    return h(
      "div.stack",
      say(4, !cur.active ? "The altar's cold: that charter is closed." : can > 0n ? `Go on, the altar's warm. You can make ${can} ${cur.to?.name ?? ""} right now.` : `Bring me ${cur.quantity} ${cur.from?.name ?? ""} and I'll light it.`),
      h(
        "div.pl-treasure-stats",
        stat({ label: `${cur.from?.name ?? "Input"} held`, value: String(have), icon: treasureEmoji(cur.from?.name), kind: have >= cur.quantity ? "green" : "", tip: "treasureBalancesOf: what you hold of the input" }),
        stat({ label: "You can make", value: String(can), icon: treasureEmoji(cur.to?.name), kind: can > 0n ? "gold" : "", tip: "Your input divided by the swap's quantity" }),
        stat({ label: "Made here so far", value: String(cur.swapped), icon: "🔥", tip: "treasureSwaps: how many this swap has minted for everyone" }),
      ),
      meter({ label: `${cur.from?.name ?? "Input"} toward the next ${cur.to?.name ?? "treasure"}`, value: Number(have > cur.quantity ? cur.quantity : have), max: Number(cur.quantity), kind: "gold", icon: treasureEmoji(cur.from?.name), text: have >= cur.quantity ? "Ready to fuse" : `${have} / ${cur.quantity}`, tip: "How close you are to one more fusion" }),
      cur.active ? null : h("p.pl-treasure-warn", "🔒 This swap is closed. The owner can reopen it at the Owner's desk."),
      have < cur.quantity
        ? h("p.dim", `You're ${cur.quantity - have} ${cur.from?.name ?? ""} short. Gem quests, treasure monsters and the Sky Dock's drops pay treasures${feeder ? `, and swap #${feeder.id} makes ${cur.from?.name} from ${feeder.from.name}` : ""}${isOwnerAddr() ? "; as the owner you can also mint the shortfall" : ""}.`)
        : null,
    );
  });

  const fuse = verb(
    "Fuse on the altar",
    "treasureSwap(swapId, times): burns the input treasures and mints the output, in one call. Without enough input the ledger refuses.",
    async () => {
      // the swap the player picked right now (the altar's drawing may still be catching up)
      const { swaps } = await swapsWithNames();
      const s = swaps.find((x) => x.id === swapPick) ?? cur;
      if (!s) throw refuse("There is no swap to fuse yet");
      const t = int(times, "How many");
      const r = await tx("TreasureFacet", "treasureSwap", [BigInt(s.id), t]);
      return { r, s, t };
    },
    {
      icon: "⚗️", big: true, kind: "gold", fn: "TreasureFacet.treasureSwap", xp: 30, sound: "cut", done: "Fused",
      after: async ({ s, t }) => {
        animating = true;
        await fusionFx(stage);
        animating = false;
        SFX.play("powerup");
        ctx.host(4, `Lovely. ${t} ${s.to?.name ?? "treasure"}${t > 1n ? "s" : ""}, fresh from the altar, and ${s.quantity * t} ${s.from?.name ?? ""} gone for good. Rarer things are worth more to the smiths.`);
        await reveal({ title: `${t} × ${s.to?.name ?? "treasure"}`, subtitle: `Fused from ${s.quantity * t} ${s.from?.name ?? ""}`, icon: treasureEmoji(s.to?.name), rarity: rarityOf(s.to?.rank), note: `Rank ${s.to?.rank ?? "?"}: it sits in your vault now` });
        info.redraw();
      },
    },
  );

  let helper = 4;
  const castRow = castPicker({ value: helper, skip: [0], onPick: (i) => (helper = i), label: "Who fuses" });
  return station({
    icon: "⚗️",
    title: "The fusion altar",
    desc: "Treasures trade up here: a swap burns several of one treasure and mints one of a rarer one. Pick how many, then fuse.",
    wide: true,
    glow: true,
    children: [pickRow, stage, info, h("div.row", h("label.field", "How many to make", times), presets(times, [["1", "1"], ["2", "2"], ["5", "5"], ["All I can", async () => {
      const { swaps } = await swapsWithNames();
      const s = swaps.find((x) => x.id === swapPick);
      const k = s && s.quantity > 0n ? s.from.have / s.quantity : 0n;
      return String(k > 0n ? k : 1n);
    }]])),
    h("details.pl-treasure-more", h("summary", { "data-tip": "The cast trade up at the same altar" }, "🧑‍🤝‍🧑 Others at the altar"), h("div.stack", castRow, h("p.dim", "Ask one of the cast to fuse one with their own treasures. Without enough input, the ledger refuses them too.")))],
    actions: [
      fuse,
      mintShort,
      next,
      verb("Ask them to fuse one", "The picked character calls treasureSwap(swapId, 1) with their own treasures", async () => {
        if (!cur) throw refuse("There is no swap on the altar");
        return castTx(helper, "TreasureFacet", "treasureSwap", [BigInt(swapPick ?? cur.id), 1n], { label: "fuses at the altar" });
      }, { icon: "🧑‍🤝‍🧑", kind: "ghost", fn: "TreasureFacet.treasureSwap", xp: 10, sound: "swap", done: "They fused one", after: () => burst(stage, { kind: "magic", count: 24 }) }),
    ],
  });
}

/** Inputs spiral into the core, the altar shakes and flashes, the output is born. */
async function fusionFx(stage) {
  const core = stage.querySelector(".pl-treasure-core");
  const out = stage.querySelector(".pl-treasure-out");
  if (!core) return;
  if (!reducedMotion()) {
    const b = core.getBoundingClientRect();
    await Promise.all(
      [...stage.querySelectorAll(".pl-treasure-in")].map((el, i) => {
        const a = el.getBoundingClientRect();
        const dx = b.left + b.width / 2 - (a.left + a.width / 2);
        const dy = b.top + b.height / 2 - (a.top + a.height / 2);
        return el.animate(
          [
            { transform: "translate(0, 0) scale(1) rotate(0deg)", opacity: 1 },
            { transform: `translate(${dx * 0.55}px, ${dy * 0.55 - 30}px) scale(1.15) rotate(200deg)`, opacity: 1, offset: 0.55 },
            { transform: `translate(${dx}px, ${dy}px) scale(0.2) rotate(420deg)`, opacity: 0 },
          ],
          { duration: 620 + i * 110, easing: "cubic-bezier(.5,0,.3,1)", fill: "forwards" },
        ).finished.catch(() => {});
      }),
    );
  }
  core.classList.add("is-hot");
  shake(stage, 9, 380);
  flash("rgba(185,140,255,.35)", 320);
  burst(core, { kind: "magic", count: 50 });
  out?.classList.add("is-born");
  pulse(out, 1.35);
  floatText(out ?? core, "+1", { kind: "crit", big: true });
  await new Promise((r) => setTimeout(r, reducedMotion() ? 0 : 450));
}

// --- the vault: your treasures as loot ------------------------------------------------------------
function hoard() {
  const body = live(async () => {
    const [vault, count] = await Promise.all([vaultOf(), v("TreasureFacet", "treasureCount")]);
    const total = vault.reduce((a, t) => a + t.have, 0n);
    const kinds = vault.filter((t) => t.have > 0n).length;
    return h(
      "div.stack",
      h("div.pl-treasure-stats", stat({ label: "Treasures held", value: String(total), icon: "💰", kind: total ? "gold" : "", tip: "treasureBalancesOf: every treasure you hold" }), stat({ label: "Kinds collected", value: `${kinds} / ${n(count)}`, icon: "📚", kind: kinds ? "green" : "", tip: "treasureCount: how many kinds the catalog has" })),
      vault.length
        ? h(
            "div.loot-grid",
            vault.map((t) => {
              const el = tile({
                icon: treasureEmoji(t.name),
                title: t.name,
                sub: `${RARITY_NAME[rarityOf(t.rank)]} · rank ${t.rank}`,
                rarity: rarityOf(t.rank),
                badge: t.have > 0n ? `×${t.have}` : null,
                selected: appraise === t.id,
                tip: `${t.name}: rank ${t.rank}, you hold ${t.have}. Click to appraise it (treasureSchema).`,
                onclick: (e) => {
                  appraise = t.id;
                  SFX.play("select");
                  e.currentTarget.parentElement?.querySelectorAll(".loot").forEach((el) => (el.classList.toggle("selected", el === e.currentTarget), el.setAttribute("aria-pressed", String(el === e.currentTarget))));
                  body.redraw();
                  document.querySelector(".pl-treasure-appraisal")?.redraw?.();
                },
              });
              if (t.have === 0n) el.classList.add("pl-treasure-none");
              return el;
            }),
          )
        : h("p.dim", "The catalog is empty: the owner strikes treasures at the Royal Mint."),
    );
  });
  return station({ icon: "💰", title: "Your vault", desc: "Every treasure in the Kingdom's catalog. The bright ones are yours; the dim ones you have yet to find.", children: [body] });
}

// --- rival hoards: the cast's treasures ----------------------------------------------------------------
function rivals() {
  const body = live(async () => {
    const rows = await Promise.all(CAST.map(async (c, i) => ({ i, vault: C.accounts[i] ? await vaultOf(C.accounts[i]) : [] })));
    const scored = rows.map((r) => ({ ...r, total: r.vault.reduce((a, t) => a + t.have, 0n), score: r.vault.reduce((a, t) => a + t.have * BigInt(t.rank || 1), 0n) })).sort((a, b) => (b.score > a.score ? 1 : b.score < a.score ? -1 : 0));
    const top = scored[0]?.score || 1n;
    return h(
      "div.stack",
      scored.map((r, k) =>
        h(
          "div.pl-treasure-rival",
          h("span.pl-treasure-place", { "aria-hidden": "true" }, r.score > 0n ? ["🥇", "🥈", "🥉"][k] ?? `${k + 1}` : "·"),
          meter({
            label: `${CAST[r.i].emoji} ${CAST[r.i].name()}${r.i === 0 ? " (you)" : ""}`,
            value: Number(r.score),
            max: Number(top),
            kind: r.i === 0 ? "green" : "gold",
            text: r.total ? r.vault.filter((t) => t.have > 0n).map((t) => `${treasureEmoji(t.name)}${t.have}`).join(" ") : "empty",
            tip: `treasureBalancesOf(${CAST[r.i].name()}): scored by rank, so an orb counts double a shard`,
          }),
        ),
      ),
    );
  });
  return station({ icon: "🏆", title: "Rival hoards", desc: "What everyone keeps in the vault, read straight from the ledger. Rarer treasures weigh more.", children: [body] });
}

// --- the appraiser: find a treasure by name ------------------------------------------------------
function appraiser() {
  const name = h("input", { type: "text", value: "Kyber Shard", "aria-label": "Treasure name", "data-tip": "Spaces, case and punctuation don't matter: treasureFind normalises the name" });
  const card = live(async () => {
    if (!appraise) return h("p.dim", "Click a treasure in your vault, or look one up by name.");
    const t = await v("TreasureFacet", "treasureSchema", [BigInt(appraise)]);
    const held = (await v("TreasureFacet", "treasureBalancesOf", [me()]))[n(t.id) - 1] ?? 0n;
    return h(
      "div.pl-treasure-card",
      tile({ icon: treasureEmoji(t.name), title: t.name, sub: `${RARITY_NAME[rarityOf(t.rank)]}`, rarity: rarityOf(t.rank), badge: held ? `×${held}` : null, tip: `${t.name} as the catalog keeps it (treasureSchema)` }),
      h("div.stack", stat({ label: "Treasure number", value: `#${t.id}`, icon: "🔢", tip: "Its schema id in the catalog" }), stat({ label: "Rank", value: String(t.rank), icon: "⭐", kind: n(t.rank) > 1 ? "gold" : "", tip: "Rarity rank: 1 common, 2 rare, and up" }), stat({ label: "You hold", value: String(held), icon: "🎒", kind: held ? "green" : "" })),
    );
  });
  card.classList.add("pl-treasure-appraisal");
  // flip through the catalogue in order, as the vault's ledger lists it (treasureAt)
  const flip = (d) => leaf(d).catch((e) => toast(`⚠️ The catalog didn't answer: ${e?.decoded?.text ?? e?.message ?? e}`, { kind: "bad" }));
  const leaf = async (d) => {
    const count = n(await v("TreasureFacet", "treasureCount"));
    if (!count) return;
    const idx = ((appraise ? appraise - 1 : d > 0 ? -1 : 0) + d + count) % count;
    const t = await v("TreasureFacet", "treasureAt", [BigInt(idx)]);
    appraise = n(t.id);
    name.value = t.name;
    SFX.play("tap");
    card.redraw();
  };
  const arrows = h(
    "div.row",
    h("button.chip.btnlike", { type: "button", "data-tip": "The previous treasure in the catalog (treasureAt)", onclick: () => flip(-1) }, "◀ Previous"),
    h("button.chip.btnlike", { type: "button", "data-tip": "The next treasure in the catalog (treasureAt)", onclick: () => flip(1) }, "Next ▶"),
  );
  return station({
    icon: "⚖️",
    title: "The appraiser's scale",
    desc: "Name a treasure and Dave weighs it: its number, its rank, and how many you have. Or leaf through the catalog.",
    children: [h("label.field", "Treasure name", name), arrows, card],
    actions: [
      verb("Appraise", "treasureFind(name) returns its number (0 when there is none), then treasureSchema(id) reads it", async () => {
        const id = await v("TreasureFacet", "treasureFind", [name.value.trim()]);
        if (!n(id)) throw refuse(`Dave squints: there's no "${name.value.trim()}" in the catalog`);
        appraise = n(id);
        card.redraw();
        return true;
      }, { icon: "⚖️", kind: "ghost", fn: ["TreasureFacet.treasureFind", "TreasureFacet.treasureSchema"], sound: "select", done: "Appraised" }),
    ],
  });
}

// --- the Royal Mint: the owner's treasure desk ----------------------------------------------------
function royalMint() {
  const tName = h("input", { type: "text", value: "Moon Dust", "aria-label": "New treasure name", "data-tip": "A unique name (treasureCreateSchema refuses one that exists)" });
  const tRank = h("select", { "aria-label": "Rank", "data-tip": "Its rarity rank" }, [1, 2, 3, 4].map((r) => h("option", { value: String(r) }, `${r} · ${RARITY_NAME[rarityOf(r)]}`)));
  let to = 0;
  const who = castPicker({ value: to, onPick: (i) => (to = i), label: "Mint to" });
  const which = h("select", { "aria-label": "Treasure to mint", "data-tip": "Which treasure to mint" });
  const amt = h("input", { type: "number", min: 1, step: 1, value: "3", "aria-label": "How many", "data-tip": "How many to mint" });
  const fill = live(async () => {
    const list = await vaultOf();
    const keepV = which.value;
    clear(which, list.map((t) => h("option", { value: String(t.id) }, `${treasureEmoji(t.name)} ${t.name}`)));
    if (keepV && list.some((t) => String(t.id) === keepV)) which.value = keepV;
    else which.value = String(list.find((t) => /kyber/i.test(t.name))?.id ?? list[0]?.id ?? "");
    return h("span");
  });
  fill.hidden = true;
  const strikeVerb = verb("Strike it", "treasureCreateSchema(rank, name, uri): adds a new treasure to the catalog. Owner only.", () => tx("TreasureFacet", "treasureCreateSchema", [BigInt(tRank.value), tName.value.trim(), ""]), {
    icon: "✨", kind: "gold", fn: "TreasureFacet.treasureCreateSchema", xp: 20, sound: "cut", done: "A new treasure is struck",
    after: () => reveal({ title: tName.value.trim(), subtitle: "A new treasure in the catalog", icon: "🏺", rarity: rarityOf(tRank.value), note: "Mint some, or write a swap that makes it" }),
  });
  const mintVerb = verb("Mint", "treasureMint(to, schemaId, amount): mints treasures to the picked character. Owner only.", () => tx("TreasureFacet", "treasureMint", [C.accounts[to], BigInt(which.value || 0), int(amt, "How many")]), {
    icon: "🪙", kind: "ghost", fn: "TreasureFacet.treasureMint", xp: 15, sound: "coin", fx: "gems", done: "Minted",
  });
  return station({
    icon: "👑",
    title: "The Royal Mint",
    desc: "The crown's own press. Strike a new kind of treasure, or mint treasures to anyone in Sendy Universe.",
    tags: [ownerTag()],
    children: [
      fill,
      h("h4.pl-treasure-h", "Strike a new treasure"),
      h("div.row", h("label.field", "Name", tName), h("label.field", "Rank", tRank)),
      h("div.station-actions", strikeVerb),
      h("h4.pl-treasure-h", "Mint treasures"),
      who,
      h("div.row", h("label.field", "Treasure", which), h("label.field", "How many", amt)),
    ],
    actions: [mintVerb],
  });
}

// --- swap charters: the owner writes, closes and reopens swaps ------------------------------------------
function charters() {
  const from = h("select", { "aria-label": "Burns", "data-tip": "The treasure the swap burns" });
  const to = h("select", { "aria-label": "Mints", "data-tip": "The treasure the swap mints" });
  const qty = h("input", { type: "number", min: 1, step: 1, value: "3", "aria-label": "Quantity", "data-tip": "How many of the input make one output" });
  const which = h("select", { "aria-label": "Swap", "data-tip": "Which swap to open or close (treasureSwapCount, treasureSwapAt)" });
  let swaps = [];
  const toggle = verb("Close it", "treasureSetSwapActive(swapId, active): closes the picked swap, or reopens a closed one. Owner only.", () => {
    const sw = swaps.find((x) => String(x.id) === which.value);
    if (!sw) throw refuse("No swap is written yet");
    return tx("TreasureFacet", "treasureSetSwapActive", [sw.id, !sw.active]).then((r) => ({ r, sw }));
  }, { icon: "🔒", kind: "ghost", fn: "TreasureFacet.treasureSetSwapActive", xp: 8, sound: "close", done: "Swap switched", after: ({ sw }, b) => floatText(b, sw.active ? `Swap #${sw.id} closed` : `Swap #${sw.id} reopened`, { kind: "info" }) });
  const label = () => {
    const sw = swaps.find((x) => String(x.id) === which.value);
    toggle.querySelector(".verb-label").textContent = !sw ? "Close it" : sw.active ? `Close swap #${sw.id}` : `Reopen swap #${sw.id}`;
    toggle.querySelector(".verb-icon").textContent = sw && !sw.active ? "🔓" : "🔒";
  };
  which.addEventListener("change", label);
  const list = live(async () => {
    const [count, vault] = await Promise.all([v("TreasureFacet", "treasureSwapCount"), vaultOf()]);
    const byId = new Map(vault.map((t) => [t.id, t]));
    for (const [sel, pick] of [[from, /goblin/i], [to, /wisp/i]]) {
      const keepV = sel.value;
      clear(sel, vault.map((t) => h("option", { value: String(t.id) }, `${treasureEmoji(t.name)} ${t.name}`)));
      sel.value = keepV && byId.has(Number(keepV)) ? keepV : String(vault.find((t) => pick.test(t.name))?.id ?? vault[0]?.id ?? "");
    }
    swaps = await Promise.all(Array.from({ length: n(count) }, (_, i) => v("TreasureFacet", "treasureSwapAt", [BigInt(i)])));
    const keepW = which.value;
    const line = (sw) => {
      const a = byId.get(n(sw.fromId));
      const b = byId.get(n(sw.toId));
      return `#${sw.id} · ${sw.quantity} ${treasureEmoji(a?.name)} ${a?.name ?? "?"} → ${treasureEmoji(b?.name)} ${b?.name ?? "?"}`;
    };
    clear(which, swaps.length ? swaps.map((sw) => h("option", { value: String(sw.id) }, `${line(sw)} (${sw.active ? "open" : "closed"})`)) : h("option", { value: "" }, "No swaps yet"));
    which.value = swaps.some((sw) => String(sw.id) === keepW) ? keepW : String(swaps[0]?.id ?? "");
    label();
    return swaps.length ? h("p.dim", `${swaps.filter((sw) => sw.active).length} of ${swaps.length} swap${swaps.length === 1 ? " is" : "s are"} open at the altar.`) : h("p.dim", "No swaps written yet.");
  });
  return station({
    icon: "📜",
    title: "Swap charters",
    desc: "The altar only knows the swaps written here. Write a new one, or pick one to close or reopen.",
    tags: [ownerTag()],
    children: [list, h("label.field", "Swap", which), h("div.station-actions", toggle), h("h4.pl-treasure-h", "Write a swap"), h("div.row", h("label.field", "Burns", from), h("label.field", "Mints", to), h("label.field", "Quantity", qty))],
    actions: [
      verb("Write the charter", "treasureCreateSwap(fromId, toId, quantity): a new swap for the altar. Owner only.", () => tx("TreasureFacet", "treasureCreateSwap", [BigInt(from.value || 0), BigInt(to.value || 0), int(qty, "Quantity")]), {
        icon: "📜", kind: "gold", fn: "TreasureFacet.treasureCreateSwap", xp: 20, sound: "cut", fx: "sparks", done: "Swap charter written",
      }),
    ],
  });
}
