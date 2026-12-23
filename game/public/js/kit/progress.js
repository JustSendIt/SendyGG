// How far you are through a kit world's game loop: its steps in order, the first not done is the current one. A guest's
// is kept in this browser per world (localStorage). For a Send ID the server's record is the truth: each step goes to it
// to be judged (kitworlds.mjs `step`: in its order, at its place, a moment after the last; XP in a house world), one at
// a time with where the player stood when they did it, again after "a moment" or a dropped connection; a step it
// refuses takes the quest back to the server's record. Steps that no longer exist (an edited world) are not counted.
import { NET } from "../net.js";

const KEY = (slug) => `kit.loop.${slug || "draft"}`;
const q = () => (NET.testnet ? "&net=testnet" : "");

export function createProgress({ slug, steps, mode = "visit", pos = () => null, onJudged = () => {}, onResync = () => {}, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let done = new Set();
  let judged = false; // a Send ID's quest: the server keeps it
  const queue = []; // steps on their way to be judged: { id, x, z }
  let sending = false;
  const save = () => {
    try {
      localStorage.setItem(KEY(slug), JSON.stringify([...done]));
    } catch {}
  };
  async function fromServer() {
    const r = await fetch(`/api/rh/meta/kit?op=progress&slug=${encodeURIComponent(slug)}${q()}`, { credentials: "same-origin" }).catch(() => null);
    return r?.ok ? await r.json().catch(() => null) : null;
  }
  /** The steps waiting, judged in order (a guest's answer: no XP, nothing kept). */
  async function send() {
    if (sending) return;
    sending = true;
    for (let tries = 0; queue.length; ) {
      const s = queue[0];
      const r = await fetch(`/api/rh/meta/kit?op=step${q()}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "step", slug, step: s.id, x: s.x, z: s.z }) }).catch(() => null);
      const j = r ? await r.json().catch(() => ({})) : {};
      if (r?.ok) {
        queue.shift(), (tries = 0);
        if (j.guest) queue.length = 0; // (no Send ID: nothing is judged)
        onJudged({ ok: true, ...j });
        continue;
      }
      // a moment between steps, or no answer: the same step again shortly
      if ((!r || r.status === 429 || r.status >= 500) && ++tries <= 8) {
        await wait(r?.status === 429 ? 3200 : 1500 * tries);
        continue;
      }
      // refused (not the next step, not at its place) or gone for good: back to what the server has
      queue.length = 0;
      const got = judged ? await fromServer() : null;
      if (got?.judged) (done = new Set(got.done.filter((id) => typeof id === "string")), save(), onResync());
      onJudged({ ok: false, ...j });
    }
    sending = false;
  }
  return {
    async load() {
      try {
        done = new Set(JSON.parse(localStorage.getItem(KEY(slug)) ?? "[]"));
      } catch {}
      if (slug && mode === "visit") {
        const j = await fromServer();
        // a Send ID: the server's record (a step only counts once it judged it); a guest: this browser's
        if (j?.judged) (judged = true), (done = new Set((j.done ?? []).filter((id) => typeof id === "string"))), save();
      }
    },
    current: () => steps().find((s) => !done.has(s.id)) ?? null,
    done(id) {
      done.add(id);
      save();
      if (!slug || mode !== "visit") return;
      const p = pos();
      queue.push({ id, x: p?.x, z: p?.z });
      send();
    },
    isDone: (id) => done.has(id),
    started: () => steps().some((s) => done.has(s.id)),
    reset() {
      done.clear();
      save();
    },
    get count() {
      return steps().filter((s) => done.has(s.id)).length;
    },
  };
}
