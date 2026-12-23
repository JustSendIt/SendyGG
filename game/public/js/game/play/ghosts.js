// The Ghost Gallery: SendRH.com's 100 ghosts (its easter eggs), hidden in every
// building of the realm. A ghost shows itself when you do what its hint says
// (sendrh/shell.js arms each place's ghosts); tapping it claims it on-chain.
//   The hunter's desk   what to do next: keep ghosts you spotted, finish a claim, bank unpaid finds, follow a hint
//   The collection      all 100: found ones by name, the rest by hint and place
//   The unpaid shelf    finds a full day held back (rhEggPayUnpaid)
//   How a claim works   commit-reveal, read live: rhEggHidden, rhEggHashOf, rhEggCommitmentOf, rhEggCommitment
//   👑 Owner's desk      rhEggSetHashes (hiding the ghosts)
// The secrets ship in the game, so a find is self-attested, exactly as on SendRH.com (POINTS.md).
import { NET } from "../../chain.js";
import { view } from "../../game.js";
import { P } from "../../state.js";
import { h, toast } from "../../ui.js";
import { live as kitLive, refuse } from "../../screens/kit.js";
import { quietly } from "../../game.js";
import { burst } from "../../engine/juice.js";
import { LOCATIONS } from "../../engine/locations.js";
import { areaName } from "../../meta/area.js";
import { grid, meter, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { RH, rhAct, rhJoined, rhSignedIn } from "../../sendrh/rh.js";
import { Shell, catchGhost, commitmentOf, ghostCatalog, ghostHash, ghostSave, joinPanel, readEggs, readMe, signInButton } from "../../sendrh/shell.js";
import { go } from "../../nav.js";
import { SIGN_UP_LABEL, SIGN_UP_TIP, signUp } from "../../engine/guest.js";
import { fmtN } from "../../engine/fmt.js";

const live = (draw, tag) => kitLive(quietly(draw), tag);
const placeName = (id) => LOCATIONS[id]?.name ?? id;
const regionOf = (id) => areaName(id) || "Anywhere"; // (the district it hides in, by name)
const EGG_CAP = 25; // egg finds paid per UTC day (POINTS.md: the site's DAILY_CAP.egg)

/** The player's hunt as the chain has it, plus what the save holds. */
async function hunt() {
  const cat = await ghostCatalog();
  // rhEggs: the finds and the unpaid ones, as the chain has them
  const v = RH.account ? await view("RhPointsViewFacet", "rhEggs", [BigInt(RH.account)]) : null;
  const eggs = v ? { found: new Set([...v.found].map(Number)), unpaid: new Set([...v.unpaid].map(Number)) } : { found: new Set(), unpaid: new Set() };
  const st = ghostSave();
  const byId = new Map(cat.ghosts.map((g) => [g.id, g]));
  const pending = st.pending.filter((id) => !eggs.found.has(id)).map((id) => byId.get(id)).filter(Boolean);
  const halfway = Object.keys(st.claims).map(Number).filter((id) => !eggs.found.has(id)).map((id) => byId.get(id)).filter(Boolean);
  return { cat, byId, eggs, pending, halfway, unpaid: [...eggs.unpaid].sort((a, b) => a - b) };
}

let selected = null;

export default {
  hostWho: "sendy",
  host: () =>
    rhJoined()
      ? "Welcome to the Ghost Gallery! A hundred ghosts hide all over Sendy Universe, one or two in every building. Do what a hint says and one shows itself: tap it to catch it."
      : "Welcome to the Ghost Gallery! A hundred ghosts hide all over Sendy Universe. You can spot them already, but a Send ID keeps them: make one and every find pays XP.",
  intro: [
    { act: "peek", text: "Boo! Ha, just me. This is the Ghost Gallery: every ghost you catch hangs here." },
    { act: "point", text: "They're hiding in every building, Send Town included. Some come out if you type a word, some if you tap the building a few times, some if you just stay a while. The hints are on the wall." },
    { act: "wink", text: "Catching one is two quick moves on the chain: you seal your claim, then reveal it a block later, so nobody can copy it from the mempool. Signed in to Send Town, the game server relays both: no pop-ups." },
  ],

  /** Things to collect now: spotted ghosts to keep, claims halfway, unpaid finds on a day with room. */
  async ready() {
    if (!P.world.modules.rhPoints || !rhJoined()) return null;
    const st = ghostSave();
    if (st.pending.length) return { count: st.pending.length, text: `${st.pending.length} spotted ghost${st.pending.length > 1 ? "s" : ""} to keep` };
    if (Object.keys(st.claims).length) return { count: 1, text: "A ghost claim is halfway: reveal it" };
    const eggs = await readEggs();
    if (!eggs.unpaid.size) return null;
    const today = await view("RhPointsViewFacet", "rhTodayCounts", [BigInt(RH.account)]).catch(() => []);
    const egg = [...today].find((k) => /^0x6567670{2}/.test(String(k.kind)));
    return !egg || Number(egg.count) < EGG_CAP ? { count: eggs.unpaid.size, text: `${eggs.unpaid.size} unpaid ghost${eggs.unpaid.size > 1 ? "s" : ""} to bank` } : null;
  },

  play(root) {
    useCss("css/play/ghosts.css");
    if (!P.world.modules.rhPoints) {
      root.append(h("div.msg.warn", h("h4", "No hunt here"), "This world has no rhPoints module, so no ghosts are hidden."));
      return;
    }
    const detail = live(drawDetail, "div.stack");
    const collection = live((el) => drawCollection(el, detail), "div.stack");
    root.append(
      grid(
        station({ icon: "🔦", title: "The hunter's desk", desc: "What to do next, from your hunt as the chain has it.", glow: true, wide: true, children: [live(drawDesk, "div.stack")] }),
        station({ icon: "👻", title: "The collection", desc: "All 100 ghosts. Pick one for its hint and where it hides.", wide: true, children: [collection, detail] }),
        station({ icon: "🧾", title: "The unpaid shelf", desc: `A find pays 20 base XP once, at most ${EGG_CAP} finds a day and inside the day's social budget. A find past that is still yours: it waits here, unpaid.`, children: [live(drawUnpaid)] }),
        station({ icon: "🔏", title: "How a claim works", desc: "Commit, then reveal a block later: a reveal seen in the mempool is useless to anyone else, because the commitment binds your Send ID.", children: [live(drawHow)] }),
        ownerDesk(),
      ),
    );
  },
};

// --- the hunter's desk ----------------------------------------------------------------------
async function drawDesk() {
  if (!rhJoined() && NET.sendrh) {
    // one Send ID, SendRH.com's (the owner, 2026-12-15): no Send ID of the game's own is made here
    const st = ghostSave();
    return h(
      "div.stack",
      h("p", st.pending.length ? `You've spotted ${st.pending.length} ghost${st.pending.length > 1 ? "s" : ""} already. A Send ID keeps them (and every one after): sign in with SendRH.com, then come back to bank them.` : "A ghost is kept by a Send ID: your SendRH.com account. Sign in there (or make one, free), and every ghost you catch pays XP."),
      h("div", { "data-step": "rh-ghost" }, h("button.btn.btn-primary", { type: "button", "data-tip": SIGN_UP_TIP, onclick: () => signUp() }, SIGN_UP_LABEL)),
    );
  }
  if (!rhJoined()) {
    const st = ghostSave();
    return h(
      "div.stack",
      h("p", st.pending.length ? `You've spotted ${st.pending.length} ghost${st.pending.length > 1 ? "s" : ""} already. A Send ID keeps them (and every one after): create it here, then come back to bank them.` : "A ghost is kept by a Send ID. Create yours (one step), and every ghost you catch pays XP."),
      h("div", { "data-step": "rh-ghost" }, joinPanel({ onDone: () => Shell.redraw(), compact: true })),
    );
  }
  const x = await hunt();
  const found = x.eggs.found.size;
  const parts = [
    h("div.pl-ghosts-stats", stat({ label: "Ghosts caught", value: `${found}`, unit: "/ 100", icon: "👻" }), stat({ label: "Unpaid", value: String(x.unpaid.length), icon: "🧾", tip: "Found, waiting for a day with room to pay" }), stat({ label: "Spotted, not kept", value: String(x.pending.length), icon: "👀" })),
    meter({ label: "The hunt", value: found, max: 100, kind: "xp", icon: "👻", tip: `${found} of the 100 ghosts caught (rhEggs)` }),
  ];
  if (!rhSignedIn()) parts.push(h("p.dim", "Sign in to Send Town and claims are relayed: no pop-ups (otherwise each claim is two wallet transactions)."), signInButton({ big: false, kind: "ghost", onDone: () => Shell.redraw() }));
  // the one big action that can succeed now
  if (x.halfway.length) parts.push(claimButton(x.halfway[0], `Finish catching Ghost #${x.halfway[0].id}`, "Your claim is sealed on-chain: reveal it now (rhEggReveal)"));
  else if (x.pending.length) parts.push(claimButton(x.pending[0], `Keep Ghost #${x.pending[0].id}, “${x.pending[0].name}”`, "You spotted it before you had a Send ID: claim it now (rhEggCommit, then rhEggReveal a block later)"));
  else if (x.unpaid.length) parts.push(payButton(x.unpaid, true));
  else {
    const next = x.cat.ghosts.find((g) => !x.eggs.found.has(g.id) && g.place !== "ghosts" && LOCATIONS[g.place]) ?? x.cat.ghosts.find((g) => !x.eggs.found.has(g.id));
    if (next)
      parts.push(
        h("div.pl-ghosts-next", h("b", `A hint: Ghost #${next.id}`), h("p", next.hint)),
        h(
          "button.btn.btn-primary.verb-big",
          { type: "button", "data-step": "rh-ghost", "data-tip": `Walk to ${placeName(next.place)}, where Ghost #${next.id} hides`, onclick: () => (go(`loc/${next.place}`)) },
          `🔦 Go to ${placeName(next.place)} →`,
        ),
      );
    else parts.push(h("p", "👑 Every ghost in Sendy Universe is yours. The hunt is complete."));
  }
  return h("div.stack", parts);
}

/** A claim button: commit + reveal, relayed when signed in (the scene's ghosts use the same claim). */
function claimButton(g, label, tip) {
  const status = h("small.pl-ghosts-status", { "aria-live": "polite" });
  const b = h(
    "button.btn.btn-primary.verb-big",
    { type: "button", "data-fn": "RhPointsFacet.rhEggCommit RhPointsFacet.rhEggReveal", "data-step": "rh-ghost", "data-tip": `${tip}${rhSignedIn() ? ": relayed, no pop-ups" : ""}` },
    `👻 ${label}`,
  );
  b.onclick = async () => {
    if (b.classList.contains("busy")) return;
    b.classList.add("busy");
    const r = await catchGhost(g, b, (s) => (status.textContent = s));
    b.classList.remove("busy");
    status.textContent = r ? "" : "Not caught: try again.";
  };
  return h("div.stack", b, status);
}

function payButton(ids, big = false) {
  return verb(
    `Bank ${ids.length} unpaid ghost${ids.length > 1 ? "s" : ""}`,
    `rhEggPayUnpaid: pays finds a full day held back, oldest first, until today's room runs out (each counts against the 30-claims-per-10-minutes limit)${rhSignedIn() ? "; relayed, no pop-up" : ""}`,
    async () => {
      const r = await rhAct("RhPointsFacet", "rhEggPayUnpaid", [ids.slice(0, 30).map(BigInt)], { label: "🧾 Bank unpaid ghosts" });
      const paid = (r.logs ?? []).filter((l) => l.name === "RhEggPaid");
      if (!paid.length) throw refuse("Today is full already: no ghost could be paid. They stay yours; try again after 00:00 UTC.");
      await readEggs(true);
      await readMe(true);
      return paid;
    },
    { fn: "RhPointsFacet.rhEggPayUnpaid", icon: "🧾", big, kind: big ? "primary" : "gold", fx: "coins", xp: 10, float: (paid) => `+${fmtN(paid.reduce((n, l) => n + Number(l.args.amount ?? l.args[2]), 0))} ⚡` },
  );
}

// --- the collection -----------------------------------------------------------------------
let filter = "all";
async function drawCollection(el, detail) {
  const x = await hunt();
  const regions = ["all", ...new Set(x.cat.ghosts.map((g) => regionOf(g.place)))];
  const chips = h(
    "div.pl-ghosts-filters",
    { role: "group", "aria-label": "Show ghosts from" },
    regions.map((r) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(filter === r), "data-tip": r === "all" ? "Every ghost" : `Ghosts hiding in ${r}`, onclick: () => ((filter = r), el.redraw()) }, r === "all" ? "All" : r)),
  );
  const list = x.cat.ghosts.filter((g) => filter === "all" || regionOf(g.place) === filter);
  const tiles = h(
    "div.pl-ghosts-grid",
    list.map((g) => {
      const got = x.eggs.found.has(g.id);
      const unpaid = x.eggs.unpaid.has(g.id);
      const spotted = !got && x.pending.some((p) => p.id === g.id);
      return h(
        `button.pl-ghosts-tile${got ? ".got" : ""}${spotted ? ".spotted" : ""}${selected === g.id ? ".on" : ""}`,
        {
          type: "button",
          "aria-pressed": String(selected === g.id),
          "data-tip": got ? `Ghost #${g.id}: ${g.name}${unpaid ? " (unpaid)" : ""}` : `Ghost #${g.id}, in ${placeName(g.place)}${spotted ? ": spotted, not kept yet" : ""}`,
          onclick: () => {
            selected = g.id;
            el.redraw();
            detail.redraw();
          },
        },
        h("span.pl-ghosts-icon", { "aria-hidden": "true" }, got ? "👻" : spotted ? "👀" : LOCATIONS[g.place]?.emoji ?? "❔"),
        h("small", `#${g.id}`),
        unpaid ? h("i.pl-ghosts-dot", { "aria-label": "unpaid" }) : null,
      );
    }),
  );
  return h("div.stack", chips, tiles, h("small.dim", `${x.eggs.found.size}/100 caught · ${list.length} shown`));
}

