/**
 * What the game never shows or writes about a person (game/PRIVACY.md): IP addresses, emails, keys,
 * cookies and tokens, taken out of text before it reaches a log, a chat line, an NPC's prompt or memory.
 *
 *   ipIn(text)          does the text hold an IP address (v4, or v6 with :: or five colons or more)
 *   scrubIps(text)      every IP address replaced (`loopback` for 127.0.0.1 and ::1, or kept)
 *   scrubLine(text)     a log line with IPs (but loopback), emails, cookie values, bare hex secrets,
 *                       API keys and bearer tokens taken out
 *   installLogScrub()   every console.log / info / warn / error / debug of this process goes
 *                       through scrubLine (server.mjs calls it first thing)
 *
 * The code never logs chat, words, notes, questions or keys in the first place; this is the belt to
 * those braces, for anything a library or an error message carries.
 */
import { format } from "node:util";

const V4 = String.raw`(?<![\w.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?!\w|\.\d)`;
const V6 = String.raw`(?<![\w:.])(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?![\w:])`;
const V4_ALL = () => new RegExp(V4, "g");
const V6_ALL = () => new RegExp(V6, "gi");
const LOOPBACK = new Set(["127.0.0.1", "0.0.0.0", "::1", "::"]);
/** A v6 candidate that really is an address (not a clock time like 19:39:01): a :: or five colons or more. */
const isV6 = (m) => /[0-9a-f]/i.test(m) && (m.includes("::") || m.split(":").length >= 6);

export function ipIn(text) {
  const s = String(text ?? "");
  for (const m of s.match(V4_ALL()) ?? []) if (!LOOPBACK.has(m)) return true;
  for (const m of s.match(V6_ALL()) ?? []) if (isV6(m) && !LOOPBACK.has(m.toLowerCase())) return true;
  return false;
}

/** Every IP address in `text` replaced by `mask`; loopback becomes `loopback` (keep it with loopback: null). */
export function scrubIps(text, { mask = "[ip]", loopback = null } = {}) {
  const swap = (m) => (LOOPBACK.has(m.toLowerCase()) ? (loopback ?? m) : mask);
  return String(text ?? "")
    .replace(V4_ALL(), swap)
    .replace(V6_ALL(), (m) => (isV6(m) ? swap(m) : m));
}

const EMAIL_ALL = /[^\s@<>()"'`,;:]+@[^\s@<>()"'`,;:]+\.[a-z]{2,}/gi;
const COOKIE_ALL = /\b(rh_(?:pre_)?(?:local|testnet)|forge_visitor)=[^;\s"']+/g;
const BARE_HEX_ALL = /(?<![0-9a-fx])[0-9a-f]{32,}(?![0-9a-f])/gi; // session tokens, cookies, keys without 0x (tx hashes keep their 0x)
const API_KEY_ALL = /\b(?:sk-ant-[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9]{20,})/g;
const BEARER_ALL = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi;

/** One log line, safe to keep. */
export function scrubLine(text) {
  return scrubIps(text)
    .replace(EMAIL_ALL, "[email]")
    .replace(COOKIE_ALL, "$1=[hidden]")
    .replace(API_KEY_ALL, "[key]")
    .replace(BEARER_ALL, "$1 [hidden]")
    .replace(BARE_HEX_ALL, "[hidden]");
}

let installed = false;
/**
 * Routes this process's console through scrubLine (once). A crash's own report goes through it too:
 * an uncaught error is printed scrubbed, and the process still ends with code 1, as Node's own would.
 */
export function installLogScrub(c = console, proc = process) {
  if (installed) return;
  installed = true;
  for (const name of ["log", "info", "warn", "error", "debug"]) {
    const orig = c[name].bind(c);
    c[name] = (...args) => orig(scrubLine(format(...args)));
  }
  proc.on("uncaughtException", (e) => {
    c.error(e);
    proc.exit(1);
  });
}
