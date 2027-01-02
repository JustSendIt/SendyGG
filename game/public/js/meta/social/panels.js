// The Menu's two social entries (UNIVERSE.md §9), replacing their stubs:
//
//   💬 Chat, Frens & NPCs   who is in Sendy Universe with you, nearest first, and where; your friends (friends.js: who's in the
//                             world, warp to them, wave); the NPCs, the sea's too (each a warp to stand
//                             beside them; the owner and moderators also get the NPCs' lessons,
//                             lessons.js); and the chat log with a field to talk in
//   🆔 My Send ID              your Send ID, your Sendy Universe level ("Lv N · title": the server's count of
//                             everything you earn here, meta/uxp.js) and your Send Power from SendRH.com
//                             (meta/sendpower.js: the HUD meter's details), and the way to the one wardrobe
//                             (My Sendling → 👕 Wardrobe: every slot, the Season Hall items, the Vehicle wrap
//                             and your colours)
//
// Everything here is one panel deep: Menu → entry → the button (three clicks at most).
import { LOCATIONS } from "../../engine/locations.js";
import { clear, h } from "../../ui.js";
import { keepFocus } from "../../engine/focus.js";
import { RH, onRh } from "../../sendrh/rh.js";
import { Shell, mySendIdWords, readMe, rhName, rhReady } from "../../sendrh/shell.js";
import { NET } from "../../net.js";
import { areaName } from "../area.js";
import { Menu } from "../menu.js";
import { SIGN_UP_LABEL, SIGN_UP_TIP, guestLine, isGuest, signUp } from "../../engine/guest.js";
import { myRhPicture, rhPictureAgainNote, withRhFace } from "../../sendrh/face.js";
import { defaultColors, plateText } from "./looks.js";
import { loadUxp, myLevel, onUxp } from "../uxp.js";
import { sendPowerLine } from "../sendpower.js";
import { loadSendrhMe } from "../../engine/guest.js";
import { friendsSection } from "./friends.js";
import { openLessons, readLessons } from "./lessons.js";
import { openReports, readReports } from "./reports.js";
import { REPORT_GUEST } from "./report.js";
import { atWhere, listName, regionName } from "./where.js";
import { fmtN as fmt } from "../../engine/fmt.js";

let socPane = null; // the pane last open, kept while the page is (picked at the first opening)
const wideSoc = matchMedia("(min-width: 980px), (min-width: 640px) and (max-height: 500px)"); // (or a phone on its side: css/meta-social.css has the same two)
const placeName = (id) => (id === "launchpad" ? (window.meta?.layout?.launchpad?.host ? "the Ascension Deck, where you arrive" : "Town Center") : LOCATIONS[id]?.name ?? id);
const iconImg = (src, alt = "", size = 44) => (src ? h("img", { src: `/${String(src).replace(/^\//, "")}`, alt, width: size, height: size, loading: "lazy", decoding: "async" }) : null);

