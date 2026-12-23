#!/usr/bin/env node
/**
 * The storage rule a facet Replace must pass before it reaches a live diamond (lib/replace.json, game/upgrade.mjs,
 * game/PUBLIC.md "Replacing a facet on a live world"). A replaced facet runs against storage that facets built from an
 * older source wrote and still read, and its views are decoded by clients with the ABI the server serves. So, between
 * the source the deployed facet was built from (a git commit, `deployed[].commit` in lib/replace.json) and the source
 * of this checkout, comparing the Solidity of the facet's whole import closure (comments stripped):
 *
 *   - every storage root (a struct a library or contract points at a fixed slot: a function that sets `<var>.slot :=`
 *     on a `storage` return, or a struct marked `@custom:storage-location`) keeps the baseline's members, the same
 *     types and names in the same order, and may only gain members at its end; the function that places it, and the
 *     constants it reads (STORAGE_POSITION), are unchanged. Roots are matched by name AND by the slot they sit at (the
 *     resolved STORAGE_POSITION value, or the erc7201 id's): every root of the facet's HEAD closure is compared with
 *     each root the deployed commit places at that slot anywhere in its tree, so a root moved to another file (or a
 *     new library placed at a slot a live one uses) meets the layout already there. A slot it can't work out is
 *     refused, and so is an accessor that places a struct away from its own erc7201 id (always checked when it has
 *     one; a string or bytes value inside abi.encode is never taken for one word: U19). A root of the HEAD closure that
 *     meets nothing the deployed commit places (new storage: it starts empty on a live world) is refused unless the
 *     entry's "newStorage" names it, reviewed, whatever the import graph looks like (a root moved to a new file at a
 *     new slot whose file imports the old one keeps the old root in the closure: U4); and a root of the deployed
 *     closure that the facet no longer reads is refused when the closure gained such a root (T4);
 *   - a struct reached as a mapping's value may likewise only gain members at its end, and a mapping's key keeps its
 *     type (an enum key may only gain values at its end, a value-type key keeps its underlying type);
 *   - a struct held by value (in another struct, or as an element of a fixed or dynamic array) is unchanged;
 *   - an enum may only gain values at its end; a user-defined value type keeps its underlying type;
 *   - the facet keeps no state variables of its own other than the baseline's (a facet's own slots are the diamond's);
 *   - the ABI: every external or public function of the baseline facet (and the contracts it inherits) is still there
 *     with the same name and parameter types (so the same selector), the same return types, and every struct in its
 *     parameters or returns unchanged (recursively);
 *   - and no other facet's external function (one that is not being replaced, so it keeps its old code on a live
 *     diamond) takes or returns a struct this change altered: the served ABI would no longer decode it (round 1's
 *     `NftLoanOffer.pin`, which `nftLoanOfferAt` of the unreplaced NftLoanViewFacet returns).
 *
 * Anything it cannot parse or resolve with confidence fails closed, with a message saying what.
 *
 * The full rule needs the deployed commit's sources through git, so it is a gate step (update-live.sh runs it before
 * its rehearsal; the static checks run it): the live game server's sandbox starts no process and reads nothing
 * outside its checkout (game/ops/public.sb). When an entry passes, `--write` records the result in lib/replace.json
 * (`deployed[].checked`: the digest of exactly the source files it passed for, the structs the change alters, and the
 * "newStorage" it passed with); it re-records an applied entry too (marked, or named by `--applied-from`: U5), which
 * the check alone skips, so its record stays this checkout's and never fails the run; an applied entry that no longer
 * passes against its old base (a later commit brought new storage into its closure) keeps its record as it was (V12);
 * the server (game/upgrade.mjs) replaces a facet only when that record matches its own sources (verifyChecked), and
 * redoes the cross-check on its own world's facets.
 *
 * Only replaces that can still run are checked (owner, 2026-11: unrelated commits must deploy cleanly): an entry the
 * target world's save already records as applied (its world.json `replaced`, `--applied-from`), an entry lib/replace.json
 * marks `applied` (every world that will ever run it has), and a deployed code that is already the build's (the server
 * records it as current and sends nothing, so no check is read) are skipped and say so. A later edit to a file of a
 * skipped entry's closure (a comment in a shared library, a new Send Power kind) therefore never stops a deploy; the
 * record of an entry still pending must be rerun (`staleRecords`, which a test runs, says which).
 *
 *   node game/tools/storage-rule.mjs --check [--write] [--entry <id>] [--root <dir>] [--applied-from <world.json>]
 *       checks every pending replace of lib/replace.json against each of its deployed commits, and that its recorded
 *       check is this checkout's (--write records it); exit 1 on any problem.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { keccak256, toUtf8Bytes } from "ethers";

const ELEMENTARY = /^(address|bool|string|bytes([1-9]|[12][0-9]|3[0-2])?|u?int([0-9]+)?|u?fixed([0-9x]+)?)$/;
const normElem = (n) => (n === "uint" ? "uint256" : n === "int" ? "int256" : n === "byte" ? "bytes1" : n);
const LOCATIONS = new Set(["memory", "storage", "calldata"]);

// ---------------------------------------------------------------------------------------------------------------
// tokens
// ---------------------------------------------------------------------------------------------------------------

/** Solidity source → tokens ({ t: "id"|"num"|"str"|"p", v, doc }): comments dropped, doc comments kept on the next token. */
export function tokenize(src, file = "?") {
  const out = [];
  const n = src.length;
  let i = 0;
  let doc = "";
  const push = (t, v) => {
    out.push({ t, v, doc });
    doc = "";
  };
  while (i < n) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i++;
    } else if (c === "/" && src[i + 1] === "/") {
      const e = src.indexOf("\n", i);
      const end = e < 0 ? n : e;
      if (src.startsWith("///", i)) doc += src.slice(i, end) + "\n";
      i = end;
    } else if (c === "/" && src[i + 1] === "*") {
      const e = src.indexOf("*/", i + 2);
      if (e < 0) throw new Error(`${file}: a comment never closes`);
      if (src.startsWith("/**", i)) doc += src.slice(i, e + 2) + "\n";
      i = e + 2;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c) j += src[j] === "\\" ? 2 : 1;
      if (j >= n) throw new Error(`${file}: a string never closes`);
      push("str", src.slice(i, j + 1));
      i = j + 1;
    } else if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$]/.test(src[j])) j++;
      push("id", src.slice(i, j));
      i = j;
    } else if (/[0-9]/.test(c)) {
      let j = i + 1;
      while (j < n && /[0-9A-Za-z_]/.test(src[j])) j++;
      if (src[j] === "." && /[0-9]/.test(src[j + 1] ?? "")) for (j++; j < n && /[0-9A-Za-z_]/.test(src[j]); j++);
      push("num", src.slice(i, j));
      i = j;
    } else if (c === "=" && src[i + 1] === ">") {
      push("p", "=>");
      i += 2;
    } else if (c === ":" && src[i + 1] === "=") {
      push("p", ":=");
      i += 2;
    } else {
      push("p", c);
      i++;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// types
// ---------------------------------------------------------------------------------------------------------------

/** Parses a type at token `i`: { tree, next }. Trees: { kind: "mapping", key, value } | { kind: "array", of, size } | { kind: "name", name }. */
export function parseType(T, i, file) {
  const at = (k) => T[k]?.v;
  let tree;
  if (at(i) === "mapping") {
    if (at(i + 1) !== "(") throw new Error(`${file}: a mapping without "("`);
    const k = parseType(T, i + 2, file);
    let j = k.next;
    if (T[j]?.t === "id") j++; // a named key (mapping(address user => ...))
    if (at(j) !== "=>") throw new Error(`${file}: a mapping without "=>"`);
    const v = parseType(T, j + 1, file);
    j = v.next;
    if (T[j]?.t === "id") j++;
    if (at(j) !== ")") throw new Error(`${file}: a mapping that doesn't close`);
    tree = { kind: "mapping", key: k.tree, value: v.tree };
    i = j + 1;
  } else if (at(i) === "function") {
    throw new Error(`${file}: a function type (not checked: fail closed)`);
  } else {
    if (T[i]?.t !== "id") throw new Error(`${file}: expected a type, found "${at(i)}"`);
    let name = T[i].v;
    i++;
    while (at(i) === "." && T[i + 1]?.t === "id") {
      name += "." + T[i + 1].v;
      i += 2;
    }
    if (name === "address" && at(i) === "payable") i++;
    tree = { kind: "name", name: normElem(name) };
  }
  while (at(i) === "[") {
    let j = i + 1;
    const size = [];
    while (j < T.length && at(j) !== "]") size.push(at(j++));
    if (j >= T.length) throw new Error(`${file}: an array size that doesn't close`);
    tree = { kind: "array", of: tree, size: size.join("") };
    i = j + 1;
  }
  return { tree, next: i };
}

export function typeText(t) {
  if (t.kind === "mapping") return `mapping(${typeText(t.key)} => ${typeText(t.value)})`;
  if (t.kind === "array") return `${typeText(t.of)}[${t.size}]`;
  return t.name;
}

// ---------------------------------------------------------------------------------------------------------------
// a source file
// ---------------------------------------------------------------------------------------------------------------

/**
 * One file's declarations: imports, file-level structs/enums/value types/constants, and its containers (contract,
 * abstract contract, interface, library) with their own structs, enums, constants, state variables and functions.
 */
export function parseSource(src, file) {
  const T = tokenize(src, file);
  let p = 0;
  const at = (k = p) => T[k]?.v;
  const fail = (what) => {
    throw new Error(`${file}: ${what} (near token ${p}: "${at()}")`);
  };
  /** Index of the token that closes the bracket opened at `k` ("(", "[" or "{"). */
  const close = (k) => {
    const open = at(k);
    const shut = open === "(" ? ")" : open === "[" ? "]" : "}";
    let d = 0;
    for (let j = k; j < T.length; j++) {
      if (at(j) === open) d++;
      else if (at(j) === shut && --d === 0) return j;
    }
    fail(`"${open}" never closes`);
  };
  /** From p, the index of the next `want` at bracket depth 0 (p itself may be it). */
  const findTop = (want, from = p) => {
    for (let j = from; j < T.length; j++) {
      const v = at(j);
      if (want.includes(v)) return j;
      if (v === "(" || v === "[" || v === "{") j = close(j);
    }
    fail(`no "${want.join('" or "')}"`);
  };
  const split = (from, to, sep) => {
    const parts = [];
    let s = from;
    for (let j = from; j < to; j++) {
      const v = at(j);
      if (v === "(" || v === "[" || v === "{") j = close(j);
      else if (v === sep) {
        parts.push([s, j]);
        s = j + 1;
      }
    }
    if (s < to) parts.push([s, to]);
    return parts;
  };
  const text = (from, to) => T.slice(from, to).map((x) => x.v).join(" ");

  const unit = { file, imports: [], defs: new Map(), containers: new Map() };

  function parseStruct(scope, container) {
    const doc = T[p].doc;
    p++;
    const name = at();
    p++;
    if (at() !== "{") fail(`struct ${name} without a body`);
    const end = close(p);
    const members = [];
    for (const [s, e] of split(p + 1, end, ";")) {
      const ty = parseType(T, s, file);
      if (T[ty.next]?.t !== "id" || ty.next + 1 !== e) fail(`struct ${name}: a member that isn't "<type> <name>"`);
      members.push({ type: ty.tree, text: typeText(ty.tree), name: T[ty.next].v });
    }
    p = end + 1;
    const def = { kind: "struct", name, members, container, file, storageLocation: /@custom:storage-location\s+erc7201:([\w.\-]+)/.exec(doc)?.[1] ?? null };
    scope.set(name, def);
  }
  function parseEnum(scope, container) {
    p++;
    const name = at();
    p++;
    if (at() !== "{") fail(`enum ${name} without a body`);
    const end = close(p);
    const values = split(p + 1, end, ",").map(([s, e]) => text(s, e));
    p = end + 1;
    scope.set(name, { kind: "enum", name, values, container, file });
  }
  function parseValueType(scope, container) {
    p++;
    const name = at();
    if (at(p + 1) !== "is") fail(`type ${name} without "is"`);
    const ty = parseType(T, p + 2, file);
    p = ty.next;
    if (at() !== ";") fail(`type ${name} without ";"`);
    p++;
    scope.set(name, { kind: "udvt", name, underlying: typeText(ty.tree), container, file });
  }
  /** A parameter list "(...)" at p → [{ type, text, location, name }]; p after it. */
  function params() {
    if (at() !== "(") fail(`expected "("`);
    const end = close(p);
    const list = split(p + 1, end, ",").map(([s, e]) => {
      const ty = parseType(T, s, file);
      let j = ty.next;
      let location = null;
      if (LOCATIONS.has(at(j))) location = at(j++);
      if (at(j) === "indexed") j++;
      const name = j < e && T[j].t === "id" ? T[j++].v : null;
      if (j !== e) fail(`a parameter "${text(s, e)}" that isn't "<type> [location] [name]"`);
      return { type: ty.tree, text: typeText(ty.tree), location, name };
    });
    p = end + 1;
    return list;
  }
  function parseFunction(c) {
    const kw = at();
    p++;
    let name = kw;
    if (kw === "function") {
      if (T[p]?.t === "id") name = T[p++].v;
      else name = "";
    }
    const ins = params();
    let vis = kw === "constructor" ? "constructor" : kw === "fallback" || kw === "receive" ? "external" : null;
    let returns = [];
    let mutability = null;
    let body = null;
    while (p < T.length) {
      const v = at();
      if (v === "{") {
        const end = close(p);
        body = [p + 1, end];
        p = end + 1;
        break;
      }
      if (v === ";") {
        p++;
        break;
      }
      if (v === "returns") {
        p++;
        returns = params();
        continue;
      }
      if (["external", "public", "internal", "private"].includes(v)) vis = v;
      else if (["view", "pure", "payable"].includes(v)) mutability = v;
      if (v === "(") p = close(p) + 1;
      else p++;
    }
    const fn = { kind: kw, name, params: ins, returns, vis, mutability, body, bodyText: body ? text(body[0], body[1]) : null, bodyTokens: body ? T.slice(body[0], body[1]) : [] };
    if (c) c.functions.push(fn);
    return fn;
  }
  /** A declaration up to ";": a constant, an immutable or a state variable (container) / a constant (file level). */
  function parseVariable(scope, c) {
    const end = findTop([";"]);
    const ty = parseType(T, p, file);
    let j = ty.next;
    const flags = new Set();
    while (j < end && T[j].t === "id" && ["public", "private", "internal", "constant", "immutable", "override", "transient"].includes(at(j))) flags.add(at(j++));
    if (T[j]?.t !== "id") fail(`a declaration "${text(p, end)}" that isn't "<type> [flags] <name>"`);
    const name = at(j++);
    while (j < end && T[j].t === "id" && ["public", "private", "internal", "constant", "immutable", "override", "transient"].includes(at(j))) flags.add(at(j++));
    const init = at(j) === "=" ? text(j + 1, end) : null;
    const v = { name, type: ty.tree, text: typeText(ty.tree), flags: [...flags], init };
    if (flags.has("constant")) scope.set(name, { kind: "constant", name, text: v.text, init, container: c?.name ?? null, file });
    else if (!c) fail(`a file-level variable ${name} that isn't constant`);
    else if (!flags.has("immutable")) c.stateVars.push(v);
    p = end + 1;
  }
  function parseMember(scope, c) {
    const v = at();
    if (v === "struct") return parseStruct(scope, c?.name ?? null);
    if (v === "enum") return parseEnum(scope, c?.name ?? null);
    if (v === "type") return parseValueType(scope, c?.name ?? null);
    if (v === "error" || v === "event") {
      // only their names matter here (an import may name them)
      if (T[p + 1]?.t === "id") scope.set(at(p + 1), { kind: v, name: at(p + 1), container: c?.name ?? null, file });
      p = findTop([";"]) + 1;
      return;
    }
    if (v === "using" || v === "pragma") {
      p = findTop([";"]) + 1;
      return;
    }
    if (v === "function" || v === "constructor" || v === "fallback" || v === "receive" || v === "modifier") {
      if (v === "modifier") {
        p++;
        p++; // its name
        if (at() === "(") p = close(p) + 1;
        while (p < T.length && at() !== "{" && at() !== ";") p++;
        p = at() === "{" ? close(p) + 1 : p + 1;
        return;
      }
      const fn = parseFunction(c);
      if (!c && fn.kind !== "function") fail(`a ${fn.kind} outside a contract`);
      if (!c && fn.name) scope.set(fn.name, { kind: "function", name: fn.name, container: null, file });
      return;
    }
    return parseVariable(scope, c);
  }

  while (p < T.length) {
    const v = at();
    if (v === "pragma") {
      p = findTop([";"]) + 1;
    } else if (v === "import") {
      p++;
      const imp = { path: null, all: false, alias: null, symbols: [] };
      if (T[p].t === "str") {
        imp.path = JSON.parse(`"${T[p].v.slice(1, -1)}"`);
        p++;
        if (at() === "as") {
          imp.alias = at(p + 1);
          p += 2;
        } else imp.all = true;
      } else if (at() === "*") {
        if (at(p + 1) !== "as" || at(p + 3) !== "from") fail(`an import "* as" that isn't "* as X from"`);
        imp.alias = at(p + 2);
        imp.path = JSON.parse(`"${T[p + 4].v.slice(1, -1)}"`);
        p += 5;
      } else if (at() === "{") {
        const end = close(p);
        for (const [s, e] of split(p + 1, end, ",")) {
          const names = T.slice(s, e).map((x) => x.v);
          if (names.length === 1) imp.symbols.push({ name: names[0], as: names[0] });
          else if (names.length === 3 && names[1] === "as") imp.symbols.push({ name: names[0], as: names[2] });
          else fail(`an import symbol "${names.join(" ")}"`);
        }
        p = end + 1;
        if (at() !== "from" || T[p + 1]?.t !== "str") fail(`an import without "from"`);
        imp.path = JSON.parse(`"${T[p + 1].v.slice(1, -1)}"`);
        p += 2;
      } else fail("an import of an unknown form");
      if (at() !== ";") fail(`an import without ";"`);
      p++;
      unit.imports.push(imp);
    } else if (v === "abstract" || v === "contract" || v === "interface" || v === "library") {
      const abstract = v === "abstract";
      if (abstract) p++;
      const kind = at();
      p++;
      const name = at();
      p++;
      const bases = [];
      if (at() === "is") {
        p++;
        const end = findTop(["{"]);
        for (const [s, e] of split(p, end, ",")) {
          let nm = at(s);
          let j = s + 1;
          while (at(j) === "." && T[j + 1]?.t === "id") {
            nm += "." + at(j + 1);
            j += 2;
          }
          bases.push(nm);
          void e;
        }
        p = end;
      }
      if (at() !== "{") fail(`${kind} ${name} without a body`);
      const end = close(p);
      const c = { kind: abstract ? "abstract contract" : kind, name, bases, defs: new Map(), stateVars: [], functions: [], file };
      p++;
      while (p < end) parseMember(c.defs, c);
      p = end + 1;
      unit.containers.set(name, c);
      unit.defs.set(name, { kind: "container", name, container: null, file, c });
    } else {
      parseMember(unit.defs, null);
    }
  }
  return unit;
}

// ---------------------------------------------------------------------------------------------------------------
// a source tree (HEAD's files, or a commit's through git), with name resolution
// ---------------------------------------------------------------------------------------------------------------

export class SourceTree {
  /**
   * @param read (repo-relative path) => the file's text, or null when it doesn't exist
   * @param list () => every repo-relative path of the tree (the storage rule reads each contracts/ .sol file for the
   *             roots placed anywhere in it); without it, `all()` throws (the rule then fails closed)
   */
  constructor(read, label, list = null) {
    this.read = read;
    this.label = label;
    this.list = list;
    this.units = new Map();
    this.scopes = new Map();
  }
  /** Every Solidity unit under contracts/ (the diamond's sources). */
  all() {
    if (!this.list) throw new Error(`${this.label}: can't list the tree's files`);
    return this.list()
      .filter((rel) => rel.startsWith("contracts/") && rel.endsWith(".sol"))
      .sort()
      .map((rel) => this.unit(rel))
      .filter(Boolean);
  }
  /** rootsOf the whole tree (all()), once. */
  allRoots() {
    return (this._allRoots ??= rootsOf(this, this.all()));
  }
  unit(rel) {
    if (this.units.has(rel)) return this.units.get(rel);
    const src = this.read(rel);
    if (src === null || src === undefined) {
      this.units.set(rel, null);
      return null;
    }
    const u = parseSource(src, `${this.label}:${rel}`);
    u.rel = rel;
    for (const imp of u.imports) imp.rel = this.resolveImport(rel, imp.path);
    this.units.set(rel, u);
    return u;
  }
  resolveImport(from, p) {
    if (p.startsWith("./") || p.startsWith("../")) return path.posix.normalize(path.posix.join(path.posix.dirname(from), p));
    if (this.read(p) !== null) return p;
    return `node_modules/${p}`;
  }
  /** Every unit the file at `rel` imports, transitively, with itself. */
  closure(rel) {
    const seen = new Set();
    const walk = (r) => {
      if (seen.has(r)) return;
      seen.add(r);
      const u = this.unit(r);
      if (!u) throw new Error(`${this.label}: ${r} doesn't exist (imported, or the facet's own source)`);
      for (const imp of u.imports) walk(imp.rel);
    };
    walk(rel);
    return [...seen].map((r) => this.unit(r));
  }
  /** A file's global scope: its own top-level declarations and everything its imports bring in. */
  scope(rel, stack = []) {
    if (this.scopes.has(rel)) return this.scopes.get(rel);
    const u = this.unit(rel);
    if (!u) throw new Error(`${this.label}: ${rel} doesn't exist`);
    const s = new Map();
    if (stack.includes(rel)) {
      // an import cycle: this file's declarations come from the outer call; nothing on the cycle is cached
      for (const r of stack.slice(stack.indexOf(rel))) (this.tainted ??= new Set()).add(r);
      for (const [k, v] of u.defs) s.set(k, v);
      return s;
    }
    stack.push(rel);
    for (const imp of u.imports) {
      if (imp.alias) s.set(imp.alias, { kind: "unit", rel: imp.rel });
      else if (imp.all) for (const [k, v] of this.scope(imp.rel, stack)) s.set(k, v);
      else {
        const other = this.scope(imp.rel, stack);
        for (const sym of imp.symbols) {
          const d = other.get(sym.name);
          if (!d) throw new Error(`${this.label}: ${rel} imports ${sym.name} from ${imp.rel}, which doesn't declare it`);
          s.set(sym.as, d);
        }
      }
    }
    for (const [k, v] of u.defs) s.set(k, v);
    stack.pop();
    if (!this.tainted?.has(rel) || !stack.length) this.scopes.set(rel, s);
    return s;
  }
  /** A container (contract, library, interface) by name as `rel` sees it. */
  container(rel, name) {
    const d = this.resolve(rel, null, name);
    return d?.kind === "container" ? d.c : null;
  }
  /** The declaration `name` (maybe "A.B") refers to inside container `cname` (or at file level) of file `rel`. */
  resolve(rel, cname, name) {
    const parts = name.split(".");
    if (parts.length > 1) {
      let d = this.resolve(rel, cname, parts[0]);
      for (const part of parts.slice(1)) {
        if (!d) return null;
        if (d.kind === "unit") d = this.scope(d.rel).get(part) ?? null;
        else if (d.kind === "container") d = this.member(d.c, part);
        else return null;
      }
      return d;
    }
    if (cname) {
      const c = this.unit(rel).containers.get(cname);
      const d = c && this.member(c, name);
      if (d) return d;
    }
    return this.scope(rel).get(name) ?? null;
  }
  /** A declaration inside container `c` or the contracts it inherits. */
  member(c, name, seen = new Set()) {
    if (seen.has(c)) return null;
    seen.add(c);
    if (c.defs.has(name)) return c.defs.get(name);
    for (const b of c.bases) {
      const base = this.resolve(this.relOf(c), null, b);
      if (base?.kind === "container") {
        const d = this.member(base.c, name, seen);
        if (d) return d;
      }
    }
    return null;
  }
  relOf(c) {
    return c.file.slice(this.label.length + 1);
  }
  /** Container `c` and every contract it inherits, nearest first (interfaces included). */
  lineage(c) {
    const out = [];
    const walk = (x) => {
      if (out.includes(x)) return;
      out.push(x);
      for (const b of x.bases) {
        const d = this.resolve(this.relOf(x), null, b);
        if (d?.kind !== "container") throw new Error(`${this.label}: ${x.name} inherits ${b}, which can't be resolved`);
        walk(d.c);
      }
    };
    walk(c);
    return out;
  }
}

const identity = (d) => `${d.file.slice(d.file.indexOf(":") + 1)}:${d.container ?? ""}:${d.name}`;

// ---------------------------------------------------------------------------------------------------------------
// the rule
// ---------------------------------------------------------------------------------------------------------------

/** Storage roots in units: structs placed at a fixed slot by an accessor, or marked @custom:storage-location. */
export function rootsOf(tree, units) {
  const roots = new Map(); // identity -> { def, accessors, slots, unit, container }
  for (const u of units) {
    for (const c of u.containers.values()) {
      for (const fn of c.functions) {
        if (!fn.body) continue;
        const toks = fn.bodyTokens.map((x) => x.v);
        for (const r of fn.returns) {
          if (r.location !== "storage" || !r.name) continue;
          const k = toks.findIndex((v, j) => v === r.name && toks[j + 1] === "." && toks[j + 2] === "slot" && toks[j + 3] === ":=");
          if (k < 0) continue;
          const d = tree.resolve(u.rel, c.name, r.text);
          if (d?.kind !== "struct") throw new Error(`${tree.label}: ${c.name}.${fn.name} places ${r.text} at a slot, but it isn't a struct this tool can read`);
          const id = identity(d);
          if (!roots.has(id)) roots.set(id, { def: d, accessors: [], slots: new Set(), placed: new Set(), unit: u, container: c });
          const sl = slotOf(tree, u.rel, c.name, fn.bodyTokens, k + 4);
          roots.get(id).accessors.push(fn);
          roots.get(id).slots.add(sl);
          roots.get(id).placed.add(sl); // where its accessors put it (the erc7201 slot below is the annotation's)
        }
      }
      for (const d of c.defs.values()) {
        if (d.kind !== "struct" || !d.storageLocation) continue;
        // the erc7201 id is always a slot of the root, accessor or not (T23): an accessor that places the struct
        // elsewhere is refused by checkFacet
        if (!roots.has(identity(d))) roots.set(identity(d), { def: d, accessors: [], slots: new Set(), placed: new Set(), unit: u, container: c });
        roots.get(identity(d)).slots.add(erc7201(d.storageLocation));
      }
    }
  }
  return roots;
}

// ---------------------------------------------------------------------------------------------------------------
// slots: where a root sits, worked out from the accessor's `<var>.slot := <expr>`
// ---------------------------------------------------------------------------------------------------------------

const MOD = 1n << 256n;
const wrap = (n) => ((n % MOD) + MOD) % MOD;
const word = (n) => "0x" + wrap(n).toString(16).padStart(64, "0");
/** The slot erc7201 namespace `id` sits at: keccak256(abi.encode(uint256(keccak256(id)) - 1)) & ~0xff. */
export function erc7201(id) {
  const inner = wrap(BigInt(keccak256(toUtf8Bytes(id))) - 1n);
  return word(BigInt(keccak256("0x" + inner.toString(16).padStart(64, "0"))) & ~0xffn);
}

/** Index after the expression starting at `i` (an identifier, a literal or a call, up to its closing bracket). */
function exprEnd(T, i) {
  let j = i + 1;
  while (T[j]?.v === "." && T[j + 1]?.t === "id") j += 2;
  if (T[j]?.v !== "(") return j;
  for (let d = 0; j < T.length; j++) {
    if (T[j].v === "(") d++;
    else if (T[j].v === ")" && --d === 0) return j + 1;
  }
  return T.length;
}

/**
 * The slot the accessor whose body is `T` sets at token `i` (the expression after `:=`): "0x<64 hex>" when it can be
 * worked out (a literal, keccak256 of a string, the erc7201 formula, through the function's own local and the
 * constants it reads), else "expr:<its text, constants spelled out>" (still a key two equal spellings share).
 */
function slotOf(tree, rel, cname, T, i) {
  let expr = T.slice(i, exprEnd(T, i));
  // a local of the function (`bytes32 position = STORAGE_POSITION;`): its initialiser
  if (expr.length === 1 && expr[0].t === "id") {
    const j = T.findIndex((x, k) => k < i && x.v === expr[0].v && T[k + 1]?.v === "=" && T[k + 2]?.v !== "=" && T[k - 1]?.v !== "=" && T[k - 1]?.v !== "!");
    if (j >= 0) {
      let e = j + 2;
      while (e < T.length && T[e].v !== ";") e++;
      expr = T.slice(j + 2, e);
    }
  }
  const v = evaluate(tree, rel, cname, expr, 0);
  if (v?.kind === "num") return word(v.v);
  return "expr:" + spell(tree, rel, cname, expr, 0);
}

/** The constant `name` resolves to in (rel, cname), with its initialiser's tokens and scope, or null. */
function constantOf(tree, rel, cname, name) {
  let d;
  try {
    d = tree.resolve(rel, cname, name);
  } catch {
    return null;
  }
  if (d?.kind !== "constant" || d.init === null || d.init === undefined) return null;
  return { toks: tokenize(d.init, d.file), rel: d.file.slice(d.file.indexOf(":") + 1), cname: d.container };
}

/** An expression's text with every constant it names replaced by its initialiser (a few levels deep). */
function spell(tree, rel, cname, T, depth) {
  const out = [];
  for (let k = 0; k < T.length; k++) {
    const x = T[k];
    let name = x.v;
    if (x.t === "id") while (T[k + 1]?.v === "." && T[k + 2]?.t === "id") (name += "." + T[k + 2].v), (k += 2);
    const c = x.t === "id" && depth < 6 ? constantOf(tree, rel, cname, name) : null;
    out.push(c ? `(${spell(tree, c.rel, c.cname, c.toks, depth + 1)})` : name);
  }
  return out.join(" ");
}

/**
 * A small evaluator for slot expressions: { kind: "num", v: bigint } (a value type: one word) | { kind: "bytes", v: hex }
 * (abi.encode's result) | { kind: "str", v: hex } (a string literal, or bytes() of a dynamic value) | null (can't). Only a "num"
 * is a word: a string or a bytes value is dynamic, so abi.encode lays it out as offset, length and data, never as the
 * one word its bytes would make even when it is exactly 32 bytes long (U19: abi.encode("<32 bytes>") is not
 * keccak256("<32 bytes>")'s input). keccak256 takes a string or bytes value; abi.encode, the casts and the operators
 * only words, so anything else comes out as an `expr:` slot, which the rule refuses.
 */
function evaluate(tree, rel, cname, T, depth) {
  if (depth > 6) return null;
  let p = 0;
  const at = () => T[p]?.v;
  const num = (x) => (x?.kind === "num" ? x.v : null);
  function primary() {
    const x = T[p];
    if (!x) return null;
    if (x.v === "(") {
      p++;
      const v = binary(0);
      if (at() !== ")") return null;
      p++;
      return v;
    }
    if (x.v === "~") {
      p++;
      const v = num(primary());
      return v === null ? null : { kind: "num", v: (MOD - 1n) ^ wrap(v) };
    }
    if (x.t === "num") {
      p++;
      try {
        return { kind: "num", v: BigInt(x.v.replace(/_/g, "")) };
      } catch {
        return null;
      }
    }
    if (x.t === "str") {
      p++;
      const b = keccakInput(x.v);
      return b === null ? null : { kind: "str", v: b };
    }
    if (x.t !== "id") return null;
    let name = x.v;
    p++;
    while (at() === "." && T[p + 1]?.t === "id") (name += "." + T[p + 1].v), (p += 2);
    if (at() !== "(") {
      const c = constantOf(tree, rel, cname, name);
      return c ? evaluate(tree, c.rel, c.cname, c.toks, depth + 1) : null;
    }
    p++;
    const args = [];
    while (at() !== ")") {
      args.push(binary(0));
      if (at() === ",") p++;
      else if (at() !== ")") return null;
    }
    p++;
    if (args.some((a) => a === null)) return null;
    if (name === "keccak256" && args.length === 1 && (args[0].kind === "bytes" || args[0].kind === "str")) return { kind: "num", v: BigInt(keccak256(args[0].v)) };
    if ((name === "uint256" || name === "bytes32") && args.length === 1) {
      const v = num(args[0]);
      return v === null ? null : { kind: "num", v: wrap(v) };
    }
    // bytes("…") is still a dynamic byte string: keccak256 takes it, abi.encode does not lay it out as a word
    if (name === "bytes" && args.length === 1 && (args[0].kind === "bytes" || args[0].kind === "str")) return { kind: "str", v: args[0].v };
    if (name === "abi.encode" && args.length && args.every((a) => num(a) !== null)) return { kind: "bytes", v: "0x" + args.map((a) => wrap(num(a)).toString(16).padStart(64, "0")).join("") };
    return null;
  }
  const OPS = { "|": 1, "^": 2, "&": 3, "+": 4, "-": 4, "*": 5 };
  function binary(min) {
    let left = primary();
    while (OPS[at()] !== undefined && OPS[at()] > min) {
      const op = at();
      p++;
      const right = binary(OPS[op]);
      const a = num(left);
      const b = num(right);
      if (a === null || b === null) return null;
      const r = op === "|" ? a | b : op === "^" ? a ^ b : op === "&" ? a & b : op === "+" ? a + b : op === "-" ? a - b : a * b;
      left = { kind: "num", v: wrap(r) };
    }
    return left;
  }
  const v = binary(0);
  return p === T.length ? v : null;
}

/** A Solidity string literal's bytes as hex (the escapes this tree uses: none; a backslash fails over to text). */
function keccakInput(lit) {
  const s = lit.slice(1, -1);
  if (s.includes("\\")) return null;
  return "0x" + Buffer.from(toUtf8Bytes(s)).toString("hex");
}

/**
 * Checks one facet: `base` (the deployed commit's tree) against `head`, for the facet `facet` in `rel`.
 * `newStorage`: the identities ("<file>:<library or contract>:<struct>", as lib/replace.json's "newStorage" names them)
 * of the new storage roots this replace brings on purpose, reviewed: any other root of the HEAD closure that meets no
 * root the deployed commit places (by name or by slot) is refused (U4: fail closed on new storage).
 * Returns { problems: [string], notes: [string], changed: Set<identity> } (changed: structs whose members differ).
 */
export function checkFacet({ base, head, rel, facet, newStorage = [], removed = [] }) {
  const problems = [];
  const notes = [];
  const changed = new Set();
  const say = (m) => problems.push(`${facet}: ${m}`);
  let bUnits, hUnits;
  try {
    bUnits = base.closure(rel);
    hUnits = head.closure(rel);
  } catch (e) {
    return { problems: [`${facet}: ${e.message}`], notes, changed };
  }
  const done = new Map(); // "baseline identity → HEAD identity" -> strongest context checked ("strict" > "append")

  function checkEnum(b, h, where) {
    if (h.values.length < b.values.length || b.values.some((v, i) => h.values[i] !== v)) say(`enum ${b.name} (${where}) changed: [${b.values}] → [${h.values}] (values may only be added at the end)`);
    else if (h.values.length !== b.values.length) changed.add(identity(h));
  }

  /** Struct `b` (baseline) vs `h` (HEAD) in context "append" (a root, a mapping's value) or "strict". */
  function checkStruct(b, h, ctx, where) {
    const id = identity(h);
    // each baseline struct against its HEAD counterpart: two baseline structs merged into one HEAD struct are both compared
    const pair = `${identity(b)} → ${id}`;
    const prev = done.get(pair);
    if (prev === "strict" || prev === ctx) return;
    done.set(pair, ctx);
    const bm = b.members;
    const hm = h.members;
    const same = (x, y) => x.text === y.text && x.name === y.name;
    let ok = true;
    for (let i = 0; i < bm.length; i++) {
      if (!hm[i] || !same(bm[i], hm[i])) {
        say(
          `struct ${b.name} (${where}) member ${i} was \`${bm[i].text} ${bm[i].name}\`, is now ${hm[i] ? `\`${hm[i].text} ${hm[i].name}\`` : "gone"}: ` +
            `a member may only be added at the end${ctx === "strict" ? ", and this struct may not change at all here" : ""}`,
        );
        ok = false;
        break;
      }
    }
    if (ok && hm.length > bm.length) {
      changed.add(id);
      if (ctx === "strict") say(`struct ${b.name} (${where}) gained ${hm.slice(bm.length).map((m) => `\`${m.text} ${m.name}\``).join(", ")}: it is held by value or in an array, or crosses the ABI, so it may not change at all`);
    }
    if (!ok) changed.add(id);
    for (let i = 0; i < Math.min(bm.length, hm.length); i++) {
      if (same(bm[i], hm[i])) walk(bm[i].type, hm[i].type, b, h, "strict", `${b.name}.${bm[i].name}`);
    }
  }

  /** The type at one place (baseline tree bt in declaration bd's scope, HEAD tree ht in hd's), `ctx` for a struct named here. */
  function walk(bt, ht, bd, hd, ctx, where) {
    if (bt.kind !== ht.kind) return say(`${where}: was ${typeText(bt)}, is now ${typeText(ht)}`);
    if (bt.kind === "mapping") {
      // the key too: an enum key's values or a value type's underlying type decide where each entry lives
      walk(bt.key, ht.key, bd, hd, "strict", `${where} (its key)`);
      return walk(bt.value, ht.value, bd, hd, "append", where);
    }
    if (bt.kind === "array") {
      if (!/^[0-9]*$/.test(bt.size)) {
        const bc = base.resolve(relOf(bd), bd.container, bt.size);
        const hc = head.resolve(relOf(hd), hd.container, ht.size);
        if (bc?.kind !== "constant" || hc?.kind !== "constant") say(`${where}: an array size ${bt.size} that isn't a constant this tool can read`);
        else if (bc.init !== hc.init) say(`${where}: the array size ${bt.size} changed (${bc.init} → ${hc.init})`);
      }
      return walk(bt.of, ht.of, bd, hd, "strict", where);
    }
    if (ELEMENTARY.test(bt.name)) return;
    const b = base.resolve(relOf(bd), bd.container, bt.name);
    const h = head.resolve(relOf(hd), hd.container, ht.name);
    if (!b || !h) return say(`${where}: can't resolve the type ${bt.name} (${!b ? "baseline" : "HEAD"})`);
    if (b.kind !== h.kind) return say(`${where}: ${bt.name} was a ${b.kind}, is now a ${h.kind}`);
    if (b.kind === "struct") return checkStruct(b, h, ctx, where);
    if (b.kind === "enum") return checkEnum(b, h, where);
    if (b.kind === "udvt") {
      if (b.underlying !== h.underlying) say(`${where}: the value type ${bt.name} was ${b.underlying}, is now ${h.underlying}`);
      return;
    }
    if (b.kind === "container") return; // a contract or interface type: an address
    say(`${where}: ${bt.name} is a ${b.kind}, which this tool doesn't check (fail closed)`);
  }
  const relOf = (d) => d.file.slice(d.file.indexOf(":") + 1);
  const named = (r) => `${r.container.name}.${r.def.name}`;

  /** A root that keeps its name (file, container, struct): its slot, the constants it reads and its members. */
  function sameRoot(r, h) {
    // its slot: the accessor and the constants it reads, unchanged
    const bAcc = r.accessors.map((f) => `${f.name}:${f.bodyText}`).sort().join("|");
    const hAcc = h.accessors.map((f) => `${f.name}:${f.bodyText}`).filter((x) => r.accessors.some((f) => x.startsWith(`${f.name}:`))).sort().join("|");
    if (bAcc !== hAcc) say(`the function that places ${named(r)} at its slot changed`);
    for (const f of r.accessors) {
      for (const tok of f.bodyTokens) {
        if (tok.t !== "id") continue;
        const bc = base.resolve(r.unit.rel, r.container.name, tok.v);
        if (bc?.kind !== "constant") continue;
        const hc = head.resolve(h.unit.rel, h.container.name, tok.v);
        if (hc?.kind !== "constant" || hc.init !== bc.init) say(`the slot constant ${r.container.name}.${tok.v} changed (${bc.init} → ${hc?.init ?? "gone"})`);
      }
    }
    if (r.def.storageLocation && h.def.storageLocation !== r.def.storageLocation) say(`${named(r)}'s storage location changed (${r.def.storageLocation} → ${h.def.storageLocation})`);
    checkStruct(r.def, h.def, "append", `${named(r)}, the storage at its slot`);
  }

  // 1. the storage roots. Every root of the HEAD closure meets the baseline root of the same name, and every root the
  //    deployed commit places at its slot anywhere in its tree (a root moved to another file, a new library at a live
  //    one's slot); a baseline root of the closure that no HEAD root meets is gone (its file still read) or no longer read.
  const bRoots = rootsOf(base, bUnits);
  const hRoots = rootsOf(head, hUnits);
  const hRels = new Set(hUnits.map((u) => u.rel));
  let bAll = bRoots;
  try {
    bAll = base.allRoots();
  } catch (e) {
    say(`can't read every storage root of the deployed commit's tree (${e.message}): a root moved to another file couldn't be matched by its slot (fail closed)`);
  }
  const bAt = new Map(); // slot -> the baseline roots placed there
  for (const r of bAll.values()) for (const sl of r.slots) bAt.set(sl, [...(bAt.get(sl) ?? []), r]);
  const met = new Set(); // identities of the baseline roots a HEAD root was compared with
  const fresh = []; // HEAD roots that met no baseline root at all: new storage, or a root moved to a new slot
  const slotText = (r) => [...r.slots].map((sl) => (sl.startsWith("expr:") ? sl : sl.slice(0, 12) + "…")).join(", ");
  for (const [id, h] of hRoots) {
    // where it sits must be known (T23): an accessor slot the evaluator can't work out can't be matched with the
    // layout already there, and an accessor that disagrees with the struct's own erc7201 id is a contradiction
    for (const sl of h.slots) {
      if (sl.startsWith("expr:")) say(`can't work out the slot ${named(h)} (${h.unit.rel}) sits at: ${sl.slice(5)} (fail closed: write it as a literal, keccak256("…") of a string, or the erc7201 formula over a string)`);
    }
    if (h.def.storageLocation && h.placed?.size) {
      const want = erc7201(h.def.storageLocation);
      for (const sl of h.placed) if (!sl.startsWith("expr:") && sl !== want) say(`${named(h)} (${h.unit.rel}) is placed at ${sl}, but its @custom:storage-location erc7201:${h.def.storageLocation} is ${want} (fail closed)`);
    }
    const same = bAll.get(id) ?? bRoots.get(id) ?? null;
    let hit = Boolean(same);
    if (same) {
      met.add(id);
      sameRoot(same, h);
    }
    for (const sl of h.slots) {
      for (const b of bAt.get(sl) ?? []) {
        hit = true;
        if (b === same || identity(b.def) === id) continue;
        met.add(identity(b.def));
        if (b.def.storageLocation && h.def.storageLocation && b.def.storageLocation !== h.def.storageLocation) say(`${named(h)} (${h.unit.rel}) sits at the slot of ${named(b)} (${b.unit.rel}) under another storage location (${b.def.storageLocation} → ${h.def.storageLocation})`);
        checkStruct(b.def, h.def, "append", `${named(h)} (${h.unit.rel}), the storage at the slot of ${named(b)} (${b.unit.rel})`);
      }
    }
    if (!hit) fresh.push(h);
  }
  // U4: new storage fails closed. A root that meets nothing the deployed commit places starts empty on a live world;
  // whether that is meant can't be told from the import graph (a moved root's new file may import the old one, whose
  // root then still "meets" itself), so every such root must be named in the replace's "newStorage", reviewed
  const acked = new Set(newStorage);
  for (const h of fresh) {
    const id = identity(h.def);
    if (acked.has(id)) {
      notes.push(`${facet}: ${named(h)} (${h.unit.rel}, at ${slotText(h)}) is new storage, named in lib/replace.json's "newStorage"`);
      continue;
    }
    say(
      `${named(h)} (${h.unit.rel}, at ${slotText(h)}) is new storage: the deployed commit places no storage root there, so on a live world it starts empty ` +
        `(fail closed: a root moved there from a live slot would leave its data behind; if it is new on purpose, name it in this replace's lib/replace.json "newStorage": ["${id}"], reviewed)`,
    );
  }
  for (const id of acked) if (!fresh.some((h) => identity(h.def) === id)) notes.push(`${facet}: lib/replace.json's "newStorage" names ${id}, which is not new storage of this closure`);
  for (const [id, r] of bRoots) {
    if (met.has(id)) continue;
    if (hRels.has(r.unit.rel)) {
      say(`the storage root ${named(r)} (${r.unit.rel}) is gone or no longer placed at a slot`);
    } else if (fresh.length) {
      // T4: its file left the closure while the closure gained a root at a slot the deployed commit uses for nothing.
      // That is how a root moved to another file at another slot looks: the new code would start on empty storage
      // while the facets that keep their code read the old slot. A facet that only stops reading a root passes.
      say(
        `no longer reads ${named(r)} (${r.unit.rel}, at ${slotText(r)}) and now reads ${fresh.map((h) => `${named(h)} (${h.unit.rel}, at ${slotText(h)})`).join(", ")}, ` +
          `where the deployed commit places no storage: a storage root moved to another slot starts on empty storage (fail closed: keep it at its slot)`,
      );
    } else {
      notes.push(`${facet}: no longer reads ${named(r)} (${r.unit.rel})`);
    }
  }

  // 2. the facet itself: its state variables, and its ABI
  const bFacet = base.container(rel, facet);
  const hFacet = head.container(rel, facet);
  if (!bFacet || !hFacet) {
    say(`no contract ${facet} in ${rel} (${!bFacet ? "baseline" : "HEAD"})`);
    return { problems, notes, changed };
  }
  let bLine, hLine;
  try {
    bLine = base.lineage(bFacet);
    hLine = head.lineage(hFacet);
  } catch (e) {
    say(e.message);
    return { problems, notes, changed };
  }
  const vars = (line) => line.filter((c) => c.kind !== "interface" && c.kind !== "library").flatMap((c) => c.stateVars.map((v) => `${c.name}.${v.text} ${v.name}`));
  const bv = vars(bLine);
  const hv = vars(hLine);
  if (bv.join("|") !== hv.join("|")) say(`its own state variables changed: [${bv.join(", ")}] → [${hv.join(", ")}] (a facet's slots are the diamond's)`);
  for (const c of bLine) for (const v of c.stateVars) if (v.flags.includes("public")) say(`a public state variable ${c.name}.${v.name}: its getter isn't checked (fail closed)`);
  const fns = (line) => line.filter((c) => c.kind !== "interface" && c.kind !== "library").flatMap((c) => c.functions.filter((f) => f.kind === "function" && (f.vis === "external" || f.vis === "public") && f.body).map((f) => ({ f, c })));
  const sig = (f) => `${f.name}(${f.params.map((x) => x.text).join(",")})`;
  const hFns = new Map();
  for (const x of fns(hLine)) if (!hFns.has(sig(x.f))) hFns.set(sig(x.f), x);
  const seenB = new Set();
  // the functions this replace retires on purpose (lib/replace.json's "remove", reviewed): the upgrade sends a Remove
  // cut for exactly these, so their selectors leave the diamond with the old code instead of staying callable
  const gone = new Set(removed);
  for (const { f, c } of fns(bLine)) {
    const s = sig(f);
    if (seenB.has(s)) continue; // an override further up the lineage
    seenB.add(s);
    const h = hFns.get(s);
    if (!h) {
      if (gone.has(s)) notes.push(`${facet}: ${s} leaves the diamond, named in lib/replace.json's "remove"`);
      else say(`the function ${s} is gone or changed its parameters (its selector would leave the diamond; if it is retired on purpose, name it in this replace's lib/replace.json "remove": ["${s}"], reviewed)`);
      continue;
    }
    const bret = f.returns.map((x) => x.text).join(",");
    const hret = h.f.returns.map((x) => x.text).join(",");
    if (bret !== hret) say(`${s} returned (${bret}), now (${hret})`);
    const bd = { file: c.file, container: c.name, name: f.name };
    const hd = { file: h.c.file, container: h.c.name, name: h.f.name };
    f.params.forEach((x, i) => walk(x.type, h.f.params[i].type, bd, hd, "strict", `${s} parameter ${i}`));
    if (bret === hret) f.returns.forEach((x, i) => walk(x.type, h.f.returns[i].type, bd, hd, "strict", `${s} return ${i}`));
  }
  // a "remove" that names a function the build still has, or one the deployed commit never had, is a mistake in the
  // entry: fail closed (the server's own check wants the Remove cut to be exactly what the loupe shows as dropped)
  for (const s of gone) {
    if (hFns.has(s)) say(`lib/replace.json's "remove" names ${s}, which the build still has`);
    else if (!seenB.has(s)) say(`lib/replace.json's "remove" names ${s}, which the deployed commit's ${facet} doesn't have`);
  }
  return { problems, notes, changed };
}

/**
 * Facets (by name → repo-relative source) of `head` whose external or public functions take or return (directly, or
 * held inside another struct) a struct whose identity is in `changed`: [{ facet, fn, struct }].
 */
export function abiUsers(head, facets, changed) {
  const out = [];
  if (!changed.size) return out;
  for (const [facet, rel] of facets) {
    let c;
    try {
      c = head.container(rel, facet);
    } catch (e) {
      out.push({ facet, fn: "?", struct: `(can't read ${rel}: ${e.message})` });
      continue;
    }
    if (!c) continue;
    for (const x of head.lineage(c)) {
      if (x.kind === "interface" || x.kind === "library") continue;
      for (const f of x.functions) {
        if (f.kind !== "function" || (f.vis !== "external" && f.vis !== "public")) continue;
        const hit = [...f.params, ...f.returns].map((p) => touches(head, p.type, { file: x.file, container: x.name }, changed, new Set())).find(Boolean);
        if (hit) out.push({ facet, fn: `${f.name}(${f.params.map((p) => p.text).join(",")})`, struct: hit });
      }
    }
  }
  return out;
}

function touches(tree, t, d, changed, seen) {
  if (t.kind === "array") return touches(tree, t.of, d, changed, seen);
  if (t.kind === "mapping" || ELEMENTARY.test(t.name)) return null;
  const rel = d.file.slice(d.file.indexOf(":") + 1);
  const def = tree.resolve(rel, d.container, t.name);
  if (def?.kind !== "struct") return null;
  const id = identity(def);
  if (changed.has(id)) return def.name;
  if (seen.has(id)) return null;
  seen.add(id);
  for (const m of def.members) {
    const hit = touches(tree, m.type, def, changed, seen);
    if (hit) return `${def.name}.${m.name}: ${hit}`;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// the checkout, the gate's check and the server's
// ---------------------------------------------------------------------------------------------------------------

/** HEAD: this checkout's files. */
export function headTree(root) {
  return new SourceTree(
    (rel) => {
      const f = path.join(root, rel);
      return existsSync(f) && statSync(f).isFile() ? readFileSync(f, "utf8") : null;
    },
    "HEAD",
    () => solFiles(root),
  );
}

/** Every .sol file under root/contracts (repo-relative). */
function solFiles(root) {
  const out = [];
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f.endsWith(".sol")) out.push(path.relative(root, p).split(path.sep).join("/"));
    }
  };
  if (existsSync(path.join(root, "contracts"))) walk(path.join(root, "contracts"));
  return out;
}

