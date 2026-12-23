// The season catalogues (public/meta/seasons/<n>.json) against the chain's id rules (contracts/seasons/SEASONS.md,
// "Items"), the asset manifest (every model and icon there and on disk), the trails' particle styles, and Season 2's
// own challenges against the seed that sets them and the build's ABIs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Interface } from "ethers";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const PUB = path.join(ROOT, "game", "public");
const DIR = path.join(PUB, "meta", "seasons");
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const index = json(path.join(DIR, "index.json"));
const manifest = json(path.join(PUB, "models", "meta", "manifest.json"));
const SLOTS = ["head", "face", "back", "trail"];
const RARITY = (week) => ["common", "uncommon", "rare", "epic", "legendary"][Math.min(4, Math.floor((week - 1) / 3))];
const CROWN = { 255: ["#1", 150], 254: ["#2–3", 145], 253: ["#4–10", 140], 252: ["#11–25", 135] };
/** items.py's key_of: the name in lower camel case, apostrophes dropped. */
const keyOf = (name) => {
  const w = name.replace(/'/g, "").split(/\s+/);
  return w[0].toLowerCase() + w.slice(1).map((x) => x[0].toUpperCase() + x.slice(1).toLowerCase()).join("");
};
const pngSize = (f) => {
  const b = readFileSync(f);
  return b.readUInt32BE(0) === 0x89504e47 ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null;
};

test("index.json lists exactly the catalogues in the folder, by name", () => {
  const files = readdirSync(DIR).filter((f) => /^\d+\.json$/.test(f)).map((f) => f.slice(0, -5)).sort();
  assert.deepEqual(Object.keys(index.seasons).sort(), files);
  for (const n of files) assert.equal(json(path.join(DIR, `${n}.json`)).name, index.seasons[n], `season ${n}'s name`);
  assert.ok(files.includes("2"), "Season 2 has its catalogue");
});

for (const n of Object.keys(index.seasons)) {
  test(`season ${n}'s catalogue: 52 items and 4 crowns by the chain's ids, each drawn, modelled and fitted`, () => {
    const cat = json(path.join(DIR, `${n}.json`));
    assert.equal(cat.season, Number(n));
    const ids = Object.keys(cat.items);
    assert.equal(ids.length, 56);
    const want = new Set();
    for (let week = 1; week <= 13; week++) for (let idx = 0; idx < 4; idx++) want.add((Number(n) << 16) | (week << 8) | idx);
    for (const idx of [252, 253, 254, 255]) want.add((Number(n) << 16) | (13 << 8) | idx);
    assert.deepEqual(new Set(ids.map(Number)), want);
    for (const [id, e] of Object.entries(cat.items)) {
      const v = Number(id);
      const season = v >>> 16, week = (v >>> 8) & 0xff, idx = v & 0xff;
      const where = `${n}/${id} ${e.name}`;
      assert.equal(season, Number(n), where);
      assert.equal(e.week, week, where);
      assert.equal(e.idx, idx, where);
      assert.equal(e.key, keyOf(e.name), `${where}: its key is its name in lower camel case`);
      assert.match(e.key, /^[a-z][A-Za-z0-9]*$/, where);
      assert.ok(e.description && e.description.length > 20, `${where} has a description`);
      if (idx >= 252) {
        assert.equal(e.slot, "head", where);
        assert.equal(e.rarity, "legendary", where);
        assert.deepEqual([e.ranks, e.level], CROWN[idx], where);
      } else {
        assert.equal(e.slot, SLOTS[idx], where);
        assert.equal(e.level, 10 * week + idx, where);
        assert.equal(e.rarity, RARITY(week), where);
      }
      // the art: the manifest knows the key by this season, week and idx; a model fitted to its slot, and the icon
      const m = manifest.items[e.key];
      assert.ok(m, `${where}: the manifest has ${e.key}`);
      assert.deepEqual([m.season, m.week, m.idx, m.slot, m.rarity, m.name], [season, week, idx, e.slot, e.rarity, e.name], `${where}: the manifest agrees`);
      assert.equal(e.icon, m.icon, where);
      assert.deepEqual(pngSize(path.join(PUB, e.icon)), [128, 128], `${where}: a 128 px icon`);
      if (e.slot === "trail") {
        assert.equal(e.model, false, `${where}: a trail is particles`);
        assert.equal(m.file, undefined, where);
      } else {
        assert.equal(m.attach, { head: "Attach_Head", face: "Attach_Face", back: "Attach_Back" }[e.slot], where);
        assert.ok(existsSync(path.join(PUB, "models", "meta", m.file)), `${where}: ${m.file}`);
      }
    }
  });
}

test("item keys are unique across every season (the manifest is keyed by them)", () => {
  const seen = new Map();
  for (const n of Object.keys(index.seasons))
    for (const [id, e] of Object.entries(json(path.join(DIR, `${n}.json`)).items)) {
      assert.ok(!seen.has(e.key), `${e.key} is both ${seen.get(e.key)} and ${id}`);
      seen.set(e.key, id);
    }
  assert.equal(Object.values(manifest.items).filter((m) => m.season === 2).length, 56);
});

test("every catalogued trail has a particle style of its own in social/trails.js", () => {
  const src = readFileSync(path.join(PUB, "js", "meta", "social", "trails.js"), "utf8");
  const styles = src.slice(src.indexOf("const STYLES = {"), src.indexOf("/** Season 1's trails by week"));
  for (const n of Object.keys(index.seasons))
    for (const e of Object.values(json(path.join(DIR, `${n}.json`)).items))
      if (e.slot === "trail") assert.match(styles, new RegExp(`\\n  ${e.key}: \\{`), `${e.key} (season ${n})`);
});

// --- Season 2's own challenges ------------------------------------------------------------------------------------
const seeds = await import(pathToFileURL(path.join(ROOT, "lib", "seeds", "seasons.ts")).href);
const artifacts = new Map();
(function walk(dir) {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".json") && !e.name.endsWith(".dbg.json") && path.basename(dir) === e.name.replace(/\.json$/, ".sol")) artifacts.set(e.name.replace(/\.json$/, ""), p);
  }
})(path.join(ROOT, "artifacts", "contracts"));
const iface = (name) => new Interface(json(artifacts.get(name)).abi);