async function drawDetail() {
  if (!selected) return h("p.dim", "Pick a ghost to read its hint.");
  const x = await hunt();
  const g = x.byId.get(selected);
  if (!g) return null;
  const got = x.eggs.found.has(g.id);
  return h(
    "div.pl-ghosts-card",
    h("div.pl-ghosts-card-head", h("span.pl-ghosts-big", { "aria-hidden": "true" }, got ? "👻" : "❔"), h("div", h("b", got ? `Ghost #${g.id}: ${g.name}` : `Ghost #${g.id}`), h("div.dim", `${placeName(g.place)} · ${regionOf(g.place)}`))),
    got ? h("p", `“${g.line}”`) : null,
    h("p", h("b", "Hint: "), g.hint),
    got ? h("p.dim", x.eggs.unpaid.has(g.id) ? "Caught: waiting to be paid (the unpaid shelf)." : "Caught and paid.") : null,
    h(
      "div.row.wrap",
      LOCATIONS[g.place] ? h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": `Walk to ${placeName(g.place)}`, onclick: () => (go(`loc/${g.place}`)) }, `Go to ${placeName(g.place)} →`) : null,
      got ? sealButton(g) : null,
    ),
  );
}

/** For a caught ghost (its secret is public on-chain since the reveal): the chain recomputes the hidden hash and your commitment. */
function sealButton(g) {
  return verb(
    "Check its seal",
    "rhEggHashOf and rhEggCommitmentOf: the chain recomputes this ghost's hidden hash and a commitment from its secret, and rhEggHidden says it is hidden. Its secret is public since your reveal, so asking a node shows nothing new.",
    async () => {
      const salt = "0x" + "00".repeat(31) + "01";
      const [hash, hidden, commit] = await Promise.all([
        view("RhPointsViewFacet", "rhEggHashOf", [BigInt(g.id), g.secret]),
        view("RhPointsViewFacet", "rhEggHidden", [BigInt(g.id)]),
        view("RhPointsViewFacet", "rhEggCommitmentOf", [BigInt(RH.account), BigInt(g.id), g.secret, salt]),
      ]);
      const ok = hash === ghostHash(g.id, g.secret) && commit === commitmentOf(RH.account, g.id, g.secret, salt);
      toast(ok && hidden ? `🔏 Ghost #${g.id}'s seal checks out: the chain and the game agree on its hash (${hash.slice(0, 10)}…).` : `⚠️ Ghost #${g.id}'s seal doesn't match what the game holds.`, { kind: ok && hidden ? "good" : "bad", ms: 5200 });
      return { ok };
    },
    { fn: ["RhPointsViewFacet.rhEggHashOf", "RhPointsViewFacet.rhEggCommitmentOf", "RhPointsViewFacet.rhEggHidden"], kind: "ghost", icon: "🔏" },
  );
}