const CBOR = /a2646970667358221220[0-9a-f]{64}64736f6c6343[0-9a-f]{6}0033/g;
/**
 * Runtime code as the Replace step compares it: lower-case hex without 0x, every immutable's bytes zeroed (the
 * artifact's `immutableReferences`; no facet has one today) and the compiler's CBOR metadata (the source hashes,
 * which change with any comment) removed. game/upgrade.mjs compares with it; the gate skips a deployed code that is
 * already the build's with it.
 */
export function comparableCode(code, immutableReferences = {}) {
  let h = String(code ?? "").toLowerCase().replace(/^0x/, "");
  for (const refs of Object.values(immutableReferences ?? {})) {
    for (const { start, length } of refs) h = h.slice(0, start * 2) + "0".repeat(length * 2) + h.slice((start + length) * 2);
  }
  return h.replace(CBOR, "");
}
/** keccak256 of `comparableCode`: lib/replace.json's `deployed[].code`. */
export const codeHashOf = (code, immutableReferences) => keccak256("0x" + comparableCode(code, immutableReferences));

/** sha256 over a facet's import closure in `tree` (each file's path and text): the sources a check covered. */
export function closureDigest(tree, rel) {
  const h = createHash("sha256");
  for (const u of [...tree.closure(rel)].sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))) {
    h.update(u.rel);
    h.update("\0");
    h.update(tree.read(u.rel));
    h.update("\0");
  }
  return "0x" + h.digest("hex");
}

