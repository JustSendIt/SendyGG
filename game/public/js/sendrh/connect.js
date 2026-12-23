// "Connect your SendRH.com account" for someone who already plays (owner, 2026-11-03: "If someone already has an
// account made without using their Send ID, allow them to connect their SendRH account easily in the send ID office
// and on the user's profile"). The flow is the title's "Sign in with SendRH.com" (gate/sendrh-connect.mjs): off to
// sendrh.com, Allow, and back. For a practice account that already has a Send ID the server links THAT account (it is
// never swapped for another, and a SendRH.com account already connected elsewhere is refused with a clear answer),
// and the page comes back to the place it left (?back=<place> → /<place>).
//
// Shown only on the public game with Sign in with SendRH.com set up (/api/config sendrhConnect), to a visitor with a
// practice account (one made before SendRH.com was the way in: connecting makes its Send ID if it has none); a guest gets
// the sign-in button instead. One Send ID, SendRH.com's (the owner, 2026-12-15), and "keep existing players progress when
// they connect their SendRH account": when the member's SendRH.com account already plays on another practice account,
// they may move it here (moveOffer), keeping this one's progress.
import { NET } from "../net.js";
import { api } from "../chain.js";
import { here } from "../nav.js";
import { clear, h, toast } from "../ui.js";
import { SENDRH, isGuest, loadSendrhMe } from "../engine/guest.js";
import { rhRefresh } from "./rh.js";
import { walletButton } from "./wallet.js";
import { fmtN as fmt } from "../engine/fmt.js";

/** May this player connect (or refresh) a SendRH.com account here? */
export const canConnect = () => Boolean(NET.sendrh && NET.visitor && !isGuest());
/** The place the page is on (/<place>), to come back to. */
const herePlace = () => here()?.match(/^loc\/([a-z][a-zA-Z0-9]{0,23})/)?.[1] ?? "idoffice";
/**
 * Off to sendrh.com and back to `back` (a place id). `live`: "Reconnect to keep it live": SendRH.com shows its boxes again
 * (prompt=consent), so a member who left "Stay up to date" unticked can tick it (gate/sendrh-connect.mjs start).
 * `only: "verified"`: one box and nothing else, whether their wallet passed the holder check there (js/kit/verify.js).
 */
export function connectSendrh(back = herePlace(), { live = false, only = null } = {}) {
  location.assign(`/api/sendrh/connect?back=${encodeURIComponent(back)}${live ? "&live=1" : ""}${only ? `&only=${only}` : ""}`);
}

/**
 * What each answer of the trip to sendrh.com means, in the page's own words (gate/sendrh-connect.mjs OUTCOMES). The
 * address carries a code only: any other words in it (an old link's ?why=) are never shown.
 */
export const OUTCOME_TEXT = {
  ok: "✓ Connected with SendRH.com.",
  cancelled: "Canceled at SendRH.com: nothing was shared and nothing changed.",
  expired: "That sign-in had expired or didn't start here: try again.",
  busy: "The game or SendRH.com didn't answer just now: nothing changed. Try again in a minute.",
  taken: "Your SendRH.com account already plays here on another account. Nothing changed yet.",
  "taken-other": "This Send ID is already connected to a different SendRH.com account. Nothing changed.",
  unticked: "The box on SendRH.com wasn't ticked, so the game can't tell yet.",
  full: "The practice world can't take more new players today: nothing changed. Try again tomorrow.",
  error: "Connecting with SendRH.com didn't finish: nothing changed. Try again.",
};
export const outcomeText = (code) => OUTCOME_TEXT[code] ?? OUTCOME_TEXT.error;
/**
 * What the last trip to sendrh.com said: the sendrh_outcome cookie the way back set (gate/sendrh-connect.mjs), or an
 * old link's ?sendrh=<code>. Read once: the cookie is cleared, and the old query taken off the address (with any ?why=).
 */
