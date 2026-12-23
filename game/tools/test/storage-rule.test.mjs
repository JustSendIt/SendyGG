// The storage rule a facet Replace must pass (game/tools/storage-rule.mjs, lib/replace.json): synthetic sources for
// each rule, the real tree parsed whole, and lib/replace.json's shape.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { keccak256, toUtf8Bytes } from "ethers";
import {
  SourceTree,
  abiUsers,
  appliedIn,
  builtArtifact,
  checkFacet,
  checkList,
  checkReplace,
  closureDigest,
  codeHashOf,
  erc7201,
  headTree,
  isFunctionSignature,
  parseSource,
  readReplaceList,
  rootsOf,
  selectorOf,
  skipReason,
  sourceOf,
  staleRecords,
  verifyChecked,
} from "../storage-rule.mjs";
import { commitTree } from "../storage-rule-git.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");

const LIB = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/// @notice A loan, kept in a mapping and returned by nobody's view but V's.
struct Loan {
    address lender;
    uint256 amount;
}
/// @notice An offer, returned by F's own view.
struct Offer {
    address maker;
    uint256 price;
}
struct Inner {
    uint64 a;
    uint64 b;
}
enum Status {
    NONE,
    ACTIVE
}
error XNotFound(uint256 id);

library LibX {
    /// @dev keccak256("test.x") - 1 & ~0xff (a "// comment" in a string: "http://x")
    bytes32 internal constant STORAGE_POSITION = 0xa9abb96091a3d6e5676fd525287b44e3b0b34dfa4023628ed0016104994b4b00;
    uint256 internal constant SIZE = 25;

    struct Place {
        uint256 id;
        uint192 score;
        uint64 at;
    }

    /// @custom:storage-location erc7201:test.x
    struct Storage {
        bool initialized;
        mapping(uint256 => Loan) loans;
        mapping(uint256 => Offer) offers;
        Inner inner;
        Place[SIZE] board;
        Place[] list;
        Status status;
        mapping(address user => mapping(uint256 => Loan)) nested;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }
}
`;
const FACET = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;
import {LibX, Offer, Status, XNotFound} from "./LibX.sol";
import "./Guarded.sol";

/* the facet being replaced */
contract F is Guarded {
    function offerOf(uint256 id) external view returns (Offer memory) {
        if (id == 0) revert XNotFound(id);
        return LibX.s().offers[id];
    }
    function statusOf() external view returns (Status) {
        return LibX.s().status;
    }
    function count(uint256 a, address b) external nonReentrant("x") returns (uint256 n) {
        n = a + uint160(b);
    }
}
`;
const VIEW = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;
import "./LibX.sol";
/// a facet that is not replaced: on a live diamond it keeps its old code
contract V {
    function loanOf(uint256 id) external view returns (Loan memory) {
        return LibX.s().loans[id];
    }
}
`;
const GUARDED = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;
abstract contract Guarded {
    modifier nonReentrant(bytes32 key) {
        _;
    }
}
`;
const BASE = { "contracts/LibX.sol": LIB, "contracts/F.sol": FACET, "contracts/V.sol": VIEW, "contracts/Guarded.sol": GUARDED };
const tree = (files, label) => new SourceTree((rel) => files[rel] ?? null, label, () => Object.keys(files));
/** HEAD = the baseline with `edit` applied to one file: [file, from, to] (from must occur). */
function check(...edits) {
  const head = { ...BASE };
  for (const [f, from, to] of edits) {
    assert.ok(head[f].includes(from), `the edit's text "${from}" is in ${f}`);
    head[f] = head[f].replace(from, to);
  }
  const b = tree(BASE, "base");
  const h = tree(head, "head");
  const r = checkFacet({ base: b, head: h, rel: "contracts/F.sol", facet: "F" });
  return { ...r, users: abiUsers(h, new Map([["V", "contracts/V.sol"]]), r.changed) };
}
const L = "contracts/LibX.sol";
const F = "contracts/F.sol";

test("an unchanged facet passes, and the parser reads the declarations", () => {
  const r = check();
  assert.deepEqual(r.problems, []);
  assert.equal(r.users.length, 0);
  const u = parseSource(LIB, "x");
  assert.deepEqual(
    u.containers.get("LibX").defs.get("Storage").members.map((m) => `${m.text} ${m.name}`),
    ["bool initialized", "mapping(uint256 => Loan) loans", "mapping(uint256 => Offer) offers", "Inner inner", "LibX.Place[SIZE] board".replace("LibX.", ""), "Place[] list", "Status status", "mapping(address => mapping(uint256 => Loan)) nested"],
  );
  assert.equal(u.containers.get("LibX").defs.get("Storage").storageLocation, "test.x");
  const roots = rootsOf(tree(BASE, "b"), [tree(BASE, "b").unit(L)]);
  assert.deepEqual([...roots.values()].map((x) => `${x.container.name}.${x.def.name}:${x.accessors.map((f) => f.name)}`), ["LibX.Storage:s"]);
});

test("a member appended at the end of the storage root passes", () => {
  assert.deepEqual(check([L, "        mapping(address user => mapping(uint256 => Loan)) nested;\n", "        mapping(address user => mapping(uint256 => Loan)) nested;\n        uint256 added;\n"]).problems, []);
});

test("a member inserted, removed, reordered or retyped in the root is refused", () => {
  const ins = check([L, "        bool initialized;\n", "        bool initialized;\n        uint256 wedged;\n"]);
  assert.match(ins.problems.join("\n"), /struct Storage .* member 1 was `mapping\(uint256 => Loan\) loans`, is now `uint256 wedged`/);
  assert.match(check([L, "        Status status;\n", ""]).problems.join("\n"), /member 6 was `Status status`/);
  assert.match(check([L, "        mapping(uint256 => Loan) loans;\n        mapping(uint256 => Offer) offers;\n", "        mapping(uint256 => Offer) offers;\n        mapping(uint256 => Loan) loans;\n"]).problems.join("\n"), /member 1 was/);
  assert.match(check([L, "        bool initialized;\n", "        uint8 initialized;\n"]).problems.join("\n"), /member 0 was `bool initialized`, is now `uint8 initialized`/);
  assert.match(check([L, "        Status status;\n", "        Status state;\n"]).problems.join("\n"), /member 6 was `Status status`, is now `Status state`/, "a renamed member too");
});

test("a struct held by value, or as an array element, may not change at all", () => {
  assert.match(check([L, "    uint64 b;\n}", "    uint64 b;\n    uint64 c;\n}"]).problems.join("\n"), /struct Inner .* gained `uint64 c`: it is held by value/);
  assert.match(check([L, "        uint64 at;\n    }", "        uint64 at;\n        bool flag;\n    }"]).problems.join("\n"), /struct Place .* gained `bool flag`/);
  assert.match(check([L, "    uint64 a;\n", "    uint32 a;\n"]).problems.join("\n"), /struct Inner .* member 0 was `uint64 a`, is now `uint32 a`/);
});

test("a struct that is a mapping's value may gain members at its end, unless a facet that keeps its code returns it", () => {
  const r = check([L, "    uint256 amount;\n}", "    uint256 amount;\n    bytes32 pin;\n}"]);
  assert.deepEqual(r.problems, [], "the storage itself is safe");
  // ... but V, not replaced, returns Loan in its ABI: round 1's NftLoanOffer.pin, which NftLoanViewFacet returns
  assert.deepEqual(r.users.map((u) => `${u.facet}.${u.fn}: ${u.struct}`), ["V.loanOf(uint256): Loan"]);
  // inserting into it is still refused
  assert.match(check([L, "    address lender;\n", "    bytes32 pin;\n    address lender;\n"]).problems.join("\n"), /struct Loan .* member 0 was `address lender`/);
});

test("a struct the replaced facet's own views return may not change at all (the ABI rule)", () => {
  const r = check([L, "    uint256 price;\n}", "    uint256 price;\n    bytes32 pin;\n}"]);
  assert.match(r.problems.join("\n"), /struct Offer \(offerOf\(uint256\) return 0\) gained `bytes32 pin`/);
});

test("the slot, its constant and the storage location must not move", () => {
  assert.match(check([L, "= 0xa9ab", "= 0xa9ac"]).problems.join("\n"), /the slot constant LibX\.STORAGE_POSITION changed/);
  assert.match(check([L, "bytes32 position = STORAGE_POSITION;", "bytes32 position = keccak256(\"other\");"]).problems.join("\n"), /the function that places LibX\.Storage at its slot changed/);
  assert.match(check([L, "erc7201:test.x", "erc7201:test.y"]).problems.join("\n"), /storage location changed/);
  assert.match(check([L, "SIZE = 25", "SIZE = 26"]).problems.join("\n"), /the array size SIZE changed \(25 → 26\)/);
});

test("enums may only gain values at their end; a value type keeps its underlying type", () => {
  assert.deepEqual(check([L, "    ACTIVE\n}", "    ACTIVE,\n    CLOSED\n}"]).problems, []);
  assert.match(check([L, "    NONE,\n    ACTIVE\n}", "    ACTIVE,\n    NONE\n}"]).problems.join("\n"), /enum Status .* changed/);
});