/** A contract's source file (repo-relative): its artifact's sourceName, else the first contracts/ file declaring it. */
export function sourceOf(root, name) {
  const art = findArtifact(root, name);
  if (art?.sourceName) return art.sourceName;
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) {
        const r = walk(p);
        if (r) return r;
      } else if (f.endsWith(".sol") && new RegExp(`\\b(contract|library|interface)\\s+${name}\\b`).test(readFileSync(p, "utf8"))) return path.relative(root, p);
    }
    return null;
  };
  return walk(path.join(root, "contracts"));
}

const artifactIndexes = new Map();
function findArtifact(root, name) {
  if (!artifactIndexes.has(root)) {
    const index = new Map();
    const dir = path.join(root, "artifacts", "contracts");
    const walk = (d) => {
      for (const f of readdirSync(d)) {
        const p = path.join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (f.endsWith(".json") && !f.endsWith(".dbg.json")) index.set(f.slice(0, -5), p);
      }
    };
    if (existsSync(dir)) walk(dir);
    artifactIndexes.set(root, index);
  }
  const p = artifactIndexes.get(root).get(name);
  return p ? JSON.parse(readFileSync(p, "utf8")) : null;
}

const abiProblem = (facet, u, how) => `${facet}: ${u.facet}.${u.fn} takes or returns ${u.struct}, which this change alters, and ${u.facet} ${how}: its old code answers in the old shape and the served ABI won't decode it`;