let outcome;
let refreshed = false;
export function takeOutcome() {
  if (outcome !== undefined) return outcome;
  outcome = null;
  try {
    const cookie = /(?:^|;\s*)sendrh_outcome=([a-z-]+)/.exec(document.cookie)?.[1];
    if (cookie) document.cookie = `sendrh_outcome=; Path=/; Max-Age=0; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
    const q = new URLSearchParams(location.search);
    const s = cookie ?? q.get("sendrh");
    if (q.has("sendrh") || q.has("why")) {
      q.delete("sendrh");
      q.delete("why");
      history.replaceState(history.state, "", location.pathname + (q.toString() ? "?" + q : "") + location.hash);
    }
    if (s) outcome = { s: Object.hasOwn(OUTCOME_TEXT, s) ? s : "error" };
  } catch {}
  return outcome;
}
/** The title said it already: the Send ID Office's card doesn't say it again. */
export const forgetOutcome = () => void (outcome = null);

const when = (ms) => (ms ? new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");

/**
 * The connect card: "🔗 Connect your SendRH.com account" (what it shares, what changes), or once connected
 * "✓ Connected: sendrh.com #N" with the numbers, when they were last refreshed, and Refresh (the same trip).
 * `compact`: one line for a profile card or the account sheet.
 */
export function connectCard({ compact = false, back } = {}) {
  const box = h(`div.rh-connect${compact ? ".is-compact" : ""}`, { "aria-live": "polite" });
  if (!canConnect()) return box;
  const go = (label, tip, cls = "btn-primary") => h(`button.btn.${cls}.btn-sm.rh-connect-go`, { type: "button", "data-tip": tip, onclick: () => connectSendrh(back) }, label);
  const draw = async () => {
    const me = SENDRH.me ?? (await loadSendrhMe().catch(() => null));
    const said = takeOutcome();
    const note = said ? h(`p.rh-connect-note${said.s === "ok" ? ".good" : said.s === "cancelled" ? "" : ".bad"}`, outcomeText(said.s)) : null;
    if (me?.linked) {
      clear(
        box,
        h(
          "div.rh-connect-head",
          h("span.chip.green.rh-connect-badge", { "data-tip": "Your Send ID is your SendRH.com account: one account on both" }, `✓ Connected${me.sendNo ? `: Send ID #${me.sendNo}` : " with SendRH.com"}`),
          compact ? null : me.username ? h("b", `@${me.username}`) : null,
        ),
        compact
          ? null
          : h(
              "div.row.rh-connect-nums",
              h("span.chip", { "data-tip": me.live ? "Your Send Power on SendRH.com: the only Send Power the game shows, read again every 10 minutes while you play" : "Your Send Power on SendRH.com as of your last sign-in there: reconnect to keep it live" }, `⚡ ${fmt(me.points)} Send Power`),
              h("span.chip", { "data-tip": "Your level on SendRH.com (your level here is your Sendy Universe XP's)" }, `SendRH.com Lv ${me.level ?? 0}${me.title ? ` · ${me.title}` : ""}`),
            ),
        h("small.dim", me.live ? `Kept up to date from SendRH.com · last read ${when(me.liveAt ?? me.seenAt)}.` : `As of ${when(me.liveAt ?? me.seenAt)}: the game isn't keeping it up to date yet.`),
        me.live
          ? go("↻ Refresh", "Reads your @handle, Send ID and Send Power from SendRH.com again (a quick trip there and back)", "btn-ghost")
          : h("button.btn.btn-primary.btn-sm.rh-connect-go", { type: "button", "data-tip": "A quick trip to SendRH.com: tick \"Stay up to date\" and the game keeps your Send Power current while you play", onclick: () => connectSendrh(back, { live: true }) }, "↻ Reconnect to keep it live"),
        note,
      );
      return;
    }
    clear(
      box,
      compact ? null : h("b.rh-connect-title", "🔗 Your SendRH.com account"),
      h(
        "p.rh-connect-what",
        compact
          ? "Your Send ID is your SendRH.com account: connect it, and everything you have here stays yours."
          : "Your Send ID is your SendRH.com account. Connect it and this account takes your SendRH.com @handle, Send ID and Send Power (earned on SendRH.com only, kept up to date while you play). Nothing else changes: your level and everything you have here stay yours.",
      ),
      go("🔗 Connect your SendRH.com account", "Sign in at SendRH.com (or make an account there, free) and press Allow (tick \"Stay up to date\" to keep your Send Power live): this account is connected to it, with everything you have here"),
      // or the wallet the SendRH.com account was made with signs here (sendrh/wallet.js): no trip there
      walletButton({ back, cls: "btn-ghost.btn-sm", tell: (n) => (box.querySelector(".rh-connect-note")?.remove(), box.append(n)) }),
      note,
      said?.s === "taken" ? moveOffer() : null,
    );
  };
  draw().then(() => {
    // just connected: the Send ID's handle may have changed, so read it again, once (a redraw on that change must not ask again)
    if (takeOutcome()?.s === "ok" && !refreshed) {
      refreshed = true;
      rhRefresh().catch(() => {});
    }
  });
  box.redraw = draw;
  return box;
}

