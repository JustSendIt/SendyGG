// Which functions of the world's facets only the diamond's owner may call:
// those guarded by the `onlyOwner` modifier (libraries/Guarded.sol) or that
// call `LibDiamond.enforceIsContractOwner()` themselves (the core's cut and
// ownership facets). Read from the Solidity sources under contracts/, with
// the function list of each facet from its compiled ABI.
//   node game/tools/owner-fns.mjs           writes game/public/js/owner-fns.json
//   node game/tools/owner-fns.mjs --check   exits 1 when the file is out of date
// A name counts as owner-only when every overload of it is guarded. Functions
// that let the owner OR someone else in (a bounty's creator, a notifier, a
// keeper) are not owner-only.
//
// Send Town's role-gated functions (contracts/sendrh/) are listed beside them,
// by the guard their body (or a private helper it calls) opens with:
//   moderator  LibRhAccounts.requireModerator(), or a body (or private helper) that opens with the owner-or-moderator
//              guard `if (msg.sender != LibDiamond.contractOwner() && !LibRhAccounts.isModerator(msg.sender)) revert …`
//              (either order; SendlingAdminFacet's name clear and lift, R30): owner-only for a player without the role.
//              The same test further down (PartyFacet's community host, inside a branch) gates one path, not the
//              function, so it doesn't count.
//   operator   LibRhAccounts.requireOperator() (or operator-or-owner): the game server's
//   selfOnly   requireSelfCall() / msg.sender != address(this): the diamond's calls to itself
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.join(ROOT, "game/public/js/owner-fns.json");

// --- Send Town's roles: the guard in the body, or in a private helper of the same contract it calls
const OWNER = String.raw`msg\.sender\s*!=\s*LibDiamond\s*\.\s*contractOwner\s*\(\s*\)`;
const NOT_MODERATOR = String.raw`!\s*LibRhAccounts\s*\.\s*isModerator\s*\(\s*msg\.sender\s*\)`;
export const ROLE = {
  moderator: new RegExp(
    String.raw`\bLibRhAccounts\s*\.\s*requireModerator\s*\(` +
      String.raw`|(?:^|\n)\s*\{\s*if\s*\(\s*(?:${OWNER}\s*&&\s*${NOT_MODERATOR}|${NOT_MODERATOR}\s*&&\s*${OWNER})\s*\)\s*\{?\s*revert\b`,
  ),
  operator: /\bLibRhAccounts\s*\.\s*requireOperator\s*\(|!\s*LibRhAccounts\s*\.\s*isOperator\s*\(\s*msg\.sender\s*\)\s*&&\s*msg\.sender\s*!=\s*LibDiamond\s*\.\s*contractOwner\s*\(\s*\)/,
  selfOnly: /\brequireSelfCall\s*\(|if\s*\(\s*msg\.sender\s*!=\s*address\s*\(\s*this\s*\)\s*\)\s*revert/,
};
/** The role a guard's text (a function's body and its private helpers' bodies, comments stripped) opens, or null. */
export const roleOf = (text) => Object.keys(ROLE).find((role) => ROLE[role].test(text)) ?? null;

// --- the sources: every contract's body, its bases and its functions
/** Drops comments, keeping strings (a "//" inside a string is not a comment). */
export function stripComments(src) {
  let out = "";
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'") {
      out += c;
      for (i++; i < src.length && src[i] !== c; i++) {
        if (src[i] === "\\") out += src[i++];
        out += src[i];
      }
      out += c;
    } else if (c === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && src[i + 1] === "*") {
      i = src.indexOf("*/", i + 2);
      if (i < 0) break;
      i++;
    } else out += c;
  }
  return out;
}
/** The index just past the brace that closes the one at `open`. */
function closeOf(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return i + 1;
  }
  return text.length;
}