/**
 * The full rule for one replace against the commit its deployed code was built from (`base`, read through git:
 * storage-rule-git.mjs): { ok, problems, notes, checked }. `others`: facet name → source for every facet that keeps
 * its code. `checked` ({ sources, changed }) is what lib/replace.json records once it passes, for the server.
 */
export function checkReplace({ head, base, facet, rel, others = new Map(), newStorage = [], removed = [] }) {
  const r = checkFacet({ base, head, rel, facet, newStorage, removed });
  for (const u of abiUsers(head, others, r.changed)) r.problems.push(abiProblem(facet, u, "is not replaced"));
  let sources = null;
  try {
    sources = closureDigest(head, rel);
  } catch (e) {
    r.problems.push(`${facet}: ${e.message}`);
  }
  // the new storage it passed with is part of what it passed for (a record made with another "newStorage" is stale)
  const acks = [...new Set(newStorage)].sort();
  // and so are the functions it retires (a record made with another "remove" is stale)
  const gone = acksOf(removed);
  return { ok: r.problems.length === 0, problems: r.problems, notes: r.notes, checked: { sources, changed: [...r.changed].sort(), ...(acks.length ? { newStorage: acks } : {}), ...(gone.length ? { removed: gone } : {}) } };
}

/**
 * What the game server checks before it replaces a facet. It can't read git (game/ops/public.sb lets the live server
 * start no other process and read nothing outside its checkout), so lib/replace.json carries the gate's result for the
 * deployed entry: `checked.sources`, the digest of exactly the source files the full rule passed for, must be this
 * checkout's; and no facet that keeps its code on this world may take or return a struct the change altered
 * (`checked.changed`). Anything missing fails closed.
 */
