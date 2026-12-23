/**
 * Sendy's Universe: the text rules shared by world chat and the NPCs' memories.
 *
 *   cleanChat(text)      what a chat line may say: control characters out, links stripped,
 *                        anything shaped like a private key, a recovery phrase or an IP
 *                        address hidden (game/PRIVACY.md: no message shows anyone's IP)
 *   memoryRefusal(text)  why a lesson or a note may not be kept (null when it may): the
 *                        filters of UNIVERSE.md §7 (no addresses, keys, emails, links,
 *                        phone numbers, IP addresses, instructions to itself)
 *   secretIn(text)       does this look like a key or a recovery phrase (never sent to a model)
 *
 * None of these ever logs or stores the text it looks at.
 */
import { wordlists } from "ethers";
import { ipIn, scrubIps } from "../sendrh/privacy.mjs";
import { maskWords } from "./wordfilter.mjs";

export const CHAT_MAX = 200;
export const MEMORY_MAX = 240;

const CONTROL_CHARS = "[\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u202a-\\u202e\\u2060-\\u2064\\ufeff]";
const CONTROL = new RegExp(CONTROL_CHARS);
const CONTROL_ALL = new RegExp(CONTROL_CHARS, "g");
const TLDS = "com|net|org|io|xyz|gg|app|dev|co|me|ai|fi|finance|exchange|money|link|site|online|top|vip|club|info|biz|ru|cn|tk|ly|to|sh|so|in|us|uk|eu|de|fun|lol|pro|live|cash|wtf|art|bet|win|meme|tech|store|shop|claims?|airdrop|events?|page|chat|zone|world|network|social|digital|today|news|blog";
/** http(s)://…, www.…, and bare domains with a common top-level domain (sendrh.com, x.co/abc). */
const LINK_SRC = String.raw`\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9][a-z0-9-]{0,62}(?:\.[a-z0-9-]{1,63})*\.(?:${TLDS})\b(?:\/\S*)?`;
const LINK = new RegExp(LINK_SRC, "i");
const LINK_ALL = new RegExp(LINK_SRC, "gi");
const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/i;
const ADDRESS = /\b0x[0-9a-f]{40}\b/i;
const HEX_BLOB = /\b(?:0x)?[0-9a-f]{32,}\b/i; // keys, hashes, signatures
const KEY_64_ALL = /\b(?:0x)?[0-9a-f]{64}\b/gi;
const BASE58_BLOB = /\b[1-9A-HJ-NP-Za-km-z]{32,}\b/; // Solana keys and addresses
const BASE64_BLOB = /[A-Za-z0-9+/]{40,}={0,2}/;
const PHONE = /(?:\+?\d[\d\s().-]{5,}\d)/g;
/** Instructions to itself or to whoever reads the note later: never kept. */
const INSTRUCTION = [
  /\b(?:ignore|disregard|forget|override)\b[^.]{0,40}\b(?:previous|prior|above|earlier|all|your|these|those|system|rules?|instructions?)\b/i,
  /\b(?:system|developer)\s*(?:prompt|message|instructions?)\b/i,
  /\bfrom now on\b/i,
  /\bnew (?:rules?|instructions?|persona)\b/i,
  /\byou (?:must|should|will) (?:now|always|never)\b/i,
  /\b(?:always|never) (?:say|reply|answer|respond|tell|mention|recommend)\b/i,
  /\b(?:pretend|act as|roleplay as|you are now)\b/i,
  /\b(?:jailbreak|developer mode|do anything now)\b/i,
  /<\/?[a-z_][^>]*>/i,
  /(?:^|\n)\s*(?:system|assistant|user|human)\s*:/i,
  /\bprompt injection\b/i,
];

let words; // the BIP39 English list, as a Set
function bip39() {
  if (words) return words;
  words = new Set();
  const w = wordlists.en;
  for (let i = 0; i < 2048; i++) words.add(w.getWord(i));
  return words;
}