function main() {
  const world = JSON.parse(fs.readFileSync(path.join(ROOT, "lib/world.json"), "utf8"));

  // --- the compiled ABIs: function names, and which source file declares each contract
  const artifacts = new Map();
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".json") && !e.name.endsWith(".dbg.json") && path.basename(dir) === e.name.replace(/\.json$/, ".sol")) artifacts.set(e.name.replace(/\.json$/, ""), p);
    }
  })(path.join(ROOT, "artifacts/contracts"));
  const artifactOf = (name) => {
    const p = artifacts.get(name);
    if (!p) throw new Error(`no artifact for ${name} (run npx hardhat build)`);
    return JSON.parse(fs.readFileSync(p, "utf8"));
  };

  const contracts = new Map(); // name -> { bases: [names], fns: [{ name, header, body }] }
  const sources = new Set();
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".sol")) sources.add(p);
    }
  })(path.join(ROOT, "contracts"));
  for (const file of sources) {
    const text = stripComments(fs.readFileSync(file, "utf8"));
    const re = /\b(?:abstract\s+)?(contract|library|interface)\s+(\w+)([^{]*)\{/g;
    let m;
    while ((m = re.exec(text))) {
      const open = m.index + m[0].length - 1;
      const end = closeOf(text, open);
      const body = text.slice(open + 1, end - 1);
      const bases = /\bis\b([\s\S]*)$/.exec(m[3])?.[1].split(",").map((b) => b.trim().replace(/\(.*$/s, "").trim()).filter(Boolean) ?? [];
      const fns = [];
      const fre = /\bfunction\s+(\w+)\s*\(/g;
      let f;
      while ((f = fre.exec(body))) {
        // the header runs to the body's "{" (or ";" for a declaration), past the parameter list's parentheses
        let i = f.index + f[0].length;
        let depth = 1;
        for (; i < body.length && depth; i++) depth += body[i] === "(" ? 1 : body[i] === ")" ? -1 : 0;
        while (i < body.length && body[i] !== "{" && body[i] !== ";") {
          if (body[i] === "(") {
            let d = 1;
            for (i++; i < body.length && d; i++) d += body[i] === "(" ? 1 : body[i] === ")" ? -1 : 0;
          } else i++;
        }
        const header = body.slice(f.index, i);
        const fnBody = body[i] === "{" ? body.slice(i, closeOf(body, i)) : "";
        fns.push({ name: f[1], header, body: fnBody });
        fre.lastIndex = body[i] === "{" ? closeOf(body, i) : i + 1;
      }
      if (!contracts.has(m[2])) contracts.set(m[2], { file, kind: m[1], bases, fns });
      re.lastIndex = end;
    }
  }

  /** Every definition of `name` in the contract or its bases (nearest first). */
  function definitions(contract, name, seen = new Set()) {
    const c = contracts.get(contract);
    if (!c || seen.has(contract)) return [];
    seen.add(contract);
    const here = c.fns.filter((f) => f.name === name && f.body);
    return here.length ? here : c.bases.flatMap((b) => definitions(b, name, seen));
  }
  const guarded = (f) => /\bonlyOwner\b/.test(f.header) || /\bLibDiamond\s*\.\s*enforceIsContractOwner\s*\(/.test(f.body);

  // --- the world's facets
  const facets = [...new Set([...world.core.facets, ...world.modules.flatMap((m) => m.facets)])];
  const owner = [];
  const unseen = [];
  for (const facet of facets) {
    const names = [...new Set(artifactOf(facet).abi.filter((x) => x.type === "function").map((x) => x.name))];
    for (const name of names) {
      const defs = definitions(facet, name);
      if (!defs.length) {
        unseen.push(`${facet}.${name}`);
        continue;
      }
      if (defs.every(guarded)) owner.push(`${facet}.${name}`);
    }
  }
  // --- Send Town's roles (ROLE above)
  /** The body plus the bodies of the private helpers it calls (one level). */
  function guardText(facet, f) {
    const helpers = [...f.body.matchAll(/\b(_\w+)\s*\(/g)].map((m) => m[1]);
    return [f.body, ...helpers.flatMap((n) => definitions(facet, n).map((d) => d.body))].join("\n");
  }
  const roles = { moderator: [], operator: [], selfOnly: [] };
  for (const facet of facets) {
    const names = [...new Set(artifactOf(facet).abi.filter((x) => x.type === "function").map((x) => x.name))];
    for (const name of names) {
      const defs = definitions(facet, name);
      if (!defs.length || defs.every(guarded)) continue;
      for (const [role, re] of Object.entries(ROLE)) {
        if (defs.every((d) => re.test(guardText(facet, d)))) {
          roles[role].push(`${facet}.${name}`);
          break;
        }
      }
    }
  }
  for (const list of Object.values(roles)) list.sort();

  if (unseen.length) console.warn(`no source found for ${unseen.length} function(s): ${unseen.slice(0, 8).join(", ")}${unseen.length > 8 ? ", …" : ""}`);
  owner.sort();

  const out = {
    comment: "Functions of the world's facets that only the diamond's owner may call (onlyOwner or LibDiamond.enforceIsContractOwner), from contracts/ by game/tools/owner-fns.mjs. Regenerate after changing a facet. Send Town's role-gated ones: moderator (requireModerator, or the owner-or-moderator guard: owner-only for a player without the role), operator (the game server's: requireOperator, or operator-or-owner) and selfOnly (the diamond's calls to itself).",
    count: owner.length,
    facets: facets.length,
    functions: owner,
    moderator: roles.moderator,
    operator: roles.operator,
    selfOnly: roles.selfOnly,
  };
  const text = JSON.stringify(out, null, 1) + "\n";
  if (process.argv.includes("--check")) {
    const now = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
    const was = now ? JSON.parse(now) : {};
    const same = now && JSON.stringify(was.functions) === JSON.stringify(owner) && ["moderator", "operator", "selfOnly"].every((k) => JSON.stringify(was[k] ?? []) === JSON.stringify(roles[k]));
    console.log(same ? `owner-fns.json is up to date (${owner.length} owner-only functions)` : "owner-fns.json is out of date: run node game/tools/owner-fns.mjs");
    process.exit(same ? 0 : 1);
  }
  fs.writeFileSync(OUT, text);
  console.log(`owner-fns.json: ${owner.length} owner-only functions across ${facets.length} facets; Send Town roles: ${roles.moderator.length} moderator, ${roles.operator.length} operator, ${roles.selfOnly.length} self-only`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