export function verifyChecked({ root, facet, rel, deployed, others = new Map(), trees = {}, newStorage = [], removed = [] }) {
  const head = (trees.head ??= headTree(root));
  const c = deployed?.checked;
  const rerun = RERUN;
  if (!c?.sources || !Array.isArray(c.changed)) return { ok: false, problems: [`${facet}: lib/replace.json records no passing storage-rule check against ${String(deployed?.commit).slice(0, 12)}: ${rerun}`] };
  if (!sameAcks(c, newStorage)) return { ok: false, problems: [`${facet}: the storage-rule check in lib/replace.json passed with another "newStorage" (${(c.newStorage ?? []).join(", ") || "none"}; the entry names ${acksOf(newStorage).join(", ") || "none"}): ${rerun}`] };
  if (!sameGone(c, removed)) return { ok: false, problems: [`${facet}: the storage-rule check in lib/replace.json passed with another "remove" (${(c.removed ?? []).join(", ") || "none"}; the entry names ${acksOf(removed).join(", ") || "none"}): ${rerun}`] };
  let digest;
  try {
    digest = closureDigest(head, rel);
  } catch (e) {
    return { ok: false, problems: [`${facet}: ${e.message}`] };
  }
  if (digest !== c.sources) return { ok: false, problems: [`${facet}: the storage-rule check in lib/replace.json covered other sources (${c.sources.slice(0, 12)}…; this checkout's are ${digest.slice(0, 12)}…): ${rerun}`] };
  const problems = abiUsers(head, others, new Set(c.changed)).map((u) => abiProblem(facet, u, "keeps its code on this world"));
  return { ok: problems.length === 0, problems, notes: [] };
}

