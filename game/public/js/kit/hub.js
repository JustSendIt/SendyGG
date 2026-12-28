// /worlds: the Sendy World Kit's hub. Your own worlds (three a Send ID: edit, visit, publish, delete), a sandbox for
// anyone without one, the showcases, every published world to find and visit (remix one, report one), and for the
// diamond's owner and the moderators the reports queue (also /admin): take a world down, put it back, or dismiss.
import { NET } from "../net.js";
import { go } from "../nav.js";
import { kitWordOf } from "../routes.js";
import { LIMITS } from "./format.js";
import { kitPost } from "./editor.js";
import { el, inkOn, kitCss } from "./ui.js";
import { verifyStep } from "./verify.js";
import { outcomeText, takeOutcome } from "../sendrh/connect.js";

const q = () => (NET.testnet ? "&net=testnet" : "");
const getJson = async (qs) => {
  const r = await fetch(`/api/rh/meta/kit?${qs}${q()}`, { credentials: "same-origin" }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  return { ok: Boolean(r?.ok), status: r?.status ?? 0, ...j };
};
/** Opens a world; `edit`: in the editor (its maker's). */
export function openWorld(slug, { edit = false } = {}) {
  const word = kitWordOf(slug);
  if (edit) {
    history.pushState({ kitEdit: true }, "", `/${word}`);
    dispatchEvent(new Event("routechange"));
  } else go(word);
}

export function mountHub(root, { admin = false } = {}) {
  kitCss();
  const page = el(admin ? "div.kit-hub.is-admin" : "div.kit-hub");
  root.append(page);
  let alive = true;
  let search = "";
  let timer = 0;
  // (one box for good: what you type while a list is on its way stays, with the cursor, and a headset's keyboard)
  const find = el("input");
  find.type = "search";
  find.placeholder = "Find a world by name";
  find.setAttribute("aria-label", "Find a world by name");
  find.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => ((search = find.value), drawList()), 350);
  });
  const btn = (label, run, { primary = false, title = null } = {}) => {
    const b = el("button.kit-btn", label);
    b.type = "button";
    if (primary) b.classList.add("is-primary");
    if (title) b.title = title;
    b.onclick = run;
    return b;
  };
  const say = (box, text, bad = false) => {
    box.replaceChildren(el(`p.kit-hub-note${bad ? ".is-bad" : ""}`, text));
  };

  const head = el("header.kit-hub-head", null, [
    el("small.kit-hub-kicker", "The Sendy World Kit"),
    el("h1", admin ? "World reports" : "Worlds"),
    el("p", admin ? "Worlds players have reported. Take one down (its maker keeps a private copy), put one back, or dismiss the reports." : "Build a world of your own from every piece of Sendy Universe, no code needed: islands, buildings, castles, characters and a quest. Keep it private, or publish it for everyone to visit."),
  ]);
  const mineBox = el("section.kit-hub-sec");
  const featBox = el("section.kit-hub-sec");
  const listBox = el("section.kit-hub-sec");
  const commBox = el("section.kit-hub-sec");
  const modBox = el("section.kit-hub-sec");
  page.append(head);
  // The hub on one view (css/kit.css): a wide screen lays the four lists out two by two, each scrolling inside itself;
  // a narrower one shows one list at a time, picked by these tabs, so the page itself never scrolls.
  const SECS = [["mine", "Your worlds", mineBox], ["showcase", "Showcase", featBox], ["community", "Community", commBox], ["players", "Players'", listBox]];
  if (!admin) {
    const tabs = SECS.map(([id, label, box]) => {
      box.dataset.sec = id;
      box.id = `kit-hub-sec-${id}`;
      box.setAttribute("role", "tabpanel");
      const b = el("button.kit-hub-tab", label);
      b.type = "button";
      b.id = `kit-hub-tab-${id}`;
      b.dataset.sec = id;
      b.title = `Show: ${label === "Players'" ? "Players' worlds" : label === "Showcase" ? "Showcase worlds" : label === "Community" ? "Community worlds" : label}`;
      b.setAttribute("role", "tab");
      b.setAttribute("aria-controls", box.id);
      box.setAttribute("aria-labelledby", b.id);
      b.onclick = () => showSec(id);
      return b;
    });
    const showSec = (id, focus = false) => {
      page.dataset.sec = id;
      tabs.forEach((b) => {
        const on = b.dataset.sec === id;
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
        if (on && focus) b.focus();
      });
    };
    const bar = el("div.kit-hub-tabs", null, tabs);
    bar.setAttribute("role", "tablist");
    bar.setAttribute("aria-label", "Worlds");
    bar.addEventListener("keydown", (e) => {
      const i = SECS.findIndex(([id]) => id === page.dataset.sec);
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: SECS.length - 1 }[e.key];
      if (to == null) return;
      e.preventDefault();
      showSec(SECS[(to + SECS.length) % SECS.length][0], true);
    });
    showSec("mine");
    page.append(bar, mineBox, featBox, commBox, listBox);
  }
  page.append(modBox);

  const card = (w, { mine = false, list = false } = {}) => {
    const c = el("article.kit-wcard");
    c.style.setProperty("--kit-accent", w.accent ?? "#c6f000");
    c.style.setProperty("--kit-on-accent", inkOn(w.accent ?? "#c6f000"));
    const meta = [];
    if (w.showcase) meta.push("Showcase");
    if (w.community) meta.push("Community world");
    if (w.steps) meta.push(`Quest: ${w.steps} steps`);
    if (w.owner) meta.push(`by ${w.owner}`);
    if (w.visits) meta.push(`${w.visits} visits`);
    if (mine) meta.push(w.status === "published" ? "Published" : w.status === "removed" ? "Taken down" : "Private");
    c.append(el("h3", w.name), el("small.kit-wcard-meta", meta.join(" · ")));
    if (w.about) c.append(el("p", w.about));
    if (w.banner) c.append(el("p.kit-wcard-banner", w.banner));
    if (w.why) c.append(el("p.kit-wcard-banner", `Taken down: ${w.why}`));
    const row = el("div.kit-wcard-buttons");
    const out = el("div.kit-wcard-out");
    if (mine) {
      row.append(btn("Edit", () => openWorld(w.slug, { edit: true }), { primary: true }), btn("Visit", () => openWorld(w.slug)));
      if (w.status !== "removed")
        row.append(
          btn(w.status === "published" ? "Make private" : "Publish", async () => {
            const r = await kitPost({ op: w.status === "published" ? "unpublish" : "publish", slug: w.slug });
            if (r.needVerify) return out.replaceChildren(verifyStep(r.needVerify, draw));
            if (!r.ok) return say(out, r.error ?? "Couldn't change it: try again.", true);
            draw();
          }),
        );
      let sure = false;
      const del = btn("Delete", () => {
        if (!sure) {
          sure = true;
          del.textContent = "Sure? Delete for good";
          return;
        }
        kitPost({ op: "delete", slug: w.slug }).then((r) => (r.ok ? draw() : say(out, r.error ?? "Couldn't delete it.", true)));
      });
      row.append(del);
    } else {
      row.append(btn("Visit", () => openWorld(w.slug), { primary: true }));
      if (state.signedIn) {
        const b = btn("Remix", () => remix(w, out), { title: "Start a world of your own from this one" });
        b.classList.add("kit-remix"); // (css/kit.css: there once this player may make worlds)
        row.append(b);
      }
      if (!w.showcase) row.append(btn("Report", () => report(w, out)));
    }
    c.append(row, out);
    return c;
  };
  const state = { signedIn: false, moderator: false, publishOpen: false };

  async function remix(w, out) {
    const name = `My ${w.name}`.slice(0, LIMITS.name);
    const r = await kitPost({ op: "create", name, from: w.slug });
    if (r.needVerify) return out.replaceChildren(verifyStep(r.needVerify, () => remix(w, out)));
    if (!r.ok) return say(out, r.error ?? "Couldn't make the world.", true);
    openWorld(r.slug, { edit: true });
  }
  function report(w, out) {
    const t = el("textarea");
    t.maxLength = LIMITS.text;
    t.placeholder = "What's wrong with it? (a scam link, something hateful, a fake …)";
    t.setAttribute("aria-label", "What's wrong with this world");
    out.replaceChildren(
      el("div.kit-hub-form", null, [
        t,
        el("div.kit-wcard-buttons", null, [
          btn("Send report", async () => {
            const r = await kitPost({ op: "report", slug: w.slug, reason: t.value });
            say(out, r.ok ? "Thanks: a moderator will look at it." : r.error ?? "Couldn't send it.", !r.ok);
          }, { primary: true }),
          btn("Cancel", () => out.replaceChildren()),
        ]),
      ]),
    );
    t.focus();
  }

  /** The sandbox: anyone's, kept in their browser. */
  function sandboxCard() {
    return el("article.kit-wcard", null, [el("h3", "Your sandbox"), el("small.kit-wcard-meta", "Kept in this browser"), el("p", "Try the builder now. No account needed."), el("div.kit-wcard-buttons", null, [btn("Open the sandbox", () => openWorld("sandbox", { edit: true }))])]);
  }
  /** Where "A new world" would be, until SendRH.com says this player is verified (verify.js): what's next for them. */
  function ownCard(standing) {
    const said = takeOutcome()?.s;
    const note = said && said !== "ok" ? outcomeText(said) : said === "ok" && standing === "verify" ? "SendRH says your account isn't verified yet." : null;
    return el("article.kit-wcard.is-new", null, [el("h3", "Your own world"), verifyStep(standing, draw), note ? el("small.kit-wcard-meta", note) : null]);
  }
  async function drawMine() {
    mineBox.replaceChildren(el("h2", "Your worlds"));
    if (!state.signedIn) {
      mineBox.append(el("div.kit-hub-grid", null, [ownCard("guest"), sandboxCard()]));
      return;
    }
    const mine = await getJson("op=mine");
    if (!alive) return;
    state.standing = mine.ok ? mine.standing ?? "ok" : "later"; // (may they make a world? the server's word: verified SendRH.com members)
    page.dataset.standing = state.standing;
    const grid = el("div.kit-hub-grid");
    for (const w of mine.worlds ?? []) grid.append(card(w, { mine: true }));
    if (state.standing !== "ok") grid.append(ownCard(state.standing), sandboxCard());
    else if ((mine.worlds ?? []).length < (mine.slots ?? 3)) {
      const name = el("input");
      name.maxLength = LIMITS.name;
      name.placeholder = "Your world's name";
      name.setAttribute("aria-label", "Your new world's name");
      const out = el("div.kit-wcard-out");
      const make = async () => {
        const r = await kitPost({ op: "create", name: name.value || "My world" });
        if (r.needVerify) return out.replaceChildren(verifyStep(r.needVerify, make));
        if (!r.ok) return say(out, r.error ?? "Couldn't make it.", true);
        openWorld(r.slug, { edit: true });
      };
      name.addEventListener("keydown", (e) => e.key === "Enter" && make());
      grid.append(el("article.kit-wcard.is-new", null, [el("h3", "A new world"), el("small.kit-wcard-meta", `${(mine.worlds ?? []).length} of ${mine.slots ?? 3} used`), name, el("div.kit-wcard-buttons", null, [btn("Make it", make, { primary: true })]), out]));
    }
    mineBox.append(grid);
    if (!state.publishOpen) mineBox.append(el("p.kit-hub-note", "Publishing opens soon. Until then your worlds are private: only you can visit them."));
  }
  async function drawList() {
    const r = await getJson(`op=list&q=${encodeURIComponent(search)}`);
    if (!alive) return;
    Object.assign(state, { signedIn: Boolean(r.signedIn), moderator: Boolean(r.moderator), publishOpen: Boolean(r.publishOpen) });
    featBox.replaceChildren(el("h2", "Showcase worlds"));
    const fg = el("div.kit-hub-grid");
    for (const w of r.featured ?? []) fg.append(card(w));
    featBox.append(fg);
    if (!(r.featured ?? []).length) featBox.hidden = true;
    if (find.parentNode !== listBox) listBox.replaceChildren(el("h2", "Players' worlds"), find);
    while (find.nextSibling) find.nextSibling.remove();
    const lg = el("div.kit-hub-grid");
    for (const w of r.worlds ?? []) lg.append(card(w, { list: true }));
    listBox.append((r.worlds ?? []).length ? lg : el("p.kit-hub-note", search ? "No world by that name yet." : "No published worlds yet: yours could be the first."));
    return r;
  }
  /** Your SendRH communities: each one's level, and its world (open it at level 10, its founder; build it, its verified members). */
  async function drawCommunities() {
    commBox.replaceChildren(
      el("h2", "Community worlds"),
      el("p.kit-hub-note", "A community that's live on SendRH and reaches level 10 opens one world, and its verified members build it together. Every edit is kept, with who made it. Robinhood World and Arbitrum World are the first two: the game's own, built by its admins."),
    );
    if (!state.signedIn) return;
    const r = await getJson("op=communities");
    if (!alive) return;
    const list = r.communities ?? [];
    if (!list.length) {
      commBox.append(el("p.kit-hub-note", "You're not in a community yet. Join one in the Community Halls."), btn("Go to the Community Halls", () => go("loc/halls")));
      return;
    }
    const grid = el("div.kit-hub-grid");
    for (const c of list) {
      const out = el("div.kit-wcard-out");
      const card = el("article.kit-wcard", null, [el("h3", `Community #${c.community}`), el("small.kit-wcard-meta", `Level ${c.level}${c.live ? "" : " · not live yet"}${c.founder ? " · you founded it" : ""}`)]);
      const row = el("div.kit-wcard-buttons");
      if (c.world) row.append(btn("Visit", () => openWorld(c.world), { primary: true }), btn("Build", () => openWorld(c.world, { edit: true })));
      else if (c.eligible && c.founder) {
        const name = el("input");
        name.maxLength = LIMITS.name;
        name.placeholder = "Your community world's name";
        name.setAttribute("aria-label", "Your community world's name");
        card.append(name);
        row.append(
          btn("Open its world", async () => {
            const x = await kitPost({ op: "open", community: c.community, name: name.value || `Community ${c.community}` });
            if (!x.ok) return say(out, x.error ?? "Couldn't open it.", true);
            openWorld(x.slug, { edit: true });
          }, { primary: true }),
        );
      } else card.append(el("p", c.eligible ? "Its founder can open its world." : `It opens its world at level ${r.level ?? 10}.`));
      card.append(row, out);
      grid.append(card);
    }
    commBox.append(grid);
  }
  async function drawReports() {
    modBox.replaceChildren();
    if (!state.moderator) {
      if (admin) modBox.append(el("p.kit-hub-note", "This page is for the diamond's owner and the moderators."));
      return;
    }
    const r = await getJson("op=reports");
    if (!alive || !r.ok) return;
    modBox.append(el("h2", `Reports (${r.reports.length})`));
    if (!r.reports.length) return void modBox.append(el("p.kit-hub-note", "Nothing reported. 🎉"));
    for (const rep of r.reports) {
      const out = el("div.kit-wcard-out");
      const why = el("input");
      why.maxLength = LIMITS.text;
      why.placeholder = "Why it's coming down (its maker sees this)";
      why.setAttribute("aria-label", "Why it's coming down");
      const c = el("article.kit-wcard.is-report", null, [
        el("h3", rep.name),
        el("small.kit-wcard-meta", `/${kitWordOf(rep.slug)} · ${rep.status}${rep.owner ? ` · by ${rep.owner}` : ""} · ${new Date(rep.at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })} EST`),
        el("p", rep.reason),
        why,
        el("div.kit-wcard-buttons", null, [
          btn("Visit", () => openWorld(rep.slug)),
          btn("Take down", async () => {
            const x = await kitPost({ op: "takedown", slug: rep.slug, why: why.value });
            x.ok ? drawReports() : say(out, x.error, true);
          }, { primary: true }),
          btn("Dismiss", async () => ((await kitPost({ op: "dismiss", slug: rep.slug })).ok ? drawReports() : null)),
          // (a report about one picture: that picture down, the world left up)
          ...[...new Set((rep.reasons ?? [rep.reason ?? ""]).join(" ").match(/picture ([a-f0-9]{24})/g) ?? [])].map((m) => btn("Take that picture down", async () => ((await kitPost({ op: "imgdown", id: m.slice(8), why: "reported" })).ok ? say(out, "That picture is down.") : say(out, "Couldn't take it down: try again.", true)))),
          rep.status === "removed" ? btn("Put back", async () => ((await kitPost({ op: "restore", slug: rep.slug })).ok ? drawReports() : null)) : null,
        ]),
        out,
      ]);
      modBox.append(c);
    }
  }
  async function draw() {
    await drawList();
    if (!alive) return;
    if (!admin) await drawMine();
    if (!admin) await drawCommunities();
    await drawReports();
  }
  draw();
  return () => {
    alive = false;
    clearTimeout(timer);
    page.remove();
  };
}
