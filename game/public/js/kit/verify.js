// Making a world of your own is for verified SendRH.com members (owner, 2026-12-13). The server decides
// (game/meta/kitworlds.mjs `standing`, game/gate/sendrh-connect.mjs verifiedOf); this is what everyone else sees where
// "make a world" would be: one short line and one button, the next thing to do from wherever they stand.
//
//   guest    no Send ID here            sign in with SendRH.com (a Send ID comes with it)
//   connect  no SendRH.com account      connect it
//   share    the game was never told    one box to tick on SendRH.com, and back
//   verify   SendRH.com says not yet    to SendRH.com's page to verify; back here, "I've verified" asks it again
//   later    nobody can say now         try again (never "you're not verified")
import { NET } from "../net.js";
import { go } from "../nav.js";
import { connectSendrh } from "../sendrh/connect.js";
import { linkOf } from "../sendrh/directory.js";
import { el } from "./ui.js";

const LINE = "Verify your SendRH account to build your own world.";
let went = false; // (off to SendRH.com's own page from here: the button is then the way on)

/** What's next for `standing`: { line, label, hint?, href? (a page on SendRH.com) | run }. */
function stepOf(standing, again) {
  if (standing === "guest" && !NET.sendrh) return { line: "Get a Send ID to build your own world.", label: "Get a Send ID", run: () => go("loc/idoffice") };
  if (standing === "guest") return { line: LINE, label: "Sign in with SendRH", run: () => connectSendrh("worlds") };
  if (standing === "connect") return { line: LINE, label: "Connect SendRH", run: () => connectSendrh("worlds") };
  if (standing === "share") return { line: LINE, hint: "On SendRH, tick the one box and press Allow.", label: "Check with SendRH", run: () => connectSendrh("worlds", { only: "verified", live: true }) };
  if (standing === "verify" && went) return { line: "Verified on SendRH? Come and build.", label: "I've verified", run: () => connectSendrh("worlds", { only: "verified" }) };
  if (standing === "verify") return { line: LINE, label: "Verify on SendRH ↗", href: () => linkOf("verify") };
  return { line: "SendRH didn't answer just now. Try again in a moment.", label: "Try again", run: again };
}

/** The line and its button, for a card or a sheet. `again()`: ask once more; `btn`: the host's own button classes. */
export function verifyStep(standing, again = () => {}, { btn = ".kit-btn.is-primary" } = {}) {
  const box = el("div.kit-verify");
  box.setAttribute("aria-live", "polite");
  const draw = () => {
    const s = stepOf(standing, again);
    const b = el(`${s.href ? "a" : "button"}${btn}`, s.label);
    if (s.href) {
      b.href = "https://sendrh.com/profile";
      b.target = "_blank";
      b.rel = "noopener noreferrer";
      s.href().then((h) => (b.href = h)).catch(() => {});
      b.addEventListener("click", () => setTimeout(() => ((went = true), draw()), 400)); // (its tab is open: here, the way on)
    } else {
      b.type = "button";
      b.onclick = s.run;
    }
    box.replaceChildren(el("p.kit-verify-line", s.line), el("div.kit-wcard-buttons", null, [b]), ...(s.hint ? [el("small.kit-verify-hint", s.hint)] : []));
  };
  draw();
  return box;
}