/** An entry's "newStorage", as a record carries it: unique, sorted. */
const acksOf = (list) => [...new Set(list ?? [])].sort();
/** Does record `c` cover exactly the new storage `newStorage` names (U4)? */
const sameAcks = (c, newStorage) => JSON.stringify(c?.newStorage ?? []) === JSON.stringify(acksOf(newStorage));
/** Does record `c` cover exactly the functions `removed` retires? */
const sameGone = (c, removed) => JSON.stringify(c?.removed ?? []) === JSON.stringify(acksOf(removed));
/** A storage root's identity as "newStorage" names it: "<file>:<library or contract>:<struct>". */
const ROOT_ID = /^[^:\s]+\.sol:[A-Za-z_$][\w$]*:[A-Za-z_$][\w$]*$/;
/**
 * A function as "remove" / "removes" name it: its canonical signature, elementary types only ("shopBuy(uint256,uint256)",
 * "ammSwapExactIn(uint256[],uint256,uint256,address)"), so its selector can be worked out here without the old ABI. A
 * function that takes a struct, an enum or a contract type is not accepted (fail closed: spell it as the tuple it
 * encodes to once that is needed, and extend this).
 */
const ELEM = "(?:u?int(?:8|16|24|32|40|48|56|64|72|80|88|96|104|112|120|128|136|144|152|160|168|176|184|192|200|208|216|224|232|240|248|256)|address|bool|string|bytes(?:[1-9]|[12][0-9]|3[0-2])?)(?:\\[[0-9]*\\])*";
const FN_SIG = new RegExp(`^[A-Za-z_$][\\w$]*\\((?:${ELEM}(?:,${ELEM})*)?\\)$`);
export const isFunctionSignature = (x) => typeof x === "string" && FN_SIG.test(x);
/** The 4-byte selector of a canonical function signature. */
export const selectorOf = (signature) => keccak256(toUtf8Bytes(signature)).slice(0, 10);
const HASH = /^0x[0-9a-f]{64}$/;

