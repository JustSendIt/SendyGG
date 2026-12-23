// The Chronicle: the clock tower over Forge Peak, where Sendy keeps the time.
//   The clock tower     the chain's own clock; on the practice chain also the
//                       time machine (skip ahead 1 hour, 1 day or 1 week). The
//                       testnet runs on real time, so there it only tells it.
//   Around the realm    what is waiting in each building right now (the map's badges)
//   The cast            every character's purse as a card, and (practice chain) who you play as
//   The story so far    every transaction the game has sent, as a scrolling timeline
// The world reset stays in the Workbench (chainlog.js), behind its own confirmation.
import { C, NET, chainTime, fmtAmount, iface, pendingTime, short, timeTravel } from "../../chain.js";
import { CAST, G } from "../../game.js";
import { P, master, saveNow } from "../../state.js";
import { SFX } from "../../sfx.js";
import { clear, h } from "../../ui.js";
import { live } from "../../screens/kit.js";
import { burst, flash, floatText } from "../../engine/juice.js";
import { allBadges } from "../../engine/meta.js";
import { refreshBadges } from "../../engine/scene.js";
import { LOCATIONS } from "../../engine/locations.js";
import { fmtLeft, grid, stat, station, useCss, verb } from "../../engine/ui-game.js";

const JUMPS = [["+1 hour", 3600, "🕐"], ["+1 day", 86400, "☀️"], ["+1 week", 7 * 86400, "📅"]];
const ACCENT = ["#c6f000", "#9fe0ff", "#ff5d5d", "#d9d2c0", "#b98cff", "#7ee081", "#f4f6f0", "#5fd35f"];

