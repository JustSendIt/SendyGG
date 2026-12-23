// Frens Plaza (Send Town, module rhSocial): the social graph and the showcases.
//   Who to follow    everyone in Send Town as a profile card with a Follow button
//                    (rhSocialFollow): the players first, then the cast
//   Your profile     your card, followers and following (from RhFollowed events),
//                    your posts, and the cast following you back
//   Conviction Plays pin a token with its baseline (rhSocialPin: the pair's price
//                    now, in WETH), "X× since you convicted" (rhSocialPinX), and
//                    the two-step ✕ that sends rhSocialUnpin(token, "REMOVE")
//   The watchlist    add and remove pairs (rhSocialWatch / rhSocialUnwatch); it is
//                    public on chain, unlike SendRH.com's
//   Owner's desk     the pair source and the quote tokens baselines are priced in
//   Picture desk     the owner's review queue: every uploaded picture waits here (only its uploader sees it)
//                    until the owner approves it; rejected ones are deleted (sendrh/media.js)
//   🔔 on a follow   "tell me when they post" on each person you follow (alertButton, kept private off-chain)
import { C, ZeroAddress } from "../../chain.js";
import { CAST, sendAs, view } from "../../game.js";
import { houseOf } from "../../house.js";
import { clear, h, toast } from "../../ui.js";
import { refuse } from "../../screens/kit.js";
import { grid, rewards, station, useCss, verb } from "../../engine/ui-game.js";
import { RH, onRh, rhRefresh, rhSignedIn } from "../../sendrh/rh.js";
import { reviewDecide, reviewQueue } from "../../sendrh/media.js";
import { encodeBytes32String } from "/vendor/ethers.min.js";
import {
  HIDE_REASONS,
  alertButton,
  avatarOf,
  castAccount,
  castFollow,
  castIndexes,
  confirmButton,
  followButton,
  followsOf,
  getIdButton,
  graphOf,
  handleOf,
  identityStrip,
  live,
  markFollowing,
  openPicture,
  myId,
  nameOfPerson,
  openProfile,
  ownersDesk,
  people,
  profileCard,
  rhMove,
  setContext,
  showPoints,
  tap,
  tickerChip,
  tokenBy,
  tokenList,
  views,
} from "./wall.js";
import { num } from "../../helpers.js";

