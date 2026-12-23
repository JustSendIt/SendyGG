// Building a community world together (kitcommunity.mjs, collab.js): the editor's changes go to the server as small
// edits (a quarter-second's worth at a time), everyone else's come back every two seconds and join this page's world
// (never over a change of ours still on its way, or one the server already has after theirs), the builders here now
// are named, and the History tab holds the timeline: undo your own, and for admins anyone's, all of one member's, a
// roll-back to any point, the locks (islands, the theme, the quest) and the co-admins.
import { NET } from "../net.js";
import { applyEdit, diffDocs } from "./collab.js";
import { GROUNDED } from "./catalogue.js";
import { kitPost } from "./editor.js";
import { el } from "./ui.js";
import { toast } from "../ui.js";

const q = () => (NET.testnet ? "&net=testnet" : "");
const keyOf = (e) => `${e.kind}:${e.ref}`;
const GROUND = new Set(["island", "bridge", "theme"]);
/** A piece that's part of the ground (a hill, a flower or grass patch: catalogue.js GROUNDED). */
const grounded = (o) => o?.kind === "nature" && GROUNDED(o.ref);
const ago = (t, now = Date.now()) => {
  const s = Math.max(0, (now - t) / 1000);
  return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
};

/**
 * @param o.spec        the land's spec (slug, role, community)
 * @param o.getDoc      () → the editor's document now
 * @param o.onRemote    (doc, { ground, who, keys }) the world after others' edits (the editor takes it, unrecorded)
 * @param o.onStatus    (state, text) the editor's status line
 */
