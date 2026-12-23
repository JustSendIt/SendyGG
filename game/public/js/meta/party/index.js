// AirDrop Parties in Sendy's Universe (UNIVERSE.md §4 "AirDrop Parties", contracts/party/PARTY.md).
// A Send ID puts SEND into a party on the diamond; it splits into equal drops that the server lets fall
// slowly from the sky (game/meta/party.mjs); the first player to reach one catches it, and the catch is
// credited on-chain to their Send ID's AirDrop wallet, redeemable to their own wallet once it is worth the
// $10 floor.
//
//   import { installParty } from "./meta/party/index.js";  installParty();   (once, at boot)
//
// This file is light (no three.js): the 🎉 pill on the HUD (your wallet, and the party going on), the
// Menu's "AirDrop Party" entry, the world socket's party messages (social/index.js hands them on as
// `worldMsg`), and the 3D drops (drops.js) once the world mounts. The sheet is panel.js.
import { bus } from "../bus.js";
import { Menu } from "../menu.js";
import { h, toast } from "../../ui.js";
import { RH, onRh, rhApi } from "../../sendrh/rh.js";
import { Chip } from "../sounds.js";
import { expose } from "../../testhooks.js";

const MSGS = new Set(["parties", "partyNews", "drops", "drop", "dropGone", "caught", "credited", "slipped"]);
const S = { installed: false, info: null, infoAt: 0, infoP: null, drops: null, attaching: null, world: null, pill: null, live: 0, parties: [], pending: 0n, mine: {}, caughtOnce: false, saidAt: {} };

Chip.define("partyNews", (c, o) => [523, 659, 784, 1046, 784, 1046].forEach((f, i) => Chip.voice(c, o, { type: i % 2 ? "triangle" : "square", f0: f, at: i * 0.07, d: 0.13, g: 0.04 })));
Chip.define("partyCatch", (c, o) => {
  [988, 1319, 1760].forEach((f, i) => Chip.voice(c, o, { f0: f, at: i * 0.045, d: 0.1, g: 0.045 }));
  Chip.voice(c, o, { type: "triangle", f0: 2093, f1: 2637, at: 0.14, d: 0.22, g: 0.04 });
});
Chip.define("partySlip", (c, o) => [440, 330].forEach((f, i) => Chip.voice(c, o, { type: "triangle", f0: f, at: i * 0.08, d: 0.14, g: 0.03 })));

