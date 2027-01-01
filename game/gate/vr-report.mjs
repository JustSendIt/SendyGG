/**
 * POST /api/vr-report: how a visit in VR went, from the page itself (public/js/vr/report.js), one line of the owner's log
 * each. A headset can't be watched from outside, so this is how a dark or a slow one is ever known of. Nothing is kept but
 * the line, and never who. Always answered 204; a report past an address's count or size is dropped without a word.
 */
import { MIN, ipTag } from "../sendrh/util.mjs";

export const VR_REPORT = { path: "/api/vr-report", body: 4096, perMin: 12, allPerMin: 60 };

// (it comes from a browser, so from anyone: only what's known of, short, and in plain letters)
const word = (v, n = 60) => (typeof v === "string" ? v.replace(/[^\x20-\x7e×]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "");
const num = (v, top = 1e6) => (Number.isFinite(v) ? Math.max(0, Math.min(top, Math.round(v))) : 0);

// how it was drawn, step by step: "100/1 19.4 11 > 100/3 14.1 8" (report.js step)
const trail = (v) => typeof v === "string" && v.length < 260 && /^\d{2,3}\/\d \d{1,4}\.\d \d{1,4}( > \d{2,3}\/\d \d{1,4}\.\d \d{1,4})*$/.test(v) && `steps: ${v}`;

// how it's drawn: for both eyes in one send, or why it's one eye after the other (draw.js forBoth)
const ONE = "one eye after the other: ";
const WAY = new Map(Object.entries({ both: "both eyes at once", off: `${ONE}switched off`, chip: `${ONE}its chip can't`, shader: `${ONE}a shader can't`, slower: `${ONE}quicker here`, short: `${ONE}out again at once twice`, lost: `${ONE}the page went away with it on`, wrong: `${ONE}it went wrong` }));

/** One report as a line of the log, or null when it isn't one. */
export function vrLine(o) {
  if (!o || typeof o !== "object" || typeof o.part !== "string" || !/^(start|early|end|dark|trouble)$/.test(o.part)) return null;
  const at = Object.entries(o.at && typeof o.at === "object" ? o.at : {}).filter(([k, v]) => /^[a-z ]{2,10}\d?$/.test(k) && Number.isFinite(v)).slice(0, 16).map(([k, v]) => `${k} ${num(v)}`);
  const bad = (Array.isArray(o.bad) ? o.bad : []).slice(0, 6).map((b) => word(b, 170)).filter(Boolean);
  const bits = [`/${word(o.page, 20).replace(/[^a-z0-9-]/gi, "")}`, word(o.device, 60), word(o.chip, 60), word(o.size, 12), word(o.view, 18) && `page ${word(o.view, 18)}`, `${num(o.s, 86400)} s`, num(o.slept, 1e7) && `asleep ${num(o.slept, 1e7)} s`, num(o.came) && `asked for ${num(o.came)}, drew ${num(o.drew)}`, at.length && `ms: ${at.join(", ")}`, num(o.frames) && `${num(o.frames)} pictures, ${num(o.fps, 500)} a second, longest ${num(o.worst, 600000)} ms`, num(o.draws) && `each: ${num(o.work, 600000)} ms of the page's own${num(o.plays) || num(o.paints) ? ` (the game ${num(o.plays, 1000)}, drawing it ${num(o.paints, 1000)})` : ""}, ${num(o.gpu, 600000) ? `${num(o.gpu, 600000)} ms of the chip's, ` : ""}${num(o.draws)} draws, ${num(o.tris, 1e5)}k triangles (sharp ${num(o.sharp, 300)} %, left out ${num(o.less, 9)}, detail ${num(o.tier, 9)}, ${num(o.hz, 300)} a second asked)${num(o.inTime) || num(o.away) ? `, ${num(o.inTime, 100)} % in time, ${num(o.away, 1000)} ms between two, the chip still at the last in ${num(o.behind, 100)} %` : ""}`, WAY.get(o.way), trail(o.trail), num(o.room) && `the waiting room's longest ${num(o.room, 600000)} ms${num(o.roomFps) ? `, ${num(o.roomFps, 500)} a second` : ""}`, word(o.state, 60) && `surface: ${word(o.state, 60)}`, bad.length && `WRONG: ${bad.join(" | ")}`];
  return `vr ${o.part}: ${bits.filter(Boolean).join("; ")}`;
}

export function vrReports({ limit, log }) {
  return {
    async handle(req, res) {
      const done = () => (res.writeHead(204, { "cache-control": "no-store" }), res.end());
      if (!limit(`vr:${ipTag(req)}`, VR_REPORT.perMin, MIN) || !limit("vr:all", VR_REPORT.allPerMin, MIN)) return req.resume(), done();
      let size = 0;
      const chunks = [];
      try {
        for await (const c of req) {
          size += c.length;
          if (size > VR_REPORT.body) return req.resume(), done();
          chunks.push(c);
        }
        const line = vrLine(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        if (line) log(line);
      } catch {}
      return done();
    },
  };
}