export function startTogether({ spec, getDoc, onRemote, onStatus, selected = () => null }) {
  let version = spec.community?.version ?? 0;
  let role = spec.role ?? {};
  let names = new Map();
  let editing = [];
  let locks = spec.community?.locks ?? [];
  const pending = new Map(); // key → edit (the latest of ours for it, not yet sent)
  const inflight = new Set(); // keys of ours on their way now
  const acked = new Map(); // key → the server's seq for our latest edit of it
  const mine = new Set(); // the seqs this page's own sends became (another tab of the same Send ID is someone else)
  const myGroups = []; // this page's changes, newest last (the ↶ button undoes them on the server)
  let sending = null, timer = 0, polling = 0, stopped = false, resyncAfter = false;

  async function flush() {
    timer = 0;
    if (sending || !pending.size) return;
    // 40 at a time (the server's batch): the rest wait their turn
    const edits = [...pending.values()].slice(0, 40);
    for (const e of edits) pending.delete(keyOf(e)), inflight.add(keyOf(e));
    onStatus("saving");
    sending = kitPost({ op: "edit", slug: spec.slug, edits });
    const r = await sending;
    sending = null;
    for (const e of edits) inflight.delete(keyOf(e));
    if (!r.ok) {
      onStatus("error");
      toast(r.error ?? "Your change didn't reach the server: try again.", { kind: "bad", ms: 5000 });
      return void resync();
    }
    const results = r.results ?? [];
    results.forEach((x, k) => {
      if (!x.ok || !x.seq) return;
      acked.set(keyOf(edits[k]), x.seq);
      for (let s = x.grp ?? x.seq; s <= x.seq; s++) mine.add(s);
      myGroups.push(x.grp ?? x.seq);
    });
    const refused = results.filter((x) => !x.ok);
    if (refused.length) toast(refused[0].error ?? "Part of that change wasn't kept.", { kind: "bad", ms: 5000 });
    if (refused.length || resyncAfter) (resyncAfter = false), resync();
    onStatus(pending.size ? "dirty" : "saved", pending.size ? null : "Saved for everyone ✓");
    if (pending.size) timer = setTimeout(flush, 50);
  }
  /** The page's world from the server again (after a refusal, or when far behind). */
  async function resync() {
    const r = await fetch(`/api/rh/meta/kit?op=get&slug=${spec.slug}${q()}`, { credentials: "same-origin" }).then((x) => x.json()).catch(() => null);
    if (!r?.doc) return;
    version = r.community?.version ?? version;
    role = r.role ?? role;
    if (r.community) spec.community = r.community;
    pending.clear();
    onRemote(r.doc, { ground: true, who: null, keys: [] });
  }
  async function poll() {
    if (stopped) return;
    try {
      const r = await fetch(`/api/rh/meta/kit?op=changes&slug=${spec.slug}&since=${version}${q()}`, { credentials: "same-origin" }).then((x) => x.json());
      if (r.role) role = { ...role, ...r.role };
      editing = r.editing ?? [];
      for (const n of r.names ?? []) names.set(n.account, n.name);
      locks = r.locks ?? locks;
      if (r.reset && r.doc) {
        // (with changes of ours on their way, the whole world comes again once they've landed)
        if (!pending.size && !sending) (onRemote(r.doc, { ground: true, who: null, keys: [] }), (version = r.version));
        else resyncAfter = true;
      } else if (r.edits?.length) {
        let doc = getDoc(), ground = false;
        const keys = [], who = new Set();
        for (const e of r.edits) {
          version = Math.max(version, e.seq);
          const k = keyOf(e);
          if (mine.has(e.seq) || pending.has(k) || inflight.has(k) || (acked.get(k) ?? 0) >= e.seq) continue; // (ours, or ours wins)
          const was = e.kind === "object" ? doc.objects.find((o) => o.id === e.ref) : null;
          doc = applyEdit(doc, { kind: e.kind, ref: e.ref, value: e.value }).doc;
          ground ||= GROUND.has(e.kind) || grounded(was) || (e.kind === "object" && grounded(e.value));
          keys.push(k);
          who.add(names.get(e.account) ?? `Send ID #${e.account}`);
        }
        if (keys.length) {
          onRemote(doc, { ground, who: [...who], keys });
          const sel = selected();
          if (sel && keys.includes(sel)) toast(`${[...who].join(", ")} just changed this`, { ms: 2600 });
        }
      }
    } catch {}
    polling = setTimeout(poll, 2000);
  }
  poll();

  return {
    /** The edits between two of the editor's documents, on their way (the latest of each thing wins). */
    queue(prev, next) {
      for (const e of diffDocs(prev, next)) pending.set(keyOf(e), e);
      if (pending.size && !timer) timer = setTimeout(flush, 250);
      onStatus("dirty");
    },
    flush,
    /** ↶ in a community world: this page's own last change, undone on the server (never anyone else's work). */
    async undoMine() {
      if (timer) (clearTimeout(timer), await flush());
      for (let g = myGroups.pop(); g != null; g = myGroups.pop()) {
        const r = await kitPost({ op: "undo", slug: spec.slug, seq: g });
        if (r.ok) return void (await resync());
        if (!/already undone/.test(r.error ?? "")) return void toast(r.error ?? "That couldn't be undone.", { kind: "bad", ms: 4500 });
      }
      toast("Nothing of yours to undo here.", { ms: 2200 });
    },
    get editing() {
      return editing.map((a) => names.get(a) ?? `Send ID #${a}`);
    },
    get role() {
      return role;
    },
    get locks() {
      return locks;
    },
    stop() {
      stopped = true;
      clearTimeout(polling);
      return timer ? (clearTimeout(timer), flush()) : sending;
    },
    /** The History tab: the timeline, undo, and for admins the rest. */
    async drawHistory(body, redraw) {
      const r = await fetch(`/api/rh/meta/kit?op=history&slug=${spec.slug}${q()}`, { credentials: "same-origin" }).then((x) => x.json()).catch(() => ({}));
      for (const n of r.names ?? []) names.set(n.account, n.name);
      const nameOf = (a) => names.get(a) ?? `Send ID #${a}`;
      const btn = (label, run) => {
        const b = el("button.kit-ed-btn", label);
        b.type = "button";
        b.onclick = async () => {
          b.disabled = true;
          const x = await run();
          if (x && !x.ok) toast(x.error ?? "That didn't work.", { kind: "bad", ms: 4500 });
          await resync();
          redraw();
        };
        return b;
      };
      body.append(el("p.kit-ed-hint", editing.length ? `Building now: ${this.editing.join(", ")}` : "Nobody else is building right now."));
      if (role.admin) {
        // the locks: an island, the theme, the quest
        const doc = getDoc();
        const lockRow = el("div.kit-ed-row");
        for (const [key, label] of [...doc.islands.map((i) => [`i:${i.id}`, i.name]), ["theme", "Theme"], ["quest", "Quest"]]) {
          const on = locks.includes(key);
          lockRow.append(btn(`${on ? "🔒" : "🔓"} ${label}`, () => kitPost({ op: "lock", slug: spec.slug, key, on: !on })));
        }
        body.append(el("h4", "Locks (only admins build on a locked part)"), lockRow);
        if (role.founder || role.staff) {
          const who = el("input");
          who.type = "number";
          who.placeholder = "Send ID number";
          who.setAttribute("aria-label", "A co-admin's Send ID number");
          body.append(el("h4", "Co-admins"), el("div.kit-ed-row", null, [who, btn("Add co-admin", () => kitPost({ op: "coadmin", slug: spec.slug, account: Number(who.value), on: true }))]));
          for (const a of spec.community?.admins ?? []) body.append(el("div.kit-ed-row", null, [el("span", nameOf(a)), btn("Remove", () => kitPost({ op: "coadmin", slug: spec.slug, account: a, on: false }))]));
        }
      }
      body.append(el("h4", "History"));
      const list = el("div.kit-ed-list");
      for (const e of r.edits ?? []) {
        const row = el("div.kit-ed-card", null, [el("small", `#${e.seq} · ${nameOf(e.account)} · ${e.undoes ? `undid #${e.undoes}` : `${e.kind} ${e.ref}`} · ${ago(e.at, r.now)}${e.undone ? " · undone" : ""}`)]);
        const acts = el("div.kit-ed-row");
        if (!e.undone && !e.undoes && (role.admin || e.account === role.account)) acts.append(btn("Undo", () => kitPost({ op: "undo", slug: spec.slug, seq: e.seq })));
        if (role.admin && !e.undoes) {
          acts.append(btn(`Undo all by ${nameOf(e.account)}`, () => kitPost({ op: "undoall", slug: spec.slug, account: e.account })));
          acts.append(btn("Roll back to here", () => kitPost({ op: "rollback", slug: spec.slug, seq: e.seq })));
        }
        if (acts.childElementCount) row.append(acts);
        list.append(row);
      }
      body.append((r.edits ?? []).length ? list : el("p.kit-ed-hint", "No edits yet."));
    },
  };
}
