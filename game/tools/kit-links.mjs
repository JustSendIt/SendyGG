// Checks every link out of the World Kit's showcases (public/meta/kit/*.json): each must be on its platform's official
// sites (public/js/kit/official.js) and answer. A page that answers 2xx/3xx passes. A site whose edge
// turns scripts away (403/429/503 to an honest User-Agent) is listed to open in a real browser instead: this tool
// says who it is and never pretends to be a browser. Anything else (404, 410, 5xx, no answer) fails.
//
//   node game/tools/kit-links.mjs            exit 1 on a failure or a link off its official sites
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { OFFICIAL } from "../public/js/kit/official.js";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "meta", "kit");
const UA = "SendyWorldKit-linkcheck/1.0 (+https://sendy.gg/worlds)";
const rows = [];
let bad = 0;
for (const f of readdirSync(DIR).filter((x) => x.endsWith(".json"))) {
  const slug = f.slice(0, -5);
  const doc = JSON.parse(readFileSync(path.join(DIR, f), "utf8"));
  for (const o of doc.objects ?? []) {
    const url = o.act?.type === "link" ? o.act.url : null;
    if (!url) continue;
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (!OFFICIAL[slug]?.includes(host)) {
      rows.push([slug, o.id, "OFF-SITE", url]);
      bad++;
      continue;
    }
    let status = 0;
    try {
      const r = await fetch(url, { redirect: "follow", headers: { "user-agent": UA, accept: "text/html" }, signal: AbortSignal.timeout(20_000) });
      status = r.status;
      await r.body?.cancel();
    } catch {}
    const verdict = status >= 200 && status < 400 ? "ok" : [403, 429, 503].includes(status) ? "browser-check" : "FAIL";
    if (verdict === "FAIL") bad++;
    rows.push([slug, o.id, `${verdict} ${status || "no answer"}`, url]);
  }
}
for (const r of rows) console.log(r.join("  "));
console.log(bad ? `${bad} link(s) failed` : "every link answers (or is listed for a browser check)");
process.exit(bad ? 1 : 0);
