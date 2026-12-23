// A guest of the public game (the title's "Explore as a guest"): no account at all, nothing saved and
// nothing counted against the new-account cap. They walk the 3D world and see everyone (the world socket
// takes them as an invisible guest who can't chat); anything that needs an account offers "Sign in with
// SendRH.com": the Send ID is the member's SendRH.com account (the owner, 2026-12-15), and the trip there makes
// a new member's account and brings them back to the page they left, in (gate/sendrh-connect.mjs). What they
// find on the way (shards, Glitchlings, stars: meta/fun/progress.js) stays in this browser, and their new Send
// ID is offered it once they're in (game/meta/carry.mjs). A game without SendRH.com set up (a practice chain on
// the game's own computer, a test server) keeps its own sign-up on the title.
import { C, NET } from "../chain.js";
import { ask, h } from "../ui.js";
import { guestWords } from "../meta/fun/guest-record.js";
import { go, here } from "../nav.js";
import { SIGN_UP, SIGN_UP_LABEL, SIGN_UP_TIP, guestLine } from "./guest-words.js";

/** A visitor exploring with no practice account. */
export const isGuest = () => Boolean(NET.visitor) && (!C.accounts[0] || /^0x0{40}$/i.test(C.accounts[0]));

/** The page to come back to from sendrh.com: a place (/<place>) or a game page (/<word>); the server checks it. */
function backHere() {
  const place = here()?.match(/^loc\/([a-z][a-zA-Z0-9]{0,23})/)?.[1];
  if (place) return place;
  const page = location.pathname.match(/^\/([a-z][a-zA-Z0-9]{0,23})\/?$/)?.[1];
  return page ?? null;
}
/** "Sign in with SendRH.com": off to sendrh.com (sign in, or make an account there) and back to this page (gate/sendrh-connect.mjs). */
export function signInSendrh(back) {
  markSendrh();
  const to = typeof back === "string" ? back : backHere(); // (a button's click event is not a page)
  location.assign(`/api/sendrh/connect${to ? `?back=${encodeURIComponent(to)}` : ""}`);
}
/** This browser has used its SendRH.com account here before: the sign-in page leads with "Sign in with SendRH". */
export const SENDRH_BEFORE = "sendrh.before";
function markSendrh() {
  try {
    localStorage.setItem(SENDRH_BEFORE, "1");
  } catch {}
}
export function usedSendrh() {
  try {
    return localStorage.getItem(SENDRH_BEFORE) === "1";
  } catch {
    return false;
  }
}

/** This browser's SendRH.com link ({ linked, username, sendNo, points, level, title }), read once a page. */
export const SENDRH = { me: null };
export async function loadSendrhMe() {
  if (!NET.sendrh) return null;
  SENDRH.me = await fetch("/api/sendrh/me").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (SENDRH.me?.linked) markSendrh();
  return SENDRH.me;
}

// (one way in, said one way: the words are engine/guest-words.js, the sign-up is signUp below)
export { SIGN_UP, SIGN_UP_LABEL, SIGN_UP_TIP, guestLine };

/** The way in: Sign in with SendRH.com; a game without it set up goes back to the title, straight into its own sign-up. */
export function signUp() {
  if (NET.sendrh) return signInSendrh();
  try {
    sessionStorage.removeItem("title.seen");
    sessionStorage.removeItem("title.guest");
    sessionStorage.setItem("title.signup", "1");
  } catch {}
  location.reload();
}

/** "Get a Send ID" for whoever asks: SendRH.com where it's set up (a guest, or an account made before, alike); else a guest to the title's sign-up, an account to the ID Office. */
export function getSendId() {
  if (NET.sendrh || isGuest()) signUp();
  else go("loc/idoffice/play");
}

/** For the sign-up screens: what this browser found as a guest, and that the new Send ID is offered it (null for nothing). */
export function carryNote() {
  const what = guestWords();
  return what ? h("p.title-note.title-carry", `🎒 You found ${what} as a guest in this browser. Once your Send ID is made, you'll be asked whether to bring them along.`) : null;
}

/** What a guest sees instead of a refusal when they try something that needs an account. */
export function guestPrompt() {
  const what = guestWords();
  // (a card that stays until it's answered: ui.js ask)
  ask(
    h(
      "span",
      `👀 ${guestLine("to do that")}${what ? ` Your ${what} can come with you.` : ""}`,
      h("button.btn.btn-sm.btn-primary", { type: "button", "data-tip": SIGN_UP_TIP, onclick: () => signUp() }, SIGN_UP_LABEL),
    ),
  );
}