/** Several JSON-RPC requests in one batch (the game server answers arrays), each result in order. */
async function rpcBatch(reqs) {
  const body = reqs.map((r, i) => ({ jsonrpc: "2.0", id: i + 1, ...r }));
  const res = await (await fetch(NET.rpcPath, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  if (!Array.isArray(res)) throw new Error("the chain did not answer the batch");
  const byId = new Map(res.map((r) => [r.id, r]));
  return reqs.map((_, i) => {
    const r = byId.get(i + 1);
    if (!r || r.error) throw new Error(r?.error?.message ?? "missing answer");
    return r.result;
  });
}

export default {
  hostWho: "sendy",
  host: () => (NET.testnet ? "Welcome to the Chronicle! Up top, the clock the whole testnet runs on, real time, for everyone. Down here, every character and every transaction you've sent." : "Welcome to the Chronicle! Up top, the clock that runs the whole chain. Down here, every character and every transaction you've ever sent."),
  intro: () =>
    NET.testnet
      ? [
          { act: "point", text: "Locks, quests, training, loans and reward streams all run on the chain's clock, not yours." },
          { act: "wink", text: "On the testnet that clock is real time, shared with every player: nobody can skip it. When something waits, its countdown says when to come back, and this tower lists what's ready around Sendy Universe." },
        ]
      : [
          { act: "point", text: "Locks, quests, training, loans and reward streams all run on the chain's clock, not yours." },
          { act: "wink", text: "So this tower keeps the tester's time machine: it moves the whole world's clock, and it's free here. Skip an hour, a day or a week, and timers all over Sendy Universe finish. Your daily streak runs on real days, though: no cheating that one." },
        ],

  /** Nothing here is ever "ready": the clock only moves when you move it. */
  async ready() {
    return null;
  },

  play(root, ctx) {
    useCss("css/play/chronicle.css");
    const realm = aroundTheRealm(ctx);
    const story = theStory();
    story.classList.add("pl-chronicle-span2");
    root.append(grid(clockTower(realm, ctx), realm.el, story, theCast()));
    const later = [setTimeout(realm.draw, 3000), setTimeout(realm.draw, 9000)];
    return () => later.forEach(clearTimeout);
  },
};

// --- the clock tower: the time machine -----------------------------------------------------------
function clockFace() {
  const NS = "http://www.w3.org/2000/svg";
  const s = (tag, attrs = {}, ...kids) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...kids);
    return el;
  };
  const svg = s("svg", { viewBox: "0 0 200 200", role: "img", "aria-label": "The chain's clock" });
  svg.append(s("circle", { cx: 100, cy: 100, r: 94, class: "pl-chronicle-rim" }), s("circle", { cx: 100, cy: 100, r: 86, class: "pl-chronicle-dial" }));
  for (let i = 0; i < 60; i++) {
    const a = (i * Math.PI) / 30;
    const r0 = i % 5 ? 80 : 72;
    svg.append(s("line", { x1: 100 + r0 * Math.sin(a), y1: 100 - r0 * Math.cos(a), x2: 100 + 84 * Math.sin(a), y2: 100 - 84 * Math.cos(a), class: i % 5 ? "pl-chronicle-tick" : "pl-chronicle-tick is-hour" }));
  }
  [12, 3, 6, 9].forEach((n, i) => svg.append(s("text", { x: 100 + 60 * Math.sin((i * Math.PI) / 2), y: 100 - 60 * Math.cos((i * Math.PI) / 2) + 6, "text-anchor": "middle", class: "pl-chronicle-num" }, document.createTextNode(String(n)))));
  const hour = s("g", { class: "pl-chronicle-hand is-hour" }, s("line", { x1: 100, y1: 108, x2: 100, y2: 52 }));
  const minute = s("g", { class: "pl-chronicle-hand is-minute" }, s("line", { x1: 100, y1: 112, x2: 100, y2: 26 }));
  const second = s("g", { class: "pl-chronicle-hand is-second" }, s("line", { x1: 100, y1: 116, x2: 100, y2: 22 }));
  svg.append(hour, minute, second, s("circle", { cx: 100, cy: 100, r: 6, class: "pl-chronicle-pin" }));
  let deg = null; // absolute angles, so a jump always spins forward
  return {
    svg,
    /** Points the hands at a unix time; spin = seconds jumped (spins a few turns, then lands). */
    set(t, spin = 0) {
      const d = new Date(t * 1000);
      const m = (d.getMinutes() + d.getSeconds() / 60) * 6;
      const hr = ((d.getHours() % 12) + d.getMinutes() / 60) * 30;
      const sec = d.getSeconds() * 6;
      if (!deg) deg = { m, h: hr, s: sec };
      else if (!spin) {
        // tick forward (never backwards): add the small step since the last position
        const fwd = (a, b) => a + ((b - (a % 360) + 360) % 360);
        deg = { m: fwd(deg.m, m), h: fwd(deg.h, hr), s: fwd(deg.s, sec) };
      } else {
        const turns = Math.min(12, Math.max(1, Math.round(spin / 3600)));
        deg = { m: deg.m + turns * 360 + ((m - (deg.m % 360) + 360) % 360), h: deg.h + Math.min(2, Math.ceil(spin / 43200)) * 360 + ((hr - (deg.h % 360) + 360) % 360), s: deg.s + turns * 360 + ((sec - (deg.s % 360) + 360) % 360) };
      }
      svg.classList.toggle("is-spinning", Boolean(spin));
      minute.style.transform = `rotate(${deg.m}deg)`;
      hour.style.transform = `rotate(${deg.h}deg)`;
      second.style.transform = `rotate(${deg.s}deg)`;
    },
  };
}

