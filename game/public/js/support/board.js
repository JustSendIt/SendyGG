// The Support board (/support): everyone's feedback, the newest (or the most agreed-with) first, each with where its
// writer was, every other feature it's about, and the answers. Anyone reads it; a Send ID may say "me too" and answer;
// the team sets how far along each one is (game/meta/support.mjs judges all of it).
import { GROUPS, KINDS, LIMITS, STATUSES, featureOf, kindOf, statusOf } from "./features.js";
import { ago, api, el, say } from "./kit.js";

const DEVICE = { phone: "on a phone", tablet: "on a tablet", desktop: "on a computer" };

/** Mounts the board in `root`. `onNew()` opens the feedback form. Returns { reload(), show(id) }. */
export function mountBoard(root, { onNew }) {
  const F = { sort: "new", kind: "", status: "", spot: "", mine: "", q: "" };
  const S = { posts: [], more: false, counts: { all: 0 }, spots: [], you: { account: 0 }, busy: false, turn: 0 };
  const start = new URLSearchParams(location.search);
  if (featureOf(start.get("spot"))) F.spot = start.get("spot");

  const list = el("div", { class: "sb-list", role: "feed", "aria-label": "Feedback" });
  const bar = el("div", { class: "sb-bar" });
  const spotBar = el("div", { class: "sb-spots" });
  const more = el("button", { type: "button", class: "sg-mini sb-more", hidden: "", "data-tip": "Show older feedback", onclick: () => load(true) }, "Show more");
  const single = el("p", { class: "sb-single", hidden: "" });

  const choice = (label, key, options) =>
    el(
      "label",
      { class: "sb-pick" },
      el("span", {}, label),
      el(
        "select",
        { onchange: (e) => { F[key] = e.target.value; load(); } },
        options.map(([v, t]) => el("option", { value: v, selected: F[key] === v }, t)),
      ),
    );
  const search = el("input", { class: "sg-find sb-find", type: "search", placeholder: "Search feedback", "aria-label": "Search feedback", maxlength: "60" });
  let wait = 0;
  search.addEventListener("input", () => {
    clearTimeout(wait);
    wait = setTimeout(() => { F.q = search.value.trim(); load(); }, 350);
  });
  function paintBar() {
    bar.replaceChildren(
      search,
      choice("Sort", "sort", [["new", "Newest"], ["top", "Most agreed"]]),
      choice("Kind", "kind", [["", "Everything"], ...KINDS.map((k) => [k.id, `${k.icon} ${k.name}`])]),
      choice("Status", "status", [["", "Any status"], ...STATUSES.map((s) => [s.id, `${s.icon} ${s.name}${S.counts[s.id] ? ` (${S.counts[s.id]})` : ""}`])]),
      S.you.account ? choice("Whose", "mine", [["", "Everyone's"], ["1", "Mine"]]) : "",
    );
  }
  function paintSpots() {
    const on = F.spot ? S.spots.find((s) => s.key === F.spot) ?? (featureOf(F.spot) && { key: F.spot, icon: featureOf(F.spot).icon, label: featureOf(F.spot).name, n: 0 }) : null;
    const shown = [...(on && !S.spots.includes(on) ? [on] : []), ...S.spots];
    spotBar.hidden = !shown.length;
    spotBar.replaceChildren(
      ...(shown.length ? [el("button", { type: "button", class: `sg-add${F.spot ? "" : " on"}`, "aria-pressed": String(!F.spot), "data-tip": "Feedback about anything", onclick: () => { F.spot = ""; load(); } }, "All")] : []),
      ...shown.map((s) => el("button", { type: "button", class: `sg-add${F.spot === s.key ? " on" : ""}`, "aria-pressed": String(F.spot === s.key), "data-tip": `Feedback about ${s.label}`, onclick: () => { F.spot = F.spot === s.key ? "" : s.key; load(); } }, el("span", { "aria-hidden": "true" }, s.icon), ` ${s.label}`, s.n ? el("small", {}, ` ${s.n}`) : "")),
    );
  }

  // --- one comment ---
  function spotEl(s, main) {
    const name = [el("span", { "aria-hidden": "true" }, s.icon), " ", s.label];
    const chip = el("button", { type: "button", class: "sb-spot-name", "data-tip": `All feedback about ${s.label}`, onclick: () => { F.spot = s.key; clearId(); load(); scrollTo({ top: 0, behavior: "smooth" }); } }, ...name);
    return el("li", { class: `sb-spot${main ? " main" : ""}` }, el("div", { class: "sb-spot-top" }, main ? el("small", {}, "Where they were") : null, chip, s.path && s.path !== "/support" ? el("a", { class: "sb-goto", href: s.path, "data-tip": `Go to ${s.label}` }, "Go there →") : null), s.note ? el("p", { class: "sb-note" }, s.note) : null);
  }
  function replyEl(p, r) {
    return el(
      "li",
      { class: `sb-reply${r.staff ? " staff" : ""}` },
      el("div", { class: "sb-by" }, el("b", {}, r.name), r.staff ? el("span", { class: "sb-team" }, "Team") : null, el("span", {}, ago(r.at)), r.mine || S.you.staff ? confirmBtn("Delete", "Take this answer off the board", () => act(`support/reply/${r.id}/delete`, {}, p.id)) : null),
      el("p", {}, r.text),
    );
  }
  /** A button that asks once more in place before it acts. */
  function confirmBtn(label, tip, go) {
    let armed = 0;
    const b = el("button", { type: "button", class: "sb-del", "data-tip": tip, onclick: () => {
      if (armed) return go();
      armed = setTimeout(() => { armed = 0; b.textContent = label; }, 4000);
      b.textContent = `${label}? Press again`;
    } }, label);
    return b;
  }
  function postEl(p) {
    const k = kindOf(p.kind), st = statusOf(p.status);
    const [main, ...rest] = p.spots;
    const vote = el("button", { type: "button", class: `sb-vote${p.voted ? " on" : ""}`, "aria-pressed": String(p.voted), disabled: p.mine, title: p.mine ? "It's your own comment" : null, "data-tip": p.voted ? "Take your me too back" : "Same for me: helps the team see what matters", onclick: () => (S.you.account ? act(`support/${p.id}/vote`, { on: !p.voted }, p.id) : askSign("say me too")) }, "👍 Me too", p.score ? el("b", {}, ` ${p.score}`) : "");
    const box = el("div", { class: "sb-answer", hidden: "" });
    const answer = el("button", { type: "button", class: "sg-mini", "aria-expanded": "false", "data-tip": "Answer this comment", onclick: () => {
      if (!S.you.account) return askSign("answer");
      box.hidden = !box.hidden;
      answer.setAttribute("aria-expanded", String(!box.hidden));
      if (!box.hidden) area.focus();
    } }, p.replies.length ? "Answer" : "Be the first to answer");
    const area = el("textarea", { class: "sg-text", rows: "2", maxlength: String(LIMITS.reply), placeholder: "Your answer, for everyone to read", "aria-label": "Your answer" });
    box.append(area, el("button", { type: "button", class: "sg-go", "data-tip": "Post your answer", onclick: () => area.value.trim() && act(`support/${p.id}/reply`, { text: area.value }, p.id) }, "Post answer"));
    const err = el("p", { class: "sg-err", role: "alert", hidden: "" });
    const art = el(
      "article",
      { class: "sb-post", id: `c${p.id}`, tabindex: "-1", "aria-label": `${k?.name ?? "Feedback"} from ${p.name}` },
      el("div", { class: "sb-top" }, el("span", { class: "sb-kind" }, `${k?.icon ?? "💬"} ${k?.name ?? "Feedback"}`), el("span", { class: `sb-status is-${st.id}` }, `${st.icon} ${st.name}`), el("a", { class: "sb-link", href: `#c${p.id}`, "data-tip": "A link to this comment" }, `#${p.id}`)),
      el("div", { class: "sb-by" }, el("b", {}, p.name), el("span", {}, ago(p.at)), p.device ? el("span", {}, DEVICE[p.device] ?? "") : null),
      p.text ? el("p", { class: "sb-text" }, p.text) : null,
      p.spots.length ? el("ul", { class: "sb-where" }, main ? spotEl(main, true) : null, ...rest.map((s) => spotEl(s))) : null,
      p.replies.length ? el("ul", { class: "sb-replies" }, ...p.replies.map((r) => replyEl(p, r))) : null,
      el(
        "div",
        { class: "sb-acts" },
        vote,
        answer,
        S.you.staff ? el("label", { class: "sb-pick" }, el("span", {}, "Status"), el("select", { onchange: (e) => act(`support/${p.id}/status`, { status: e.target.value }, p.id) }, STATUSES.map((s) => el("option", { value: s.id, selected: s.id === p.status }, s.name)))) : null,
        p.mine || S.you.staff ? confirmBtn("Delete", "Take this comment off the board", () => act(`support/${p.id}/delete`, {}, p.id, true)) : null,
      ),
      box,
      err,
    );
    art.fail = (m, sign = false) => {
      err.hidden = false;
      err.replaceChildren(m, ...(sign ? [" ", el("a", { href: "/", class: "sg-link" }, "Sign in or sign up free")] : []));
    };
    const askSign = (what) => art.fail(`Sign in to ${what}.`, true);
    return art;
  }
  async function act(path, body, id, gone = false) {
    try {
      await api(path, body);
      if (gone) {
        S.posts = S.posts.filter((p) => p.id !== id);
        return paint();
      }
      const r = await api("support", null, { id });
      const i = S.posts.findIndex((p) => p.id === id);
      if (i >= 0 && r.posts[0]) S.posts[i] = r.posts[0];
      paint();
      list.querySelector(`#c${id}`)?.focus({ preventScroll: true });
    } catch (e) {
      list.querySelector(`#c${id}`)?.fail?.(e.message, e.needAccount);
    }
  }
  function paint() {
    list.replaceChildren(
      ...S.posts.map(postEl),
      ...(S.posts.length
        ? []
        : [el("div", { class: "sb-empty" }, el("p", {}, F.q || F.kind || F.status || F.spot || F.mine ? "Nothing here yet with those filters." : "No feedback yet. Yours could be the first!"), el("button", { type: "button", class: "sg-go", "data-tip": "Tell us what you think", onclick: onNew }, "🛟 Give feedback"))]),
    );
    more.hidden = !S.more;
  }
  const idOf = () => Number(/^#c(\d{1,12})$/.exec(location.hash)?.[1] ?? 0);
  const clearId = () => location.hash && history.replaceState(null, "", location.pathname + location.search);
  async function load(next = false) {
    const turn = ++S.turn;
    const id = idOf();
    if (!next) list.setAttribute("aria-busy", "true");
    try {
      const r = await api("support", null, { ...F, skip: next ? S.posts.length : 0 });
      let posts = next ? [...S.posts, ...r.posts.filter((p) => !S.posts.some((x) => x.id === p.id))] : r.posts;
      // a link to one comment (#c12, from a 🔔): it's here even when it's an old one
      if (!next && id && !posts.some((p) => p.id === id)) posts = [...(await api("support", null, { id })).posts, ...posts];
      if (turn !== S.turn) return;
      Object.assign(S, { posts, more: r.more, counts: r.counts, spots: r.spots, you: r.you });
      if (document.activeElement !== search) paintBar();
      paintSpots();
      paint();
      if (!next && id) show(id);
      if (!next) say(`${S.posts.length} comment${S.posts.length === 1 ? "" : "s"}`);
    } catch (e) {
      if (turn !== S.turn) return;
      list.replaceChildren(el("div", { class: "sb-empty" }, el("p", {}, e.message), el("button", { type: "button", class: "sg-mini", "data-tip": "Try again", onclick: () => load() }, "Try again")));
      more.hidden = true;
    } finally {
      if (turn === S.turn) list.removeAttribute("aria-busy");
    }
  }
  function show(id) {
    const e = list.querySelector(`#c${id}`);
    if (!e) return;
    list.querySelectorAll(".sb-post.lit").forEach((x) => x.classList.remove("lit"));
    e.classList.add("lit");
    e.scrollIntoView({ block: "start" });
    e.focus({ preventScroll: true });
  }
  addEventListener("hashchange", () => idOf() && (S.posts.some((p) => p.id === idOf()) ? show(idOf()) : load()));
  paintBar();
  root.append(bar, spotBar, single, list, more);
  load();
  return { reload: () => load(), show, groups: GROUPS };
}