export function registerPanels(ctx) {
  const { meta, link, players, npcs, chat } = ctx;

  // ===== 💬 Chat, Frens & NPCs =========================================================================
  function openSocial() {
    let unsub = null;
    const around = h("div.meta-soc-around");
    let asked = null; // the player being reported from their row: { id, el } (kept across the list's redraws)
    const askReport = (id, name) => {
      asked = asked?.id === id ? null : { id, el: ctx.reports.picker(id, name, { onClose: () => ((asked = null), drawAround()) }) };
      drawAround();
      asked?.el.querySelector("button")?.focus();
    };
    const world = () => listName(link.region_ ?? meta.region) || "the world";
    const places = new Map(); // player id -> the line of their row that says where they are
    const placeOf = (p) => (p?.region ? `📍 ${atWhere(p.region)}` : "");
    const drawAround = () => {
      const you = link.you, me = meta.player.pos;
      const far = (p) => p.e?.root.position.distanceToSquared(me) ?? Infinity;
      const list = players.list.sort((a, b) => far(a) - far(b));
      places.clear();
      clear(
        around,
        h("h3.meta-soc-h", "👥 Players", h("small", ` · ${list.length} other${list.length === 1 ? "" : "s"}`, h("span.meta-soc-in", ` in ${world()}`))),
        // (a guest with no account: the one sign-up; an account with no Send ID yet: the ID Office; signed out: sign in)
        !you?.guest
          ? null
          : isGuest()
            ? h("p.meta-soc-note", `${guestLine("and the players here can see you")} `, h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": SIGN_UP_TIP, onclick: signUp }, SIGN_UP_LABEL))
            : RH.account > 0
              ? h("p.meta-soc-note", "You're signed out, so the players here can't see you. ", h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Sign in to your Send ID: one signature, no gas", onclick: () => ctx.signIn().then(drawAround) }, "Sign in"))
              : NET.sendrh
                ? h("p.meta-soc-note", "You have no Send ID here yet, so the players here can't see you. ", h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": SIGN_UP_TIP, onclick: () => signUp() }, SIGN_UP_LABEL))
                : h("p.meta-soc-note", "You have no Send ID yet, so the players here can't see you. ", h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Warp to the ID Office's door, where your Send ID is made", onclick: () => (Menu.closePanel(), ctx.toIdOffice()) }, "⤳ ID Office")),
        list.length
          ? h(
              "ul.meta-soc-players",
              list.map((p) => {
                const t = plateText({ ...p, oneId: Boolean(NET.sendrh) });
                const c = p.colors ?? defaultColors();
                places.set(p.id, h("small.meta-soc-at", placeOf(p)));
                return h(
                  "li.meta-soc-player",
                  withRhFace(h("span.meta-soc-sw", { style: { "--a": c.primary, "--b": c.secondary, "--c": c.accent }, "aria-hidden": "true" }), p.badge?.picture),
                  h("span.meta-soc-who", h("b", t.name), h("small", t.sub), t.pet ? h("small.meta-soc-pet", { dir: "auto" }, t.pet) : null, places.get(p.id)),
                  h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": `Warp beside ${t.name}`, onclick: () => (Menu.closePanel(), ctx.warpTo(p.e?.root.position, p.e?.root.rotation.y ?? 0)) }, "⤳ Go to"),
                  h("button.btn.btn-ghost.btn-sm.meta-soc-flag", { type: "button", "data-tip": you?.guest && isGuest() ? REPORT_GUEST : `Report ${t.name} to the moderators`, "aria-label": `Report ${t.name}`, "aria-expanded": String(asked?.id === p.id), onclick: () => askReport(p.id, t.name) }, "🚩"),
                  asked?.id === p.id ? asked.el : null,
                );
              }),
            )
          : h("p.dim", link.open ? `Nobody else is in ${world()} right now. Bring a friend!` : "The world isn't connected right now: it reconnects by itself."),
      );
    };
    drawAround();
    // your friends anywhere in the world (friends.js)
    const friends = friendsSection({ link, chat, who: ctx.who, warpToFriend: ctx.warpToFriend, toIdOffice: ctx.toIdOffice, signIn: ctx.signIn, signUp });
    const npcGrid = h(
      "ul.meta-soc-npcs",
      npcs.list.map((n) =>
        h(
          "li.meta-soc-npc",
          h("span.meta-soc-face", iconImg(n.portrait ?? `img/meta/portraits/${n.id}-neutral.png`, "", 64)),
          h("span.meta-soc-npc-txt", h("b", n.name), h("small", n.title), h("small.meta-soc-home", `${n.home?.sea ? "🌊 the sea off" : "📍"} ${placeName(n.home?.near)} · ${areaName(n.home?.near) || regionName(n.home?.region)}`)),
          h("button.btn.btn-primary.btn-sm.meta-soc-warp", { type: "button", "data-tip": `Warp to stand beside ${n.name} (then E to talk)`, "aria-label": `Warp beside ${n.name}`, onclick: () => (Menu.closePanel(), ctx.warpToNpc(n.id)) }, "⤳ Warp"),
        ),
      ),
    );
    // the chat: the same lines as the dock, and a field
    const log = h("div.meta-soc-log", { role: "log", "aria-label": "Chat" });
    const copy = (p) => {
      log.append(p.cloneNode(true));
      log.scrollTop = log.scrollHeight;
    };
    chat.lines.forEach(copy);
    const off = chat.onLine(copy);
    ctx.reports.wire(log); // (the copies keep each line's 🚩: report.js)
    const w = ctx.who();
    const field = h("input.meta-chat-input", { type: "text", maxlength: 200, autocomplete: "off", "aria-label": "Chat message", placeholder: w.guest || w.readOnly ? "Chat is closed for you here" : "Say something…", disabled: w.guest || w.readOnly || null });
    const form = h(
      "form.meta-soc-form",
      { onsubmit: (e) => (e.preventDefault(), field.value.trim() && (link.send({ t: "chat", text: field.value.trim() }) ? (field.value = "") : chat.add("err", "The world isn't connected right now: your line wasn't sent."))) },
      field,
      h("button.btn.btn-primary.btn-sm", { type: "submit", "data-tip": "Send (Enter)", disabled: w.guest || w.readOnly || null }, "Send"),
    );
    // the owner and moderators review what the NPCs learned (lessons.js); nobody else sees the button
    const lessonsRow = h("div.row.wrap.meta-soc-lessons-row", { hidden: true });
    const w0 = ctx.who();
    if (!w0.guest && w0.signedIn && RH.account > 0)
      readLessons()
        .then((d) => {
          if (!d.allowed) return;
          const n = d.npcs.reduce((s, x) => s + x.lessons.length, 0);
          clear(lessonsRow, h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "What the NPCs learned with their Claude brains: review and remove (owner and moderators)", onclick: () => openLessons({ back: () => openSocial() }) }, `📚 What the NPCs learned (${n})`), h("small.dim", "owner and moderators only"));
          lessonsRow.hidden = false;
        })
        .catch(() => {});
    // ...and what players reported (reports.js): the same people, their own button beside it
    const reportsRow = h("div.row.wrap.meta-soc-lessons-row", { hidden: true });
    if (!w0.guest && w0.signedIn && RH.account > 0)
      readReports()
        .then((d) => {
          if (!d.allowed) return;
          const mute = (sendId, min) => link.send({ t: "chat", text: `/mute #${sendId} ${min}` });
          clear(reportsRow, h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "What players reported, with the reported player's last chat lines: read, mute or close (owner and moderators)", onclick: () => openReports({ back: () => openSocial(), mute }) }, `🚩 Players' reports · ${d.reports.length}`));
          reportsRow.hidden = false;
        })
        .catch(() => {});
    // On one view: People, NPCs and Chat are tabs, one on screen at a time, each scrolling inside itself. A wide card (and a phone's on its side)
    // keeps the chat beside them the whole time (its own column, the field at the bottom, always in reach), so there
    // the tabs are People and NPCs only. The pane last open is remembered while the page is.
    const PANES = [["people", "👥 People", "Who's in the world, and your Frens"], ["npcs", "🗿 NPCs", `The ${npcs.list.length} characters`], ["chat", "💬 Chat", "The chat"]];
    const panes = {
      people: h("div.meta-soc-pane", { "data-pane": "people" }, around, friends.el),
      npcs: h("div.meta-soc-pane", { "data-pane": "npcs" }, h("section.meta-soc-npcsec", h("h3.meta-soc-h", "🗿 NPCs", h("small", ` · ${npcs.list.length} characters, each with a brain of its own · ${npcs.brain === "claude" ? "Claude brains on" : "offline brains on this server"}`)), lessonsRow, npcGrid)),
      chat: h("section.meta-soc-pane.meta-soc-chat", { "data-pane": "chat" }, h("h3.meta-soc-h", "💬 Chat", h("small", ` · everyone in ${world()}`, h("span.meta-soc-keys", " (in the world: / to type, T shows or hides it)"))), reportsRow, log, form),
    };
    const tabs = PANES.map(([id, label, tip]) => h("button.meta-soc-tab", { type: "button", role: "tab", id: `meta-soc-tab-${id}`, "aria-controls": `meta-soc-pane-${id}`, "data-pane": id, "data-tip": tip, onclick: () => showPane(id) }, label));
    for (const [id] of PANES) Object.assign(panes[id], { id: `meta-soc-pane-${id}` }), panes[id].setAttribute("role", "tabpanel"), panes[id].setAttribute("aria-labelledby", `meta-soc-tab-${id}`);
    function showPane(id, focus = false) {
      socPane = id;
      const shown = wideSoc.matches && id === "chat" ? "people" : id; // (wide: the chat is always there, in its own column)
      for (const [p] of PANES) {
        const on = p === shown, tab = tabs[PANES.findIndex(([x]) => x === p)];
        tab.setAttribute("aria-selected", String(on));
        tab.tabIndex = on ? 0 : -1;
        panes[p].hidden = !on && !(wideSoc.matches && p === "chat");
        if (on && focus) tab.focus();
      }
    }
    const tabBar = h("div.meta-soc-tabs", { role: "tablist", "aria-label": "Chat, Frens and NPCs" }, ...tabs);
    tabBar.addEventListener("keydown", (e) => {
      const ids = PANES.map(([p]) => p).filter((p) => !(wideSoc.matches && p === "chat"));
      const i = ids.indexOf(wideSoc.matches && socPane === "chat" ? "people" : socPane);
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: ids.length - 1 }[e.key];
      if (to == null) return;
      e.preventDefault();
      showPane(ids[(to + ids.length) % ids.length], true);
    });
    const onWide = () => showPane(socPane);
    wideSoc.addEventListener("change", onWide);
    const body = h("div.meta-soc.meta-soc-tabbed", tabBar, panes.people, panes.npcs, panes.chat); // (.meta-soc-tabbed: the one-view rules; the lessons and reports screens are plain .meta-soc lists)
    // a narrow card opens on the chat for anyone who can type (its field is the main action; a wide card always shows
    // it); a guest, who cannot, opens on People, where "Sign up free" is
    socPane ??= w.guest || w.readOnly ? "people" : "chat";
    showPane(socPane);
    const pnl = Menu.panel({
      id: "social",
      title: "💬 Chat, Frens & NPCs",
      wide: true,
      body,
      onClose: () => (off(), unsub?.(), friends.stop(), wideSoc.removeEventListener("change", onWide)),
    });
    unsub = ctx.onPlayers((id) => (places.has(id) ? (places.get(id).textContent = placeOf(players.get(id))) : drawAround())); // (an id: they only crossed a border)
    return pnl;
  }

  // ===== 🆔 My Send ID (and your Send Power) ======================================================================
  function openMe() {
    const acct = Number(RH.account || 0);
    const card = h("div.meta-me-card");
    const drawCard = () => keepFocus(card, paintCard);
    const paintCard = () => {
      // your level: the server's count of everything you earn in Sendy Universe (meta/uxp.js)
      const u = myLevel();
      const xp = Number(u?.xp ?? 0), lv = Number(u?.level ?? 1), a = Number(u?.at ?? 0), b = Number(u?.next ?? 0);
      const frac = b > a ? Math.max(0, Math.min(1, (xp - a) / (b - a))) : 1;
      if (!rhReady()) return card.replaceChildren(h("p.dim", "Send Town (SendRH) isn't part of this world, so there's no Send ID here."));
      if (isGuest()) {
        return card.replaceChildren(
          h("div.meta-me-id", h("span.meta-me-badge", "👀"), h("div", h("b.meta-me-name", "You're exploring as a guest"), h("small", NET.sendrh ? "Your Send ID is your SendRH.com account: sign in there (or make one, free) and you're back here, seen in the world, able to chat and play." : "Sign up free (no wallet): one screen makes your account and Send ID, then you're seen in the world, can chat and play."))),
          h("div.row", h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": SIGN_UP_TIP, onclick: () => signUp() }, SIGN_UP_LABEL)),
        );
      }
      if (!(RH.account > 0) && NET.sendrh) {
        return card.replaceChildren(
          h("div.meta-me-id", h("span.meta-me-badge", "🔗"), h("div", h("b.meta-me-name", "No Send ID here yet"), h("small", "Your Send ID is your SendRH.com account: connect it and everything you do in Sendy Universe earns XP toward your level, you're seen in the world and can chat. What you have here stays yours."))),
          h("div.row", h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": SIGN_UP_TIP, onclick: () => signUp() }, SIGN_UP_LABEL)),
        );
      }
      if (!(RH.account > 0)) {
        return card.replaceChildren(
          h("div.meta-me-id", h("span.meta-me-badge", "🆔"), h("div", h("b.meta-me-name", "No Send ID yet"), h("small", "Get yours at the ID Office: then everything you do in Sendy Universe earns XP toward your level, you're seen in the world and can chat."))),
          h("div.row", h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Warp to the ID Office's door", onclick: () => (Menu.closePanel(), ctx.toIdOffice()) }, "⤳ Get your Send ID")),
        );
      }
      const signedOut = !RH.session?.signedIn;
      card.replaceChildren(
        h(
          "div.meta-me-id",
          withRhFace(h("span.meta-me-badge", "🆔"), myRhPicture()), // your SendRH.com picture (sendrh/face.js)
          h("div", h("b.meta-me-name", rhName() || mySendIdWords() || "You"), h("small", `${mySendIdWords() || (NET.sendrh ? "Connect SendRH.com for your Send ID" : "")}${signedOut ? " · not signed in: you're a guest in the world" : ""}`), rhPictureAgainNote({ back: "world" })),
          h("div.meta-me-power", h("span.meta-me-lv", u ? `Lv ${lv}` : "Lv …"), u?.title ? h("small", u.title) : null),
        ),
        h(
          "div.meta-me-meter",
          { "data-tip": "Your level: XP from everything you earn in Sendy Universe, counted by the game server. It never goes down." },
          h("span.meta-me-bar", h("i", { style: { width: `${Math.round(frac * 100)}%` } })),
          h("small", !u ? "Reading your level…" : b > a ? `${fmt(xp)} XP · ${fmt(Math.max(0, b - xp))} to level ${lv + 1}` : `${fmt(xp)} XP · the top level`),
        ),
        // Send Power: SendRH.com's number, the only one the game shows (meta/sendpower.js)
        h("div.meta-me-sp", sendPowerLine({ back: "world" })),
        h(
          "div.row.wrap",
          signedOut ? h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "One signature, no fee: then you're seen in the world and your moves are sent for you", onclick: () => ctx.signIn().then(drawCard) }, "Sign in") : null,
          h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Your account: handle, profile, sign-in, wallets", onclick: () => (Menu.closePanel(), Shell.open("account")) }, "🆔 Account & profile"),
          h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Send Power Tower: your Send Power from SendRH.com, your level, the XP boosts and the boards", onclick: () => Menu.openPlace("power") }, "⚡ Send Power Tower"),
        ),
      );
    };
    drawCard();
    readMe(true).then(drawCard).catch(() => {});
    loadUxp({ force: true }).then(drawCard).catch(() => {});
    loadSendrhMe().then(drawCard).catch(() => {});

    // the wardrobe and the colours live in one place now: My Sendling's 👕 Wardrobe (sendlings/panel.js), every slot,
    // the Season Hall items, the Vehicle wrap and your colours; this panel sends you there
    const openWardrobe = (slot = null) => (Menu.closePanel(), import("../sendlings/index.js").then((m) => m.openSendling("dress", slot)));
    const body = h(
      "div.meta-me",
      card,
      h(
        "div.meta-me-moved",
        h("h3.meta-soc-h", "👕 Wardrobe & colors"),
        h("p.meta-soc-note", "Everything you wear is in one place: your Sendling's slots (the 🛞 Vehicle wrap's too), your Season Hall items and your colors, each with a color wheel or a hex code."),
        h(
          "div.row.wrap.meta-ward-links",
          h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "My Sendling → 👕 Wardrobe: every slot, what you have, your colors", onclick: () => openWardrobe() }, "👕 Open my wardrobe"),
          h("button.btn.btn-gold.btn-sm", { type: "button", "data-tip": "Season Hall: claim the items your season XP has earned", onclick: () => Menu.openPlace("season") }, "🏆 Season Hall"),
          h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "The Send Marketplace: buy, bid on and sell what other players list", onclick: () => Menu.openPlace("market") }, "🛍️ Marketplace"),
        ),
      ),
    );
    const off = onRh(() => drawCard());
    const offLv = onUxp(() => drawCard());
    return Menu.panel({ id: "me", title: "🆔 My Send ID", wide: true, body, onClose: () => (off(), offLv()) });
  }

  Menu.register("social", { open: openSocial, sub: "Who's around, Frens, the NPCs, chat" });
  Menu.register("account", { open: openMe, sub: "Your Send ID, level and Send Power" });
  return {
    openSocial,
    openMe,
    /** The Menu's line under "Chat, Frens & NPCs": how many are around you. */
    setCount(n) {
      Menu.register("social", { open: openSocial, sub: n == null ? "Who's around, Frens, the NPCs, chat" : `${n} here · Frens · ${npcs.list.length} NPCs · chat` });
    },
  };
}