const weth = () => C.manifest?.weth ?? null;
const factory = () => C.manifest?.v2Factory ?? null;
const REMOVE = encodeBytes32String("REMOVE");
const day = (t) => (num(t) ? new Date(num(t) * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");
/** X from rhSocialPinX: (ratio − 1) × 1e18, as "1.23×" and its percent. */
const xText = (x) => {
  const r = 1 + Number(BigInt(x)) / 1e18;
  return { x: `${r.toFixed(r >= 10 ? 1 : 2)}×`, pct: `${r >= 1 ? "+" : ""}${((r - 1) * 100).toFixed(1)}%`, up: r >= 1 };
};

export default {
  hostWho: 5,
  host: () => "Frens Plaza! Add Frens, show the town which tokens you'd never sell (your Conviction Plays), and keep a watchlist. Fair warning: on chain, everyone can see it.",
  intro: [
    { who: 5, text: "Farmer Send here. This is where Send Town meets: tap ＋ Add Fren on anyone, and their posts fill your Frens tab on the Wall. Follow each other and you're Frens." },
    { who: 5, text: "A Conviction Play pins a token to your profile with its price today. From then on, everyone sees how many X it has run since you convicted." },
  ],

  /** The badge: a Send ID that follows nobody yet. */
  async ready() {
    if (!RH.ready) return null;
    if (!myId()) await rhRefresh().catch(() => {});
    if (!myId()) return null;
    const p = await view("RhSocialViewFacet", "rhSocialProfile", [myId()]).catch(() => null);
    return p && num(p.following ?? p[3]) === 0 ? { count: 1, text: "Add a Fren at Frens Plaza: their posts fill your Frens feed" } : null;
  },

  play(root, ctx) {
    useCss("css/play/wall.css");
    useCss("css/play/plaza.css");
    setContext(ctx);
    const strip = identityStrip(ctx);
    const offs = [];
    root.append(grid(whoToFollow(ctx, strip, offs), yourProfile(ctx), convictionPlays(ctx), watchlist(ctx), pictureDesk(offs), ownerDesk()));
    rhRefresh().catch(() => {});
    return () => (strip._off?.(), offs.forEach((f) => f()));
  },
};

// --- who to follow: everyone in town, the players first -------------------------------------
// The house's other Send IDs (game/public/js/house.js: the deployer's, the operator's, the other published accounts',
// which nobody plays) are never suggested; the cast stay, after the players (real people first: 2026-12-13).
function whoToFollow(ctx, strip, offs) {
  let suggested = [];
  const body = live(async () => {
    const count = num(await view("RhAccountsViewFacet", "rhAccountCount", []));
    if (!count) return h("div.pl-wall-empty", h("b", "Nobody has a Send ID yet."), h("p.dim", "Be the first: the Send ID Office makes one. Or wake the cast below and they'll join."));
    const castIds = (await Promise.all(castIndexes().map((i) => castAccount(i)))).filter(Boolean);
    const { listed, cast } = houseOf(C.manifest);
    const recent = [];
    const ours = new Set([...castIds, ...cast]);
    for (let id = count; id >= 1 && recent.length < 30; id--) if (!listed.has(id) && !ours.has(id)) recent.push(id);
    const ids = [...new Set([...recent, ...castIds])].filter((id) => id !== myId());
    const [ps, profs, follows] = await Promise.all([people(ids), views(ids.map((id) => ["RhSocialViewFacet", "rhSocialProfile", [id]])), followsOf(ids)]);
    suggested = ids.filter((id) => !follows.get(id)).slice(0, 8);
    followAll.disabled = !suggested.length;
    if (suggested.length) delete followAll.dataset.why;
    else followAll.dataset.why = "You already follow everyone here";
    return h(
      "div.pl-plaza-people",
      ids.map((id, k) => {
        const p = ps.get(id);
        const prof = profs[k] instanceof Error ? null : profs[k];
        return h(
          "div.pl-plaza-person",
          h("button.pl-wall-ava-btn", { type: "button", "data-tip": `${nameOfPerson(p)}'s profile: posts, pins, follow`, onclick: () => openProfile(id) }, avatarOf(p)),
          h("button.pl-plaza-who", { type: "button", "data-tip": `Opens ${nameOfPerson(p)}'s profile`, onclick: () => openProfile(id) }, h("b", nameOfPerson(p)), h("small.dim", handleOf(p)), h("small.mute", `${num(prof?.followers ?? 0)} followers · ${num(prof?.posts ?? 0)} posts`)),
          followButton(id, { onChange: () => body.redraw() }),
        );
      }),
    );
  });
  const followAll = verb("Follow all suggested", "rhSocialFollow for each suggested person you don't follow yet (up to eight): 18 XP each, and 15 to them, once per pair. Relayed when signed in, so no pop-ups", async () => {
    if (!myId()) throw refuse("You need a Send ID to follow anyone: the Send ID Office makes one.");
    const list = suggested.length ? suggested : [];
    if (!list.length) throw refuse("You already follow everyone suggested here.");
    let n = 0;
    for (const id of list) {
      const r = await rhMove("RhGraphFacet", "rhSocialFollow", [id]);
      const ev = r.logs?.find((l) => l.name === "RhFollowed")?.args;
      if (ev && !ev.on) await rhMove("RhGraphFacet", "rhSocialFollow", [id]); // it was a follow already: follow back on
      markFollowing(id, true);
      n++;
    }
    return n;
  }, { icon: "⭐", big: true, fn: "RhGraphFacet.rhSocialFollow", xp: 15, sound: "success", done: "Following them all", fx: "hearts", float: (n) => `+${n} follows`, after: () => body.redraw() });
  const getId = getIdButton("to follow");
  const actions = h("div.station-actions");
  const drawActions = () => clear(actions, myId() ? followAll : getId);
  drawActions();
  offs.push(onRh(() => (drawActions(), body.redraw())));
  return station({ icon: "👋", title: "Who to follow", desc: "Everyone in Send Town, the newest players first. A follow is a Fren request: their posts fill your Frens tab on the Wall, and when they follow back you're Frens (rhSocialFollow: a tap, relayed with no pop-up).", wide: true, glow: true, children: [strip, body, actions] });
}

// --- your profile: card, followers / following, the cast following back ------------------------
function yourProfile(ctx) {
  let tab = "followers";
  const tabs = h("div.pl-wall-tabs", { role: "tablist", "aria-label": "Followers and following" });
  const list = h("div.pl-plaza-list");
  const body = live(async () => {
    if (!myId()) return h("div.pl-wall-empty", h("b", "No profile yet."), h("p.dim", "A Send ID gives you a profile card: handle, avatar, followers and your posts."), h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Walks to the Send ID Office", onclick: () => ctx.go("idoffice") }, "Send ID Office →"));
    const [card, graph] = await Promise.all([profileCard(myId(), { compact: true }), graphOf(myId())]);
    const drawTabs = () =>
      clear(
        tabs,
        [["followers", `Fren requests to you (${graph.followers.size})`, "Accounts following you, from the chain's RhFollowed events: follow one back to accept"], ["following", `Your requests (${graph.following.size})`, "Accounts you follow: the ones that follow back are your Frens"]].map(([id, label, tip]) =>
          h("button.chip.btnlike.pl-wall-tab", { type: "button", role: "tab", "aria-selected": String(tab === id), "aria-pressed": String(tab === id), "data-tip": tip, onclick: () => ((tab = id), drawTabs(), drawList()) }, label),
        ),
      );
    const drawList = async () => {
      const ids = [...(tab === "followers" ? graph.followers : graph.following)];
      if (!ids.length) return clear(list, h("p.dim", tab === "followers" ? "No followers yet. Post on the Wall, or ask the cast below to follow you." : "You follow nobody yet: tap Follow in Who to follow."));
      const ps = await people(ids);
      // people you follow get the 🔔 switch: "tell me when they post"
      clear(list, ids.map((id) => h("div.pl-plaza-row", avatarOf(ps.get(id), "sm"), h("button.pl-plaza-who", { type: "button", "data-tip": "Opens their profile", onclick: () => openProfile(id) }, h("b", nameOfPerson(ps.get(id))), h("small.dim", handleOf(ps.get(id)))), h("div.pl-plaza-row-btns", tab === "following" ? alertButton(id, { following: true }) : null, followButton(id)))));
    };
    drawTabs();
    drawList();
    return h("div.stack", card, h("div.row", h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Your profile card with your latest posts and pins", onclick: () => openProfile(myId()) }, "View my profile"), h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Your handle, avatar, bio and Wall Style are set at the Send ID Office", onclick: () => ctx.go("idoffice") }, "Edit at the Send ID Office →")), tabs, list);
  });
  const castBack = verb("Ask the cast to follow you", "Three of the cast follow you from their own wallets (rhSocialFollow; one without a Send ID joins first). You get 15 XP for each new follower, once per pair", async () => {
    if (!myId()) throw refuse("You need a Send ID first: the Send ID Office makes one.");
    const { followers } = await graphOf(myId());
    const who = [];
    for (const i of castIndexes()) {
      const id = await castAccount(i);
      if (!id || !followers.has(id)) who.push(i);
    }
    if (!who.length) throw refuse("The whole cast follows you already.");
    const pickd = who.sort(() => Math.random() - 0.5).slice(0, 3);
    for (const i of pickd) await castFollow(i, myId());
    return pickd.map((i) => CAST[i].name()).join(", ");
  }, { icon: "🤝", kind: "ghost", xp: 5, done: "New followers", float: (names) => `+ ${names}`, floatKind: "info", after: () => body.redraw() });
  return station({ icon: "🪪", title: "Your profile", desc: "Your card as everyone sees it, who follows you and who you follow. The graph is public on chain: rhSocialProfile counts it, RhFollowed events list it.", children: [body], actions: [castBack] });
}

// --- Conviction Plays --------------------------------------------------------------------------
function convictionPlays(ctx) {
  const tokenSel = h("select", { "aria-label": "Token", "data-tip": "The token to pin: one of the test coins, or $SEND" }, tokenList().map((t) => h("option", { value: t.token }, `$${t.symbol}: ${t.name}`)));
  const status = h("small.mute.pl-plaza-status");
  const quoteFor = async (token) => {
    const t = tokenBy(token);
    const q = weth();
    if (!q || !t?.pair) return { quote: ZeroAddress, why: "This token has no WETH pair on this chain, so it is pinned with no baseline (quote 0), as the site does for a token without a price." };
    const allowed = await view("RhSocialViewFacet", "rhSocialIsQuote", [q]).catch(() => false);
    return allowed ? { quote: q, why: "Its baseline is its WETH pair's price right now (the pair's reserves and cumulative price)." } : { quote: ZeroAddress, why: "WETH is not an allowed quote token (rhSocialIsQuote), so it is pinned with no baseline." };
  };
  const drawStatus = async () => clear(status, (await quoteFor(tokenSel.value)).why);
  tokenSel.addEventListener("change", drawStatus);
  drawStatus();
  const body = live(async () => {
    if (!myId()) return h("p.dim", "With a Send ID you can pin up to 12 tokens you believe in. Everyone sees how far each has run since you convicted.");
    const [pins, cfg] = await Promise.all([view("RhSocialViewFacet", "rhSocialPins", [myId()]), view("RhSocialViewFacet", "rhSocialConfig", [])]);
    const list = [...pins];
    if (!list.length) return h("div.pl-wall-empty", h("b", "No Conviction Plays yet."), h("p.dim", "Pick a token above and pin it: its price today becomes the baseline, and the X counter starts."));
    const xs = await views(list.map((p) => ["RhSocialViewFacet", "rhSocialPinX", [myId(), p.token]]));
    return h(
      "div.stack",
      h("small.mute", `${list.length} of ${num(cfg.maxPins)} pinned (rhSocialPins)`),
      h(
        "div.pl-plaza-pins",
        list.map((p, k) => {
          const xr = xs[k] instanceof Error ? null : xs[k];
          const hasBase = num(p.baselineAt) > 0;
          const x = xr && xr[0] ? xText(xr[1]) : null;
          const price = hasBase && num(p.reserveToken) ? Number(p.reserveQuote) / Number(p.reserveToken) : null;
          return h(
            `div.pl-plaza-pin${x ? (x.up ? ".is-up" : ".is-down") : ""}`,
            h("div.pl-plaza-pin-top", tickerChip(p.token), h("b.pl-plaza-x", { "data-tip": "rhSocialPinX: the pair's price now over the baseline, the site's callX" }, x ? x.x : "—")),
            h("small.dim", `Pinned ${day(p.pinnedAt)}`),
            hasBase
              ? h("small.mute", { "data-tip": `Baseline read ${new Date(num(p.baselineAt) * 1000).toLocaleString("en-US")}: the pair's reserves then, in its quote token (no USD on chain)` }, `Baseline ${price !== null ? price.toPrecision(3) : "?"} WETH · ${x ? x.pct : ""}`)
              : h("small.mute", "No baseline yet: no priced pair when pinned"),
            h(
              "div.row",
              !hasBase && tokenBy(p.token)?.pair
                ? verb("Add baseline", "rhSocialPin again with a quote: fills in a missing baseline (a baseline is never overwritten)", async () => {
                    const { quote } = await quoteFor(p.token);
                    if (quote === ZeroAddress) throw refuse("No priced pair to read a baseline from.");
                    return rhMove("RhGraphFacet", "rhSocialPin", [p.token, quote]);
                  }, { icon: "📏", kind: "ghost", fn: "RhGraphFacet.rhSocialPin", done: "Baseline filled in" })
                : null,
              confirmButton("✕ Remove", "Takes this Conviction Play off. Tap twice: the second tap sends rhSocialUnpin(token, \"REMOVE\"). The event keeps its date and baseline", "Tap again: REMOVE", async () => {
                const r = await tap("Remove", () => rhMove("RhGraphFacet", "rhSocialUnpin", [p.token, REMOVE]));
                if (r) {
                  toast(`📌 $${tokenBy(p.token)?.symbol ?? "token"} unpinned`);
                  body.redraw();
                }
              }),
            ),
          );
        }),
      ),
    );
  });
  const pin = verb("Pin it", "rhSocialPin(token, quote): pins the token to your profile with its WETH pair's price now as the baseline (or none, with no pair). Up to 12; the first pin's date never moves. Relayed when signed in", async () => {
    if (!myId()) throw refuse("You need a Send ID to pin: the Send ID Office makes one.");
    const token = tokenSel.value;
    const already = await view("RhSocialViewFacet", "rhSocialPinOf", [myId(), token]);
    if (num(already.pinnedAt) && num(already.baselineAt)) throw refuse(`$${tokenBy(token)?.symbol} is pinned already, with its baseline (it never moves).`);
    const { quote } = await quoteFor(token);
    const r = await rhMove("RhGraphFacet", "rhSocialPin", [token, quote]);
    showPoints(r, null);
    return r;
  }, { icon: "📌", kind: "primary", fn: "RhGraphFacet.rhSocialPin", xp: 10, sound: "success", done: "Conviction Play pinned", fx: "sparks" });
  return station({ icon: "📌", title: "Conviction Plays", desc: "Pin the tokens you'd never sell. The pin keeps the price the day you convicted (in WETH, from its pair on this chain) and shows how many X it has run since. Taking one off takes two taps.", children: [h("label.field", "Token", tokenSel), status, body], actions: [pin] });
}

// --- the watchlist -----------------------------------------------------------------------------
function watchlist(ctx) {
  const pairs = tokenList().filter((t) => t.pair);
  const sel = h("select", { "aria-label": "Pair", "data-tip": "A pair to watch: each test coin against WETH" }, pairs.map((t) => h("option", { value: t.pair }, `$${t.symbol} / WETH`)));
  const body = live(async () => {
    if (!myId()) return h("p.dim", "With a Send ID you can keep a watchlist of pairs (up to 500).");
    const [page, total] = await view("RhSocialViewFacet", "rhSocialWatchlist", [myId(), 0, 100]);
    const list = [...page];
    if (!list.length) return h("div.pl-wall-empty", h("b", "Your watchlist is empty."), h("p.dim", "Add a pair above. You earn 15 XP the first time you add each one."));
    const since = await views(list.map((w) => ["RhSocialViewFacet", "rhSocialWatchingSince", [myId(), w.pair]]));
    return h(
      "div.stack",
      h("small.mute", `${num(total)} watched (rhSocialWatchlist)`),
      list.map((w, k) =>
        h(
          "div.pl-plaza-row",
          tickerChip(w.token),
          h("span.dim", { "data-tip": `The pair ${w.pair}` }, `/ WETH · since ${day(since[k] instanceof Error ? w.addedAt : since[k])}`),
          h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "rhSocialUnwatch(pair): takes it off your watchlist (no limit, as on the site)", onclick: async (e) => {
            const b = e.currentTarget;
            b.disabled = true;
            const r = await tap("Remove", () => rhMove("RhGraphFacet", "rhSocialUnwatch", [w.pair]));
            if (r) body.redraw();
            else b.disabled = false;
          } }, "Remove"),
        ),
      ),
    );
  });
  const add = verb("Watch this pair", "rhSocialWatch(pair, token): adds the pair to your public watchlist (15 XP the first time per pair). Relayed when signed in", async () => {
    if (!myId()) throw refuse("You need a Send ID for a watchlist: the Send ID Office makes one.");
    const t = pairs.find((x) => x.pair === sel.value);
    const r = await rhMove("RhGraphFacet", "rhSocialWatch", [t.pair, t.token]);
    const ev = r.logs?.find((l) => l.name === "RhWatched")?.args;
    if (!ev) throw refuse(`$${t.symbol} / WETH is on your watchlist already.`);
    showPoints(r, null);
    return r;
  }, { icon: "👀", kind: "ghost", fn: "RhGraphFacet.rhSocialWatch", xp: 5, done: "Added to your watchlist" });
  return station({
    icon: "👀",
    title: "Your watchlist",
    desc: "Pairs you keep an eye on. Honest note: on SendRH.com your watchlist is private, but on chain it is public: anyone can read rhSocialWatchlist for your Send ID.",
    tags: [{ text: "🌐 Public on chain", kind: "gold", tip: "A contract cannot keep a secret: every entry is readable by anyone" }],
    children: [h("label.field", "Pair", sel), body],
    actions: [add, h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Walks to the Meme Market, where these pairs trade", onclick: () => ctx.go("memes") }, "Trade them at the Meme Market →")],
  });
}