test("the facet's functions keep their selectors and return types", () => {
  assert.match(check([F, "function statusOf()", "function stateOf()"]).problems.join("\n"), /the function statusOf\(\) is gone or changed its parameters/);
  assert.match(check([F, "function count(uint256 a, address b)", "function count(uint256 a, uint256 b)"]).problems.join("\n"), /count\(uint256,address\) is gone/);
  assert.match(check([F, "returns (uint256 n)", "returns (uint128 n)"]).problems.join("\n"), /count\(uint256,address\) returned \(uint256\), now \(uint128\)/);
  // a new function, a renamed parameter or a changed body is fine
  assert.deepEqual(check([F, "    function statusOf()", "    function added() external pure returns (uint256) { return 1; }\n    function statusOf()"], [F, "uint256 a, address b", "uint256 x, address b"], [F, "n = a + uint160(b);", "n = x;"]).problems, []);
});

test("M2: a function the replace retires passes only when lib/replace.json's \"remove\" names it; a name the build keeps or the deployed commit never had is refused", () => {
  const b = tree(BASE, "base");
  const gone = { ...BASE, [F]: BASE[F].replace("function count(uint256 a, address b)", "function countBy(uint256 a, address b, uint256 deadline)") };
  const h = tree(gone, "head");
  // unnamed: refused, and the message says how a reviewed removal is written
  const plain = checkFacet({ base: b, head: h, rel: F, facet: "F" });
  assert.match(plain.problems.join("\n"), /the function count\(uint256,address\) is gone or changed its parameters .*"remove": \["count\(uint256,address\)"\]/);
  // named: a note, no problem; the record carries the list, and the server's check wants the same list
  const named = checkFacet({ base: b, head: h, rel: F, facet: "F", removed: ["count(uint256,address)"] });
  assert.deepEqual(named.problems, []);
  assert.match(named.notes.join("\n"), /F: count\(uint256,address\) leaves the diamond, named in lib\/replace\.json's "remove"/);
  const r = checkReplace({ head: h, base: b, facet: "F", rel: F, removed: ["count(uint256,address)"] });
  assert.equal(r.ok, true, r.problems.join("; "));
  assert.deepEqual(r.checked.removed, ["count(uint256,address)"]);
  const deployed = { commit: "a".repeat(40), code: "0x" + "b".repeat(64), checked: r.checked };
  const args = { root: "/nowhere", facet: "F", rel: F, deployed, trees: { head: tree(gone, "h") } };
  assert.equal(verifyChecked({ ...args, removed: ["count(uint256,address)"] }).ok, true);
  assert.match(verifyChecked(args).problems[0], /passed with another "remove" \(count\(uint256,address\); the entry names none\)/);
  assert.match(verifyChecked({ ...args, removed: ["count(uint256,address)", "statusOf()"] }).problems[0], /passed with another "remove"/);
  // a record made without a list never covers an entry that has one
  const bare = checkReplace({ head: b, base: b, facet: "F", rel: F });
  assert.equal(bare.checked.removed, undefined);
  assert.match(verifyChecked({ root: "/nowhere", facet: "F", rel: F, deployed: { ...deployed, checked: bare.checked }, trees: { head: tree(BASE, "h") }, removed: ["count(uint256,address)"] }).problems[0], /passed with another "remove" \(none; the entry names count\(uint256,address\)\)/);
  // a name the build still has, and a name the deployed commit never had
  assert.match(checkFacet({ base: b, head: h, rel: F, facet: "F", removed: ["count(uint256,address)", "statusOf()"] }).problems.join("\n"), /"remove" names statusOf\(\), which the build still has/);
  assert.match(checkFacet({ base: b, head: h, rel: F, facet: "F", removed: ["count(uint256,address)", "never(uint256)"] }).problems.join("\n"), /"remove" names never\(uint256\), which the deployed commit's F doesn't have/);
  // the selector the cut carries is the signature's
  assert.equal(selectorOf("transfer(address,uint256)"), "0xa9059cbb");
  assert.equal(isFunctionSignature("count(uint256,address)"), true);
  for (const bad of ["count", "count(uint256 a)", "count(uint256, address)", "count(Loan)", "", null]) assert.equal(isFunctionSignature(bad), false, String(bad));
});

test("a facet's own state variables are refused; what it can't read fails closed", () => {
  assert.match(check([F, "contract F is Guarded {\n", "contract F is Guarded {\n    uint256 private counter;\n"]).problems.join("\n"), /its own state variables changed: \[\] → \[F\.uint256 counter\]/);
  assert.match(check([L, "        Status status;\n", "        Status status;\n        function (uint256) external fn;\n"]).problems.join("\n"), /function type/);
  assert.match(check([F, 'import "./Guarded.sol";', 'import "./Missing.sol";']).problems.join("\n"), /Missing\.sol doesn't exist/);
});

test("the gate records what it checked; the server replaces only on a record for exactly its own sources", () => {
  const edit = (f, from, to) => ({ ...BASE, [f]: BASE[f].replace(from, to) });
  const headFiles = edit(L, "        mapping(address user => mapping(uint256 => Loan)) nested;\n", "        mapping(address user => mapping(uint256 => Loan)) nested;\n        uint256 added;\n");
  const head = tree(headFiles, "head");
  const others = new Map([["V", "contracts/V.sol"]]);
  const r = checkReplace({ head, base: tree(BASE, "base"), facet: "F", rel: F, others });
  assert.equal(r.ok, true, r.problems.join("; "));
  assert.match(r.checked.sources, /^0x[0-9a-f]{64}$/);
  assert.equal(r.checked.sources, closureDigest(head, F));
  assert.notEqual(closureDigest(tree(BASE, "x"), F), r.checked.sources, "the digest covers the library's text too");
  const deployed = { commit: "a".repeat(40), code: "0x" + "b".repeat(64), checked: r.checked };
  assert.deepEqual(verifyChecked({ root: "/nowhere", facet: "F", rel: F, deployed, others, trees: { head: tree(headFiles, "h") } }), { ok: true, problems: [], notes: [] });
  // no record, or a record made for other sources (a library edited after the check): refused
  assert.match(verifyChecked({ root: "/nowhere", facet: "F", rel: F, deployed: { ...deployed, checked: undefined }, others, trees: { head: tree(headFiles, "h") } }).problems[0], /records no passing storage-rule check against aaaaaaaaaaaa/);
  const later = { ...headFiles, [L]: headFiles[L].replace("uint256 added;", "uint256 added;\n        uint256 more;") };
  assert.match(verifyChecked({ root: "/nowhere", facet: "F", rel: F, deployed, others, trees: { head: tree(later, "h") } }).problems[0], /covered other sources/);
  // the server redoes the cross-check on its own world's facets: a world whose V keeps old code refuses an altered Loan
  const loanChanged = edit(L, "    uint256 amount;\n}", "    uint256 amount;\n    bytes32 pin;\n}");
  const r2 = checkReplace({ head: tree(loanChanged, "head"), base: tree(BASE, "base"), facet: "F", rel: F, others: new Map() });
  assert.equal(r2.ok, true, "with no other facet keeping old code, the change passes");
  assert.deepEqual(r2.checked.changed, ["contracts/LibX.sol::Loan"]);
  const v = verifyChecked({ root: "/nowhere", facet: "F", rel: F, deployed: { ...deployed, checked: r2.checked }, others, trees: { head: tree(loanChanged, "h") } });
  assert.equal(v.ok, false);
  assert.match(v.problems[0], /V\.loanOf\(uint256\) takes or returns Loan, which this change alters, and V keeps its code on this world/);
});

test("the whole tree parses: every contract file, every facet's closure, a storage root for every storage-location struct", () => {
  const head = headTree(ROOT);
  const files = [];
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f.endsWith(".sol")) files.push(path.relative(ROOT, p));
    }
  };
  walk(path.join(ROOT, "contracts"));
  const units = files.map((rel) => head.unit(rel));
  const roots = rootsOf(head, units);
  const marked = files.reduce((n, rel) => n + (readFileSync(path.join(ROOT, rel), "utf8").match(/@custom:storage-location/g)?.length ?? 0), 0);
  assert.ok(marked > 50, "the tree marks its storage");
  assert.equal([...roots.values()].filter((r) => r.def.storageLocation).length, marked, "every marked struct is a root");
  assert.deepEqual([...roots.values()].filter((r) => !r.accessors.length).map((r) => r.def.name), [], "every root has the function that places it");
  const world = JSON.parse(readFileSync(path.join(ROOT, "lib", "world.json"), "utf8"));
  for (const name of [...world.core.facets, ...world.modules.flatMap((m) => m.facets)]) {
    const rel = sourceOf(ROOT, name);
    assert.ok(rel, `${name} has a source`);
    head.closure(rel);
    assert.ok(head.container(rel, name), `${name} is declared in ${rel}`);
    head.lineage(head.container(rel, name));
  }
});

