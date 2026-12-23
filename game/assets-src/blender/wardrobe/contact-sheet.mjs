// The wardrobe's contact sheet: every icon with its id, name, slot and tier, grouped by slot and sorted by tier,
// as one PNG rendered by headless Chrome (for looking at the set, not shipped).
//   node game/assets-src/blender/wardrobe/contact-sheet.mjs <out.png> [--cols N] [--size PX] [--slot head,eyes]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const PUB = path.join(ROOT, "game", "public");
const cat = JSON.parse(fs.readFileSync(path.join(ROOT, "lib", "seeds", "wardrobe-catalogue.json"), "utf8"));
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const out = path.resolve(process.argv[2] || "wardrobe-sheet.png");
const cols = Number(arg("--cols", 16)), size = Number(arg("--size", 128));
const only = arg("--slot", "") ? new Set(arg("--slot", "").split(",")) : null;
const SLOTS = ["head", "eyes", "face", "body", "hand", "handLeft", "pet", "backdrop"];
const TIER = ["common", "uncommon", "rare", "epic", "legendary", "cosmic"];
const TC = ["#9aa3b5", "#4fd27a", "#4f9bff", "#b06bff", "#ffb340", "#ff4fd8"];
let html = `<html><head><style>body{margin:0;background:#0b0718;font:12px -apple-system,Helvetica,sans-serif;color:#ddd;padding:12px}
h2{margin:14px 0 6px;font-size:16px;color:#fff}.g{display:grid;grid-template-columns:repeat(${cols},${size + 8}px);gap:6px}
.c{background:#160f2a;border-radius:8px;padding:4px;text-align:center}.c img{width:${size}px;height:${size}px;display:block}
.n{height:28px;overflow:hidden;line-height:13px;font-size:11px}.t{height:3px;border-radius:2px;margin:2px 0}.miss{width:${size}px;height:${size}px;background:#400}</style></head><body>`;
let count = 0;
for (const slot of SLOTS) {
  if (only && !only.has(slot)) continue;
  const items = cat.fits.filter((f) => f.slot === slot).sort((a, b) => a.tier - b.tier || a.id - b.id);
  html += `<h2>${slot} (${items.length})</h2><div class="g">`;
  for (const f of items) {
    const p = path.join(PUB, "img", "wardrobe", `${f.id}.png`);
    const img = fs.existsSync(p) ? `<img src="file://${p}">` : `<div class="miss"></div>`;
    html += `<div class="c">${img}<div class="t" style="background:${TC[f.tier]}"></div><div class="n">${f.id} ${f.name.replace(/</g, "&lt;")}</div></div>`;
    count++;
  }
  html += `</div>`;
}
html += `</body></html>`;
const tmp = fs.mkdtempSync(path.join(path.dirname(out), ".wsheet-"));
const page = path.join(tmp, "sheet.html");
fs.writeFileSync(page, html);
const rows = SLOTS.filter((s) => !only || only.has(s)).reduce((n, s) => n + Math.ceil(cat.fits.filter((f) => f.slot === s).length / cols), 0);
const groups = SLOTS.filter((s) => !only || only.has(s)).length;
const W = 24 + cols * (size + 14), H = 24 + rows * (size + 52) + groups * 44;
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
for (let attempt = 1; ; attempt++) {
  try {
    execFileSync(chrome, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", `--user-data-dir=${path.join(tmp, "profile")}`, `--window-size=${W},${H}`, `--screenshot=${out}`, `file://${page}`], { stdio: "ignore" });
    break;
  } catch (e) {
    if (attempt >= 4) throw e;
  }
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`wrote ${out}: ${count} items, ${W}x${H}`);
