/**
 * Static checks on how facets keep state, written after the Omni-Kingdoms
 * reference diamond, where twenty facet files each re-declared the same
 * storage slots with drifting struct layouts and silently aliased each
 * other's fields. Rules for every .sol file under contracts/:
 *  1. a storage namespace (ERC-7201 id or a keccak256("...") slot string) is
 *     declared in exactly one file;
 *  2. every library name is unique across contracts/;
 *  3. every `@custom:storage-location erc7201:<id>` struct sits in a library
 *     whose bytes32 slot constant equals the ERC-7201 formula for <id>.
 */
import { expect } from "chai";
import { AbiCoder, keccak256, toBeHex, toUtf8Bytes } from "ethers";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..", "contracts");

async function solidityFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await solidityFiles(full)));
    else if (entry.name.endsWith(".sol")) out.push(full);
  }
  return out;
}

/** Strip // and /* *\/ comments but keep NatSpec `@custom:storage-location` lines. */
function code(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => (line.includes("@custom:storage-location") ? line : line.replace(/\/\/.*$/, "")))
    .join("\n");
}

export function erc7201(id: string): string {
  const inner = BigInt(keccak256(toUtf8Bytes(id))) - 1n;
  const outer = BigInt(keccak256(AbiCoder.defaultAbiCoder().encode(["uint256"], [inner]))) & ~0xffn;
  return toBeHex(outer, 32);
}

const files = await solidityFiles(ROOT);
const sources = await Promise.all(files.map(async (f) => ({ file: path.relative(ROOT, f), text: code(await readFile(f, "utf8")) })));

describe("storage namespaces", function () {
  it("computes ERC-7201 slots like the reference implementation", function () {
    // the example from the ERC-7201 text
    expect(erc7201("example.main")).to.equal("0x183a6125c38840424c4a85fa12bab2ab606c4b6d0e7cc73c0c06ba5300eab500");
  });

  it("declares every storage namespace in exactly one file", function () {
    const seen = new Map<string, Set<string>>();
    const note = (ns: string, file: string) => {
      if (!seen.has(ns)) seen.set(ns, new Set());
      seen.get(ns)!.add(file);
    };
    for (const { file, text } of sources) {
      for (const m of text.matchAll(/bytes32\s+(?:internal\s+|private\s+|public\s+)?constant\s+\w+\s*=\s*keccak256\(\s*"([^"]+)"\s*\)/g)) note(m[1], file);
      for (const m of text.matchAll(/@custom:storage-location\s+erc7201:([\w.\-]+)/g)) note(`erc7201:${m[1]}`, file);
    }
    const dupes = [...seen].filter(([, fs]) => fs.size > 1).map(([ns, fs]) => `${ns}: ${[...fs].join(", ")}`);
    expect(dupes, `namespaces declared in more than one file:\n${dupes.join("\n")}`).to.deep.equal([]);
    expect(seen.has("diamond.standard.diamond.storage")).to.equal(true);
  });

  it("uses every library name once", function () {
    const seen = new Map<string, string[]>();
    for (const { file, text } of sources) {
      for (const m of text.matchAll(/^\s*library\s+(\w+)/gm)) seen.set(m[1], [...(seen.get(m[1]) ?? []), file]);
    }
    const dupes = [...seen].filter(([, fs]) => fs.length > 1).map(([name, fs]) => `${name}: ${fs.join(", ")}`);
    expect(dupes, `library names declared more than once:\n${dupes.join("\n")}`).to.deep.equal([]);
  });

  it("derives every ERC-7201 slot from its namespace id", function () {
    let checked = 0;
    for (const { file, text } of sources) {
      for (const lib of text.matchAll(/library\s+(\w+)\s*\{([\s\S]*?)\n\}/g)) {
        const [, name, body] = lib;
        const ids = [...body.matchAll(/@custom:storage-location\s+erc7201:([\w.\-]+)/g)].map((m) => m[1]);
        if (!ids.length) continue;
        expect(ids.length, `${file}: ${name} holds more than one ERC-7201 struct`).to.equal(1);
        const slots = [...body.matchAll(/bytes32\s+(?:internal\s+|private\s+)?constant\s+\w+\s*=\s*(0x[0-9a-fA-F]{64})\s*;/g)].map((m) => m[1].toLowerCase());
        expect(slots, `${file}: ${name} must declare its slot as a bytes32 hex constant`).to.have.length(1);
        expect(slots[0], `${file}: ${name} slot for erc7201:${ids[0]}`).to.equal(erc7201(ids[0]));
        checked++;
      }
    }
    expect(checked).to.be.greaterThan(0);
  });
});
