// The feedback form (the 🛟 beside Sendy, on every page): what's on your mind, where you were (found for you:
// where.js), and as many other features as you like, each with a note of its own. It goes to the public board, /support
// (game/meta/support.mjs). Nothing is sent until you press Send; a half-written one waits in this tab.
import { GROUPS, KINDS, LIMITS, featureOf, findFeatures } from "./features.js";
import { api, deviceOf, el, keep, say, until } from "./kit.js";

const DRAFT = "sg.draft";
const spotName = (s) => featureOf(s.id)?.name ?? s.label;
const spotIcon = (s) => featureOf(s.id)?.icon ?? "📍";
/** On the board already: its links stay in this tab; from a game they open beside it (the game goes on). */
const onBoard = () => location.pathname === "/support";
const keyOf = (s) => s.id ?? `~${String(s.label).toLowerCase()}`;

/**
 * The form. `where`: whereAmI()'s list when the button was pressed; `text`: words to start with (a question Sendy
 * couldn't answer); `kind`; `onSent(post)`. Returns { el, focus() }.
 */
export function feedbackForm({ where = [], text = "", kind = null, onSent = null, onBack = null } = {}) {
  const old = keep.get(DRAFT, sessionStorage);
  const S = {
    kind: kind ?? old?.kind ?? "idea",
    text: text || old?.text || "",
    main: where[0] ?? { id: "else" }, // where they were
    more: (old?.more ?? []).filter((s) => s && keyOf(s) !== keyOf(where[0] ?? {})), // the other features: [{ id | label, note }]
    mainNote: "",
    busy: false,
  };
  const near = where.slice(1);
  const save = () => keep.set(DRAFT, S.text.trim() || S.more.length ? { kind: S.kind, text: S.text, more: S.more } : null, sessionStorage);

  // --- the kind ---
  const kinds = el("div", { class: "sg-kinds", role: "radiogroup", "aria-label": "What kind of feedback" });
  const paintKinds = () =>
    kinds.replaceChildren(
      ...KINDS.map((k) =>
        el("button", { type: "button", class: `sg-kind${S.kind === k.id ? " on" : ""}`, role: "radio", "aria-checked": String(S.kind === k.id), "data-tip": `${k.name}: press to choose`, onclick: () => { S.kind = k.id; save(); paintKinds(); area.placeholder = HINT[S.kind]; } }, el("span", { "aria-hidden": "true" }, k.icon), k.name),
      ),
    );
  const HINT = { bug: "What happened, and what did you expect?", idea: "What would make it better?", question: "What would you like to know?", love: "What do you love about it?" };
  const area = el("textarea", { class: "sg-text", id: "sg-text", rows: "4", maxlength: String(LIMITS.text), placeholder: HINT[S.kind], "aria-label": "Your feedback", oninput: () => { S.text = area.value; save(); count(); } });
  area.value = S.text;
  const left = el("span", { class: "sg-count", "aria-hidden": "true" });
  const count = () => (left.textContent = LIMITS.text - area.value.length < 200 ? `${LIMITS.text - area.value.length} left` : "");

  // --- the features: where they were, and the others ---
  const chips = el("ul", { class: "sg-spots" });
  const suggest = el("div", { class: "sg-near" });
  const row = (s, { main = false } = {}) => {
    const note = el("input", { class: "sg-note", type: "text", maxlength: String(LIMITS.note), placeholder: main ? "" : "Anything to add about this? (optional)", "aria-label": `A note about ${spotName(s)}`, value: s.note ?? "", oninput: () => { s.note = note.value; save(); } });
    return el(
      "li",
      { class: `sg-spot${main ? " main" : ""}` },
      el(
        "div",
        { class: "sg-spot-top" },
        el("span", { class: "sg-spot-ico", "aria-hidden": "true" }, spotIcon(s)),
        el("span", { class: "sg-spot-name" }, main ? el("small", {}, "Where you were") : null, el("b", {}, spotName(s))),
        main
          ? el("button", { type: "button", class: "sg-mini", "data-tip": "Pick a different feature for where you were", onclick: () => openPicker("main") }, "Change")
          : el("button", { type: "button", class: "sg-x", "aria-label": `Remove ${spotName(s)}`, "data-tip": `Take ${spotName(s)} off`, onclick: () => { S.more = S.more.filter((x) => x !== s); save(); paintSpots(); } }, "✕"),
      ),
      main ? null : note,
    );
  };
  function paintSpots() {
    chips.replaceChildren(row(S.main, { main: true }), ...S.more.map((s) => row(s)));
    const on = new Set([S.main, ...S.more].map(keyOf));
    const rest = near.filter((s) => !on.has(keyOf(s))).slice(0, 4);
    suggest.replaceChildren(
      ...rest.map((s) => el("button", { type: "button", class: "sg-add", "data-tip": `Add ${spotName(s)} to your feedback`, onclick: () => add(s) }, "＋ ", el("span", { "aria-hidden": "true" }, spotIcon(s)), ` ${spotName(s)}`)),
      el("button", { type: "button", class: "sg-add sg-add-more", "aria-expanded": "false", "data-tip": "Pick more features: add as many as you like", onclick: () => openPicker("more") }, "＋ Add another feature"),
    );
  }
  function add(s) {
    if ([S.main, ...S.more].some((x) => keyOf(x) === keyOf(s)) || S.more.length + 1 >= LIMITS.spots) return;
    S.more.push({ ...(s.id ? { id: s.id } : { label: s.label }), note: "" });
    save();
    paintSpots();
    say(`${spotName(s)} added`);
  }

  // --- the picker: every feature, by a search ---
  const picker = el("div", { class: "sg-picker", hidden: "" });
  let mode = "more";
  const find = el("input", { class: "sg-find", type: "search", placeholder: "Search every feature", "aria-label": "Search every feature", oninput: () => paintPicker() });
  const list = el("div", { class: "sg-list" });
  const pick = (f) => {
    if (mode === "main") {
      S.more = S.more.filter((x) => keyOf(x) !== f.id);
      S.main = { id: f.id };
      closePicker();
      paintSpots();
      return;
    }
    if (S.more.some((x) => x.id === f.id)) S.more = S.more.filter((x) => x.id !== f.id);
    else if (f.id !== S.main.id) add(f);
    save();
    paintSpots();
    paintPicker();
  };
  const option = (f) => {
    const on = mode === "more" && S.more.some((x) => x.id === f.id), main = f.id === S.main.id;
    return el("button", { type: "button", class: `sg-opt${on || main ? " on" : ""}`, "aria-pressed": mode === "more" ? String(on) : null, disabled: mode === "more" && main, title: main && mode === "more" ? "Already there: it's where you were" : null, "data-tip": mode === "main" ? `You were at ${f.name}` : on ? `Take ${f.name} off` : `Add ${f.name}`, onclick: () => pick(f) }, el("span", { "aria-hidden": "true" }, f.icon), ` ${f.name}`, on || main ? " ✓" : "");
  };
  function paintPicker() {
    const q = find.value.trim();
    if (q) {
      const hits = findFeatures(q);
      list.replaceChildren(
        ...(hits.length ? hits.map(option) : [el("p", { class: "sg-dim" }, "Nothing by that name. Pick “Something else” and say what it is.") , option(featureOf("else"))]),
      );
      return;
    }
    list.replaceChildren(...GROUPS.flatMap((g) => [el("h4", {}, g.name), ...g.list.map(option)]));
  }
  function openPicker(m) {
    if (!picker.hidden && mode === m) return closePicker();
    mode = m;
    picker.hidden = false;
    suggest.querySelector(".sg-add-more")?.setAttribute("aria-expanded", String(m === "more"));
    done.textContent = m === "main" ? "Cancel" : "Done";
    head.textContent = m === "main" ? "Where were you?" : "What else is it about?";
    paintPicker();
    find.focus({ preventScroll: true });
    picker.scrollIntoView({ block: "nearest" });
  }
  function closePicker() {
    picker.hidden = true;
    find.value = "";
    suggest.querySelector(".sg-add-more")?.setAttribute("aria-expanded", "false");
    suggest.querySelector(".sg-add-more")?.focus({ preventScroll: true });
  }
  const head = el("b", {}, "What else is it about?");
  const done = el("button", { type: "button", class: "sg-mini", "data-tip": "Back to your feedback", onclick: closePicker }, "Done");
  picker.append(el("div", { class: "sg-picker-top" }, head, done), find, list);

  // --- send ---
  const err = el("p", { class: "sg-err", role: "alert", hidden: "" });
  const send = el("button", { type: "submit", class: "sg-go", "data-tip": "Post it on the Support page, for everyone to see" }, "Send feedback");
  const form = el(
    "form",
    { class: "sg-form", onsubmit: submit },
    kinds,
    el("label", { class: "sg-lab", for: "sg-text" }, el("span", {}, "What's on your mind?"), left),
    area,
    el("h3", { class: "sg-lab" }, "What it's about"),
    chips,
    suggest,
    picker,
    err,
    el("p", { class: "sg-dim sg-public" }, "Everyone can read this on the Support page, so leave out anything private."),
    el("div", { class: "sg-acts" }, onBack ? el("button", { type: "button", class: "sg-mini", "data-tip": "Back to Sendy", onclick: onBack }, "← Ask Sendy") : el("a", { class: "sg-link", href: "/support", target: onBoard() ? null : "_blank", "data-tip": "Read everyone's feedback" }, "See all feedback"), send),
  );
  const fail = (m) => {
    err.hidden = !m;
    err.textContent = m ?? "";
  };
  async function submit(e) {
    e.preventDefault();
    if (S.busy) return;
    fail(null);
    if (area.value.trim().length < 3 && !S.more.some((s) => (s.note ?? "").trim().length > 2)) {
      fail("Write a few words first.");
      return area.focus();
    }
    S.busy = true;
    send.disabled = true;
    send.title = "Sending…";
    send.textContent = "Sending…";
    try {
      const r = await api("support", { kind: S.kind, text: area.value, device: deviceOf(), spots: [S.main, ...S.more].map((s) => ({ id: s.id, label: s.label, note: s.note ?? "" })) });
      keep.set(DRAFT, null, sessionStorage);
      dispatchEvent(new CustomEvent("support:posted", { detail: r.post }));
      sent(r.post);
      onSent?.(r.post);
    } catch (x) {
      fail(`${x.message}${x.nextAt ? ` (Your next one: ${until(x.nextAt)}.)` : ""}`);
      send.disabled = false;
      send.removeAttribute("title");
      send.textContent = "Send feedback";
    } finally {
      S.busy = false;
    }
  }
  function sent(post) {
    const n = post?.spots?.length ?? 1;
    const card = el(
      "div",
      { class: "sg-sent", tabindex: "-1" },
      el("div", { class: "sg-sent-ico", "aria-hidden": "true" }, "💚"),
      el("h3", {}, "Thank you!"),
      el("p", {}, `It's on the Support page now${n > 1 ? `, under ${n} features` : ""}. ${post?.guest ? `You're ${post.name} there. Sign up free and we can tell you when someone answers.` : "We'll ring your 🔔 when someone answers."}`),
      el("div", { class: "sg-acts" }, el("a", { class: "sg-go", href: `/support#c${post?.id ?? ""}`, target: onBoard() ? null : "_blank", "data-tip": "Your comment on the Support page" }, "See it")),
    );
    form.replaceWith(card);
    card.focus({ preventScroll: true });
    api_.el = card;
  }
  paintKinds();
  paintSpots();
  count();
  const api_ = { el: form, focus: () => area.focus({ preventScroll: true }) };
  return api_;
}