test("Season 2's own list: the standing set and six more, at most 32, each a real view the reader can use", { skip: !artifacts.size && "no build" }, () => {
  const ids = { lp: 123n, gem: 456n };
  const list = seeds.season2Challenges(ids);
  const standing = seeds.standingChallenges(ids);
  assert.deepEqual(list.slice(0, standing.length), standing, "the standing set comes first, as it is");
  assert.equal(list.length, 21);
  assert.ok(list.length <= 32, "a list holds at most 32");
  assert.deepEqual(list.slice(standing.length).map((c) => c.key), ["catch", "hat", "trail", "host", "ghosts10", "sergeant"]);
  assert.equal(new Set(list.map((c) => c.key)).size, list.length, "keys are unique");
  assert.equal(list.reduce((a, c) => a + c.xp, 0), 15_300);
  // a world without AirDrop Parties (an optional module) drops the two party challenges, which it could not serve
  assert.deepEqual(seeds.season2Challenges(ids, { party: false }).filter((c) => c.contract === "PartyViewFacet"), []);
  assert.equal(seeds.season2Challenges(ids, { party: false }).length, 19);
  for (const c of list) {
    const f = iface(c.contract).getFunction(c.fn);
    assert.ok(f, `${c.contract}.${c.fn} is in the build`);
    assert.equal(f.stateMutability, "view", `${c.key} reads a view`);
    assert.ok(c.mode >= 0 && c.mode < 8 && c.week >= 1 && c.week <= 13 && c.xp > 0, `${c.key}'s fields`);
    // the argument the reader passes: the Send ID or the wallet, then arg when mode bit 2 is set
    const inputs = f.inputs.map((x) => x.type);
    assert.deepEqual(inputs, [c.mode & seeds.ACCOUNT ? "uint256" : "address", ...(c.mode & seeds.EXTRA ? ["uint256"] : [])], `${c.key}'s view takes what the reader passes`);
    // without the offset bit the word is read straight from a static answer: it must be inside it
    if (!(c.mode & seeds.DEREF)) {
      const out = f.outputs.length === 1 && f.outputs[0].baseType === "tuple" ? f.outputs[0].components : f.outputs;
      assert.ok(out.every((x) => !x.dynamic), `${c.key}: ${c.fn} answers a static result`);
      assert.ok(c.word < out.length, `${c.key}: word ${c.word} of ${out.length}`);
    }
    const t = seeds.challengeTuple(iface, c);
    assert.equal(t[0], f.selector);
  }
  const by = Object.fromEntries(list.map((c) => [c.key, c]));
  // the Moontide look: any Season 2 head (week 1's is the smallest id) and trail in the loadout's head and trail words
  assert.equal(by.hat.min, (2n << 16n) | (1n << 8n));
  assert.equal(by.trail.min, (2n << 16n) | (1n << 8n) | 3n);
  assert.deepEqual(["head", "trail"].map((k) => iface("SeasonsViewFacet").getFunction("seasonLoadout").outputs[0].components.findIndex((x) => x.name === k)), [by.hat.word, by.trail.word]);
  assert.equal(iface("PartyViewFacet").getFunction("partyWalletOf").outputs[0].components[by.catch.word].name, "amount");
  assert.equal(iface("RhPointsViewFacet").getFunction("rhCheckInState").outputs[0].components[by.checkin.word].name, "checkinAt");
  assert.equal(iface("RhPointsViewFacet").getFunction("rhPoints").outputs[0].components[by.ghosts10.word].name, "eggsFound");
  // Rocket Run is retired: no challenge asks for a flight (lib/seeds/rocket.ts)
  assert.deepEqual(list.filter((c) => /Arcade/.test(c.contract)), []);
});

test("2.json words every challenge of Season 2's list exactly as the seed sets it (the Hall matches them field by field)", () => {
  const cat = json(path.join(DIR, "2.json"));
  const list = seeds.season2Challenges({ lp: 1n << 200n, gem: 1n << 201n });
  assert.equal(cat.challenges.length, list.length);
  cat.challenges.forEach((x, i) => {
    const c = list[i];
    assert.deepEqual([x.key, x.region, x.title, x.fn, x.mode, x.word, x.week, x.xp, x.min], [c.key, c.region, c.title, `${c.contract}.${c.fn}`, c.mode, c.word, c.week, c.xp, String(c.min)], x.key);
    // a fixed argument is written out; a pool's or a treasure's id is each world's own
    assert.equal(x.arg ?? "0", c.arg > 1000n ? "world" : String(c.arg), `${x.key}'s arg`);
    if (x.show) assert.equal(x.show, "flag", x.key);
  });
});
