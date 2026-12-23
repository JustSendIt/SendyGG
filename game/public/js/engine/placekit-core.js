// The buildings' screen kit, the part with no page in it (engine/placekit.js draws with these; the tests read them
// straight: game/meta/test/placekit.test.mjs). Plain data in, plain data out.
import { guestLine } from "./guest-words.js";

/**
 * The one main action among a page's buttons, in document order: [{ main, big, glow, primary, enabled }] → its index,
 * or -1 when the page has nothing to press. The play layer's own word first (data-main), then the big verb of the
 * glowing station, then any big verb, then a lime button; a page whose main action can't be pressed yet still has
 * one (shown with its reason), so a disabled big verb counts last.
 */
export function pickMain(cands) {
  const order = [
    (c) => c.enabled && c.main,
    (c) => c.enabled && c.big && c.glow,
    (c) => c.enabled && c.big,
    (c) => c.enabled && c.primary && c.glow,
    (c) => c.enabled && c.primary,
    (c) => c.main,
    (c) => c.big && c.glow,
    (c) => c.big,
  ];
  for (const f of order) {
    const i = cands.findIndex(f);
    if (i >= 0) return i;
  }
  return -1;
}

/**
 * What changed between two readings of a page's numbers: [{ key, label, value }] before and after → [{ label, from,
 * to }] for the keys both hold whose value differs, in the page's order, at most `max`. A reading that only appeared
 * or only went is not a change of a number (the page drew a different thing), so it is left out.
 */
export function diffReadouts(before, after, max = 4) {
  const was = new Map(before.map((r) => [r.key, r]));
  const out = [];
  const seen = new Set();
  for (const r of after) {
    const b = was.get(r.key);
    if (!b || seen.has(r.key)) continue;
    seen.add(r.key);
    const from = tidy(b.value), to = tidy(r.value);
    if (from === to || !from || !to) continue;
    out.push({ key: r.key, label: tidy(r.label), from, to });
    if (out.length >= max) break;
  }
  return out;
}
const tidy = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

/** "SEND in your ledger 5,000 → 4,000" for a toast or a screen reader. */
export const changeLine = (c) => `${c.label}: ${c.from} → ${c.to}`;

/**
 * A failure's next step, in plain words: what happened to the player's coins, and where to go when there is somewhere
 * to go. err: { name, text, guard, mined (the chain mined the refusal), userFacing }; o: { place (this building's id), sent (how many
 * transactions of this action already went through) } → { say, label?, route? }.
 */
export function nextStepFor(err = {}, { place = null, sent = 0 } = {}) {
  const name = String(err.name ?? ""), text = String(err.text ?? "");
  // (a refusal the chain itself mined still cost the network's fee, and nothing else)
  const spent = sent > 0 ? `The step${sent === 1 ? "" : "s"} before it went through; this one was refused.` : err.mined ? "None of your coins moved (only the network fee)." : "Nothing was spent.";
  if (err.userFacing) return { say: "" }; // the page's own words already say what to change
  if (name === "LedgerInsufficientBalance" || /insufficient (balance|funds)/i.test(text)) {
    return place === "ledger"
      ? { say: `${spent} Get free SEND first, or move a smaller amount.` }
      : { say: `${spent} You need more in your ledger first.`, label: "Get SEND and ETH at the Ledger Bank", route: "loc/ledger/play" };
  }
  if (name === "ModulePaused") return { say: `${spent} The owner has paused this building for now: try again later.` };
  if (/^(NotContractOwner|NotPendingOwner)$/.test(name) || /NotOwner$|OnlyOwner/.test(name)) return { say: `${spent} That lever is the owner's alone. Everything else here is yours to use.` };
  if (/NotJoined|NoAccount|NotRegistered|NoSendId/i.test(name) || /needs? a Send ID|Send ID first|join first/i.test(text)) {
    return place === "idoffice" ? { say: `${spent} Get your Send ID at the front desk first.` } : { say: `${spent} This needs a Send ID.`, label: "Get a Send ID", route: "loc/idoffice/play" };
  }
  if (/ReadOnly|Sanction|Restricted/i.test(name)) return { say: `${spent} Your Send ID is read-only right now.`, label: "See why at the Moderators' Lodge", route: "loc/lodge/play" };
  if (err.guard) return { say: "" }; // the game server's own words (sign in, a budget): shown as they are
  if (name === "Panic" || name === "Unknown" || name === "Reverted") return { say: `${spent} Check the amounts and what you picked, then try again.` };
  return { say: spent };
}

