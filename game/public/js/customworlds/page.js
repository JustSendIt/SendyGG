// "Want your own world?" (/customworlds, public/sendworlds/index.html): the short form. It goes to the owner's own list
// on the server (game/meta/worldrequests.mjs), encrypted, and no page shows it to anyone. Nothing is ordered or paid.
import { api, el, say } from "../support/kit.js";
import { mountSupport } from "../support/widget.js";
import { BUDGETS, LIMITS } from "./fields.js";

mountSupport();

// the video on top: silent, and it starts by itself only where nobody asked for less motion or less data
const film = document.querySelector("#film");
const pause = document.querySelector("#film-pause");
const face = () => (pause.textContent = film.paused ? "Play" : "Pause");
for (const e of ["play", "pause"]) film.addEventListener(e, face);
pause.addEventListener("click", () => (film.paused ? film.play().catch(() => {}) : film.pause()));
// its song: never without a tap, and then from the film's first beat
const sound = document.querySelector("#film-sound");
const songFace = () => {
  sound.textContent = film.muted ? "Sound on" : "Sound off";
  sound.dataset.tip = film.muted ? "Play the video from the start, with its song" : "Turn the song off; the video keeps playing";
};
film.addEventListener("volumechange", songFace);
sound.addEventListener("click", () => {
  film.muted = !film.muted;
  if (film.muted) return;
  film.currentTime = 0;
  film.play().catch(() => {});
});
if (!matchMedia("(prefers-reduced-motion: reduce)").matches && !navigator.connection?.saveData) film.play().catch(() => {});

const root = document.querySelector("#form");

const field = (id, label, box, hint = null) => el("div", { class: "cw-field" }, el("label", { class: "sg-lab", for: id }, label), box, hint ? el("p", { class: "sg-dim", id: `${id}-hint` }, hint) : null);
const community = el("input", { class: "sg-q", id: "cw-community", name: "community", type: "text", maxlength: String(LIMITS.community), autocomplete: "organization", required: true });
const contact = el("input", { class: "sg-q", id: "cw-contact", name: "contact", type: "text", maxlength: String(LIMITS.contact), autocomplete: "email", autocapitalize: "none", spellcheck: "false", required: true, "aria-describedby": "cw-contact-hint" });
const idea = el("textarea", { class: "sg-text", id: "cw-idea", name: "idea", rows: "4", maxlength: String(LIMITS.idea), required: true });
const budget = el("select", { class: "sg-q", id: "cw-budget", name: "budget", required: true }, el("option", { value: "", disabled: true, selected: true }, "Pick one"), ...BUDGETS.map((b) => el("option", { value: b.id }, b.name)));
// (a box for the machines that fill in everything: people never see it or reach it)
const trap = el("input", { name: "website", type: "text", tabindex: "-1", autocomplete: "off" });
const err = el("p", { class: "sg-err", role: "alert", hidden: "" });
const send = el("button", { class: "sg-go", type: "submit" }, "Send it");
const boxes = { community, contact, idea, budget };

const form = el(
  "form",
  { class: "cw-form", novalidate: true, onsubmit: submit },
  field("cw-community", "Your community or brand", community),
  field("cw-contact", "How can we reach you?", contact, "An email, or your name on X, Telegram or Discord."),
  field("cw-idea", "What would your world be like?", idea),
  field("cw-budget", "Your budget, in US dollars", budget),
  el("div", { class: "cw-trap", "aria-hidden": "true" }, trap),
  err,
  el("div", { class: "cw-send" }, send, el("p", { class: "sg-dim" }, "We use this only to write back to you. It's encrypted, never shown on the site, and deleted after 6 months.")),
);
root.replaceChildren(form);

function refuse(message, at = null) {
  for (const b of Object.values(boxes)) b.removeAttribute("aria-invalid");
  err.textContent = message;
  err.hidden = false;
  const box = boxes[at];
  if (box) box.setAttribute("aria-invalid", "true"), box.focus();
}

async function submit(e) {
  e.preventDefault();
  if (send.disabled) return;
  const b = { community: community.value.trim(), contact: contact.value.trim(), idea: idea.value.trim(), budget: budget.value };
  if (!b.community) return refuse("Tell us your community's or brand's name.", "community");
  if (!b.contact) return refuse("Tell us how to reach you.", "contact");
  if (!b.idea) return refuse("Say a little about the world you'd like.", "idea");
  if (!b.budget) return refuse("Pick a budget. \"Not sure yet\" is fine.", "budget");
  err.hidden = true;
  send.disabled = true;
  send.textContent = "Sending…";
  try {
    await api("worldrequest", { ...b, website: trap.value });
    const done = el("div", { class: "cw-done", tabindex: "-1" }, el("h3", {}, "Got it, thank you!"), el("p", {}, "You're on our list. Orders aren't open yet, so there's nothing to pay."), el("a", { class: "sg-go", href: "/world" }, "Explore Sendy Universe"));
    root.replaceChildren(done);
    done.focus();
    done.scrollIntoView({ block: "center" });
    say("Got it, thank you. You're on our list.");
  } catch (x) {
    refuse(x.message, x.field);
  } finally {
    send.disabled = false;
    send.textContent = "Send it";
  }
}