// --- the picture desk: the owner's review queue ----------------------------------------------------
const KB = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const whereUsed = (i) => (i.ref?.startsWith("post:") ? `on post #${i.ref.slice(5)}` : i.ref?.includes(":avatarImg") ? "as their profile picture" : i.use === "avatar" ? "a profile picture, not set yet" : "not posted yet");
function pictureDesk(offs) {
  const body = live(async () => {
    const q = await reviewQueue().catch(() => ({ reviewer: false, items: [] }));
    if (!q.reviewer)
      return h(
        "div.stack",
        h("p.dim", "Every picture someone uploads, for a post or a profile, waits here until the owner approves it. Until then only its uploader sees it. Only the diamond's owner works this desk."),
        rewards([
          { icon: "🧽", text: "Redrawn from pixels: no location or camera data" },
          { icon: "🔒", text: "Kept encrypted on the game server" },
          { icon: "🧹", text: "Turned down: deleted, and can't come back" },
        ]),
        rhSignedIn() ? null : h("small.mute", "Sign in as the owner to review."),
      );
    const stats = rewards([
      { icon: "⏳", text: `${q.waiting} waiting`, kind: q.waiting ? "gold" : "green" },
      { icon: "📤", text: `${q.today.uploads} / ${q.today.max} uploads today` },
      q.today.approved ? { icon: "✅", text: `${q.today.approved} approved today`, kind: "green" } : null,
      q.today.rejected ? { icon: "🧹", text: `${q.today.rejected} turned down today` } : null,
    ]);
    if (!q.items.length) return h("div.stack", stats, h("div.pl-wall-empty", h("b", "Nothing waiting."), h("p.dim", "New pictures land here, and your 🔔 tells you when one does.")));
    const ps = await people(q.items.map((i) => i.author));
    return h(
      "div.stack",
      stats,
      h(
        "div.pl-plaza-review",
        q.items.map((i) => {
          const who = ps.get(i.author);
          const reason = h("select", { "aria-label": "Why it's turned down", "data-tip": "The reason the uploader is told (the Wall's takedown reasons)" }, HIDE_REASONS.map(([v, l]) => h("option", { value: String(v), selected: v === 4 ? true : null }, l)));
          const decide = async (btn, decision) => {
            btn.disabled = true;
            try {
              await reviewDecide(i.hash, decision, decision === "reject" ? Number(reason.value) : undefined);
              toast(decision === "approve" ? "✅ Approved: everyone who can read it sees it now" : "🧹 Turned down: the picture is deleted and its uploader told", { kind: decision === "approve" ? "good" : "" });
              body.redraw();
            } catch (e) {
              btn.disabled = false;
              toast(`⛔ ${e.message ?? e}`, { kind: "bad" });
            }
          };
          const alt = `A picture ${nameOfPerson(who)} uploaded`;
          return h(
            "article.pl-plaza-pic",
            h("button.pl-plaza-pic-img", { type: "button", "data-tip": "Opens it full size", onclick: () => openPicture(i.url, alt) }, h("img", { src: i.url, alt, loading: "lazy", decoding: "async", width: i.width, height: i.height })),
            h("div.pl-plaza-pic-who", avatarOf(who, "sm"), h("button.pl-plaza-who", { type: "button", "data-tip": "Opens their profile", onclick: () => openProfile(i.author) }, h("b", nameOfPerson(who)), h("small.dim", handleOf(who)))),
            h("small.pl-plaza-pic-where", { "data-tip": "Where the picture is used on-chain (its uploader's own post or profile)" }, `🖼️ ${whereUsed(i)}`),
            h("small.mute", `${i.width}×${i.height} · ${KB(i.bytes)} · ${new Date(i.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}${i.private ? " · a private wall" : ""}`),
            h(
              "div.row.pl-plaza-pic-acts",
              h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Approve: it shows to everyone who can read where it was posted", onclick: (e) => decide(e.currentTarget, "approve") }, "✅ Approve"),
              reason,
              h("button.btn.btn-danger.btn-sm", { type: "button", "data-tip": "Turn it down: the picture is deleted at once, the uploader is told why, and the same picture can't be uploaded again", onclick: (e) => decide(e.currentTarget, "reject") }, "🧹 Turn down"),
            ),
          );
        }),
      ),
    );
  });
  offs.push(onRh(() => body.redraw()));
  return station({ icon: "🖼️", title: "The picture desk", desc: "Pictures people upload wait here for the owner's review. Nothing anyone uploads shows to anyone else until it is approved.", wide: true, tags: [{ text: "👑 Owner only", kind: "gold", tip: "Only the diamond's owner sees the queue and decides (the game server checks)" }], children: [body] });
}