test("lib/replace.json: well formed, every replace a facet of its module with its deployed code, ids unique", () => {
  const list = readReplaceList(ROOT);
  const world = JSON.parse(readFileSync(path.join(ROOT, "lib", "world.json"), "utf8"));
  assert.ok(list.replaces.length > 0);
  for (const e of list.replaces.filter((x) => !x.keep)) {
    const mod = e.module === "core" ? { facets: world.core.facets } : world.modules.find((m) => m.id === e.module);
    assert.ok(mod?.facets.includes(e.facet), `${e.id}: ${e.facet} is a facet of ${e.module}`);
    assert.ok(sourceOf(ROOT, e.facet), `${e.facet} has a source`);
    assert.ok(e.reason.length > 20, `${e.id} says why`);
  }
  // a malformed list is refused
  const dir = mkdtempSync(path.join(tmpdir(), "replace-list-"));
  mkdirSync(path.join(dir, "lib"));
  const write = (replaces) => writeFileSync(path.join(dir, "lib", "replace.json"), JSON.stringify({ replaces }));
  const good = { id: "a/F", facet: "F", module: "m", reason: "why", deployed: [{ commit: "a".repeat(40), code: "0x" + "b".repeat(64) }] };
  write([good, { facet: "G", keep: true, reason: "left as it is" }]);
  assert.equal(readReplaceList(dir).replaces.length, 2);
  for (const [bad, why] of [
    [[good, good], /used twice/],
    [[{ ...good, deployed: [] }], /needs "id", "module" and "deployed"/],
    [[{ ...good, deployed: [{ commit: "5965e75", code: good.deployed[0].code }] }], /full commit id/],
    [[{ ...good, reason: undefined }], /"facet" and "reason"/],
  ]) {
    write(bad);
    assert.throws(() => readReplaceList(dir), why);
  }
  rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------------------------------------------
// roots matched by their slot (R4), mapping keys and merged structs (R22)
// ---------------------------------------------------------------------------------------------------------------

/** checkFacet between two whole trees (file → text), for facet `facet` in `rel` (`newStorage`: the entry's acknowledged new roots). */
function between(baseFiles, headFiles, rel = F, facet = "F", newStorage = []) {
  return checkFacet({ base: tree(baseFiles, "base"), head: tree(headFiles, "head"), rel, facet, newStorage });
}
const replaceAll = (text, pairs) => pairs.reduce((t, [a, b]) => (assert.ok(t.includes(a), `"${a}" is in the text`), t.split(a).join(b)), text);

test("R4: a storage root moved to another file meets the layout at its slot (a reordered member is refused)", () => {
  // LibX's Storage moves to a new file (the old one deleted), same STORAGE_POSITION and erc7201 id; F and V import it
  const moved = (lib) => {
    const head = { ...BASE };
    delete head[L];
    head["contracts/LibXStorage.sol"] = replaceAll(lib, [["library LibX {", "library LibXStorage {"]]);
    head[F] = replaceAll(BASE[F], [['from "./LibX.sol"', 'from "./LibXStorage.sol"'], ["LibX,", "LibXStorage,"], ["LibX.s()", "LibXStorage.s()"]]);
    head["contracts/V.sol"] = replaceAll(BASE["contracts/V.sol"], [['"./LibX.sol"', '"./LibXStorage.sol"'], ["LibX.s()", "LibXStorage.s()"]]);
    return head;
  };
  const swapped = replaceAll(LIB, [["        mapping(uint256 => Loan) loans;\n        mapping(uint256 => Offer) offers;\n", "        mapping(uint256 => Offer) offers;\n        mapping(uint256 => Loan) loans;\n"]]);
  const r = between(BASE, moved(swapped));
  assert.match(r.problems.join("\n"), /struct Storage \(LibXStorage\.Storage \(contracts\/LibXStorage\.sol\), the storage at the slot of LibX\.Storage \(contracts\/LibX\.sol\)\) member 1 was `mapping\(uint256 => Loan\) loans`, is now `mapping\(uint256 => Offer\) offers`/);
  assert.deepEqual(r.notes, [], "not just a note that F no longer reads LibX.Storage");
  // the same move with the layout kept passes, a member appended too
  assert.deepEqual(between(BASE, moved(LIB)).problems, []);
  assert.deepEqual(between(BASE, moved(replaceAll(LIB, [["Loan)) nested;\n", "Loan)) nested;\n        uint8 later;\n"]]))).problems, []);
  // and a root renamed in its own file (same slot) is compared, not called gone
  const renamed = { ...BASE, [L]: replaceAll(LIB, [["struct Storage {", "struct State {"], ["returns (Storage storage st)", "returns (State storage st)"]]) };
  assert.deepEqual(between(BASE, renamed).problems, []);
  assert.match(between(BASE, { ...renamed, [L]: replaceAll(renamed[L], [["        bool initialized;\n", ""]]) }).problems.join("\n"), /member 0 was `bool initialized`/);
});

test("R4: a new library placed at a slot a live library uses (outside the facet's old closure) is compared with it", () => {
  // the live library's slot written as a literal; the new one spells the same slot as keccak256("test.other")
  const lit = keccak256(toUtf8Bytes("test.other"));
  const other = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;
library LibOther {
    bytes32 internal constant STORAGE_POSITION = ${lit};
    struct Storage {
        uint256 a;
        address b;
    }
    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly {
            st.slot := position
        }
    }
}
`;
  const NEW = (members) => `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;
library LibNew {
    bytes32 internal constant P = keccak256("test.other");
    struct State {
${members}
    }
    function s() internal pure returns (State storage st) {
        bytes32 position = P;
        assembly ("memory-safe") {
            st.slot := position
        }
    }
}
`;
  const base = { ...BASE, "contracts/Other.sol": other };
  const withNew = (members) => ({
    ...base,
    "contracts/LibNew.sol": NEW(members),
    [F]: replaceAll(BASE[F], [['import "./Guarded.sol";', 'import "./Guarded.sol";\nimport "./LibNew.sol";'], ["    function statusOf()", "    function added() external view returns (uint256) {\n        return LibNew.s().a;\n    }\n    function statusOf()"]]),
  });
  const r = between(base, withNew("        address b;\n        uint256 a;"));
  assert.match(r.problems.join("\n"), /struct Storage \(LibNew\.State \(contracts\/LibNew\.sol\), the storage at the slot of LibOther\.Storage \(contracts\/Other\.sol\)\) member 0 was `uint256 a`, is now `address b`/);
  assert.deepEqual(between(base, withNew("        uint256 a;\n        address b;\n        bool more;")).problems, [], "the same layout, grown at its end, passes");
  // a new library at a slot nobody uses is new storage: refused unless the replace names it (U4), then it passes
  const elsewhere = { ...withNew("        address b;"), "contracts/LibNew.sol": NEW("        address b;").replace('keccak256("test.other")', 'keccak256("test.new")') };
  assert.match(between(base, elsewhere).problems.join("\n"), /F: LibNew\.State \(contracts\/LibNew\.sol, at 0x[0-9a-f]{10}…\) is new storage: the deployed commit places no storage root there/);
  assert.deepEqual(between(base, elsewhere, F, "F", ["contracts/LibNew.sol:LibNew:State"]).problems, []);
  // the slot of every root in the real tree is worked out (none left as text), and the erc7201 ids agree with it
  const roots = [...headTree(ROOT).allRoots().values()];
  assert.deepEqual(roots.flatMap((x) => [...x.slots]).filter((s) => !/^0x[0-9a-f]{64}$/.test(s)), []);
  assert.deepEqual(roots.filter((x) => x.def.storageLocation && !x.slots.has(erc7201(x.def.storageLocation))).map((x) => x.def.name), []);
});

// ---------------------------------------------------------------------------------------------------------------
// the rule fails closed on where a root sits (T4, T23)
// ---------------------------------------------------------------------------------------------------------------

/** A library `name` with one root at `slotExpr` (a Solidity expression), optionally erc7201-annotated. */
const ROOT_LIB = (name, slotExpr, { members = "        uint256 a;\n        address b;", location = null } = {}) => `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;
library ${name} {
    bytes32 internal constant POS = ${slotExpr};
${location ? `    /// @custom:storage-location erc7201:${location}\n` : ""}    struct Storage {
${members}
    }
    function s() internal pure returns (Storage storage st) {
        bytes32 position = POS;
        assembly ("memory-safe") {
            st.slot := position
        }
    }
}
`;
/** F reading `lib`'s root (file `file`) through a view of its own, beside the baseline's functions. */
const F_WITH = (lib, file) =>
  replaceAll(BASE[F], [
    ['import "./Guarded.sol";', `import "./Guarded.sol";\nimport {${lib}} from "./${file}";`],
    ["    function statusOf()", `    function aOf() external view returns (uint256) {\n        return ${lib}.s().a;\n    }\n    function statusOf()`],
  ]);
/** F without that view's library: the same function, answering 0. */
const F_WITHOUT = replaceAll(BASE[F], [["    function statusOf()", "    function aOf() external view returns (uint256) {\n        return 0;\n    }\n    function statusOf()"]]);

test("T4: a storage root moved to another file AND another slot is refused; a facet that only stops reading a root passes", () => {
  // the deployed commit: F reads LibY's root at keccak256("test.y"); V (not replaced) doesn't care
  const base = { ...BASE, "contracts/LibY.sol": ROOT_LIB("LibY", 'keccak256("test.y")'), [F]: F_WITH("LibY", "LibY.sol") };
  // HEAD: LibY's root moved to a new file at a new slot (the old file kept for facets that are not replaced)
  const moved = { ...base, "contracts/LibYStorage.sol": ROOT_LIB("LibYStorage", 'keccak256("test.y.v2")'), [F]: F_WITH("LibYStorage", "LibYStorage.sol") };
  const r = between(base, moved);
  assert.match(
    r.problems.join("\n"),
    /F: no longer reads LibY\.Storage \(contracts\/LibY\.sol, at 0x[0-9a-f]{10}…\) and now reads LibYStorage\.Storage \(contracts\/LibYStorage\.sol, at 0x[0-9a-f]{10}…\), where the deployed commit places no storage: a storage root moved to another slot starts on empty storage/,
  );
  // the same move at the SAME slot is compared with the layout there (R4), and passes when it is kept
  const sameSlot = { ...moved, "contracts/LibYStorage.sol": ROOT_LIB("LibYStorage", 'keccak256("test.y")') };
  assert.deepEqual(between(base, sameSlot).problems, []);
  // a facet that only stops reading a root (no new root) passes, with a note
  const dropped = between(base, { ...base, [F]: F_WITHOUT });
  assert.deepEqual(dropped.problems, []);
  assert.deepEqual(dropped.notes, ["F: no longer reads LibY.Storage (contracts/LibY.sol)"]);
  // and new storage beside the old root (nothing dropped) is refused unless the replace names it (U4)
  const added = { ...base, "contracts/LibZ.sol": ROOT_LIB("LibZ", 'keccak256("test.z")'), [F]: replaceAll(F_WITH("LibY", "LibY.sol"), [['import "./Guarded.sol";', 'import "./Guarded.sol";\nimport {LibZ} from "./LibZ.sol";']]) };
  assert.match(between(base, added).problems.join("\n"), /LibZ\.Storage \(contracts\/LibZ\.sol, at 0x[0-9a-f]{10}…\) is new storage/);
  const ackd = between(base, added, F, "F", ["contracts/LibZ.sol:LibZ:Storage"]);
  assert.deepEqual(ackd.problems, []);
  assert.deepEqual(ackd.notes, [`F: LibZ.Storage (contracts/LibZ.sol, at ${erc7201Like("test.z")}) is new storage, named in lib/replace.json's "newStorage"`]);
});

/** The short form checkFacet prints for the slot keccak256(`id`) (the first 10 hex digits). */
const erc7201Like = (id) => keccak256(toUtf8Bytes(id)).slice(0, 12) + "…";

test("U4: a root moved to a new file at a new slot is refused even when the new file imports the old one (its root still in the closure)", () => {
  // the deployed commit: F reads LibY's root at keccak256("test.y")
  const base = { ...BASE, "contracts/LibY.sol": ROOT_LIB("LibY", 'keccak256("test.y")'), [F]: F_WITH("LibY", "LibY.sol") };
  // HEAD: F reads LibYStorage's root at a new slot; LibYStorage.sol imports LibY.sol (its types, say), so LibY's
  // unchanged root still sits in F's closure and meets itself: before U4 nothing was refused and nothing noted
  const importsOld = (lib) => lib.replace("pragma solidity ^0.8.21;\n", 'pragma solidity ^0.8.21;\nimport {LibY} from "./LibY.sol";\n');
  const moved = { ...base, "contracts/LibYStorage.sol": importsOld(ROOT_LIB("LibYStorage", 'keccak256("test.y.v2")')), [F]: F_WITH("LibYStorage", "LibYStorage.sol") };
  assert.ok(moved["contracts/LibYStorage.sol"].includes('import {LibY} from "./LibY.sol";'));
  const r = between(base, moved);
  assert.deepEqual(
    r.problems,
    [
      `F: LibYStorage.Storage (contracts/LibYStorage.sol, at ${erc7201Like("test.y.v2")}) is new storage: the deployed commit places no storage root there, so on a live world it starts empty ` +
        `(fail closed: a root moved there from a live slot would leave its data behind; if it is new on purpose, name it in this replace's lib/replace.json "newStorage": ["contracts/LibYStorage.sol:LibYStorage:Storage"], reviewed)`,
    ],
  );
  // the same file at the old root's slot meets the layout there (R4): no new storage, nothing to name
  assert.deepEqual(between(base, { ...moved, "contracts/LibYStorage.sol": importsOld(ROOT_LIB("LibYStorage", 'keccak256("test.y")')) }).problems, []);
  // named in "newStorage" (a person reviewed that it is new on purpose), it passes with a note
  assert.deepEqual(between(base, moved, F, "F", ["contracts/LibYStorage.sol:LibYStorage:Storage"]).problems, []);
  // the gate's record carries what it passed with: a record made with another "newStorage" is stale for the server
  const head = tree(moved, "head");
  const ok = checkReplace({ head, base: tree(base, "base"), facet: "F", rel: F, newStorage: ["contracts/LibYStorage.sol:LibYStorage:Storage"] });
  assert.equal(ok.ok, true, ok.problems.join("; "));
  assert.deepEqual(ok.checked.newStorage, ["contracts/LibYStorage.sol:LibYStorage:Storage"]);
  assert.equal(checkReplace({ head, base: tree(base, "base"), facet: "F", rel: F }).ok, false, "without the name: refused");
  const deployed = { commit: "a".repeat(40), code: "0x" + "b".repeat(64), checked: ok.checked };
  assert.equal(verifyChecked({ root: "/nowhere", facet: "F", rel: F, deployed, trees: { head }, newStorage: ["contracts/LibYStorage.sol:LibYStorage:Storage"] }).ok, true);
  assert.match(verifyChecked({ root: "/nowhere", facet: "F", rel: F, deployed, trees: { head }, newStorage: [] }).problems[0], /passed with another "newStorage" \(contracts\/LibYStorage\.sol:LibYStorage:Storage; the entry names none\)/);
  // lib/replace.json's "newStorage" is a list of root identities
  const dir = mkdtempSync(path.join(tmpdir(), "replace-newstorage-"));
  mkdirSync(path.join(dir, "lib"));
  const good = { id: "a/F", facet: "F", module: "m", reason: "why", deployed: [{ commit: "a".repeat(40), code: "0x" + "b".repeat(64) }] };
  const write = (replaces) => writeFileSync(path.join(dir, "lib", "replace.json"), JSON.stringify({ replaces }));
  write([{ ...good, newStorage: ["contracts/farms/libraries/LibX.sol:LibX:Storage"] }]);
  assert.deepEqual(readReplaceList(dir).replaces[0].newStorage, ["contracts/farms/libraries/LibX.sol:LibX:Storage"]);
  for (const bad of [[], "contracts/LibX.sol:LibX:Storage", ["LibX.Storage"], ["contracts/LibX.sol::Storage"], [7]]) {
    write([{ ...good, newStorage: bad }]);
    assert.throws(() => readReplaceList(dir), /"newStorage" names the new storage roots/);
  }
  rmSync(dir, { recursive: true, force: true });
});

test("U19: abi.encode of a string (even one exactly 32 bytes long) is never taken for one word: the slot is refused, not placed on a live root", () => {
  // "diamond.standard.diamond.storage" is exactly 32 bytes; LibDiamond places its root at keccak256 of it
  const id = "diamond.standard.diamond.storage";
  assert.equal(Buffer.byteLength(id), 32);
  const base = { ...BASE, "contracts/LibD.sol": ROOT_LIB("LibD", `keccak256("${id}")`), [F]: F_WITH("LibD", "LibD.sol") };
  // the root moved to a new file whose slot is keccak256(abi.encode("<that string>")): solc lays the string out as
  // offset, length and data (96 bytes), so it sits at another, empty slot. Before U19 the rule worked it out as
  // keccak256 of the string itself, met LibD's root there, and passed
  const moved = (expr) => ({ ...base, "contracts/LibD2.sol": ROOT_LIB("LibD2", expr), [F]: F_WITH("LibD2", "LibD2.sol") });
  for (const expr of [`keccak256(abi.encode("${id}"))`, `keccak256(abi.encode(bytes("${id}")))`, `keccak256(abi.encode(uint256(1), "${id}"))`]) {
    const h = tree(moved(expr), "head");
    const roots = rootsOf(h, [h.unit("contracts/LibD2.sol")]);
    assert.deepEqual([...roots.values()].flatMap((r) => [...r.slots]).map((x) => x.slice(0, 5)), ["expr:"], expr);
    assert.match(between(base, moved(expr)).problems.join("\n"), /F: can't work out the slot LibD2\.Storage \(contracts\/LibD2\.sol\) sits at: .*abi\.encode.*\(fail closed/, expr);
  }
  // what the evaluator does work out is unchanged: keccak256 of a string or of bytes(string), and the erc7201 formula
  for (const [expr, want] of [
    [`keccak256("${id}")`, keccak256(toUtf8Bytes(id))],
    [`keccak256(bytes("${id}"))`, keccak256(toUtf8Bytes(id))],
    ['keccak256(abi.encode(uint256(keccak256("test.ns")) - 1)) & ~bytes32(uint256(0xff))', erc7201("test.ns")],
  ]) {
    const h = tree(moved(expr), "head");
    assert.deepEqual([...rootsOf(h, [h.unit("contracts/LibD2.sol")]).values()].flatMap((r) => [...r.slots]), [want], expr);
  }
});

test("T23: an accessor slot the evaluator can't work out is refused, and the erc7201 id is always checked against the accessor", () => {
  const base = { ...BASE, "contracts/LibY.sol": ROOT_LIB("LibY", 'keccak256("test.y")'), [F]: F_WITH("LibY", "LibY.sol") };
  // the root moved to a new file, its slot spelled with abi.encodePacked (the same bytes: the same slot), its members
  // reordered: the rule can't place it, so it can't compare it with the layout at its slot
  const packed = ROOT_LIB("LibYStorage", 'keccak256(abi.encodePacked("test.y"))', { members: "        address b;\n        uint256 a;" });
  const r = between(base, { ...base, "contracts/LibYStorage.sol": packed, [F]: F_WITH("LibYStorage", "LibYStorage.sol") });
  assert.match(r.problems.join("\n"), /F: can't work out the slot LibYStorage\.Storage \(contracts\/LibYStorage\.sol\) sits at: \(keccak256 \( abi\.encodePacked \( "test\.y" \) \)\) \(fail closed/);
  // a brand-new root whose slot can't be worked out is refused too (it could sit on a live root)
  const fresh = { ...base, "contracts/LibZ.sol": ROOT_LIB("LibZ", 'keccak256(abi.encodePacked("test.z"))'), [F]: replaceAll(F_WITH("LibY", "LibY.sol"), [['import "./Guarded.sol";', 'import "./Guarded.sol";\nimport {LibZ} from "./LibZ.sol";']]) };
  assert.match(between(base, fresh).problems.join("\n"), /can't work out the slot LibZ\.Storage/);
  // an accessor that places an erc7201-annotated struct away from its id is refused, even in a file of its own
  const annotated = (pos) => ({ ...base, "contracts/LibY.sol": ROOT_LIB("LibY", pos, { location: "test.y.ns" }) });
  const right = annotated(erc7201("test.y.ns"));
  const wrong = annotated('keccak256("test.y.elsewhere")');
  assert.deepEqual(between(right, right).problems, [], "accessor and annotation agree: fine");
  assert.match(between(right, wrong).problems.join("\n"), /LibY\.Storage \(contracts\/LibY\.sol\) is placed at 0x[0-9a-f]{64}, but its @custom:storage-location erc7201:test\.y\.ns is 0x[0-9a-f]{64} \(fail closed\)/);
  // ...and the annotation's slot is a slot of the root: a root moved to a new file whose accessor slot can't be read
  // but whose erc7201 id is the live one's still meets the layout there (and is refused for the unreadable slot)
  const viaId = ROOT_LIB("LibYStorage", 'keccak256(abi.encodePacked("x"))', { location: "test.y.ns", members: "        address b;\n        uint256 a;" });
  const m = between(right, { ...right, "contracts/LibYStorage.sol": viaId, [F]: F_WITH("LibYStorage", "LibYStorage.sol") }).problems.join("\n");
  assert.match(m, /the storage at the slot of LibY\.Storage \(contracts\/LibY\.sol\)\) member 0 was `uint256 a`, is now `address b`/);
  assert.match(m, /can't work out the slot LibYStorage\.Storage/);
});

test("R22: a mapping's key keeps its type: an enum key may only grow at its end, a value-type key keeps its underlying type", () => {
  const keyed = replaceAll(LIB, [
    ["enum Status {", "enum Kind {\n    A,\n    B\n}\ntype Price is uint128;\nenum Status {"],
    ["        mapping(address user => mapping(uint256 => Loan)) nested;\n", "        mapping(address user => mapping(uint256 => Loan)) nested;\n        mapping(Kind => uint256) totals;\n        mapping(Price => uint256) byPrice;\n"],
  ]);
  const base = { ...BASE, [L]: keyed };
  const edit = (pairs) => between(base, { ...base, [L]: replaceAll(keyed, pairs) });
  assert.match(edit([["    A,\n    B\n}", "    B,\n    A\n}"]]).problems.join("\n"), /enum Kind \(Storage\.totals \(its key\)\) changed: \[A,B\] → \[B,A\]/);
  assert.match(edit([["    A,\n    B\n}", "    A,\n    C,\n    B\n}"]]).problems.join("\n"), /enum Kind .* changed/);
  assert.deepEqual(edit([["    A,\n    B\n}", "    A,\n    B,\n    C\n}"]]).problems, [], "a value added at the end keeps every entry where it was");
  assert.match(edit([["type Price is uint128;", "type Price is uint64;"]]).problems.join("\n"), /Storage\.byPrice \(its key\): the value type Price was uint128, is now uint64/);
});

test("R22: two baseline structs merged into one HEAD struct are each compared with it", () => {
  const lib = (name, slot, pos, own) => `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;
${own ? "" : 'import {Pos} from "./Pos.sol";\n'}library ${name} {
    bytes32 internal constant P = ${slot};
${own ? `    struct Pos {\n${pos}\n    }\n` : ""}    struct Storage {
        mapping(uint256 => Pos) at;
    }
    function s() internal pure returns (Storage storage st) {
        bytes32 position = P;
        assembly {
            st.slot := position
        }
    }
}
`;
  const facet = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;
import "./LibA.sol";
import "./LibB.sol";
contract G {
    function a(uint256 i) external view returns (uint64) {
        return LibA.s().at[i].x;
    }
    function b(uint256 i) external view returns (uint64) {
        return LibB.s().at[i].x;
    }
}
`;
  const A = "0x" + "aa".repeat(32);
  const B = "0x" + "bb".repeat(32);
  const base = {
    "contracts/LibA.sol": lib("LibA", A, "        uint64 x;\n        uint64 y;", true),
    "contracts/LibB.sol": lib("LibB", B, "        uint64 y;\n        uint64 x;", true),
    "contracts/G.sol": facet,
  };
  const head = {
    "contracts/Pos.sol": "// SPDX-License-Identifier: MIT\npragma solidity ^0.8.21;\nstruct Pos {\n    uint64 x;\n    uint64 y;\n}\n",
    "contracts/LibA.sol": lib("LibA", A, "", false),
    "contracts/LibB.sol": lib("LibB", B, "", false),
    "contracts/G.sol": facet,
  };
  const r = between(base, head, "contracts/G.sol", "G");
  assert.match(r.problems.join("\n"), /struct Pos \(Storage\.at\) member 0 was `uint64 y`, is now `uint64 x`/, "LibB's Pos is compared too, not skipped as already checked");
  assert.equal(r.problems.length, 1, "LibA's Pos matches");
});

// ---------------------------------------------------------------------------------------------------------------
// which records the gate checks (R5): applied replaces and code already the build's are not checked again
// ---------------------------------------------------------------------------------------------------------------

test("R5: a replace a save applied, one lib/replace.json marks applied, or whose deployed code is already the build's is skipped", () => {
  const e = { id: "x/F", facet: "F", module: "m", reason: "why", deployed: [{ commit: "a".repeat(40), code: codeHashOf("0x6001") }] };
  const none = () => null;
  assert.equal(skipReason(e, e.deployed[0], { built: none }), null, "pending: checked");
  assert.match(skipReason(e, e.deployed[0], { applied: new Set(["x/F"]), built: none }), /applied on this world/);
  assert.match(skipReason({ ...e, applied: ["sendy.gg"] }, e.deployed[0], { built: none }), /applied on sendy\.gg/);
  assert.match(skipReason(e, e.deployed[0], { built: () => ({ deployedBytecode: "0x6001" + "a2646970667358221220" + "11".repeat(32) + "64736f6c6343000822" + "0033" }) }), /already the build's/);
  assert.equal(skipReason(e, e.deployed[0], { built: () => ({ deployedBytecode: "0x6002" }) }), null);
  // a save's applied ids
  const dir = mkdtempSync(path.join(tmpdir(), "applied-"));
  writeFileSync(path.join(dir, "world.json"), JSON.stringify({ replaced: [{ id: "x/F", current: true }, { id: "y/G" }] }));
  assert.deepEqual([...appliedIn(path.join(dir, "world.json"))], ["x/F", "y/G"]);
  assert.deepEqual([...appliedIn(path.join(dir, "missing.json"))], []);
  assert.deepEqual([...appliedIn(null)], []);
  rmSync(dir, { recursive: true, force: true });
});

/** The real tree with a later, unrelated commit's edits: a comment in LibLedger and in LibDiamond (every replaced facet imports one of them: a module's the ledger, the core's the diamond) and a new Send Power kind. */
function laterCommit() {
  const real = headTree(ROOT);
  const ledger = "contracts/ledger/LibLedger.sol";
  const diamond = "contracts/libraries/LibDiamond.sol";
  const power = "contracts/libraries/LibSendPower.sol";
  const edits = {
    [diamond]: real.read(diamond) + "\n// a later, unrelated commit's comment\n",
    [ledger]: real.read(ledger) + "\n// a later, unrelated commit's comment\n",
    [power]: replaceAll(real.read(power), [
      ['bytes32 internal constant PARTY_HOST = "game.party.host";', 'bytes32 internal constant PARTY_HOST = "game.party.host";\n    bytes32 internal constant PARTY_LATER = "game.party.later";'],
      ["k[i++] = SendPowerKind(PARTY_HOST, 30, 1);", "k[i++] = SendPowerKind(PARTY_HOST, 30, 1);\n        k[i++] = SendPowerKind(PARTY_LATER, 5, 1);"],
    ]),
  };
  return new SourceTree((rel) => edits[rel] ?? real.read(rel), "HEAD", real.list);
}

/**
 * lib/replace.json as a world that has run none of it sees it: a copy with every "applied" mark taken off (T3: these
 * tests never depend on whether the owner has marked the real entries applied yet).
 */
const unmarked = (l) => {
  const c = JSON.parse(JSON.stringify(l));
  for (const e of c.replaces ?? []) delete e.applied;
  return c;
};
/** lib/replace.json with every replace marked applied on sendy.gg, as the owner marks it after the deploy (T3). */
const marked = (l) => {
  const c = JSON.parse(JSON.stringify(l));
  for (const e of c.replaces ?? []) if (!e.keep) e.applied = ["sendy.gg"];
  return c;
};

/** Is there git history here with the commit lib/replace.json's first entry was checked against? */
function gitHas(commit) {
  try {
    execFileSync("git", ["-C", ROOT, "cat-file", "-e", `${commit}^{commit}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/**
 * The replaces of the real tree a world still has to run: neither applied on the save auto-deploy names
 * (STORAGE_RULE_APPLIED_FROM) nor marked "applied" (V12: the real-tree checks never ask an applied replace to pass
 * again, so a later commit that brings new storage into its closure can't turn them red).
 */
function realPending(list, save = process.env.STORAGE_RULE_APPLIED_FROM) {
  const applied = appliedIn(save);
  return list.replaces.filter((e) => !e.keep && !applied.has(e.id) && !e.applied?.length);
}

test("R5: a later, unrelated commit on a world that applied the replaces passes the gate; a pending record it staled names --check --write", () => {
  const real = readReplaceList(ROOT);
  const built = builtArtifact(ROOT);
  const head = laterCommit();
  const ids = real.replaces.filter((e) => !e.keep).map((e) => e.id);
  const fresh = (l) => JSON.parse(JSON.stringify(l));
  // the world applied every replace (update-live.sh passes its save's ids): nothing is checked, nothing is stale
  const list = unmarked(real);
  const gate = checkList({ root: ROOT, list: fresh(list), head, baseOf: () => assert.fail("no record is checked"), applied: new Set(ids), built });
  assert.equal(gate.bad, 0, gate.lines.join("\n"));
  assert.ok(gate.lines.every((l) => l.startsWith("skip ")), gate.lines.join("\n"));
  assert.deepEqual(staleRecords({ root: ROOT, list, head, applied: new Set(ids), built }), []);
  // the same with every entry marked "applied" in lib/replace.json, and no save named: skipped by the mark
  const all = marked(real);
  const byMark = checkList({ root: ROOT, list: fresh(all), head, baseOf: () => assert.fail("no record is checked"), built });
  assert.equal(byMark.bad, 0, byMark.lines.join("\n"));
  assert.ok(byMark.lines.every((l) => l.startsWith("skip ") && /applied on sendy\.gg \(lib\/replace\.json's "applied"\)/.test(l)), byMark.lines.join("\n"));
  assert.deepEqual(staleRecords({ root: ROOT, list: all, head, built }), []);
  // what this tree still has pending (none once the replaces are marked or the save names them): the later commit
  // stales each record whose deployed code isn't the build's, and the gate (with git) fails on them
  const pending = realPending(real);
  const needCheck = pending.filter((e) => e.deployed.some((d) => !skipReason(e, d, { built })));
  const pendingOnly = { replaces: pending };
  const stale = staleRecords({ root: ROOT, list: pendingOnly, head, built });
  assert.deepEqual(stale.map((x) => x.id).sort(), needCheck.map((e) => e.id).sort());
  for (const x of stale) assert.match(x.why, /covered other sources .* run node game\/tools\/storage-rule\.mjs --check --write/);
  if (needCheck.length && gitHas(needCheck[0].deployed[0].commit)) {
    const r = checkList({ root: ROOT, list: fresh(pendingOnly), head, baseOf: (c) => commitTree(ROOT, c), built });
    assert.equal(r.bad, needCheck.length, r.lines.join("\n"));
  }
});

test("R5 (fixture): a pending replace's record a later commit staled is named with --check --write, and the gate fails on it until that is run", () => {
  // a checkout of its own on disk: the facet F of the synthetic tree, replaced, its record made for the deployed sources
  const dir = mkdtempSync(path.join(tmpdir(), "r5-fixture-"));
  try {
    const put = (files) => {
      for (const [rel, text] of Object.entries(files)) {
        mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true });
        writeFileSync(path.join(dir, rel), text);
      }
    };
    put(BASE);
    const base = tree(BASE, "base");
    const rec = checkReplace({ head: tree(BASE, "head"), base, facet: "F", rel: F, others: new Map() });
    assert.equal(rec.ok, true, rec.problems.join("; "));
    const entry = () => ({ id: "fx/F", facet: "F", module: "m", reason: "a fixture replace.", deployed: [{ commit: "a".repeat(40), code: "0x" + "b".repeat(64), checked: structuredClone(rec.checked) }] });
    const none = () => null;
    assert.deepEqual(staleRecords({ root: dir, list: { replaces: [entry()] }, built: none }), [], "current for the sources it was made for");
    // a later commit: a comment in LibX
    put({ [L]: BASE[L] + "\n// a later, unrelated commit's comment\n" });
    const stale = staleRecords({ root: dir, list: { replaces: [entry()] }, built: none });
    assert.equal(stale.length, 1);
    assert.match(stale[0].why, /covered other sources .* run node game\/tools\/storage-rule\.mjs --check --write/);
    const gate = checkList({ root: dir, list: { replaces: [entry()] }, baseOf: () => base, built: none });
    assert.equal(gate.bad, 1, gate.lines.join("\n"));
    assert.match(gate.lines.join("\n"), /recorded check \(deployed\[\]\.checked\) is stale: run node game\/tools\/storage-rule\.mjs --check --write/);
    // applied on the world being deployed, or marked: skipped, never stale
    assert.equal(checkList({ root: dir, list: { replaces: [entry()] }, baseOf: () => base, built: none, applied: new Set(["fx/F"]) }).bad, 0);
    assert.deepEqual(staleRecords({ root: dir, list: { replaces: [{ ...entry(), applied: ["sendy.gg"] }] }, built: none }), []);
    // --write records it; then it is current
    const written = { replaces: [entry()] };
    assert.equal(checkList({ root: dir, list: written, baseOf: () => base, built: none, write: true }).bad, 0);
    assert.deepEqual(staleRecords({ root: dir, list: written, built: none }), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("R5: every pending replace's recorded check is this checkout's (else: node game/tools/storage-rule.mjs --check --write)", () => {
  // pending = not applied on the world being deployed (auto-deploy names the live save in STORAGE_RULE_APPLIED_FROM)
  // nor marked applied in lib/replace.json, and its deployed code not already the build's
  const stale = staleRecords({ root: ROOT, applied: appliedIn(process.env.STORAGE_RULE_APPLIED_FROM) });
  assert.deepEqual(stale.map((x) => `${x.id} against ${x.commit.slice(0, 12)}: ${x.why}`), []);
});

/**
 * T3's checks of lib/replace.json `real` against the sources `head`: marked "applied" and unmarked alike, nothing a world
 * must still run is stale. The worlds that ran a replace are the save auto-deploy names (STORAGE_RULE_APPLIED_FROM)
 * and those `real`'s own marks name: a mark records exactly that save's `replaced` (U5). So the unmarked copy is read as
 * the gate reads the list before the owner marks it, with the save's applied ids, never as a world that ran nothing:
 * an applied replace's record may go stale with any later commit (a comment in a shared library), and that commit
 * must still pass this test and deploy (owner, 2026-11).
 */
function t3Checks(real, { head = headTree(ROOT), built = builtArtifact(ROOT), save = process.env.STORAGE_RULE_APPLIED_FROM } = {}) {
  const applied = new Set([...appliedIn(save), ...real.replaces.filter((e) => !e.keep && e.applied?.length).map((e) => e.id)]);
  for (const [how, list] of [
    ["unmarked", unmarked(real)],
    ["marked", marked(real)],
  ]) {
    // the shape check takes both
    const dir = mkdtempSync(path.join(tmpdir(), `replace-${how}-`));
    mkdirSync(path.join(dir, "lib"));
    writeFileSync(path.join(dir, "lib", "replace.json"), JSON.stringify(list));
    assert.equal(readReplaceList(dir).replaces.length, real.replaces.length, how);
    rmSync(dir, { recursive: true, force: true });
    // nothing pending is stale either way (the records are current, or the marks or the save skip them)
    assert.deepEqual(staleRecords({ root: ROOT, list, head, built, applied }), [], how);
  }
  // marked: no replace is checked at all (each is skipped by its mark)
  const r = checkList({ root: ROOT, list: marked(real), head, baseOf: () => assert.fail("a marked replace is never checked"), built });
  assert.equal(r.bad, 0, r.lines.join("\n"));
  assert.ok(r.lines.length > 0 && r.lines.every((l) => l.startsWith("skip ")), r.lines.join("\n"));
}

test("T3: the real lib/replace.json passes the storage rule's checks marked \"applied\" and unmarked alike", () => {
  t3Checks(readReplaceList(ROOT));
});

/**
 * A later commit C (U5; round 5's rehearsal makes the same one for real): this push's replaces marked applied on
 * sendy.gg, as game/PUBLIC.md tells the owner to once sendy.gg's save lists them, and a comment in LibRhAccounts, a
 * library the replaced RhAccountsAdminFacet imports. Its sources and its lib/replace.json, read as C's checkout would.
 */
function commitC() {
  const real = headTree(ROOT);
  const lib = "contracts/sendrh/libraries/LibRhAccounts.sol";
  if (real.read(lib) === null) return null; // (the library is gone from this tree: the tests that use C skip)
  const edits = { [lib]: real.read(lib) + "\n// a later commit's comment in a library a replaced facet imports (U5)\n" };
  return { list: marked(readReplaceList(ROOT)), head: new SourceTree((rel) => edits[rel] ?? real.read(rel), "HEAD", real.list), lib };
}

/** The applied replaces of `list` whose facet's import closure in `head` holds the file `rel`. */
function reaching(list, head, rel) {
  return list.replaces.filter((e) => !e.keep && head.closure(sourceOf(ROOT, e.facet)).some((u) => u.rel === rel)).map((e) => e.id);
}
const sameSet = (a, b, what) => assert.deepEqual([...new Set(a)].sort(), [...new Set(b)].sort(), what);

/**
 * `--check --write`'s outcome for every marked replace on this tree as it is (no later commit's edit): the baseline a
 * later commit's own edit is compared with (D1: no test names which replaces pass against their old base).
 */
let realOutcomes = null;
function outcomesHere(built) {
  realOutcomes ??= rerecord(marked(readReplaceList(ROOT)), headTree(ROOT), built);
  return realOutcomes;
}

test("U5: a later commit that marks the replaces applied and edits a library a replaced facet imports passes every storage-rule gate on the upgraded world", (t) => {
  const C = commitC();
  if (!C) return t.skip("no LibRhAccounts in this tree");
  const built = builtArtifact(ROOT);
  const ids = C.list.replaces.filter((e) => !e.keep).map((e) => e.id);
  // the edit reaches some replaced facets' closures: their digests move
  const hit = reaching(C.list, C.head, C.lib);
  if (!hit.length) return t.skip("no replaced facet's closure holds LibRhAccounts any more");
  for (const id of hit) {
    const rel = sourceOf(ROOT, C.list.replaces.find((e) => e.id === id).facet);
    assert.notEqual(closureDigest(C.head, rel), closureDigest(headTree(ROOT), rel), `${id}: the edit changes its closure's digest`);
  }
  // sendy.gg's save after this push's deploy: world.json `replaced` lists every id
  const dir = mkdtempSync(path.join(tmpdir(), "u5-world-"));
  const save = path.join(dir, "world.json");
  writeFileSync(save, JSON.stringify({ replaced: ids.map((id) => ({ id, current: false })) }));
  try {
    // 1. auto-deploy's server suites (STORAGE_RULE_APPLIED_FROM = that save): the R5 pending check and T3's, on C
    assert.deepEqual(staleRecords({ root: ROOT, list: C.list, head: C.head, built, applied: appliedIn(save) }), []);
    t3Checks(C.list, { head: C.head, built, save });
    //    and on a machine that names no save (a review run): the marks alone
    t3Checks(C.list, { head: C.head, built, save: null });
    // 2. update-live.sh's gate step (storage-rule.mjs --check --applied-from <the copy's world.json>): every replace skipped
    const gate = checkList({ root: ROOT, list: structuredClone(C.list), head: C.head, baseOf: () => assert.fail("no applied record is checked"), applied: appliedIn(save), built });
    assert.equal(gate.bad, 0, gate.lines.join("\n"));
    assert.ok(gate.lines.length === ids.length && gate.lines.every((l) => l.startsWith("skip ")), gate.lines.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * `--check --write` on `list` (marked applied) against the sources `head`, through git (V12): it never fails the run,
 * each marked replace is either recorded again or reported "old" (it no longer passes against its old base), and an
 * old one keeps the record it had. Returns { recorded, old } (ids) and the lines.
 */
function rerecord(list, head, built) {
  const before = new Map(list.replaces.filter((e) => !e.keep).map((e) => [e.id, JSON.stringify(e.deployed.map((d) => d.checked ?? null))]));
  const r = checkList({ root: ROOT, list, head, baseOf: (c) => commitTree(ROOT, c), built, write: true });
  assert.equal(r.bad, 0, r.lines.join("\n"));
  const recorded = [];
  const old = [];
  for (const l of r.lines) {
    let m = /^ok {3}([\w.-]+\/\w+) .*: check recorded \(applied on sendy\.gg \(lib\/replace\.json's "applied"\): never run there again, so this fails nothing\)$/.exec(l);
    if (m) recorded.push(m[1]);
    m = /^old {2}([\w.-]+\/\w+) .*: it no longer passes against that commit: its record is left as it was \(applied on sendy\.gg .*: never run there again, so this fails nothing\)$/.exec(l);
    if (m) old.push(m[1]);
  }
  for (const id of old) assert.equal(JSON.stringify(list.replaces.find((e) => e.id === id).deployed.map((d) => d.checked ?? null)), before.get(id), `${id}: an old replace keeps its record`);
  return { recorded, old, lines: r.lines };
}

test("U5: --check --write re-records a replace marked applied (its record goes stale with a later commit, and the command that names it fixes it)", (t) => {
  let git = true;
  try {
    execFileSync("git", ["-C", ROOT, "cat-file", "-e", `${readReplaceList(ROOT).replaces[0].deployed[0].commit}^{commit}`], { stdio: "ignore" });
  } catch {
    git = false;
  }
  if (!git) return t.skip("no git history here: the rule can't read the deployed commit");
  const C = commitC();
  if (!C) return t.skip("no LibRhAccounts in this tree");
  const built = builtArtifact(ROOT);
  const list = structuredClone(C.list);
  // unmarked and with no save named, the edit stales the records of the replaces it reaches (D1: whichever they are)
  const staleHere = staleRecords({ root: ROOT, list: unmarked(list), head: headTree(ROOT), built }).map((x) => x.id);
  const staleC = staleRecords({ root: ROOT, list: unmarked(list), head: C.head, built }).map((x) => x.id);
  const bare = unmarked(list);
  const checked = new Set(bare.replaces.filter((e) => !e.keep && e.deployed.some((d) => !skipReason(e, d, { built }))).map((e) => e.id));
  const hit = reaching(list, C.head, C.lib).filter((id) => checked.has(id));
  sameSet(staleC, [...staleHere, ...hit], "the edit stales exactly the records of the replaces whose closure it reaches");
  // and a comment changes nothing the rule checks: every marked replace has the same outcome as on this tree as it is
  const r = rerecord(list, C.head, built);
  const here = outcomesHere(built);
  assert.equal(r.recorded.length + r.old.length, list.replaces.filter((e) => !e.keep).length, "every marked replace is checked");
  sameSet(r.recorded, here.recorded, "recorded: the same as on this tree");
  sameSet(r.old, here.old, "old: the same as on this tree");
  assert.deepEqual(staleRecords({ root: ROOT, list: unmarked(list), head: C.head, built }).map((x) => x.id).filter((id) => !r.old.includes(id)), [], "every record it could make is C's now");
  assert.ok(list.replaces.every((e) => e.keep || e.applied?.length), "the marks stay");
  // without --write the marks still skip them: the gate never fails on an applied replace
  const check = checkList({ root: ROOT, list: structuredClone(C.list), head: C.head, baseOf: () => assert.fail("a marked replace is never checked"), built });
  assert.equal(check.bad, 0);
});

/**
 * A later commit D (V12; round 6's rehearsal makes the same one for real): this push's replaces marked applied on
 * sendy.gg, and new storage that the replaced facets' closures reach without their code changing: a new library
 * LibSendlingNotes with an erc7201 root (send.sendlings.notes), imported by LibSendlingIds (which NftLoanFacet, the NFT
 * pool and LendVault libraries import) for a helper nothing calls yet. Its sources and lib/replace.json, as D's
 * checkout reads them.
 */
const NOTES = "contracts/sendlings/libraries/LibSendlingNotes.sol";
const NOTES_ROOT = `${NOTES}:LibSendlingNotes:Storage`;
const IDS = "contracts/sendlings/libraries/LibSendlingIds.sol";
const NOTES_TEXT = () => `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.21;

/**
 * @title LibSendlingNotes
 * @notice A note per Sendling serial, the storage a later Sendlings feature reads (round 6's rehearsal commit D, never
 *         merged). Nothing writes it yet.
 */
library LibSendlingNotes {
    /// @dev keccak256(abi.encode(uint256(keccak256("send.sendlings.notes")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 internal constant STORAGE_POSITION = ${erc7201("send.sendlings.notes")};

    /// @custom:storage-location erc7201:send.sendlings.notes
    struct Storage {
        mapping(uint256 => bytes32) noteOf;
    }

    function s() internal pure returns (Storage storage st) {
        bytes32 position = STORAGE_POSITION;
        assembly ("memory-safe") {
            st.slot := position
        }
    }
}
`;
/**
 * `src` with `imports` (lines) after its pragma line and `body` before its last closing brace (D2: no other text of the
 * file is relied on, so a later commit's edit to it never turns a test red); null when either anchor is missing.
 */
function insertInto(src, imports, body) {
  if (typeof src !== "string") return null;
  const pragma = /^pragma solidity[^;\n]*;\n/m.exec(src);
  const last = src.lastIndexOf("}");
  if (!pragma || last < 0 || last < pragma.index) return null;
  const at = pragma.index + pragma[0].length;
  const tail = src.slice(at, last);
  return src.slice(0, at) + imports + tail.replace(/\n*$/, "\n") + body + src.slice(last);
}
/** A `./` or `../` import path from file `from` to file `to` (repo-relative). */
const importPath = (from, to) => {
  const r = path.posix.relative(path.posix.dirname(from), to);
  return r.startsWith(".") ? r : `./${r}`;
};
/** LibSendlingIds with D's import and helper (mkD.sh writes the same text), or null. */
const idsWithNotes = (src) => insertInto(src, 'import {LibSendlingNotes} from "./LibSendlingNotes.sol";\n', "\n    /// @notice The note a later Sendlings feature keeps for a Sendling serial (none until one writes it).\n    function noteOf(uint256 serial) internal view returns (bytes32) {\n        return LibSendlingNotes.s().noteOf[serial];\n    }\n");

/**
 * A later commit D (V12; round 6's rehearsal makes the same one for real, game/ops' mkD.sh): this push's replaces
 * marked applied on sendy.gg, and new storage that the replaced facets' closures reach without their code changing: a
 * new library LibSendlingNotes with an erc7201 root (send.sendlings.notes), imported by LibSendlingIds (which
 * NftLoanFacet, the NFT pool and LendVault libraries import) for a helper nothing calls yet. Its sources and
 * lib/replace.json, as D's checkout reads them; null when this tree has no LibSendlingIds to add it to (the tests skip).
 */
function commitD() {
  const real = headTree(ROOT);
  // (in D's own checkout, or a later one, the tree already holds it: read as it is)
  if (real.read(NOTES) !== null) return { list: marked(readReplaceList(ROOT)), head: real, edits: {} };
  const ids = idsWithNotes(real.read(IDS));
  if (!ids) return null;
  const edits = { [NOTES]: NOTES_TEXT(), [IDS]: ids };
  const list = () => [...new Set([...real.list(), NOTES])];
  return { list: marked(readReplaceList(ROOT)), head: new SourceTree((rel) => edits[rel] ?? real.read(rel), "HEAD", list), edits };
}

test("V12: a later commit D that brings a new erc7201 root into the applied replaces' closures (NftLoanFacet's among them) passes every storage-rule check of the server suites, and --write keeps the old records", (t) => {
  const D = commitD();
  if (!D) return t.skip("no LibSendlingIds here to add the new storage to (D2)");
  const built = builtArtifact(ROOT);
  const ids = D.list.replaces.filter((e) => !e.keep).map((e) => e.id);
  // the new root is in some applied replaces' closures (through LibSendlingIds), though nothing calls it
  const reach = reaching(D.list, D.head, NOTES);
  if (!reach.length) return t.skip("no replaced facet's closure reaches LibSendlingIds any more (D2)");
  for (const id of reach) assert.ok(rootsOf(D.head, D.head.closure(sourceOf(ROOT, D.list.replaces.find((e) => e.id === id).facet))).has(NOTES_ROOT), id);
  // sendy.gg's save after this push: every id in `replaced`
  const dir = mkdtempSync(path.join(tmpdir(), "v12-world-"));
  const save = path.join(dir, "world.json");
  writeFileSync(save, JSON.stringify({ replaced: ids.map((id) => ({ id, current: false })) }));
  try {
    // 1. the server suites, as auto-deploy runs them (STORAGE_RULE_APPLIED_FROM = that save), and as a review runs them
    assert.deepEqual(staleRecords({ root: ROOT, list: D.list, head: D.head, built, applied: appliedIn(save) }), []);
    assert.deepEqual(realPending(D.list, save), []);
    t3Checks(D.list, { head: D.head, built, save });
    t3Checks(D.list, { head: D.head, built, save: null });
    // 2. the gate step (update-live.sh: --check --applied-from the copy's world.json): every replace skipped
    const gate = checkList({ root: ROOT, list: structuredClone(D.list), head: D.head, baseOf: () => assert.fail("no applied record is checked"), applied: appliedIn(save), built });
    assert.equal(gate.bad, 0, gate.lines.join("\n"));
    assert.ok(gate.lines.every((l) => l.startsWith("skip ")), gate.lines.join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  // 3. the replaces against their old base (git): the ones whose closure gained the root no longer pass (new storage,
  //    unacknowledged: right for a world that hasn't run them, and none will); --write reports them "old", keeps their
  //    records, and gives every other replace the outcome it has on this tree as it is (D1); it fails nothing
  const first = D.list.replaces.find((e) => e.id === reach[0]);
  if (!gitHas(first.deployed[0].commit)) return t.skip("no git history here: the rule can't read the deployed commit");
  const old = checkFacet({ base: commitTree(ROOT, first.deployed[0].commit), head: D.head, rel: sourceOf(ROOT, first.facet), facet: first.facet });
  assert.match(old.problems.join("\n"), /LibSendlingNotes\.Storage \(contracts\/sendlings\/libraries\/LibSendlingNotes\.sol, at 0x[0-9a-f]{10}…\) is new storage/);
  const list = structuredClone(D.list);
  const r = rerecord(list, D.head, built);
  const here = outcomesHere(built);
  sameSet(r.old, [...here.old, ...reach], "old: what is old on this tree, and every replace the new root reaches");
  sameSet(r.recorded, here.recorded.filter((id) => !reach.includes(id)), "recorded: the rest, as on this tree");
  assert.equal(r.recorded.length + r.old.length, ids.length);
  // and the list it wrote still passes every check above
  t3Checks(list, { head: D.head, built, save: null });
});

test("V12: a later commit E that uses the new root in NftLoanFacet's own code needs a replace entry of its own, against the commit sendy.gg runs, with the root in \"newStorage\"", (t) => {
  // E adds a view to NftLoanFacet that reads LibSendlingNotes (its runtime code changes): the import after the pragma,
  // the view before the contract's last brace (D2: nothing else of the file is relied on)
  const D = commitD();
  if (!D) return t.skip("no LibSendlingIds here to add the new storage to (D2)");
  const loanEntry = D.list.replaces.find((e) => !e.keep && e.facet === "NftLoanFacet");
  const loan = loanEntry && sourceOf(ROOT, "NftLoanFacet");
  if (!loan) return t.skip("no NftLoanFacet replace here");
  const eText = insertInto(
    D.head.read(loan),
    `import {LibSendlingNotes} from "${importPath(loan, NOTES)}";\n`,
    "\n    /// @notice The note kept for a Sendling serial (commit E's: a test's).\n    function nftLoanNoteOf(uint256 serial) external view returns (bytes32) {\n        return LibSendlingNotes.s().noteOf[serial];\n    }\n",
  );
  if (!eText) return t.skip("NftLoanFacet.sol has no pragma or closing brace to anchor E's edit (D2)");
  const E = new SourceTree((rel) => (rel === loan ? eText : D.head.read(rel)), "HEAD", D.head.list);
  // the base of its new entry: what sendy.gg runs once this push is live (this tree, or in D's own checkout D's parent),
  // read through git
  let P;
  try {
    const added = execFileSync("git", ["-C", ROOT, "log", "-1", "--format=%H", "--diff-filter=A", "--", NOTES], { encoding: "utf8" }).trim();
    P = execFileSync("git", ["-C", ROOT, "rev-parse", added ? `${added}^` : "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no git history here");
  }
  const base = commitTree(ROOT, P);
  const bare = checkReplace({ head: E, base, facet: "NftLoanFacet", rel: loan });
  assert.equal(bare.ok, false, "without the acknowledgement: refused");
  assert.match(bare.problems.join("\n"), new RegExp(`LibSendlingNotes\\.Storage .* is new storage: .*"newStorage": \\["${NOTES_ROOT.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}"\\]`));
  const acked = checkReplace({ head: E, base, facet: "NftLoanFacet", rel: loan, newStorage: [NOTES_ROOT] });
  assert.equal(acked.ok, true, acked.problems.join("; "));
  assert.deepEqual(acked.checked.newStorage, [NOTES_ROOT]);
  // with that entry beside the old applied one, --write keeps the old one's record and records the new one
  const list = structuredClone(D.list);
  list.replaces.push({ id: "notes-later/NftLoanFacet", facet: "NftLoanFacet", module: loanEntry.module, reason: "E reads the Sendling notes (a test's).", newStorage: [NOTES_ROOT], deployed: [{ commit: P, code: "0x" + "c".repeat(64) }] });
  const built = builtArtifact(ROOT);
  const r = checkList({ root: ROOT, list, head: E, baseOf: (c) => commitTree(ROOT, c), built, write: true, entry: "notes-later/NftLoanFacet" });
  assert.equal(r.bad, 0, r.lines.join("\n"));
  assert.deepEqual(list.replaces.at(-1).deployed[0].checked, acked.checked);
  // the new entry is pending on sendy.gg (its save lists only the applied ids): its record must be E's
  assert.deepEqual(staleRecords({ root: ROOT, list, head: E, built }).map((x) => x.id), []);
});

test("D2: the V12 fixtures anchor only on a file's pragma and its last closing brace, and skip (never fail) without them", () => {
  const src = "// SPDX-License-Identifier: MIT\npragma solidity ^0.8.21;\n\nimport {A} from \"./A.sol\";\n\nlibrary L {\n    function f() internal pure {}\n}\n";
  assert.equal(
    insertInto(src, "import {B} from \"./B.sol\";\n", "\n    function g() internal pure {}\n"),
    "// SPDX-License-Identifier: MIT\npragma solidity ^0.8.21;\nimport {B} from \"./B.sol\";\n\nimport {A} from \"./A.sol\";\n\nlibrary L {\n    function f() internal pure {}\n\n    function g() internal pure {}\n}\n",
  );
  // whatever a later commit makes of the rest of the file (its imports, its functions, their order)
  const edited = src.replace("function f() internal pure {}", "function f2(uint256 x) internal pure returns (uint256) {\n        return x;\n    }");
  assert.ok(insertInto(edited, "", "\n    function g() internal pure {}\n").endsWith("    function g() internal pure {}\n}\n"));
  assert.equal(insertInto("library L {}\n", "", ""), null, "no pragma: no anchor");
  assert.equal(insertInto("pragma solidity ^0.8.21;\n", "", ""), null, "no closing brace: no anchor");
  assert.equal(insertInto(null, "", ""), null);
  assert.equal(importPath("contracts/farms/NftLoanFacet.sol", NOTES), "../sendlings/libraries/LibSendlingNotes.sol");
  assert.equal(importPath(IDS, NOTES), "./LibSendlingNotes.sol");
});

test("lib/replace.json: \"applied\" names the worlds that ran a replace", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "replace-applied-"));
  mkdirSync(path.join(dir, "lib"));
  const good = { id: "a/F", facet: "F", module: "m", reason: "why", deployed: [{ commit: "a".repeat(40), code: "0x" + "b".repeat(64) }] };
  const write = (replaces) => writeFileSync(path.join(dir, "lib", "replace.json"), JSON.stringify({ replaces }));
  write([{ ...good, applied: ["sendy.gg"] }]);
  assert.deepEqual(readReplaceList(dir).replaces[0].applied, ["sendy.gg"]);
  for (const bad of [[], "sendy.gg", [""], [3]]) {
    write([{ ...good, applied: bad }]);
    assert.throws(() => readReplaceList(dir), /"applied" names the worlds/);
  }
  rmSync(dir, { recursive: true, force: true });
});
