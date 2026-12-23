// tools/route-sweep.mjs, first on a page of its own (golf, a sport, racing, the Kingdom Realm's hub and sea). A way in
// that gets the launch pad (padgate.js: a tab's first page, a reload) goes to /launch before the page starts, and the
// pad's Play goes on to it with location.replace, which ends any script still running on /launch (route-sweep-steps.js
// clicking Play itself came back null: "Inspected target navigated or closed"). So this step notes the pad, returns,
// and only then clicks Play; the next step (--then -) runs route-sweep-steps.js on the page Play went on to. A tab
// already past the pad stays on the page: nothing to do here. → { at, pad } (pad: the Play button's words, or null)
const out = { at: location.pathname + location.search, pad: null };
if (location.pathname === '/launch') {
  const play = await until(() => document.querySelector('.lp.in .lp-play'), 120000);
  if (play) {
    out.pad = play.textContent.trim();
    await sleep(400);
    setTimeout(() => play.click(), 200); // (after this script has returned)
  }
}
return out;