/**
 * "Connect" found the member's SendRH.com account playing on another practice account: the choice to move it to THIS
 * one (gate/sendrh-connect.mjs move), which keeps this account's Send ID and progress; the other plays on without it.
 * Empty when there's nothing to move (the choice lasts 10 minutes).
 */
export function moveOffer({ onDone = () => location.reload() } = {}) {
  const box = h("div.rh-callout.rh-move", { "aria-live": "polite" });
  fetch("/api/sendrh/move", { credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : null))
    .then((m) => {
      if (!m) return;
      const here = m.here?.handle ? `@${m.here.handle}` : "this account";
      const there = m.there?.handle ? `@${m.there.handle}` : "another account";
      const err = h("p.rh-err", { role: "alert" });
      const go = h(
        "button.btn.btn-primary.btn-sm",
        {
          type: "button",
          "data-tip": `${here} becomes your SendRH.com account here, with everything it has. ${there} stays as it is, without SendRH.com${m.there?.handle ? ` (as @${m.there.handle.slice(0, 20)}-old)` : ""}.`,
          onclick: async () => {
            go.disabled = true;
            clear(err);
            try {
              await api("/api/sendrh/move", {});
              toast("✓ Connected: this account is your SendRH.com account now.", { kind: "good" });
              onDone();
            } catch (e) {
              clear(err, String(e?.message ?? e));
              go.disabled = false;
            }
          },
        },
        `🔗 Use ${here} as my SendRH.com account`,
      );
      clear(box, h("p", `Your SendRH.com account plays here as ${there}. Make ${here} your SendRH.com account instead? It keeps all its progress, and ${there} stays as it is.`), h("div.row", go, h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Nothing changes: keep playing this account as it is", onclick: () => box.remove() }, "Keep things as they are")), err);
    })
    .catch(() => {});
  return box;
}

/** The "✓ Send ID #N" badges of some Send IDs (other people's profiles): Map(id → badge | null), cached a minute. */
const BADGES = new Map(); // id -> { at, badge }
export async function badgesOf(ids) {
  const want = [...new Set(ids.map(Number))].filter((n) => n > 0 && !(BADGES.get(n)?.at > Date.now() - 60_000));
  // 50 a request (the route's most): a hall's roster or a board asks for more
  for (let i = 0; NET.sendrh && i < want.length; i += 50) {
    const part = want.slice(i, i + 50);
    const r = await fetch(`/api/sendrh/badges?accounts=${part.join(",")}`, { credentials: "same-origin" }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    for (const n of part) BADGES.set(n, { at: Date.now(), badge: r?.badges?.[n] ?? null });
  }
  return new Map(ids.map((n) => [Number(n), BADGES.get(Number(n))?.badge ?? null]));
}
/** A read-only badge chip (null when the account isn't connected). */
export const badgeChip = (b) => (b ? h("span.chip.green.rh-connect-badge", { "data-tip": `Signed in with SendRH.com${b.sendNo ? `: Send ID #${b.sendNo}` : ""}. ${fmt(b.points)} Send Power, earned on SendRH.com${b.live ? " (kept up to date)" : ""}` }, `✓${b.sendNo ? ` Send ID #${b.sendNo}` : " SendRH.com"} · ⚡ ${fmt(b.points)}`) : null);