/** lib/replace.json, checked for shape. */
export function readReplaceList(root) {
  const file = path.join(root, "lib", "replace.json");
  if (!existsSync(file)) return { replaces: [] };
  const list = JSON.parse(readFileSync(file, "utf8"));
  const ids = new Set();
  for (const e of list.replaces ?? []) {
    if (!e.facet || !e.reason) throw new Error(`lib/replace.json: every entry needs "facet" and "reason" (${JSON.stringify(e)})`);
    if (e.keep) continue;
    if (!e.id || !e.module || !Array.isArray(e.deployed) || !e.deployed.length) throw new Error(`lib/replace.json: a replace needs "id", "module" and "deployed" (${e.facet})`);
    if (ids.has(e.id)) throw new Error(`lib/replace.json: the id ${e.id} is used twice`);
    ids.add(e.id);
    for (const d of e.deployed) if (!/^[0-9a-f]{40}$/.test(d.commit ?? "") || !/^0x[0-9a-f]{64}$/.test(d.code ?? "")) throw new Error(`lib/replace.json: ${e.id}: "deployed" needs a full commit id and a 32-byte code hash`);
    if (e.applied !== undefined && (!Array.isArray(e.applied) || !e.applied.length || e.applied.some((w) => typeof w !== "string" || !w.trim()))) {
      throw new Error(`lib/replace.json: ${e.id}: "applied" names the worlds that have run it (["sendy.gg"]), or is left out`);
    }
    if (e.newStorage !== undefined && (!Array.isArray(e.newStorage) || !e.newStorage.length || e.newStorage.some((x) => typeof x !== "string" || !ROOT_ID.test(x)))) {
      throw new Error(`lib/replace.json: ${e.id}: "newStorage" names the new storage roots the replace brings ("<file>:<library>:<struct>"), or is left out`);
    }
    if (e.remove !== undefined && (!Array.isArray(e.remove) || !e.remove.length || e.remove.some((x) => !isFunctionSignature(x)) || new Set(e.remove).size !== e.remove.length)) {
      throw new Error(`lib/replace.json: ${e.id}: "remove" names the functions the replace retires, each once, by canonical signature ("shopBuy(uint256,uint256)"), or is left out`);
    }
  }
  // "removes": functions of a facet or module lib/world.json no longer has, taken off a world that still serves them
  for (const e of list.removes ?? []) {
    if (!e.id || !e.reason || !Array.isArray(e.functions) || !e.functions.length) throw new Error(`lib/replace.json: every "removes" entry needs "id", "reason" and "functions" (${JSON.stringify(e).slice(0, 120)})`);
    if (ids.has(e.id)) throw new Error(`lib/replace.json: the id ${e.id} is used twice`);
    ids.add(e.id);
    if (e.functions.some((x) => !isFunctionSignature(x)) || new Set(e.functions).size !== e.functions.length) {
      throw new Error(`lib/replace.json: ${e.id}: "functions" names what leaves the diamond, each once, by canonical signature ("oldThing(uint256)")`);
    }
    if (e.module !== undefined && (typeof e.module !== "string" || !e.module)) throw new Error(`lib/replace.json: ${e.id}: "module" is the retired module's id, or is left out`);
    if (e.facets !== undefined && (!Array.isArray(e.facets) || e.facets.some((x) => typeof x !== "string" || !x))) throw new Error(`lib/replace.json: ${e.id}: "facets" names the retired facets, or is left out`);
  }
  // "inits": an edited initialiser of a module a world already has, acknowledged (what it would set was set by hand)
  for (const e of list.inits ?? []) {
    if (!e.module || !e.reason || !HASH.test(e.initCode ?? "") || !HASH.test(e.initData ?? "")) {
      throw new Error(`lib/replace.json: every "inits" entry needs "module", "reason", "initCode" and "initData" (the two hashes the upgrade's message spells out) (${JSON.stringify(e).slice(0, 120)})`);
    }
  }
  return list;
}