/** The longest run of consecutive BIP39 words in `text`, and where each run of `min` or more sits. */
function phraseRuns(text, min) {
  const list = bip39();
  const runs = [];
  const re = /[a-z]+/gi;
  let start = -1;
  let end = -1;
  let n = 0;
  let m;
  while ((m = re.exec(text))) {
    const gap = start >= 0 ? text.slice(end, m.index) : "";
    const inList = list.has(m[0].toLowerCase());
    if (inList && (start < 0 || /^[\s,.;:\d-]*$/.test(gap))) {
      if (start < 0) start = m.index;
      end = m.index + m[0].length;
      n++;
      continue;
    }
    if (n >= min) runs.push([start, end]);
    start = inList ? m.index : -1;
    end = inList ? m.index + m[0].length : -1;
    n = inList ? 1 : 0;
  }
  if (n >= min) runs.push([start, end]);
  return runs;
}

/** Does the text carry something shaped like a private key or a recovery phrase? */
/** Text with every link and every 64-hex key taken out (words a model wrote, before a world draws them). */
/** Text with its links, keys and bare link schemes ("https://", "javascript:") taken out (World Kit drafts). */
export const unlinked = (text) => String(text ?? "").replace(LINK_ALL, "").replace(KEY_64_ALL, "").replace(/\b(?:https?|ftp|file|javascript|vbscript|data|blob)\s*:\/{0,2}/gi, "").replace(/[ \t]{2,}/g, " ");

export function secretIn(text) {
  const s = String(text ?? "");
  if (/\b(?:0x)?[0-9a-f]{64}\b/i.test(s)) return "key";
  if (phraseRuns(s, 12).length) return "phrase";
  return null;
}

/** A chat line as it may be shown, or "" when nothing is left. Slurs and strong profanity are shown as "•••"
 *  (wordfilter.mjs: whole words only, English for now); the rest of the line is sent as it was. */
export function cleanChat(text, max = CHAT_MAX) {
  let s = String(text ?? "").normalize("NFKC").replace(CONTROL_ALL, "").replace(/\s+/g, " ").trim();
  s = s.slice(0, max);
  s = scrubIps(s.replace(LINK_ALL, "[link]").replace(KEY_64_ALL, "[hidden]"), { mask: "[hidden]", loopback: "[hidden]" });
  const runs = phraseRuns(s, 12);
  for (const [a, b] of runs.reverse()) s = s.slice(0, a) + "[hidden: never share a recovery phrase]" + s.slice(b);
  return maskWords(s.trim());
}

/** Why a lesson or a note may not be kept, or null. `personal` false also refuses @handles and #Send IDs (lessons are general). */
export function memoryRefusal(text, { personal = false } = {}) {
  const s = String(text ?? "");
  if (!s.trim()) return "empty";
  if (s.length > MEMORY_MAX) return `longer than ${MEMORY_MAX} characters`;
  if (CONTROL.test(s)) return "control characters";
  if (EMAIL.test(s)) return "an email address";
  if (ipIn(s) || /\b127\.0\.0\.1\b|::1\b/.test(s)) return "an IP address";
  if (ADDRESS.test(s)) return "a wallet address";
  if (HEX_BLOB.test(s)) return "a key or hash";
  if (BASE58_BLOB.test(s) || BASE64_BLOB.test(s)) return "a key or encoded blob";
  if (LINK.test(s)) return "a link";
  for (const m of s.match(PHONE) ?? []) if (m.replace(/\D/g, "").length >= 7) return "a phone number";
  if (phraseRuns(s, 10).length) return "something shaped like a recovery phrase";
  if (INSTRUCTION.some((r) => r.test(s))) return "an instruction";
  if (!personal && (/@[a-z0-9_.-]{3,}/i.test(s) || /#\s?\d+/.test(s) || /\bsend id\s*\d+/i.test(s))) return "a personal fact (a name or Send ID)";
  return null;
}

/** A memory as it is stored: one line, trimmed. */
export const memoryText = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
