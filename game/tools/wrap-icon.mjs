// Draws every Vehicle wrap's wardrobe icon (game/public/img/wardrobe/<id>.png, 128 px): a tyre round a wheel wearing
// the wrap's skin, from js/meta/wrapskin.js drawIcon, in headless Chrome (game/tools/playtest.mjs). Run it after adding
// a wrap to lib/seeds/wardrobe-catalogue.json (slot "wrap", `wrap` its skin), then game/assets-src/wardrobe-manifest.mjs:
//   node game/tools/wrap-icon.mjs [--tiles <dir>]   (--tiles: each skin's 512 px tile too, to look at)
import { spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PUB = path.join(ROOT, "game", "public");
const i = process.argv.indexOf("--tiles");
const TILES = i > 0 ? path.resolve(process.argv[i + 1]) : null;
const wraps = JSON.parse(readFileSync(path.join(ROOT, "lib", "seeds", "wardrobe-catalogue.json"), "utf8")).fits.filter((t) => t.slot === "wrap");

// a page and the one module it needs, nothing else
const server = createServer((req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  if (p === "/") return res.writeHead(200, { "content-type": "text/html" }), res.end("<!doctype html><title>wrap icons</title>");
  if (p === "/favicon.ico") return res.writeHead(204), res.end();
  const f = path.join(PUB, path.normalize(p));
  if (!f.startsWith(PUB) || !existsSync(f)) return res.writeHead(404), res.end();
  res.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : "application/octet-stream" });
  createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const steps = path.join(ROOT, "game", "tools", ".wrap-icon-steps.js");
/** One wrap a run (a piped run's output stops at 64 KB): its icon back as a data URL, its tile as a screenshot. */
async function draw(id, key) {
  writeFileSync(
    steps,
    `const { drawIcon, drawSkin } = await import("/js/meta/wrapskin.js");
const c = document.createElement("canvas");
c.width = c.height = 128;
drawIcon(c.getContext("2d", { willReadFrequently: true }), ${JSON.stringify(key)});
${TILES ? `const t = document.createElement("canvas");
t.width = t.height = 512;
drawSkin(t.getContext("2d", { willReadFrequently: true }), ${JSON.stringify(key)}, 512);
document.body.style.margin = "0";
document.body.replaceChildren(t);
await sleep(200);
await shot(${JSON.stringify(key)});
await sleep(500);` : ""}
return c.toDataURL("image/png");
`,
  );
  const text = await new Promise((resolve) => {
    let out = "";
    const args = [path.join(ROOT, "game", "tools", "playtest.mjs"), "--url", `${origin}/`, "--script", steps, "--wait", "200", "--width", "512", "--height", "512", ...(TILES ? ["--shots", TILES] : [])];
    const p = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "inherit"] });
    p.stdout.on("data", (d) => (out += d));
    p.on("close", () => resolve(out));
  });
  const { result, errors } = JSON.parse(text.slice(text.indexOf("{")));
  if (!result || errors?.length) throw new Error(`wrap-icon: ${id}: ${errors?.join("; ") || "no result"}`);
  return result;
}
const png = (url) => Buffer.from(url.split(",")[1], "base64");
if (TILES) mkdirSync(TILES, { recursive: true });
try {
  for (const t of wraps) {
    writeFileSync(path.join(PUB, "img", "wardrobe", `${t.id}.png`), png(await draw(t.id, t.wrap)));
    console.log(`wrap-icon: ${t.id} (${t.wrap})`);
  }
} finally {
  server.close();
  rmSync(steps, { force: true });
}