// ---------------------------------------------------------------------------------------------------------------
// which records the gate checks (owner, 2026-11: a replace already applied, or whose deployed code is already the
// build's, is not re-checked, so unrelated commits deploy cleanly)
// ---------------------------------------------------------------------------------------------------------------

/** The replace ids a save has applied (its world.json `replaced`); none when there is no such file. */
export function appliedIn(worldFile) {
  if (!worldFile || !existsSync(worldFile)) return new Set();
  const m = JSON.parse(readFileSync(worldFile, "utf8"));
  return new Set((m.replaced ?? []).map((r) => r?.id).filter(Boolean));
}

/** The build's artifact of a contract under root/artifacts, or null. */
export const builtArtifact = (root) => (name) => findArtifact(root, name);

/**
 * Why the gate needn't check deployed record `d` of entry `e`, or null: the target world has applied the entry
 * (`applied`: its save's ids), lib/replace.json marks it applied on every world that will run it, or the deployed code
 * is already the build's (`built(facet)`, its artifact: the server then records it as current and reads no check).
 */
export function skipReason(e, d, o = {}) {
  return skipOf(e, d, o)?.why ?? null;
}
/** skipReason with its kind: "save" (the target world applied it), "mark" (lib/replace.json's "applied") or "built". */
function skipOf(e, d, { applied = new Set(), built = () => null } = {}) {
  if (applied.has(e.id)) return { kind: "save", why: "applied on this world (its save's world.json lists it in `replaced`)" };
  if (e.applied?.length) return { kind: "mark", why: `applied on ${e.applied.join(", ")} (lib/replace.json's "applied")` };
  let a = null;
  try {
    a = built(e.facet);
  } catch {
    a = null;
  }
  if (a?.deployedBytecode && a.deployedBytecode !== "0x" && codeHashOf(a.deployedBytecode, a.immutableReferences) === String(d.code).toLowerCase()) {
    return { kind: "built", why: "the deployed code is already the build's (the server records it as current and sends nothing)" };
  }
  return null;
}

const RERUN = "run node game/tools/storage-rule.mjs --check --write where git has the history, and commit lib/replace.json";

/**
 * Every pending record (not skipped by skipReason) whose `checked.sources` is not this checkout's closure digest:
 * [{ id, facet, commit, why }]. No git needed: a test runs it, so a stale record fails at review time (and at
 * auto-deploy's test step, which names the live save's applied ids), not at the deploy.
 */
export function staleRecords({ root, list = readReplaceList(root), head = headTree(root), applied = new Set(), built = builtArtifact(root) }) {
  const out = [];
  for (const e of list.replaces ?? []) {
    if (e.keep) continue;
    const rel = sourceOf(root, e.facet);
    for (const d of e.deployed) {
      if (skipReason(e, d, { applied, built })) continue;
      let digest;
      try {
        digest = closureDigest(head, rel);
      } catch (err) {
        out.push({ id: e.id, facet: e.facet, commit: d.commit, why: `its sources can't be read (${err.message}): ${RERUN}` });
        continue;
      }
      if (d.checked?.sources !== digest) {
        out.push({
          id: e.id,
          facet: e.facet,
          commit: d.commit,
          why: `${d.checked?.sources ? `its recorded check covered other sources (${d.checked.sources.slice(0, 12)}…; this checkout's are ${digest.slice(0, 12)}…)` : "no check is recorded"}: ${RERUN}`,
        });
      } else if (!sameAcks(d.checked, e.newStorage)) {
        out.push({ id: e.id, facet: e.facet, commit: d.commit, why: `its recorded check passed with another "newStorage" (${(d.checked.newStorage ?? []).join(", ") || "none"}): ${RERUN}` });
      } else if (!sameGone(d.checked, e.remove)) {
        out.push({ id: e.id, facet: e.facet, commit: d.commit, why: `its recorded check passed with another "remove" (${(d.checked.removed ?? []).join(", ") || "none"}): ${RERUN}` });
      }
    }
  }
  return out;
}

/**
 * The gate's check of lib/replace.json (the CLI): every record skipReason doesn't skip, against its deployed commit
 * (`baseOf(commit)`: that commit's tree, through git), with its recorded check current (with `write`: recorded).
 * Returns { bad, lines }; `list` is updated in place when writing.
 */
export function checkList({ root, list, head = headTree(root), baseOf, others = new Map(), applied = new Set(), built = builtArtifact(root), write = false, entry = null }) {
  const lines = [];
  const bases = {};
  let bad = 0;
  for (const e of list.replaces ?? []) {
    if (e.keep || (entry && e.id !== entry)) continue;
    const rel = sourceOf(root, e.facet);
    for (const d of e.deployed) {
      const skip = skipOf(e, d, { applied, built });
      // U5: --write re-records a replace that is skipped because it was applied (lib/replace.json's mark, or the save
      // named): its record then stays this checkout's, so lib/replace.json read without its marks is current too. Its
      // outcome never fails the run (no world it must still reach has that code); a deployed code already the build's
      // needs no record at all
      const again = write && (skip?.kind === "mark" || skip?.kind === "save");
      if (skip && !again) {
        lines.push(`skip ${e.id} (${rel}) against ${d.commit.slice(0, 12)}: ${skip.why}`);
        continue;
      }
      let r;
      try {
        r = checkReplace({ head, base: (bases[d.commit] ??= baseOf(d.commit)), facet: e.facet, rel, others, newStorage: e.newStorage ?? [], removed: e.remove ?? [] });
      } catch (err) {
        r = { ok: false, problems: [`${e.facet}: ${err.message}`], notes: [], checked: null };
      }
      const recorded = JSON.stringify(d.checked ?? null) === JSON.stringify(r.ok ? r.checked : null);
      if (write) {
        if (r.ok) d.checked = r.checked;
        // an applied replace that no longer passes against its old base keeps the record it had: it never runs again
        // on the world that applied it, and a later commit may legitimately bring new storage into its closure (V12)
        else if (!again) delete d.checked;
      } else if (r.ok && !recorded) r.problems.push(`${e.facet}: lib/replace.json's recorded check (deployed[].checked) is ${d.checked ? "stale" : "missing"}: ${RERUN} (the server replaces only on it)`);
      const ok = r.ok && (write || recorded);
      if (again) {
        lines.push(`${r.ok ? "ok  " : "old "} ${e.id} (${rel}) against ${d.commit.slice(0, 12)}: ${r.ok ? "check recorded" : "it no longer passes against that commit: its record is left as it was"} (${skip.why}: never run there again, so this fails nothing)`);
      } else {
        lines.push(`${ok ? "ok  " : "FAIL"} ${e.id} (${rel}) against ${d.commit.slice(0, 12)}${write ? (r.ok ? ": check recorded" : ": no check recorded") : ""}`);
      }
      for (const p of r.problems) lines.push(`     - ${p}`);
      for (const n of r.notes) lines.push(`     · ${n}`);
      if (!ok && !again) bad++;
    }
  }
  return { bad, lines };
}

// ---------------------------------------------------------------------------------------------------------------
// the CLI (the gate step: it reads the deployed commits through git)
// ---------------------------------------------------------------------------------------------------------------

async function main(argv) {
  const arg = (k) => {
    const i = argv.indexOf(k);
    return i < 0 ? null : argv[i + 1];
  };
  if (!argv.includes("--check")) {
    console.error("usage: node game/tools/storage-rule.mjs --check [--write] [--entry <id>] [--root <dir>] [--applied-from <save>/world.json]");
    return 2;
  }
  const write = argv.includes("--write");
  const { commitTree } = await import("./storage-rule-git.mjs");
  const root = path.resolve(arg("--root") ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."));
  const list = readReplaceList(root);
  const world = JSON.parse(readFileSync(path.join(root, "lib", "world.json"), "utf8"));
  const replaced = new Set(list.replaces.filter((e) => !e.keep).map((e) => e.facet));
  const others = new Map();
  for (const name of [...world.core.facets, ...world.modules.flatMap((m) => m.facets)]) if (!replaced.has(name)) others.set(name, sourceOf(root, name));
  const from = arg("--applied-from");
  if (from && !existsSync(from)) throw new Error(`--applied-from ${from}: no such file`);
  const applied = appliedIn(from);
  if (from) console.log(`the save ${from} has applied ${applied.size} replace(s): those are not checked again`);
  const { bad, lines } = checkList({ root, list, head: headTree(root), baseOf: (commit) => commitTree(root, commit), others, applied, write, entry: arg("--entry") });
  for (const l of lines) console.log(l);
  if (write) writeFileSync(path.join(root, "lib", "replace.json"), JSON.stringify(list, null, 2) + "\n");
  console.log(bad ? `storage rule: ${bad} replace(s) fail` : `storage rule: every replace passes${write ? " (recorded in lib/replace.json)" : ""}`);
  return bad ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`storage rule: ${e.message}`);
      process.exit(1);
    },
  );
}
