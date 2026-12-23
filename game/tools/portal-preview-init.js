// playtest.mjs --init for tools/portal-previews.mjs: the page's clock reads half past noon today (sun.js: the sky follows
// the device's clock), so every arrival picture is taken in daylight whenever it's run.
(() => {
  const Real = Date, noon = new Real();
  noon.setHours(12, 30, 0, 0);
  const off = noon.getTime() - Real.now();
  class Noon extends Real {
    constructor(...a) {
      super(...(a.length ? a : [Real.now() + off]));
    }
    static now() {
      return Real.now() + off;
    }
  }
  globalThis.Date = Noon;
})();