/** SEND (wei) as a short number: 1.2M, 340K, 12.5. */
export function sendShort(wei) {
  const n = Number(BigInt(wei ?? 0) / 10n ** 14n) / 1e4;
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K`;
  return n >= 100 ? n.toFixed(0) : n.toFixed(n >= 1 ? 2 : 4).replace(/\.?0+$/, "") || "0";
}
/** Wei of WETH as dollars at the floor's own ETH rate (the server's usdPerEth). */
export const usdOf = (weiWeth, usdPerEth) => (Number(BigInt(weiWeth ?? 0) / 10n ** 12n) / 1e6) * usdPerEth;
// (every dollar figure says "practice": the SEND here is free play money or test tokens, never real: the interface audit, 2026-12-08)
export const usd = (n) => `practice ${n >= 100 ? `$${Math.round(n).toLocaleString("en-US")}` : `$${n.toFixed(2)}`}`;
/** The floor in dollars, as the owner meant it ($10, not $9.99 from 0.0037 × 2,700). */
export const usdFloor = (n) => `practice $${n >= 1 ? Math.round(n).toLocaleString("en-US") : n.toFixed(2)}`;

/** GET /api/rh/meta/party, shared for a couple of seconds (the pill, the sheet and the drops all ask). */
export function partyInfo({ fresh = false } = {}) {
  if (!fresh && S.info && performance.now() - S.infoAt < 2500) return Promise.resolve(S.info);
  return (S.infoP ??= rhApi("meta/party")
    .then((j) => {
      S.info = j;
      S.infoAt = performance.now();
      S.parties = j.parties ?? [];
      drawPill();
      return j;
    })
    .finally(() => (S.infoP = null)));
}

/** The AirDrop Party sheet (panel.js): the parties now, Start AirDrop Party, your AirDrop wallet. */
export function openParty(focus = null) {
  return import("./panel.js").then((m) => m.openPartySheet({ focus }));
}

/** Wires AirDrop Parties into the game (idempotent). */
export function installParty() {
  if (S.installed) return;
  S.installed = true;
  if (!document.querySelector('link[href="/css/meta-party.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-party.css" }));
  Menu.register("party", { open: () => openParty(), label: "AirDrop Party", sub: "Start one, catch drops, your AirDrop wallet" });
  bus.on("worldMsg", (m) => MSGS.has(m?.t) && onMsg(m));
  onRh(() => partyInfo({ fresh: true }).catch(() => {}));
  const w = window.meta;
  if (w?.engine && w.host?.isConnected) attach(w);
  bus.on("ready", ({ world }) => attach(world));
}

function attach(world) {
  if (S.world === world || S.attaching) return S.attaching;
  S.world = world;
  addPill(world);
  partyInfo().catch(() => {});
  S.attaching = import("./drops.js")
    .then((m) => (S.drops = m.createDrops(world, { onCatch: caughtFx, canCatch, onBlocked })))
    .catch((e) => console.warn("AirDrop Party drops could not start", e))
    .finally(() => (S.attaching = null));
  return S.attaching;
}

// --- the pill: in the HUD's right column (beside the shards and stars), or a column of its own --------------
function addPill(world) {
  const layer = world.host.querySelector(".meta-layer");
  if (!layer) return;
  S.pill?.remove();
  S.pill = h(
    "button.fun-pill.party-pill",
    { type: "button", "data-tip": "AirDrop Party: start one, see the drops falling and your AirDrop wallet", "aria-label": "AirDrop Party: start one, or open your AirDrop wallet", onclick: () => openParty() },
    h("span.fun-pill-icon", { "aria-hidden": "true" }, "🎉"),
    h("b.party-pill-n", "AirDrop"),
    h("small.party-pill-sub"),
  );
  const put = (tries = 0) => {
    const col = layer.querySelector(".fun-hud");
    if (col) col.append(S.pill);
    else if (tries < 40) setTimeout(() => put(tries + 1), 250);
    else layer.append(h("div.fun-hud.party-hud", S.pill));
  };
  put();
  drawPill();
}

function drawPill() {
  const pill = S.pill;
  if (!pill) return;
  const w = S.info?.me?.wallet;
  const held = w ? BigInt(w.amount) + BigInt(w.pending) : 0n;
  const running = S.parties.filter((p) => p.state === 1 && Date.now() / 1000 >= p.startsAt).length;
  pill.classList.toggle("is-live", running > 0 || S.live > 0);
  pill.querySelector(".party-pill-n").textContent = held > 0n ? `${sendShort(held)} SEND` : running ? "Party!" : "AirDrop";
  const sub = S.live > 0 ? `${S.live} falling` : running ? "on now" : w?.canRedeem ? "redeem" : "";
  pill.querySelector(".party-pill-sub").textContent = sub;
}

// --- the world socket's party messages ------------------------------------------------------------------
let infoTimer = 0;
const refreshSoon = (ms = 1200) => {
  clearTimeout(infoTimer);
  infoTimer = setTimeout(() => partyInfo({ fresh: true }).catch(() => {}), ms);
};
function onMsg(m) {
  S.drops?.onMsg(m);
  if (m.t === "parties") {
    S.parties = m.parties ?? [];
    if (m.mine) S.mine = { ...m.mine }; // how many of each party's drops you have caught (your hello)
    drawPill();
  } else if (m.t === "partyNews") {
    Chip.play("partyNews");
    toast(m.text, { kind: "gold", ms: 6500 });
    window.metaFun?.hud?.starBanner?.("AirDrop Party!", `${m.party?.hostName ?? "Someone"} · ${m.party?.drops ?? "?"} drops falling`, { drawn: false });
    refreshSoon(300);
  } else if (m.t === "caught") {
    S.pending += BigInt(m.amount ?? 0);
    if (m.mine != null) S.mine[m.party] = m.mine;
    refreshSoon();
  } else if (m.t === "credited") {
    refreshSoon();
  } else if (m.t === "slipped") {
    Chip.play("partySlip");
    toast(`🪂 ${m.text ?? "That drop slipped away."}`, { kind: "gold", ms: 5200 });
    refreshSoon();
  }
  if (m.t === "drops" || m.t === "drop" || m.t === "dropGone") {
    S.live = S.drops?.count ?? S.live;
    drawPill();
  }
}

/** Whether you may catch party `id`'s drops now: null, or why not ("guest", "readOnly", "host", "cap"). */
function canCatch(id) {
  const you = window.metaSocial?.link?.you;
  if (!you || you.guest) return "guest";
  if (you.readOnly) return "readOnly";
  const pt = S.parties.find((x) => x.id === id);
  if (!pt) return null; // not heard of yet: the server decides
  if (pt.host === you.account) return "host";
  if ((S.mine[id] ?? 0) >= pt.perPlayer) return "cap";
  return null;
}

/** Walking over a drop you can't catch: why, once in a while (never a wall of toasts). */
function onBlocked(why, id) {
  const now = performance.now();
  if (now - (S.saidAt[why] ?? -1e9) < 20_000) return;
  S.saidAt[why] = now;
  const pt = S.parties.find((x) => x.id === id);
  if (why === "guest") {
    toast(h("span", "🪂 Guests can't catch drops. Sign up free (no wallet) and every drop you walk over lands in your AirDrop wallet. ", h("button.btn.btn-sm.btn-primary", { type: "button", "data-tip": "Make your free account and Send ID: one screen, no wallet needed", onclick: () => import("../../engine/guest.js").then((g) => g.signUp()) }, "🆔 Sign up free"))); // (a card that stays: ui.js ask)
  } else if (why === "readOnly") toast("🪂 Your Send ID is read-only for now, so it can't catch drops.", { kind: "gold", ms: 5000 });
  else if (why === "host") toast("🎉 That's a drop of your own party: it's for everyone else to catch.", { kind: "gold", ms: 4500 });
  else if (why === "cap") toast(`🪂 You have your ${pt?.perPlayer ?? ""} from this party: the rest are for the others.`, { kind: "gold", ms: 4500 });
}

/** A drop you caught: the chime, the amount floating up where it was, a parachute flying into the 🎉 pill. */
function caughtFx({ m, at }) {
  Chip.play("partyCatch");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("motion-off");
  const x = at?.x ?? innerWidth / 2, y = at?.y ?? innerHeight / 2;
  const float = h("div.party-float", { "aria-hidden": "true" }, `+${sendShort(m.amount)} SEND`);
  Object.assign(float.style, { left: `${x}px`, top: `${y}px` });
  document.body.append(float);
  setTimeout(() => float.remove(), 1300);
  const pill = S.pill?.getBoundingClientRect();
  if (pill && pill.width && !reduced) {
    const fly = h("div.party-fly", { "aria-hidden": "true" }, "🪂");
    Object.assign(fly.style, { left: `${x}px`, top: `${y}px` });
    document.body.append(fly);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      fly.style.transform = `translate(${pill.left + pill.width / 2 - x}px, ${pill.top + pill.height / 2 - y}px) translate(-50%, -50%) scale(0.5)`;
      fly.style.opacity = "0.2";
    }));
    setTimeout(() => {
      fly.remove();
      S.pill?.classList.remove("bump");
      void S.pill?.offsetWidth;
      S.pill?.classList.add("bump");
    }, 620);
  }
  if (!S.caughtOnce) {
    S.caughtOnce = true;
    toast(`🪂 Caught ${sendShort(m.amount)} SEND! Every drop you walk over goes into your AirDrop wallet (the 🎉 button)${m.share ? `: up to ${m.share} from this party` : ""}.`, { kind: "good", ms: 5200 });
  }
}

export const party = {
  get info() {
    return S.info;
  },
  get drops() {
    return S.drops;
  },
  refresh: () => partyInfo({ fresh: true }),
  open: openParty,
  account: () => Number(RH.account || 0),
};
expose("metaParty", party); // for tests and the console
