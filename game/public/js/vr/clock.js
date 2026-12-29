// How long the graphics chip has a picture, where it can say so (EXT_disjoint_timer_query_webgl2). Asked in one picture of so
// many and read whenever it's through, so nobody ever waits for it: for the report, which then says which of the two was
// slow, the page or the chip (report.js). 0 where the browser can't tell, and where both eyes are drawn at once: a chip
// refuses every draw on two sheets while a timer runs ("INVALID_OPERATION", and the picture's empty). What every chip can
// say, and on two sheets too: whether it's through with a picture by the time the next one's begun (.behind: the share of
// them it wasn't). Then it's the chip that's late, not the page.
const RECENT = 5; // (the middle one of so many: one alone may have had another program's work in it)

export function createClock({ every = 45 } = {}) {
  let gl = null, ext = null, n = 0, open = null, mark = null, asked = 0, busy = 0, pics = 0;
  const out = [], last = [];
  /** What's been answered meanwhile. */
  function read() {
    while (out.length && gl.getQueryParameter(out[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = out.shift(), ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(q);
      // (it was doing something else in between, or slept: that time is nobody's)
      if (gl.getParameter(ext.GPU_DISJOINT_EXT) || !(ms > 0 && ms < 1000)) continue;
      last.push(ms), last.length > RECENT && last.shift();
    }
  }
  return {
    every,
    /** Of the pictures it was asked about, the share the chip still had in hand as the next one began (0 … 1). */
    get behind() {
      return asked ? busy / asked : 0;
    },
    /** A picture begins: is the chip still at the last one? (null: nobody asked. One in four is: a word to it costs a little too.) */
    next() {
      if (!mark) return null;
      const still = gl.getSyncParameter(mark, gl.SYNC_STATUS) !== gl.SIGNALED;
      return gl.deleteSync(mark), (mark = null), asked++, still && busy++, still;
    },
    /** All of a picture is sent. */
    sent(g) {
      if (++pics % 4 || g.isContextLost?.()) return;
      if (mark) gl.deleteSync(mark), (mark = null);
      if (g !== gl) (gl = g), (ext = g.getExtension("EXT_disjoint_timer_query_webgl2")), (out.length = last.length = 0);
      mark = g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE, 0);
    },
    /** ms, the middle one of the last few (0: not known). */
    get ms() {
      return last.length ? last.slice().sort((a, b) => a - b)[last.length >> 1] : 0;
    },
    /** Right before a picture's drawn, and right after. */
    begin(g) {
      if (g !== gl) (gl = g), (ext = g.getExtension("EXT_disjoint_timer_query_webgl2")), (out.length = last.length = 0);
      if (!ext || ++n % this.every || out.length > 3) return;
      gl.beginQuery(ext.TIME_ELAPSED_EXT, (open = gl.createQuery()));
    },
    end() {
      if (open) gl.endQuery(ext.TIME_ELAPSED_EXT), out.push(open), (open = null);
      if (out.length) read();
    },
  };
}