// --- the unpaid shelf ---------------------------------------------------------------------
async function drawUnpaid() {
  if (!rhJoined()) return h("p.dim", "Nothing yet: a Send ID keeps what you find.");
  const x = await hunt();
  if (!x.unpaid.length) return h("p.dim", "Nothing unpaid. Every ghost you've caught has paid its XP.");
  return h("div.stack", h("p", `Unpaid: ${x.unpaid.map((id) => `#${id}`).join(", ")}.`), payButton(x.unpaid));
}

// --- how a claim works ----------------------------------------------------------------------
async function drawHow() {
  const x = await hunt();
  const st = ghostSave();
  const open = Object.entries(st.claims).filter(([id]) => !x.eggs.found.has(Number(id)));
  const parts = [
    h(
      "ol.pl-ghosts-steps",
      h("li", h("b", "Seal: "), "the game computes keccak256(Send ID, ghost, secret, a random salt) here, and rhEggCommit records it with the block it landed in."),
      h("li", h("b", "Reveal: "), "in a later block, rhEggReveal shows the secret and the salt. The chain checks the seal and the ghost's hidden hash, records the find and pays it."),
      h("li", h("b", "Honest words: "), "the secrets ship in this game, so a find is self-attested, exactly as on SendRH.com. The payout is small and capped."),
    ),
  ];
  if (open.length) {
    const [id, c] = open[0];
    parts.push(
      verb(
        `Read your sealed claim on Ghost #${id}`,
        "rhEggCommitment: whose a pending seal is, and the block it landed in",
        async () => {
          const [who, at] = await view("RhPointsViewFacet", "rhEggCommitment", [c.commitment]);
          toast(Number(who) ? `🔏 Sealed by Send ID #${who} in block ${at}: reveal it any block after.` : "🔏 No seal on-chain: it was revealed or never landed.", { ms: 5200 });
          return true;
        },
        { fn: "RhPointsViewFacet.rhEggCommitment", kind: "ghost", icon: "🔏" },
      ),
    );
  } else parts.push(h("p.dim", "No claim is halfway right now. (A claim interrupted between its two moves picks up here.)"));
  return h("div.stack", parts);
}

// --- the owner's desk -------------------------------------------------------------------------
function ownerDesk() {
  return h(
    "details.pl-ghosts-owner",
    h("summary", { "data-tip": "What only the diamond's owner may do here" }, "👑 Owner's desk"),
    station({
      icon: "👑",
      title: "Hide the ghosts",
      desc: "rhEggSetHashes commits keccak256(id, secret) for each ghost; only ids and hashes go on-chain. The world's seed already hid all 100 (lib/seeds/sendrh.ts). Re-hiding with the same secrets changes nothing a hunter has found.",
      actions: [
        verb(
          "Re-hide all 100 ghosts",
          `rhEggSetHashes: only the diamond's owner may${NET.testnet ? " (on the testnet that's the world's deployer, so for you the contract refuses it, at no cost)" : ""}`,
          async () => {
            const cat = await ghostCatalog();
            const ids = cat.ghosts.map((g) => BigInt(g.id));
            const hashes = cat.ghosts.map((g) => ghostHash(g.id, g.secret));
            const { sendAs } = await import("../../game.js");
            const r = await sendAs("RhPointsFacet", "rhEggSetHashes", [ids, hashes], { label: "👑 Hide the 100 ghosts" });
            burst(document.querySelector(".pl-ghosts-owner"), { kind: "magic", count: 20 });
            return r;
          },
          { fn: "RhPointsFacet.rhEggSetHashes", kind: "gold", icon: "👑" },
        ),
      ],
    }),
  );
}