function clockTower(realm, ctx) {
  const face = clockFace();
  const date = h("div.pl-chronicle-date.display");
  const time = h("div.pl-chronicle-time", { "data-tip": "The chain's clock right now: the time the next transaction would be stamped with" });
  const stats = h("div.pl-chronicle-stats");
  const read = h("div.pl-chronicle-read", date, time, stats);
  let last = null; // { block, now (chain seconds), at (wall ms) }
  const nowOf = () => (last ? last.now + (Date.now() - last.at) / 1000 : 0);
  const paint = (spin = 0) => {
    if (!last) return;
    const t = Math.floor(nowOf());
    face.set(t, spin);
    const d = new Date(t * 1000);
    date.textContent = d.toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
    time.textContent = d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  };
  const draw = async (spin = 0) => {
    const [b, now] = await Promise.all([chainTime(), pendingTime()]);
    last = { block: b.block, now, at: Date.now() };
    const skew = now - Math.floor(Date.now() / 1000);
    clear(
      stats,
      stat({ label: "Block", value: `#${b.block.toLocaleString("en-US")}`, icon: "🧱", tip: NET.testnet ? `The latest block on ${NET.name}` : "The latest block on your private chain" }),
      NET.testnet
        ? stat({ label: "Clock", value: "real time", icon: "🌐", tip: "The testnet's blocks carry the real time, the same for every player: nobody can move it" })
        : stat({ label: "Ahead of now", value: skew > 60 ? fmtLeft(skew) : "in sync", icon: "⏩", kind: skew > 60 ? "ice" : "", tip: "How far the chain's clock runs ahead of real time" }),
    );
    paint(spin);
  };
  draw();
  G.refreshers.add(() => draw());
  const tick = setInterval(() => !face.svg.classList.contains("is-spinning") && paint(), 1000);
  ctx.onCleanup(() => clearInterval(tick));
  const jump = ([label, secs, icon], i) =>
    verb(label, `The tester's time machine: moves the whole world's clock forward ${label.slice(1)}, free here, and mines a block. Locks, quests, training and loans all run on this clock.`, async () => {
      await timeTravel(secs, { free: true });
      return { secs };
    }, {
      icon, big: i === 1, kind: i === 1 ? "primary" : "ghost", sound: "time", quest: "time", done: `${label.slice(1)} later…`, local: true,
      after: async (r, b) => {
        master("time", b, 15);
        flash("rgba(159, 224, 255, .35)", 420);
        burst(face.svg, { kind: "stars", count: 30 });
        floatText(face.svg, `⏩ ${label}`, { kind: "xp", big: true });
        await draw(r.secs);
        setTimeout(() => face.svg.classList.remove("is-spinning"), 1700);
        await refreshBadges().catch(() => {});
        realm.draw();
      },
    });
  return station({
    icon: "🕰️",
    title: "The clock tower",
    desc: NET.testnet
      ? `The whole world's clock: every lock, quest, training session, loan and reward stream runs on it. On ${NET.name} it is real time, the same for every player, so nothing can skip it: a wait is a wait, and its countdown says when to come back.`
      : "The whole world's clock: every lock, quest, training session, loan and reward stream runs on it. This is the free tester's time machine: it moves the whole world's clock, and it's free here. Your daily streak runs on real days, so it can't be skipped. (Each jump mines a block.)",
    wide: true,
    glow: !NET.testnet,
    children: [h("div.pl-chronicle-tower", h("div.pl-chronicle-clock", face.svg), read)],
    actions: JUMPS.map(jump),
  });
}