// --- the owner's desk: where baselines are priced ------------------------------------------------
function ownerDesk() {
  const state = live(async () => {
    const [cfg, isQ] = await Promise.all([view("RhSocialViewFacet", "rhSocialConfig", []), weth() ? view("RhSocialViewFacet", "rhSocialIsQuote", [weth()]) : false]);
    return rewards([{ icon: "🏭", text: `Pair source: ${cfg.pairFactory === ZeroAddress ? "none set" : `${String(cfg.pairFactory).slice(0, 8)}…`}`, kind: cfg.pairFactory === ZeroAddress ? "" : "green" }, { icon: "💱", text: `WETH ${isQ ? "is" : "is not"} a quote token`, kind: isQ ? "green" : "" }]);
  });
  const desk = ownersDesk("👑 Owner's desk", "Conviction Play baselines are read from the Robinhood Chain v2 factory the owner names, priced in quote tokens the owner allows (WETH here). Only the diamond's owner may change them: anyone else is refused.", state, [
    verb("Set the pair source", "rhSocialSetPairSource(factory): the v2 factory pins read pairs from (owner only)", () => sendAs("RhGraphFacet", "rhSocialSetPairSource", [factory() ?? ZeroAddress]), { icon: "🏭", kind: "ghost", fn: "RhGraphFacet.rhSocialSetPairSource", done: "Pair source set" }),
    verb("Allow WETH as a quote", "rhSocialSetQuote(WETH, true): baselines may be priced in WETH (owner only)", () => sendAs("RhGraphFacet", "rhSocialSetQuote", [weth() ?? ZeroAddress, true]), { icon: "✅", kind: "ghost", fn: "RhGraphFacet.rhSocialSetQuote", done: "WETH allowed" }),
    verb("Disallow WETH", "rhSocialSetQuote(WETH, false): new baselines may no longer be priced in WETH (owner only)", () => sendAs("RhGraphFacet", "rhSocialSetQuote", [weth() ?? ZeroAddress, false]), { icon: "🚫", kind: "ghost", fn: "RhGraphFacet.rhSocialSetQuote", done: "WETH disallowed" }),
  ]);
  return station({ icon: "👑", title: "The price desk", desc: "Where Conviction Play baselines come from.", children: [desk] });
}
