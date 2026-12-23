// A building model that changes is a new address (assets-src/model-versions.mjs): a visitor's browser keeps a .glb a
// day, so without its version on the address a rebuilt building showed the old one for up to a day after going live.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DIR, MANIFESTS, versionsOf } from "../../assets-src/model-versions.mjs";

const read = (name) => JSON.parse(readFileSync(path.join(DIR, name), "utf8"));

test("model versions: both manifests carry every landmark's and prop's model version, and it is the file's (node game/assets-src/model-versions.mjs)", () => {
  for (const name of MANIFESTS) {
    const m = read(name), now = versionsOf(m);
    assert.ok(Object.keys(now).length >= 70, `${name}: ${Object.keys(now).length} landmark models`);
    assert.deepEqual(m.versions, now, `${name}: a model changed since its version was written: run node game/assets-src/model-versions.mjs`);
  }
});

test("model versions: the client asks for a landmark model at its version, from either world's manifest", async () => {
  const served = { "/models/meta/manifest.json": read("manifest.json"), "/models/meta/manifest.classic.json": read("manifest.classic.json") };
  const was = globalThis.fetch;
  globalThis.fetch = async (url) => ({ ok: Boolean(served[url]), json: async () => served[url] });
  try {
    const { fileUrl, loadClassicLandmarks, loadManifest } = await import("../../public/js/meta/assets.js");
    await loadManifest(true);
    const classic = await loadClassicLandmarks();
    for (const e of [read("manifest.json").landmarks.forge, classic.forge]) assert.equal(fileUrl(e.file), `/models/meta/${e.file}?v=${served["/models/meta/" + (e.file.startsWith("classic/") ? "manifest.classic.json" : "manifest.json")].versions[e.file]}`);
    assert.equal(fileUrl("/img/x.png"), "/img/x.png", "an address from the root stays as it is");
  } finally {
    globalThis.fetch = was;
  }
});