// --- around the realm: what's waiting ----------------------------------------------------------------
function aroundTheRealm(ctx) {
  const body = h("div.stack");
  const draw = () => {
    const list = allBadges().filter((b) => LOCATIONS[b.loc]);
    clear(
      body,
      list.length
        ? h(
            "ul.pl-chronicle-waiting",
            list.map((b) => h("li", h("span.pl-chronicle-wait-icon", { "aria-hidden": "true" }, LOCATIONS[b.loc].emoji), h("div", h("b", LOCATIONS[b.loc].name), h("small", b.text)), h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": `Walk to ${LOCATIONS[b.loc].name}`, onclick: () => ctx.go(b.loc) }, "Go ▶"))),
          )
        : h("p.dim", NET.testnet ? "Nothing is waiting anywhere right now. Timers around Sendy Universe finish in real time: quests come home, locks open, loans fall due, and they show up here." : "Nothing is waiting anywhere right now. Skip ahead and timers around Sendy Universe finish: quests come home, locks open, loans fall due."),
    );
  };
  draw();
  G.refreshers.add(draw);
  return {
    draw,
    el: station({ icon: "🔔", title: "Around Sendy Universe", desc: NET.testnet ? "What each building says is waiting for you right now, as the map's gold badges show it. Check back as the real clock runs." : "What each building says is waiting for you right now, as the map's gold badges show it. Skipping time often adds to this list.", glow: NET.testnet, children: [body] }),
  };
}

// --- the cast: everyone's purse -------------------------------------------------------------------------
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
/** One purse line: the amount in compact form (1.95M), the exact amount in its tip. */
const purse = (label, wei, digits, tip, cls = "") => {
  const exact = fmtAmount(wei, 18, digits);
  const n = Number(exact.replace(/,/g, ""));
  return h("div", { "data-tip": `${tip}: ${exact}` }, h("dt", label), h(`dd${cls ? "." + cls : ""}`, n >= 100000 ? compact.format(n) : exact));
};
function theCast() {
  const body = live(async () => {
    const ledger = Boolean(P.world.modules.ledger);
    const token = P.world.contracts.MockSendToken;
    const li = iface("LedgerFacet");
    const ti = iface("MockSendToken");
    const reqs = [];
    for (const a of C.accounts.slice(0, CAST.length)) {
      reqs.push({ method: "eth_getBalance", params: [a, "latest"] });
      reqs.push(token ? { method: "eth_call", params: [{ to: token, data: ti.encodeFunctionData("balanceOf", [a]) }, "latest"] } : null);
      reqs.push(ledger ? { method: "eth_call", params: [{ to: G.diamond, data: li.encodeFunctionData("balanceOf", [a, 2n]) }, "pending"] } : null);
      reqs.push(ledger ? { method: "eth_call", params: [{ to: G.diamond, data: li.encodeFunctionData("balanceOf", [a, 1n]) }, "pending"] } : null);
    }
    const asks = reqs.filter(Boolean);
    const out = await rpcBatch(asks);
    let k = 0;
    const vals = reqs.map((r) => (r ? out[k++] : null));
    const moves = new Map();
    for (const f of P.feed) {
      const i = CAST.findIndex((c) => f.from && f.from.includes(c.name()));
      if (i >= 0) moves.set(i, (moves.get(i) ?? 0) + 1);
    }
    return h(
      "div.pl-chronicle-cards",
      CAST.map((c, i) => {
        const a = C.accounts[i];
        const [eth, ws, ls, le] = vals.slice(i * 4, i * 4 + 4).map((v, j) => (v === null ? 0n : j === 0 ? BigInt(v) : BigInt(v === "0x" ? 0 : v)));
        const you = i === (P.player ?? 0);
        const crown = G.owner && a.toLowerCase() === G.owner.toLowerCase();
        return h(
          `div.pl-chronicle-card${you ? ".is-you" : ""}`,
          { style: `--accent: ${ACCENT[i % ACCENT.length]}` },
          h("div.pl-chronicle-card-top", h("span.pl-chronicle-card-face", { "aria-hidden": "true" }, c.emoji), h("div", h("b", c.name(), crown ? " 👑" : ""), h("small", c.role))),
          h("small.mono.mute", { "data-tip": a }, short(a)),
          h("dl.pl-chronicle-purse", purse("ETH", eth, NET.testnet ? 5 : 2, "ETH in their own wallet"), purse("$SEND wallet", ws, 0, "$SEND in their own wallet (the token's balanceOf)"), purse("SEND in diamond", ls, 2, "SEND inside the diamond's ledger (balanceOf, id 2)", "good"), purse("ETH in diamond", le, NET.testnet ? 6 : 3, "ETH inside the diamond's ledger (balanceOf, id 1)")),
          h("small.pl-chronicle-moves", `${moves.get(i) ?? 0} moves in the story`),
          you
            ? h("span.chip.gold", { "data-tip": NET.testnet ? "Everything you send goes from your own wallet" : "Everything you send goes from this character's account" }, NET.testnet ? "You: your wallet" : "You are playing as this character")
            : NET.testnet || NET.visitor
              ? h("small.dim", { "data-tip": NET.visitor ? "On the shared practice world you are your own account; the game signs the cast's moves" : "On the testnet you are your wallet; the game signs the cast's moves from their own testnet wallets" }, "The game plays their side")
              : h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": `Switch the game to ${c.name()}'s account (reloads the page). Owner-only things will refuse ${c.name()} unless they wear the crown.`, onclick: async () => { P.player = i; await saveNow().catch(() => {}); location.reload(); } }, `Play as ${c.name()}`),
        );
      }),
    );
  });
  return station({
    icon: "🎭",
    title: "The cast",
    desc: NET.testnet
      ? "Everyone in Sendy Universe and what they hold: ETH and $SEND in their own wallet, and SEND and ETH inside the diamond. You are your wallet; the cast have testnet wallets of their own that the game signs for. (The diamond's balances come from balanceOf.)"
      : "Everyone in Sendy Universe and what they hold: ETH and $SEND in their own pocket, and SEND and ETH inside the diamond. Switch who you play as to see Sendy Universe from their side. (Each is one of your chain's built-in accounts; the diamond's balances come from balanceOf.)",
    wide: true,
    children: [body],
  });
}

// --- the story so far: every transaction ----------------------------------------------------------------
function theStory() {
  let filter = "all";
  let seen = null;
  const FILTERS = [
    ["all", "All", "Every transaction"],
    ["you", "Yours", "Sent by the character you play"],
    ["cast", "The cast", "Sent by the other characters"],
    ["bad", "Refused", "Transactions the contracts reverted"],
    ["raid", "Raids", "Rugger's attempts"],
    ["time", "Time", "Time machine jumps"],
  ].filter(([id]) => id !== "time" || NET.timeMachine); // the testnet has no time machine
  const chips = h("div.presets", { role: "radiogroup", "aria-label": "Show" });
  const drawChips = () => clear(chips, FILTERS.map(([id, label, tip]) => h("button.chip.btnlike", { type: "button", role: "radio", "aria-checked": String(id === filter), "aria-pressed": String(id === filter), "data-tip": tip, onclick: () => { filter = id; SFX.play("select"); drawChips(); body.redraw(); } }, label)));
  drawChips();
  const mine = () => `${CAST[P.player ?? 0].emoji} ${CAST[P.player ?? 0].name()}`;
  const keep = (f) =>
    filter === "all" ? true
    : filter === "you" ? f.from === mine()
    : filter === "cast" ? Boolean(f.from) && f.from !== mine()
    : filter === "bad" ? f.ok === false
    : filter === "raid" ? String(f.label ?? "").startsWith("🦹")
    : String(f.label ?? "").startsWith("⏩");
  const body = live(() => {
    const now = Date.now();
    const rows = P.feed.filter(keep);
    const fresh = seen ? new Set(P.feed.filter((f) => !seen.has(f.t + f.label)).map((f) => f.t + f.label)) : new Set();
    seen = new Set(P.feed.map((f) => f.t + f.label));
    return h(
      "div.stack",
      h("div.pl-chronicle-totals", stat({ label: "Mined", value: P.stats.txs.toLocaleString("en-US"), icon: "⛓️", kind: "green", tip: "Transactions that went through" }), stat({ label: "Refused", value: P.stats.reverts.toLocaleString("en-US"), icon: "🧯", kind: "red", tip: "Transactions the contracts reverted on chain" }), stat({ label: "Gas burned", value: compact.format(Number(P.stats.gas)), icon: "🔥", tip: `Gas used by every transaction, added up: ${Number(P.stats.gas).toLocaleString("en-US")}` })),
      rows.length
        ? h(
            "ol.pl-chronicle-story",
            rows.map((f) => {
              const icon = String(f.label ?? "").startsWith("⏩") ? "⏩" : String(f.label ?? "").startsWith("🦹") ? "🦹" : f.ok === false ? "💥" : "✅";
              const label = String(f.label ?? "").replace(/^(⏩|🦹)\s*/u, "");
              return h(
                `li.${f.ok === false ? "is-bad" : "is-ok"}${fresh.has(f.t + f.label) ? ".is-new" : ""}`,
                h("span.pl-chronicle-story-icon", { "aria-hidden": "true" }, icon),
                h("div", h("div", h("b", label), f.from ? h("span.dim", ` · ${f.from}`) : null), f.error ? h("small.bad", `refused: ${f.error}`) : f.events?.length ? h("small", `events: ${f.events.join(", ")}`) : null),
                h("small.mute.pl-chronicle-when", f.block ? `#${f.block} · ` : "", `${fmtLeft(Math.max(1, Math.round((now - f.t) / 1000)))} ago`),
              );
            }),
          )
        : h("p.dim", "Nothing in this chapter yet."),
    );
  });
  return station({
    icon: "📜",
    title: "The story so far",
    desc: "Every transaction the game has sent from this world, newest first: who sent it, what it emitted, and why the refused ones were refused.",
    wide: true,
    children: [chips, body],
  });
}