/**
 * The Play tab's "now" line. s: { guest, free (place-purpose.js: a guest may do all of it), walletless, hasMain, mainLabel, mainEnabled, mainWhy, pay, broke (holds none
 * of the coin the main thing spends), to (the place to go instead), lacks ("sendling": plays as none, and this is for one), waiting (the building's own "ready" words) } →
 * { state, text, action } where action is "signup" | "wallet" | "ledger" | "adopt" | "jump" | "elsewhere" | null.
 */
export function nowLine(s) {
  if (s.guest && s.free) return { state: "read", text: "Open to everyone, guests too.", action: null };
  if (s.guest) return { state: "guest", text: guestLine("to do this"), action: "signup", read: !s.hasMain };
  if (s.to && !s.hasMain) return { state: "elsewhere", text: "Nothing for you to press here.", action: "elsewhere" };
  if (s.walletless && s.pay) return { state: "blocked", text: "This moves coins, so it needs your own wallet. You're signed in with email.", action: "wallet" };
  if (s.broke && s.pay) return { state: "blocked", text: `You hold no ${s.pay === "send" ? "SEND" : s.pay === "eth" ? "ETH" : "SEND or ETH"} in your ledger yet, and this spends it.`, action: "ledger" };
  if (s.lacks === "sendling") return { state: "blocked", text: "This is for your Sendling, and you don't have one yet.", action: "adopt" };
  if (!s.hasMain) return { state: "read", text: s.waiting || "Nothing to press here: it is all free to read.", action: null };
  if (!s.mainEnabled) return { state: "blocked", text: `Not yet: ${s.mainWhy || "the page below says what is missing"}.`.replace(/\.\.$/, "."), action: "jump" };
  return { state: "ready", text: s.waiting ? `Waiting for you: ${s.waiting}` : `You can do this now: ${s.mainLabel}`, action: "jump" };
}

/** A button's words without its leading pictures ("🔒Lock SEND" → "Lock SEND"). */
export const plainLabel = (s) => tidy(String(s ?? "").replace(/^[^\p{L}\p{N}]+/u, ""));

/** A place's cost line while its prices aren't on the card yet (a guest's): "SEND, at the price shown" is "SEND", "the
 * small fee shown" is "a small fee", and a line that is only the price shown is "" (nothing to say till it shows). */
export const costUnseen = (cost) => {
  const t = String(cost ?? "").replace(/, at the price (shown|on the listing)/, "").replace("the small fee shown", "a small fee");
  return /\bshown\b/.test(t) ? "" : t;
};
/**
 * The simple front's "do this first" (engine/front.js): what stands between this player and the building's main thing,
 * as one line and one button that goes there, or null when they can do it now (or it is the page's own button that says
 * why not). line: nowLine's; o: { to, nameOf(id), signUp (the sign-up button's words), look (a guest
 * sees what is here too: place-purpose.js) }.
 */
export function firstStep(line, { to = null, nameOf = () => null, signUp = "Sign up", look = false } = {}) {
  switch (line?.action) {
    case "signup":
      if (line.read) return null; // (nothing to press: a guest reads it as anyone does)
      return { action: "signup", text: look ? "Get your free Send ID to join in." : "First, get your free Send ID.", label: signUp };
    case "wallet":
      return { action: "wallet", text: "First, connect your wallet.", label: "Connect my wallet", tip: "Your own wallet signs the moves that spend coins" };
    case "ledger":
      return { action: "go", text: "First, get some free SEND.", label: "Get free SEND", tip: "The Ledger Bank gives free SEND once a day", route: "loc/ledger/play" };
    case "adopt":
      return { action: "go", text: "First, get your own Sendling. It's free.", label: "Go to the Hatchery", tip: "Open your free Toy Box and adopt one", route: "loc/sendling/play" };
    case "elsewhere":
      return to ? { action: "go", text: `You do this at ${nameOf(to) ?? "another building"}.`, label: `Go to ${nameOf(to) ?? "it"}`, tip: "Takes you there", route: `loc/${to}/play` } : null;
    default:
      return null;
  }
}

/** Whether a building's main thing touches coins (its card says they are practice money). p: a place-purpose.js entry. */
export const coinsHere = (p = {}) => Boolean(p.pay) || /\b(SEND|ETH|coins?|price|LP|interest|money)\b/.test(`${p.do ?? ""} ${p.cost ?? ""} ${p.gives ?? ""}`);
