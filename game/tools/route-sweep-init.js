// tools/route-sweep.mjs, before every page's own scripts (playtest.mjs --init): what goes wrong on this page, kept on
// window.__errs for route-sweep-steps.js to read (playtest.mjs's own list doesn't say which page it was on)
(() => {
  const errs = (window.__errs = []);
  const push = (m) => errs.length < 40 && errs.push(String(m).slice(0, 300));
  addEventListener(
    'error',
    (e) => {
      const t = e.target;
      if (t && t !== window && (t.src || t.href)) push(`failed to load ${t.src || t.href}`);
      else push(e.message || 'error');
    },
    true,
  );
  addEventListener('unhandledrejection', (e) => push(`unhandled: ${e.reason?.message ?? e.reason}`));
  const ce = console.error.bind(console);
  console.error = (...a) => (push(a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ')), ce(...a));
  // every name the loading screen showed on this page, in order (js/meta/loading.js: each world names itself there)
  const names = (window.__loadNames = []);
  new MutationObserver(() => {
    const t = document.querySelector('.sl-load .sl-title')?.textContent?.trim();
    if (t && names.at(-1) !== t) names.push(t);
  }).observe(document, { childList: true, subtree: true, characterData: true });
})();
