// The Colosseum: Merlina's arena, where heroes wager SEND on the sands.
//   The sands             pick an arena, call a rival onto the sand, challenge, then roll
//                         the dice: the settle reads the challenge block's hash, one block later
//   The daily purse       once a day per account and per hero, SEND from the Kingdom pot
//   Hall of champions     every hero's wins, losses and time on the hill (arenaRecord)
//   The arena master's box the owner opens arenas and sets the fee and the daily purse
// A fight is two transactions. The challenge escrows the wager and fixes both
// heroes' numbers; anyone may settle it from the next block, and the roll comes
// from the challenge block's hash, which nobody could see when challenging.
import { C, NET, evmBlockNumber } from "../../chain.js";
import { CAST, me } from "../../game.js";
import { P } from "../../state.js";
import { SFX } from "../../sfx.js";
import { clear, h } from "../../ui.js";
import { bal, eventOf, isOwner, live, refuse, TOKEN } from "../../screens/kit.js";
import { burst, flyTo, floatText, reveal } from "../../engine/juice.js";
import { castPicker, grid, rewards, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { ensureSend } from "../../screens/farms/common.js";
import { HERO_WINDOW, castCanCall, castFund, castMint, castTx, has, heroObj, heroWindow, n, statusOf, tx, v, whenSettleable } from "../../screens/kingdom/common.js";
import { activeHero, battleStage, castName, cdown, chainClock, faucetBtn, fmt, fmtLeft, fresh, goBtn, guard, heroArt, heroStrip, isMe, layout, myHeroes, ownerDesk, potBtn, potChip, sendShort, skipOr, sleep, stale, sting, uiBtn, unblock, wei, whileWaiting } from "./hero.js";

const KIND = [
  { id: 0, name: "Wager arena", icon: "🥊" },
  { id: 1, name: "King of the hill", icon: "⛰️" },
];
const RIVALS = [6, 1, 4, 2, 7, 3, 5];

// explicit per-kind reads and sends (each function named where it is called)
const countOf = (k) => (k === 0 ? v("ArenaFacet", "arenaBasicCount") : v("ArenaFacet", "arenaHillCount"));
const arenaAt = (k, id) => (k === 0 ? v("ArenaFacet", "arenaBasicAt", [BigInt(id)]) : v("ArenaFacet", "arenaHillAt", [BigInt(id)]));
const enter = (k, heroId, id) => (k === 0 ? tx("ArenaFacet", "arenaEnterBasic", [BigInt(heroId), BigInt(id)]) : tx("ArenaFacet", "arenaEnterHill", [BigInt(heroId), BigInt(id)]));
const challenge = (k, heroId, id) => (k === 0 ? tx("ArenaFacet", "arenaFightBasic", [BigInt(heroId), BigInt(id)]) : tx("ArenaFacet", "arenaFightHill", [BigInt(heroId), BigInt(id)]));
const settleTx = (k, id) => (k === 0 ? tx("ArenaFacet", "arenaSettleBasic", [BigInt(id)]) : tx("ArenaFacet", "arenaSettleHill", [BigInt(id)]));
const leave = (k, heroId, id) => (k === 0 ? tx("ArenaFacet", "arenaLeaveBasic", [BigInt(heroId), BigInt(id)]) : tx("ArenaFacet", "arenaLeaveHill", [BigInt(heroId), BigInt(id)]));
const castEnter = (i, k, heroId, id) => castTx(i, "ArenaFacet", k === 0 ? "arenaEnterBasic" : "arenaEnterHill", [BigInt(heroId), BigInt(id)], { label: "steps onto the sand" });
const castChallenge = (i, k, heroId, id) => castTx(i, "ArenaFacet", k === 0 ? "arenaFightBasic" : "arenaFightHill", [BigInt(heroId), BigInt(id)], { label: "throws down a challenge" });
const castSettle = (i, k, id) => castTx(i, "ArenaFacet", k === 0 ? "arenaSettleBasic" : "arenaSettleHill", [BigInt(id)], { label: "settles a fight" });
const heroGet = async (id) => heroObj(id, await v("HeroViewFacet", "heroGet", [BigInt(id)]));

let sel = { kind: 0, id: 1, rival: 6 };
try {
  sel = { ...sel, ...JSON.parse(sessionStorage.getItem("pl-arena.sel") || "{}") };
} catch {}
const keepSel = () => {
  try {
    sessionStorage.setItem("pl-arena.sel", JSON.stringify(sel));
  } catch {}
};

export default {
  hostWho: 6,
  async host() {
    const { hero } = await activeHero().catch(() => ({}));
    if (!hero) return "The sands want a hero, darling. Hero Hall first, then come and bleed for the crowd.";
    return `Ah, ${hero.name}. The crowd is restless. Pick an arena, name your rival, and let the block hash decide.`;
  },
  intro: [
    { who: 6, text: "Welcome to my Colosseum. I fight here every day, and I always come back for more." },
    { who: 6, text: "Challenge a host and you both put SEND on the sand. The fight is fixed when you challenge, and the dice come from that block's hash, so the next block settles it. Anyone may settle." },
    { act: "point", text: "Wager arenas pay the winner both stakes. On the hill, a winning challenger takes the hill and its stake. And the arena pays a daily purse from the Kingdom pot." },
  ],

  async ready() {
    if (!has("arena")) return null;
    const { heroes, hero } = await activeHero();
    if (!hero) return null;
    const [cfg, now] = await Promise.all([v("ArenaFacet", "arenaConfig"), chainClock()]);
    const [at, settled] = await Promise.all([v("ArenaFacet", "arenaDailyReadyAt", [me(), BigInt(hero.id)]).then(n), v("HeroViewFacet", "heroSettledAt", [BigInt(hero.id)]).then(n)]);
    if (cfg.pot > 0n && cfg.dailyReward > 0n && at <= now && settled <= now) return { count: 1, text: "The Colosseum's daily purse is ready to claim" };
    const mine = new Set(heroes.map((x) => x.id));
    for (const k of [0, 1]) {
      const count = n(await countOf(k));
      for (let i = 1; i <= Math.min(count, 6); i++) {
        const c = await v("ArenaFacet", "arenaChallengeOf", [BigInt(k), BigInt(i)]);
        if (c.pending && (mine.has(n(c.challengerId)) || mine.has(n(c.hostId)))) return { count: 1, text: "A fight of yours waits to be settled at the Colosseum" };
      }
    }
    return null;
  },

  play(root, ctx) {
    useCss("css/play/hero.css");
    useCss("css/play/arena.css");
    root.append(
      ...layout(
      heroStrip({
        what: "the Colosseum",
        extra: async (hero) => {
          const r = await v("ArenaFacet", "arenaRecord", [BigInt(hero.id)]);
          return h("div.row", h("span.chip.gold", { "data-tip": "arenaRecord: this hero's wins and losses" }, `🏆 ${n(r.wins)} W · ${n(r.losses)} L`), n(r.hillScore) ? h("span.chip.ice", { "data-tip": "arenaRecord.hillScore: seconds held on hills, banked when it leaves or loses" }, `⛰️ ${fmtLeft(n(r.hillScore))} on the hill`) : null, await potChip());
        },
      }),
      [sandsStation(ctx), purseStation(ctx), hallStation()],
      ownerDesk(boxStation()),
      ),
    );
  },
};

// --- the sands ---------------------------------------------------------------------------------
function sandsStation(ctx) {
  const stage = battleStage({ cls: "pl-arena-stage" });
  const picker = castPicker({ value: sel.rival, skip: [P.player ?? 0], label: "Your rival", onPick: (i) => ((sel.rival = i), keepSel(), change()) });
  let seq = 0;
  const change = () => (seq++, stale(panel), panel.redraw());
  const tabs = live(async () => {
    const [nb, nh] = await Promise.all([countOf(0), countOf(1)]);
    const list = [];
    for (let i = 1; i <= n(nb); i++) list.push({ k: 0, a: await arenaAt(0, i) });
    for (let i = 1; i <= n(nh); i++) list.push({ k: 1, a: await arenaAt(1, i) });
    if (!list.some((x) => x.k === sel.kind && n(x.a.id) === sel.id) && list.length) {
      sel.kind = list[0].k;
      sel.id = n(list[0].a.id);
      queueMicrotask(change); // the panel was drawn for an arena that doesn't exist
    }
    return h(
      "div.pl-arena-tabs",
      { role: "tablist", "aria-label": "Arenas" },
      list.map(({ k, a }) =>
        h(
          "button.pl-arena-tab",
          { type: "button", role: "tab", "aria-selected": String(sel.kind === k && sel.id === n(a.id)), "data-tip": `${KIND[k].name} #${a.id}: ${fmt(a.cost)} SEND on the sand${n(a.hostId) ? ", hosted" : ", empty"}`, onclick: () => ((sel.kind = k), (sel.id = n(a.id)), keepSel(), SFX.play("tab"), tabs.redraw(), change()) },
          h("span", { "aria-hidden": "true" }, KIND[k].icon),
          h("b", a.name),
          h("small", `${fmt(a.cost)} SEND`),
          h(`i.pl-arena-dot${n(a.hostId) ? ".on" : ""}`, { "aria-hidden": "true" }),
        ),
      ),
    );
  }, "div");

  const panel = live(async () => {
    const mySeq = seq;
    const out = await drawPanel();
    if (mySeq === seq) fresh(panel);
    return out;
  });
  async function drawPanel() {
    const k = sel.kind;
    const id = sel.id;
    const { heroes, hero } = await activeHero();
    const mine = new Set(heroes.map((x) => x.id));
    const [a, c, now] = await Promise.all([arenaAt(k, id), v("ArenaFacet", "arenaChallengeOf", [BigInt(k), BigInt(id)]), chainClock()]);
    const pv = hero ? await v("ArenaFacet", "arenaPreview", [BigInt(k), BigInt(hero.id), BigInt(id)]) : null;
    const last = hero ? n(await v("ArenaFacet", "arenaLastFight", [BigInt(k), BigInt(hero.id), BigInt(id)])) : 0;
    const host = n(a.hostId) ? await heroGet(a.hostId) : null;
    const hostOwner = pv?.hostOwner ?? (host ? await v("HeroViewFacet", "heroOwnerOf", [a.hostId]) : null);
    const challenger = c.pending ? await heroGet(c.challengerId) : null;
    const myHost = host && mine.has(host.id);
    const cooling = hero && last > 0 && n(pv.readyAt) > now;
    const rival = sel.rival;

    // the stage: you (or the challenger) on the left, the host on the right
    if (!stage.busy) {
      stage.clearBanner();
      const left = c.pending ? challenger : myHost ? null : hero;
      const right = host;
      if (c.pending) {
        stage.set("left", fighterSpec(challenger, `${challenger.name}${mine.has(challenger.id) ? " (you)" : ""}`));
        stage.set("right", fighterSpec(host, `${host.name}${myHost ? " (you)" : ""}`));
      } else if (myHost) {
        stage.set("left", { art: h("div.pl-arena-ghost", "❔"), name: "Waiting for a challenger", hp: 0, max: 0 });
        stage.set("right", fighterSpec(host, `${host.name} (you)`));
      } else {
        stage.set("left", left ? fighterSpec(left, left.name) : { art: h("div.pl-arena-ghost", "🫥"), name: "No hero", hp: 0, max: 0 });
        stage.set("right", right ? fighterSpec(right, right.name) : { art: h("div.pl-arena-ghost", "❔"), name: "Empty sand", hp: 0, max: 0 });
      }
    }

    const facts = h(
      "div.row.pl-arena-facts",
      h("span.chip.gold", { "data-tip": "The arena's cost: the host stakes it and each challenger wagers it" }, `🪙 ${fmt(a.cost)} SEND a side`),
      h("span.chip", { "data-tip": "arenaPreview.wait: your cooldown here after agility" }, `⏱ ${fmtLeft(n(pv?.wait ?? a.cooldown))} between fights`),
      pv && pv.fee > 0n ? h("span.chip", { "data-tip": "arenaPreview.fee: the cut of the prize that goes to the Kingdom pot" }, `🏺 fee ${fmt(pv.fee)} SEND`) : null,
      host ? h("span.chip.ice", { "data-tip": "arenaPreview.hostOwner: who collects if the host wins" }, `👤 held by ${isMe(hostOwner) ? "you" : nameOfCast(hostOwner)}`) : null,
      k === 1 && host && n(pv?.hostSince) ? h("span.chip.gold", { "data-tip": "arenaPreview.hostSince: when this host took the hill" }, `⛰️ held ${fmtLeft(Math.max(1, Math.round(now - n(pv.hostSince))))}`) : null,
      cooling ? cdown(pv.readyAt, { prefix: "You fight again in", ready: "Ready to fight", onReady: () => panel.redraw(), tip: "arenaLastFight + your cooldown (arenaPreview.readyAt)" }) : null,
    );

    let acts = [];
    let lead = null;
    if (!hero) lead = say(6, "No hero, no glory. Hero Hall mints one.");
    else if (c.pending) {
      lead = h(
        "div.pl-arena-pending",
        h("b", `🎲 ${challenger.name} challenged ${host.name}`),
        h("div.row", h("span.chip.gold", `wager ${fmt(c.wager)} SEND`), h("span.chip", { "data-tip": "The dice come from this block's hash" }, `block #${c.challengeBlock}`), c.expired ? h("span.chip.red", { "data-tip": "More than 256 blocks passed: the hash is gone, so the host wins without a fight" }, "⌛ expired: the host wins") : c.settleable ? h("span.chip.green", "ready to settle") : h("span.chip", `settles from block #${c.settleFrom}`), NET.testnet && !c.expired && !c.settleable ? blockClock(c, () => panel.redraw()) : null),
      );
      const iWon = (r) => mine.has(n(eventOf(r, "ArenaFought")?.winnerId));
      const settleBtn = verb("Roll the dice: settle the fight", `${k === 0 ? "arenaSettleBasic" : "arenaSettleHill"}: reads block #${c.challengeBlock}'s hash, rolls both attacks, and pays the winner. Anyone may settle.`, () => settleRun(ctx, stage, { k, id, a, c, challenger, host, mine }), {
        icon: "🎲", big: true, kind: "gold", fn: ["ArenaFacet.arenaSettleBasic", "ArenaFacet.arenaSettleHill"], step: "k-settle", win: iWon, xp: 35, quest: "arena", sound: "victory-hit", done: "The fight is settled",
      });
      const other = RIVALS.find((i) => i !== (P.player ?? 0) && !isMe(C.accounts[i]) && String(C.accounts[i]).toLowerCase() !== String(c.challenger).toLowerCase() && String(C.accounts[i]).toLowerCase() !== String(hostOwner).toLowerCase()) ?? 1;
      acts = [settleBtn, verb(`${castName(other)} settles it`, `${castName(other)} sends the settlement (${k === 0 ? "arenaSettleBasic" : "arenaSettleHill"}, sent by them): anyone may, and the result is the same`, () => settleRun(ctx, stage, { k, id, a, c, challenger, host, mine, by: other }), { icon: CAST[other].emoji, kind: "ghost", win: iWon, xp: 15, sound: "hit", done: `${castName(other)} settled the fight` })];
    } else {
      // what stands between this hero and a challenge here, and the next useful thing instead
      let blocker = null;
      if (!myHost && n(hero.status) !== 0) blocker = await unblock(hero, { step: ["k-arena", "k-settle"] });
      else if (!myHost && cooling) {
        const alt = await altArena(hero, now, { k, id });
        blocker = alt
          ? uiBtn(`Fight in ${alt.a.name} instead`, `${hero.name} is cooling down here, but can fight in ${alt.a.name} right now; this picks it`, () => ((sel.kind = alt.k), (sel.id = n(alt.a.id)), keepSel(), tabs.redraw(), change()), { icon: KIND[alt.k].icon, big: true, step: ["k-arena", "k-settle"] })
          : skipOr(pv.readyAt, "Skip the cooldown", { big: true, kind: "gold", step: ["k-arena", "k-settle"] }, await whileWaiting(hero, { place: "monster" }));
      } // a short vault is no detour: the wager is deposited from your wallet as part of the challenge
      // (on the testnet, a wallet that can't cover it either is: the faucet drips test $SEND)
      else if (!myHost && NET.testnet && (await sendShort(a.cost))) blocker = h("div.stack", faucetBtn({ big: true, step: ["k-arena", "k-settle"], label: `Get test $SEND for the ${fmt(a.cost)} SEND wager` }), h("small.dim", "Your vault and wallet hold less than this arena's wager."));
      if (!host) {
        lead = say(6, `The sand is empty. Call ${castName(rival)} to host it and challenge them, or take the sand yourself and wait for a challenger.`);
        acts = blocker
          ? [blocker]
          : [
              verb(`Challenge ${castName(rival)}`, `${castName(rival)} steps onto the sand (${k === 0 ? "arenaEnterBasic" : "arenaEnterHill"}, sent by them, staking ${fmt(a.cost)} SEND), then ${hero.name} challenges (${k === 0 ? "arenaFightBasic" : "arenaFightHill"}, wagering the same). Settle it next.`, async () => {
                await guard(hero);
                await ensureSend(a.cost); // your wager: whatever the vault lacks comes in from your wallet first
                const foe = await readyRival(rival, k, id, now);
                await castFund(foe.i, a.cost);
                await castEnter(foe.i, k, foe.hero.id, id);
                const r = await challenge(k, hero.id, id);
                thrown(ctx, stage, hero, foe.hero);
                return r;
              }, { icon: "⚔️", big: true, kind: "flame", fn: ["ArenaFacet.arenaFightBasic", "ArenaFacet.arenaFightHill"], step: ["k-arena", "k-settle"], xp: 35, quest: "arena", sound: "sword", done: "The challenge is thrown" }),
              verb("Host it yourself", `${k === 0 ? "arenaEnterBasic" : "arenaEnterHill"}: ${hero.name} stakes ${fmt(a.cost)} SEND and holds the sand until someone challenges${k === 1 ? " (seconds on the hill bank as a score)" : ""}`, async () => (await guard(hero), await ensureSend(a.cost), enter(k, hero.id, id)), { icon: "🏟️", kind: "ghost", fn: ["ArenaFacet.arenaEnterBasic", "ArenaFacet.arenaEnterHill"], xp: 25, quest: "arena", sound: "shield", done: `${hero.name} holds the sand`, fx: "sparks" }),
            ];
      } else if (myHost) {
        lead = say(6, `${host.name} holds the sand. Invite ${castName(rival)} to try their luck, or leave and take your stake back.`);
        acts = [
          verb(`Invite ${castName(rival)} to challenge`, `${castName(rival)} challenges ${host.name} with their own hero (${k === 0 ? "arenaFightBasic" : "arenaFightHill"}, sent by them; a hero is minted and SEND deposited from their wallet first if needed). Settle it next.`, async () => {
            const foe = await readyRival(rival, k, id, now);
            await castFund(foe.i, a.cost);
            const r = await castChallenge(foe.i, k, foe.hero.id, id);
            thrown(ctx, stage, foe.hero, host);
            return r;
          }, { icon: "📣", big: true, kind: "flame", step: ["k-arena", "k-settle"], xp: 25, quest: "arena", sound: "sword", done: `${castName(rival)} threw down a challenge` }),
          verb(`Leave (refund ${fmt(a.cost)})`, `${k === 0 ? "arenaLeaveBasic" : "arenaLeaveHill"}: ${host.name} walks off and the stake comes back${k === 1 ? "; its time on the hill is banked as a score" : ""}`, () => leave(k, host.id, id), { icon: "🚪", kind: "ghost", fn: ["ArenaFacet.arenaLeaveBasic", "ArenaFacet.arenaLeaveHill"], xp: 10, sound: "back", done: `${host.name} left the sand`, fly: { icon: "🪙", to: "#hud-send", count: 6 } }),
        ];
      } else {
        lead = say(6, `${host.name} holds the sand for ${nameOfCast(hostOwner)}: 💪 ${host.strength} · 🛡️ ${host.defense} · ❤️ ${host.currentHealth}/${host.health}. Your ${hero.name}: 💪 ${hero.strength} · 🛡️ ${hero.defense} · ❤️ ${hero.currentHealth}/${hero.health}.`);
        acts = blocker
          ? [blocker]
          : [
              verb(`Challenge ${host.name}`, `${k === 0 ? "arenaFightBasic" : "arenaFightHill"}: ${hero.name} wagers ${fmt(a.cost)} SEND against ${host.name}. The fight is fixed now and rolled from this block's hash when settled.`, async () => {
                await guard(hero);
                const r = await challenge(k, hero.id, id);
                thrown(ctx, stage, hero, host);
                return r;
              }, { icon: "⚔️", big: true, kind: "flame", fn: ["ArenaFacet.arenaFightBasic", "ArenaFacet.arenaFightHill"], step: ["k-arena", "k-settle"], xp: 35, quest: "arena", sound: "sword", done: "The challenge is thrown" }),
            ];
      }
    }
    return h("div.stack", facts, lead, h("div.station-actions", acts));
  }
  return station({
    icon: "🏟️",
    title: "The sands",
    desc: "Pick an arena and a rival. Challenging fixes both heroes' strength, defense and health; one block later the settle rolls each attack (strength × 100–198%) from the challenge block's hash. Damage past defense comes off health; the hero with more health left wins, and a tie goes to the host.",
    wide: true,
    glow: true,
    children: [tabs, stage, h("div.pl-arena-rival", h("span.kicker", "Rival"), picker), panel],
  });
}
/**
 * On the testnet: the block clock a settle waits on. `block.number` on Robinhood
 * Chain is the parent chain's block, about 12 s apart (evmBlockNumber), so this
 * chip counts it up and redraws the panel once the settle block is reached.
 */
function blockClock(c, onReady) {
  const from = n(c.settleFrom);
  const el = h("span.chip.ice", { "data-tip": "The chain's block.number: on Robinhood Chain it is the parent chain's block, about 12 seconds apart. The fight settles from the block after the challenge." }, "🧱 …");
  const born = Date.now();
  let seen = false;
  let fired = false;
  const tick = async () => {
    if (!el.isConnected) {
      if (seen || Date.now() - born > 10_000) clearInterval(t); // redrawn away
      return;
    }
    seen = true;
    const now = await evmBlockNumber().catch(() => null);
    if (now == null) return;
    if (now >= from) {
      el.textContent = `🧱 block #${now}: the dice can roll`;
      el.classList.replace("ice", "green");
      if (!fired) (fired = true), onReady?.();
    } else el.textContent = `🧱 block #${now} of #${from}: about ${(from - now) * 12} s`;
  };
  const t = setInterval(tick, 3000);
  queueMicrotask(tick);
  return el;
}
const nameOfCast = (addr) => {
  const i = C.accounts.findIndex((a) => a.toLowerCase() === String(addr ?? "").toLowerCase());
  return i >= 0 ? castName(i) : String(addr ?? "").slice(0, 8);
};
const fighterSpec = (x, name) => ({ art: heroArt(x, { size: 132, pose: "" }), name, hp: x.currentHealth, max: x.health });

/** Another arena where this hero could challenge right now (off cooldown, nothing pending, not its own). */
async function altArena(hero, now, skip) {
  const vault = await bal(TOKEN.SEND);
  for (const k of [0, 1]) {
    const count = n(await countOf(k));
    for (let i = 1; i <= count; i++) {
      if (k === skip.k && i === skip.id) continue;
      const [a, c, p, last] = await Promise.all([arenaAt(k, i), v("ArenaFacet", "arenaChallengeOf", [BigInt(k), BigInt(i)]), v("ArenaFacet", "arenaPreview", [BigInt(k), BigInt(hero.id), BigInt(i)]), v("ArenaFacet", "arenaLastFight", [BigInt(k), BigInt(hero.id), BigInt(i)])]);
      if (c.pending || n(a.hostId) === hero.id || vault < a.cost) continue;
      if (!n(last) || n(p.readyAt) <= now) return { k, a };
    }
  }
  return null;
}

/** A rival's hero ready for this arena: idle and off cooldown, trying the rival first, then the rest of the cast; mints one if needed. */
async function readyRival(prefer, k, id, now) {
  const order = [prefer, ...RIVALS.filter((i) => i !== prefer)].filter((i) => i !== (P.player ?? 0) && C.accounts[i]);
  for (const i of order) {
    const theirs = await myHeroes(C.accounts[i]);
    for (const x of theirs.filter((y) => n(y.status) === 0)) {
      const p = await v("ArenaFacet", "arenaPreview", [BigInt(k), BigInt(x.id), BigInt(id)]);
      const lastF = n(await v("ArenaFacet", "arenaLastFight", [BigInt(k), BigInt(x.id), BigInt(id)]));
      if (!lastF || n(p.readyAt) <= now) return { i, hero: x };
    }
    if (i === prefer && !theirs.length && (!NET.testnet || (await castCanCall(i)))) break;
  }
  // nobody is free: the rival calls a fresh hero (minted from their own wallet; on the testnet, from the cast's free drop, once each)
  let caller = prefer;
  if (NET.testnet && !(await castCanCall(prefer))) {
    caller = null;
    for (const i of order) if (await castCanCall(i)) (caller ??= i);
    if (caller == null) throw refuse("Every character's hero is busy or cooling down in this arena. Try another arena, or come back when a cooldown ends.");
  }
  const { name } = await castMint(caller);
  const fresh = (await myHeroes(C.accounts[caller])).find((x) => x.name === name);
  if (!fresh) throw refuse(`${castName(caller)} couldn't find a free hero`);
  return { i: caller, hero: fresh };
}

function thrown(ctx, stage, left, right) {
  stage.set("left", fighterSpec(left, left.name));
  stage.set("right", fighterSpec(right, right.name));
  stage.busy = true;
  stage.banner("CHALLENGE!", "info");
  burst(stage, { kind: "sparks", count: 30 });
  SFX.play("sword");
  setTimeout(() => {
    stage.busy = false;
    stage.clearBanner();
  }, 1500);
  ctx.host(6, `${left.name} against ${right.name}! The wager is on the sand and the dice are sealed in this block's hash. Roll them!`);
}

/** The settle: roll, send, then play the fight the chain rolled. */
async function settleRun(ctx, stage, { k, id, a, c, challenger, host, mine, by = null }) {
  stage.busy = true;
  try {
    stage.set("left", fighterSpec(challenger, challenger.name));
    stage.set("right", fighterSpec(host, host.name));
    stage.scrollIntoView?.({ block: "center", behavior: "smooth" });
    stage.banner(`Reading block #${c.challengeBlock}…`, "info");
    const before = await bal(TOKEN.SEND);
    const rolling = stage.roll(1100);
    // the dice need the block after the challenge: on Robinhood Chain that is the parent chain's next block (~12 s)
    const r = await whenSettleable(() => (by == null ? settleTx(k, id) : castSettle(by, k, id)), {
      onWait: ({ now, from }) => stage.banner(from && now ? `Waiting for block #${from}: the chain is at #${now}…` : "Waiting for the next block…", "info"),
    });
    await rolling;
    stage.clearBanner();
    const e = eventOf(r, "ArenaFought");
    const expired = eventOf(r, "ArenaChallengeExpired");
    const [ch2, ho2, after] = await Promise.all([heroGet(challenger.id), heroGet(host.id), bal(TOKEN.SEND)]);
    const delta = after - before;
    const winnerId = n(e?.winnerId);
    const iWon = mine.has(winnerId);
    const iLost = mine.has(n(e?.loserId));
    try {
      if (!expired) {
        await stage.lunge("left");
        const hostLoss = Math.max(0, host.currentHealth - ho2.currentHealth);
        stage.hit("right", hostLoss ? `−${hostLoss}` : "BLOCKED", { crit: n(e?.challengerAttack) >= n(host.health) + n(host.defense) });
        floatText(stage.at("left"), `ATK ${e?.challengerAttack}`, { kind: "info" });
        await stage.drain("right", ho2.currentHealth);
        await sleep(200);
        await stage.lunge("right");
        const chLoss = Math.max(0, challenger.currentHealth - ch2.currentHealth);
        stage.hit("left", chLoss ? `−${chLoss}` : "BLOCKED", { crit: n(e?.hostAttack) >= n(challenger.health) + n(challenger.defense) });
        floatText(stage.at("right"), `ATK ${e?.hostAttack}`, { kind: "info" });
        await stage.drain("left", ch2.currentHealth);
        await sleep(250);
      }
      const winSide = winnerId === challenger.id ? "left" : "right";
      stage.ko(winSide === "left" ? "right" : "left");
      stage.win(winSide);
      const winner = winnerId === challenger.id ? challenger : host;
      if (expired) stage.banner("EXPIRED: HOST WINS", iWon ? "win" : "lose");
      else stage.banner(iWon ? "VICTORY!" : iLost ? "DEFEAT" : `${winner.name} WINS`, iWon || !iLost ? "win" : "lose");
      sting(iWon ? "victory" : iLost ? "defeat" : "achievement");
      if (iWon) burst(stage, { kind: "confetti", count: 60 });
      if (delta > 0n) {
        floatText(stage.at(winSide), `+${fmt(delta)} SEND`, { kind: "gain", big: true });
        flyTo(stage.at(winSide), "#hud-send", { icon: "🪙", count: 12 });
      }
      await sleep(1500);
    } catch (err) {
      console.warn("duel animation", err); // the fight was settled on chain; only the show failed
    }
    const hill = k === 0 ? "" : winnerId === challenger.id ? ` ${challenger.name} takes the hill.` : ` ${host.name} holds the hill.`;
    ctx.host(6, expired ? "Too slow! The hash is gone, so the host wins without a blow." : `${iWon ? "Magnificent! " : iLost ? "Ouch, darling. " : ""}${challenger.name} hit for ${e?.challengerAttack}, ${host.name} for ${e?.hostAttack}.${hill}${delta > 0n ? ` You collect ${fmt(delta)} SEND.` : ""}${(e?.fee ?? 0n) > 0n ? ` ${fmt(e.fee)} SEND went to the pot.` : ""}`);
    if (iWon && delta > 0n) await reveal({ title: `+${fmt(delta)} SEND`, subtitle: `${a.name}: ${(winnerId === challenger.id ? challenger : host).name} wins`, icon: "🏆", rarity: delta >= 100_000n * 10n ** 18n ? "epic" : "rare", note: k === 1 && winnerId === challenger.id ? "And the hill is yours" : "Paid from the arena's escrow" });
    return r;
  } finally {
    stage.busy = false;
  }
}

// --- the daily purse ------------------------------------------------------------------------------
function purseStation(ctx) {
  const purse = h("div.pl-arena-purse", { "aria-hidden": "true" }, "👛");
  const body = live(async () => {
    const [{ hero }, cfg] = await Promise.all([activeHero(), v("ArenaFacet", "arenaConfig")]);
    const lines = [h("p.dim", `${n(cfg.dailyPeriod) === 86400 ? "Once a day" : `Once every ${fmtLeft(n(cfg.dailyPeriod))}`}, per account and per hero, the arena pays ${fmt(cfg.dailyReward)} SEND out of the Kingdom pot (never more than it holds).`)];
    if (!hero) return h("div.stack", h("div.pl-arena-purserow", purse, stat({ label: "Daily purse", value: fmt(cfg.dailyReward), unit: "SEND", icon: "🎁", kind: "gold" })), lines);
    const [at, settled] = await Promise.all([v("ArenaFacet", "arenaDailyReadyAt", [me(), BigInt(hero.id)]).then(n), v("HeroViewFacet", "heroSettledAt", [BigInt(hero.id)]).then(n)]);
    const now = await chainClock();
    const ready = at <= now;
    const dry = cfg.pot === 0n || cfg.dailyReward === 0n;
    const settling = settled > now;
    const can = ready && !dry && !settling;
    purse.classList.toggle("is-ready", can);
    // the claim shows only when the contract will pay; otherwise why, and what to do about it
    const b = !can
      ? null
      : verb(`Claim with ${hero.name}`, `arenaDailyReward(hero): ${fmt(cfg.dailyReward < cfg.pot ? cfg.dailyReward : cfg.pot)} SEND from the pot today`, async () => {
      await guard(hero);
      const r = await tx("ArenaFacet", "arenaDailyReward", [BigInt(hero.id)]);
      const paid = eventOf(r, "ArenaDailyRewardClaimed")?.paid ?? 0n;
      burst(purse, { kind: "coins", count: 34 });
      flyTo(purse, "#hud-send", { icon: "🪙", count: 12 });
      floatText(purse, `+${fmt(paid)} SEND`, { kind: "gain", big: true });
      ctx.host(6, `${fmt(paid)} SEND for showing up. Now earn the rest on the sand.`);
      return r;
        }, { icon: "🎁", big: true, kind: "gold", fn: "ArenaFacet.arenaDailyReward", step: "k-daily", xp: 30, quest: "daily-gold", sound: "cashout", done: "Daily purse claimed" });
    const why = dry
      ? h("div.pl-hero-why", h("span.chip.red", cfg.dailyReward === 0n ? "The daily purse is set to 0" : `The pot is empty: the purse pays 0, so the contract refuses the claim rather than waste your day`), cfg.pot === 0n ? potBtn({ step: "k-daily" }) : null)
      : settling
        ? h("div.pl-hero-why", h("span.chip.gold", `${hero.name} changed hands and is settling in`), cdown(settled, { prefix: "earns in", ready: "✅ settled", onReady: () => body.redraw() }), skipOr(settled, "Skip the settling-in", { kind: "gold", step: "k-daily" }))
        : !ready
          ? h("div.pl-hero-why", cdown(at, { prefix: "Next purse in", ready: "✅ ready", onReady: () => body.redraw(), tip: "arenaDailyReadyAt: once a day per account and per hero" }), skipOr(at, "Skip to tomorrow", { step: "k-daily" }))
          : null;
    return h(
      "div.stack",
      h("div.pl-arena-purserow", purse, h("div.stack", stat({ label: "Daily purse", value: dry ? "0 now" : fmt(cfg.dailyReward < cfg.pot ? cfg.dailyReward : cfg.pot), unit: dry ? `of ${fmt(cfg.dailyReward)} SEND` : "SEND", icon: "🎁", kind: dry ? "red" : "gold", tip: `arenaConfig.dailyReward is ${fmt(cfg.dailyReward)} SEND, paid from the pot and never more than it holds (${fmt(cfg.pot)} now)` }), h("div.row", await potChip(), can ? h("span.chip.green", "✅ ready to claim") : null))),
      lines,
      why,
      b ? h("div.station-actions", b) : null,
    );
  });
  return station({ icon: "🎁", title: "The daily purse", desc: "Merlina's crowd pays you to show up: a daily SEND purse from the Kingdom pot, one per account and one per hero.", children: [body] });
}

// --- the hall of champions ---------------------------------------------------------------------------
function hallStation() {
  const body = live(async () => {
    const [count, esc] = await Promise.all([v("HeroViewFacet", "heroCount"), v("ArenaFacet", "arenaEscrowedSend")]);
    // every hero on the practice chain; the newest ones on the testnet, which every player shares
    const ids = heroWindow(count);
    const recs = await Promise.all(ids.map((id) => v("ArenaFacet", "arenaRecord", [id])));
    const fought = ids.map((id, i) => ({ id, w: n(recs[i].wins), l: n(recs[i].losses), s: n(recs[i].hillScore) })).filter((r) => r.w || r.l || r.s);
    fought.sort((a, b) => b.w - a.w || a.l - b.l || b.s - a.s);
    const rows = await Promise.all(fought.slice(0, 10).map(async (r) => ({ ...r, x: await heroGet(r.id) })));
    return h(
      "div.stack",
      rewards([{ icon: "🔒", text: `${fmt(esc)} SEND on the sand (arenaEscrowedSend)`, kind: "ice" }]),
      rows.length
        ? h(
            "ol.pl-arena-board",
            rows.slice(0, 10).map(({ x, w, l, s }, i) =>
              h("li", { "data-tip": `${x.name}: ${w} wins, ${l} losses${s ? `, ${fmtLeft(s)} on the hill` : ""}` }, h("span.pl-arena-rank", i < 3 ? ["🥇", "🥈", "🥉"][i] : String(i + 1)), heroArt(x, { size: 40, label: false }), h("b", x.name), h("span.pl-arena-wl", `${w}W ${l}L`), s ? h("small.dim", `⛰️ ${fmtLeft(s)}`) : null),
            ),
          )
        : say(6, "No blood on the sand yet. Be the first name on my wall."),
      ids.length < n(count) ? h("small.mute", `Among the newest ${HERO_WINDOW} of Sendy Universe's ${n(count).toLocaleString("en-US")} heroes.`) : null,
    );
  });
  return station({ icon: "🏆", title: "Hall of champions", desc: "Every hero that has fought, ranked by wins. Hill time is banked when a host leaves or loses the hill.", children: [body] });
}

// --- the arena master's box (owner) -----------------------------------------------------------------
function boxStation() {
  const f = (label, value, tip, type = "number") => {
    const input = h("input", { type, min: type === "number" ? 0 : null, step: type === "number" ? "any" : null, value, "aria-label": label, "data-tip": tip });
    return { input, el: h("label.field", label, input) };
  };
  const name = f("Name", "Blood Pit", "The arena's name", "text");
  const cost = f("Cost (SEND)", "25000", "SEND staked by the host and wagered by each challenger");
  const cd = f("Cooldown (s)", "600", "Seconds between fights for a hero here (halved, less agility)");
  const fee = f("Fight fee (bps)", "0", "Cut of each prize paid into the pot, at most 1,000 (10%)");
  const daily = f("Daily purse (SEND)", "", "SEND per daily claim, from the pot (the contract caps it at 10,000,000)");
  const int = (fx) => BigInt(Math.max(0, Math.floor(Number(fx.input.value || 0))));
  v("ArenaFacet", "arenaConfig").then((cfg) => {
    if (!daily.input.value) daily.input.value = fmt(cfg.dailyReward).replaceAll(",", "");
    fee.input.value = String(cfg.feeBps);
  }).catch(() => {});
  const cfgView = live(async () => {
    const cfg = await v("ArenaFacet", "arenaConfig");
    return rewards([
      { icon: "🎁", text: `Daily purse ${fmt(cfg.dailyReward)} SEND`, kind: "green" },
      { icon: "🏺", text: `Fee ${n(cfg.feeBps) / 100}% (max ${n(cfg.maxFeeBps) / 100}%)` },
      { icon: "🎲", text: `Roll ${n(cfg.rollBase)}–${n(cfg.rollBase) + n(cfg.rollSpan) - 1}% of strength`, kind: "ice" },
      { icon: "🏃", text: `Agility bonus ${n(cfg.agilityBonus)} s` },
    ]);
  });
  const owner = isOwner();
  const only = owner ? "" : " Only the owner may: the contract will refuse you.";
  return station({
    icon: "📯",
    title: "The arena master's box",
    desc: "The owner's seat: open new arenas, set the fight fee that refills the pot, and the daily purse. The Kingdom's payouts start at Omni-Kingdoms' ratios (arenaConfig).",
    tags: [owner ? { text: "👑 Your seat", kind: "gold" } : { text: "👑 Owner only", kind: "red", tip: "Only the diamond's owner may open arenas or set the fee and purse" }],
    wide: true,
    children: [cfgView, h("div.pl-arena-box", name.el, cost.el, cd.el, fee.el, daily.el)],
    actions: [
      verb("Open a wager arena", `arenaCreateBasic(cost, cooldown, name, uri): a new arena where the winner takes both stakes.${only}`, () => tx("ArenaFacet", "arenaCreateBasic", [wei(cost.input), int(cd), name.input.value.trim() || "Arena", ""]), { icon: "🥊", kind: "gold", fn: "ArenaFacet.arenaCreateBasic", xp: 20, sound: "build-complete", done: "A new arena opens", fx: "sparks" }),
      verb("Raise a hill", `arenaCreateHill(cost, cooldown, name, uri): a new king-of-the-hill arena.${only}`, () => tx("ArenaFacet", "arenaCreateHill", [wei(cost.input), int(cd), name.input.value.trim() || "Hill", ""]), { icon: "⛰️", kind: "ghost", fn: "ArenaFacet.arenaCreateHill", xp: 20, sound: "build-complete", done: "A new hill rises" }),
      verb("Set the fight fee", `arenaSetFee(bps): the cut of each prize that goes to the pot, at most 1,000.${only}`, () => tx("ArenaFacet", "arenaSetFee", [int(fee)]), { icon: "🏺", kind: "ghost", fn: "ArenaFacet.arenaSetFee", xp: 15, sound: "stamp", done: "The fee is set" }),
      verb("Set the daily purse", `arenaSetDailyReward(amount): SEND per daily claim, up to the contract's reward limit.${only}`, () => tx("ArenaFacet", "arenaSetDailyReward", [wei(daily.input)]), { icon: "🎁", kind: "ghost", fn: "ArenaFacet.arenaSetDailyReward", xp: 15, sound: "stamp", done: "The purse is set" }),
    ],
  });
}
