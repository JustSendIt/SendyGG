// An error with a way forward (the interface audit, 2026-12-08: "Errors that offer no way forward"): what happened in
// plain words, a "Try again" button, a way out, and the raw message folded under "Details" for whoever is asked to help.
import { h } from "../ui.js";

/** The way out every error can offer: the launch pad (a page load, so it works when the page itself is what broke). */
export const TO_PAD = { href: "/", label: "🚀 Launch pad", tip: "Back to the launch pad" };

/**
 * @param {string} title   what happened ("This place hit an error")
 * @param {string} line    one plain sentence: what it means for the player
 * @param {object} [o]
 * @param {*}        [o.detail]    the raw message, kept under "Details"
 * @param {Function} [o.retry]     "Try again" does this
 * @param {string}   [o.retryTip]
 * @param {object}   [o.out]       a way out: { href, label, tip } (TO_PAD)
 */
export function errorBox(title, line, { detail = null, retry = null, retryTip = "Try that again", out = null } = {}) {
  return h(
    "div.msg.bust.oops",
    { role: "alert" },
    h("h4", title),
    h("p", line),
    retry || out
      ? h(
          "div.row.wrap.oops-row",
          retry ? h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": retryTip, onclick: retry }, "↻ Try again") : null,
          out ? h("a.btn.btn-ghost.btn-sm", { href: out.href, "data-tip": out.tip }, out.label) : null,
        )
      : null,
    detail ? h("details.oops-detail", h("summary", "Details"), h("code", String(detail))) : null,
  );
}
