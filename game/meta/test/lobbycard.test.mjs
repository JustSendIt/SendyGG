// The games' lobbies, ready rooms and results never scroll the page (the owner, 2026-12-08: "Reduce scrolling on the
// entire site, use your space and elements more wisely"). One layout does it: public/js/engine/lobbycard.js with
// css/golf.css's .gf-card rules. A head, panes side by side (tabs on a phone), a foot with the main action in view.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../../public/${p}`, import.meta.url), "utf8");

// a page's worth of DOM for the module: elements that keep their class, children, attributes and listeners
function fakeDom() {
  const make = (tag) => {
    const e = {
      tag, className: "", dataset: {}, attrs: {}, children: [], listeners: {}, scrollTop: 0, hidden: false,
      append(...kids) {
        for (const k of kids) e.children.push(typeof k === "string" ? { text: k } : k);
      },
      replaceChildren(...kids) {
        e.children = [];
        e.append(...kids);
      },
      // (enough of a page for mountCard: a class selector, "is this inside", and who has focus)
      querySelector: (sel) => find(e, sel.split(/[ ,:]/)[0].replace(/^\./, "")).find((x) => x !== e) ?? null,
      contains: (x) => x === e || e.children.some((k) => k === x || k.contains?.(x)),
      focus: () => (doc.activeElement = e),
      setAttribute: (k, v) => (e.attrs[k] = String(v)),
      getAttribute: (k) => e.attrs[k],
      addEventListener: (k, f) => (e.listeners[k] = f),
      classList: {
        contains: (c) => e.className.split(" ").includes(c),
        toggle(c, on) {
          const set = new Set(e.className.split(" ").filter(Boolean));
          on ? set.add(c) : set.delete(c);
          e.className = [...set].join(" ");
        },
      },
    };
    return e;
  };
  const doc = { createElement: make, activeElement: null, body: null };
  doc.body = make("body");
  return doc;
}
const find = (e, cls, out = []) => {
  if (e.className?.split(" ").includes(cls)) out.push(e);
  for (const k of e.children ?? []) find(k, cls, out);
  return out;
};

test("lobby card: a head, panes, tabs for a phone and a foot; an empty pane is left out", async () => {
  globalThis.document = fakeDom();
  const { lobbyCard, showTab, tabOf } = await import("../../public/js/engine/lobbycard.js");
  const node = (t) => ({ text: t, children: [] });
  const make = () =>
    lobbyCard({
      id: "t.lobby",
      head: [node("title")],
      panes: [
        { id: "play", label: "▶ Play", kids: [node("play now")] },
        { id: "board", label: "🏆 Board", kids: [node("rows")] },
        { id: "none", label: "Nothing", kids: ["", null, false] },
      ],
      foot: [node("back")],
      wrap: "rc-lobby",
    });
  let L = make();
  assert.equal(L.className, "gf-lobby rc-lobby");
  const card = L.children[0];
  assert.match(card.className, /gf-lobby-card gf-panel gf-card/);
  assert.equal(card.dataset.panes, "2", "the pane with nothing in it is left out");
  assert.deepEqual(card.children.map((c) => c.className), ["gf-card-head", "gf-card-tabs", "gf-card-body", "gf-card-foot"]);
  let panes = find(L, "gf-pane");
  assert.deepEqual(panes.map((p) => [p.dataset.pane, p.classList.contains("on")]), [["play", true], ["board", false]]);
  assert.equal(panes[1].attrs["aria-label"], "Board", "a pane is named by its label, without the emoji");
  // a tab shows its pane, and a redraw keeps it
  const tabs = find(L, "gf-card-tab");
  assert.deepEqual(tabs.map((t) => t.attrs["aria-pressed"]), ["true", "false"]);
  for (const t of tabs) assert.ok(t.dataset.tip, "every tab carries a tip");
  tabs[1].onclick();
  assert.deepEqual(panes.map((p) => p.classList.contains("on")), [false, true]);
  assert.deepEqual(tabs.map((t) => t.attrs["aria-pressed"]), ["false", "true"]);
  L = make();
  panes = find(L, "gf-pane");
  assert.deepEqual(panes.map((p) => p.classList.contains("on")), [false, true], "the redraw keeps the pane");
  // the page can send the player to a pane; a pane that is gone falls back to the first
  showTab("t.lobby", "play");
  assert.equal(tabOf("t.lobby", [{ id: "play" }, { id: "board" }]), "play");
  showTab("t.lobby", "gone");
  assert.equal(tabOf("t.lobby", [{ id: "play" }, { id: "board" }]), "play");
  // one pane: no tabs
  const one = lobbyCard({ id: "t.one", panes: [{ id: "a", label: "A", kids: [node("x")] }] });
  assert.equal(find(one, "gf-card-tabs").length, 0);
  assert.equal(one.children[0].dataset.panes, "1");
  delete globalThis.document;
});

test("lobby card: neither the page nor the card scrolls; a pane does, and the foot stays in view", () => {
  const css = read("css/golf.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = (sel) => css.match(new RegExp(`^${sel.replace(/[.[\]"=()]/g, "\\$&")} \\{([^}]*)\\}`, "m"))?.[1] ?? "";
  assert.match(rule(".gf-lobby"), /overflow: hidden/, "the backdrop never scrolls");
  assert.match(rule(".gf-lobby-card.gf-card"), /max-height: 100%; overflow: hidden; display: flex; flex-direction: column/);
  assert.match(rule(".gf-card-body"), /flex: 1 1 auto; min-height: 0/);
  assert.match(rule(".gf-pane"), /min-height: 0; overflow-y: auto/, "a pane scrolls inside itself");
  assert.match(rule(".gf-card-foot"), /flex: none/, "the foot keeps its place");
  assert.match(rule(".gf-card-head"), /flex: none/);
  // a phone: one pane at a time under the tabs
  const phone = css.slice(css.indexOf("@media (max-width: 900px), (max-height: 480px) {\n  .gf-lobby-card.gf-card"));
  assert.match(phone, /\.gf-card-tabs \{ display: flex; \}/);
  assert.match(phone, /\.gf-card \.gf-pane \{ display: none; \}\s+\.gf-card \.gf-pane\.on \{ display: grid; \}/);
  // a tab is a full touch target and its label is never cut or shrunk
  assert.match(rule(".gf-btn.sm"), /min-height: 44px/);
  assert.doesNotMatch(rule(".gf-card-tab"), /ellipsis|nowrap|font-size/);
});

test("lobby card: every game's lobby and ready room is built on it", () => {
  for (const [file, ids] of [
    ["js/sports/main.js", ["sport.lobby", "sport.room"]],
    ["js/racing/main.js", ["racing.lobby", "racing.room"]],
    ["js/skiing/main.js", ["skiing.lobby", "skiing.room"]],
    ["js/surfing/main.js", ["surfing.lobby", "surfing.room"]],
    ["js/climbing/main.js", ["climbing.lobby", "climbing.room"]],
    ["js/golf/ui.js", ["golf.lobby", "golf.room"]],
  ]) {
    const src = read(file);
    assert.match(src, /import \{ (brief, )?(lobbyCard, lockOf, takeFocus|lockOf, mountCard) \} from "\.\.\/engine\/lobbycard\.js";/, file);
    for (const id of ids) assert.match(src, new RegExp(`id: "${id.replace(".", "\\.")}"`), `${file}: ${id}`);
    // the main action is in the foot, in view, never in a pane that scrolls
    assert.match(src, /foot: \[/, file);
  }
  // the Ready button of each room is in its foot
  assert.match(read("js/sports/main.js"), /foot: \[\s+h\("p\.gf-dim"[^\n]+\n\s+!staked \|\| me\?\.locked\s+\? h\("button\.gf-btn\.primary\.gf-ready"[^\n]+\n\s+: \(stk\.button\(stake\)/, "Ready, or locking in, in the foot");
  assert.equal(read("js/party/stakes.js").match(/class: `[^`]*stk-lock`/g).length, 2, "one lock-in button for every game (or, for Send Power not allowed yet, the way to allow it)");
  assert.match(read("js/racing/main.js"), /stk\.button\(stake\) \?\? h\("button\.gf-btn\.primary\.gf-ready"/);
  assert.match(read("js/racing/main.js"), /foot: \[\s+h\("p\.gf-dim"[\s\S]{0,800}gf-btn\.primary\.gf-ready/);
  assert.match(read("js/skiing/main.js"), /stk\.button\(stake\) \?\? h\("button\.gf-btn\.primary\.gf-ready"/);
  assert.match(read("js/skiing/main.js"), /foot: \[\s+h\("p\.gf-dim"[\s\S]{0,1200}gf-btn\.primary\.gf-ready/);
  assert.match(read("js/golf/ui.js"), /foot: \[el\.roomSay, el\.roomIn, el\.roomReady, el\.roomAnyway,/);
  // one list of the sports, in the page Menu (☰): the lobby has no second one
  assert.doesNotMatch(read("js/sports/main.js"), /sp-switch/);
  assert.match(read("js/engine/pagemenu.js"), /pm-sports/);
});

test("results sheet and the Colosseum panel: the buttons stay in view, one list scrolls", () => {
  const rs = read("css/results.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(rs, /^\.rs-sheet \{[^}]*overflow: hidden/m, "the backdrop never scrolls");
  assert.match(rs, /^\.rs-card \{[^}]*display: flex; flex-direction: column/m);
  assert.match(rs, /^\.rs-card > \* \{ flex: none; \}/m);
  assert.match(rs, /^\.rs-card > \.rs-rows \{ flex: 1 1 auto; min-height: 64px; overflow-y: auto/m, "the rows scroll inside the card");
  assert.match(rs, /\.rs-card\.many \.rs-rows \{ grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\); \}/, "a big line-up: two columns on a wide screen");
  assert.match(read("js/results/sheet.js"), /div\.rs-card\$\{ordered\.length > 6 \? "\.many" : ""\}/);
  const co = read("css/colosseum.css");
  assert.match(co, /grid-template-rows: auto minmax\(0, 1fr\) auto;/, "head, body, foot");
  assert.match(co, /^\.co-foot \{/m);
  const lobby = read("js/meta/colosseum/lobby.js");
  // the lobby: three tabs, one short view each, and each view's one action in the foot, outside the scroller
  assert.match(lobby, /tabBar\("tab", S\.tab, \[\["fight", "⚔️ Fight"\], \["frens", "👥 Frens"\], \["board", "🏆 Board"\]\]\)/);
  assert.match(lobby, /fight: \(\) => btn\("<b>⚔️ Fight now<\/b><small>Live players first, then NPCs<\/small>", "quick", "primary big"\)/);
  assert.match(lobby, /btn\("＋ Host a fight", "host", "primary big"\)/);
  assert.match(lobby, /foot \? `<div class="co-foot">\$\{foot\}<\/div>` : ""/);
  assert.match(lobby, /<\/div><div class="co-foot"><span class="co-lockin"><\/span>\$\{fighter && !lockIn \? btn\(me\?\.ready \?/, "the room's Ready is in the foot, outside the scroller");
});

test("a lobby that has just opened takes focus; a redraw of the same card leaves focus where the keyboard put it", async () => {
  const doc = (globalThis.document = fakeDom());
  const { mountCard } = await import("../../public/js/engine/lobbycard.js");
  const node = (t) => ({ text: t, children: [] });
  const screen = doc.createElement("div");
  const o = { id: "t.room", panes: [{ id: "a", label: "A", kids: [node("x")] }], foot: [node("ready")] };
  doc.activeElement = doc.body;
  mountCard(screen, o);
  const card = find(screen, "gf-card")[0];
  assert.equal(doc.activeElement, card, "the card itself: the next Tab is its first control, a key held from play presses nothing");
  assert.equal(card.tabIndex, -1);
  // the same card again while focus is on the card itself: it is on the new card, not on its first control
  mountCard(screen, o);
  assert.notEqual(find(screen, "gf-card")[0], card);
  assert.equal(doc.activeElement, find(screen, "gf-card")[0]);
  // the same card again (the server said something): the new card does not grab focus from where it is
  const other = doc.createElement("button");
  other.isConnected = true;
  other.offsetParent = doc.body;
  doc.activeElement = other;
  mountCard(screen, o);
  assert.equal(doc.activeElement, other);
  // another card while focus is in a window of its own (the page Menu, a results sheet): left there
  mountCard(screen, { ...o, id: "t.lobby" });
  assert.equal(doc.activeElement, other);
  assert.equal(find(screen, "gf-card")[0].dataset.card, "t.lobby");
});

test("every window in the games uses the one focus helper (engine/focus.js): none rolls its own", () => {
  const uses = {
    "js/results/sheet.js": /release = trapFocus\(el, \{ initial: "\.rs-actions \.rs-btn", onEscape:/,
    "js/golf/ui.js": /modalFree = trapFocus\(modal, \{/,
    "js/meta/sports/index.js": /sheetFree = trapFocus\(sheet, \{/,
    "js/engine/pagemenu.js": /trapFocus\(panel, \{ modal: false, initial: launch, onEscape: \(\) => open\(false\), returnTo: btn \}\)/,
    "js/meta/circuit/hud.js": /npcFree = trapFocus\(npcEl, \{ modal: false, initial: npcEl, onEscape: close \}\)/,
    "js/meta/colosseum/lobby.js": /const back = holdFocus\(panel\);\s+paint\(\);\s+back\(\);/,
    "js/engine/lobbycard.js": /const back = same && !onCard \? holdFocus\(screen\) : null;/,
  };
  for (const [file, re] of Object.entries(uses)) {
    const src = read(file);
    assert.match(src, /from "(\.\.?\/)+(engine\/)?focus\.js"/, `${file} imports the helper`);
    assert.match(src, re, file);
    assert.doesNotMatch(src, /\.inert\s*=/, `${file} sets no inert of its own`);
  }
  // the sport and racing pages put their cards up through mountCard; golf's, built once, take focus the same way
  assert.match(read("js/sports/main.js"), /const sheet = \(o\) => mountCard\(el\.screen, o\);/);
  for (const f of ["js/racing/main.js", "js/skiing/main.js", "js/surfing/main.js", "js/climbing/main.js"]) assert.match(read(f), /mountCard\(el\.screen, \{ \.\.\.o, wrap: "(rc|sf|cl)-lobby" \}\);/, f);
  assert.match(read("js/golf/ui.js"), /takeFocus\(el\.lobby\);/);
  assert.match(read("js/golf/ui.js"), /takeFocus\(el\.room, \{ main: true \}\);/);
  // Sendy's scene and pop are never made inert by a window that opens under them (the press that skips the scene must land on it)
  assert.equal(read("js/engine/celebrate.js").match(/setAttribute\("data-focus-keep", ""\)/g).length, 2);
});

test("a party's lock: the host's toggle, \"Locked\" for everyone else, nothing on a server with no lock", async () => {
  globalThis.document = fakeDom();
  const { lockOf } = await import("../../public/js/engine/lobbycard.js");
  const text = (e) => e.children.map((k) => k.text ?? (k.children ? text(k) : "")).join(""); // (its last words are a part of their own: a phone leaves them out)
  // a server that does not say `locked`: no control at all
  assert.equal(lockOf({ host: true }), null);
  assert.equal(lockOf({ locked: undefined, host: false }), null);
  // the host: a toggle that asks for the other state
  const asked = [];
  const open = lockOf({ locked: false, host: true, onLock: (on) => asked.push(on) });
  assert.equal(text(open), "🔓 Open · tap to lock");
  assert.equal(open.attrs["aria-pressed"], "false");
  assert.match(open.dataset.tip, /nobody new can join or watch/);
  open.onclick();
  const shut = lockOf({ locked: true, host: true, onLock: (on) => asked.push(on) });
  assert.equal(text(shut), "🔒 Locked · tap to unlock");
  assert.equal(shut.attrs["aria-pressed"], "true");
  assert.ok(open.id === "gf-lock" && shut.id === open.id, "the same id both ways: focus stays on it through the room's redraw");
  shut.onclick();
  assert.deepEqual(asked, [true, false]);
  // everyone else: the word while it is locked, nothing while it is open
  assert.equal(lockOf({ locked: false, host: false }), null);
  const word = lockOf({ locked: true, host: false });
  assert.equal(text(word), "🔒 Locked");
  assert.equal(word.onclick, undefined, "not a control");
  // every ready room carries it, and asks the server the way its socket (golf: its POST) takes it
  assert.match(read("js/sports/main.js"), /lockOf\(\{ locked: Rm\.locked, host, onLock: \(on\) => send\(\{ op: "lock", on \}\) \}\)/);
  for (const f of ["js/racing/main.js", "js/skiing/main.js", "js/surfing/main.js", "js/climbing/main.js"]) assert.match(read(f), /lockOf\(\{ locked: R\.locked, host, onLock: \(on\) => send\(\{ op: "lock", on \}\) \}\)/, f);
  assert.match(read("js/golf/ui.js"), /lockOf\(\{ locked: g\.locked, host: g\.host === me, onLock \}\)/);
  assert.match(read("js/golf/main.js"), /await api\("lock", \{ round: S\.round\.id, token: S\.token, on \}\);/);
  const co = read("js/meta/colosseum/lobby.js");
  assert.match(co, /if \(act === "lock"\) return send\(\{ op: "lock", on: !S\.room\?\.locked \}\);/);
  assert.match(co, /typeof R\.locked !== "boolean"\s+\? ""/);
});

test("results sheet: the game's board beside it on a wide screen, behind a button on a narrow one; every game passes one", () => {
  const rs = read("css/results.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(rs, /^\.rs-pair \{ display: flex;/m);
  assert.match(rs, /^\.rs-board-rows \{ flex: 1 1 auto; min-height: 0; overflow-y: auto;/m, "the board's rows scroll inside it");
  assert.match(rs, /@media \(min-width: 1000px\) \{[^@]*\.rs-pair:not\(:has\(\.rs-card\.many\)\) > \.rs-board \{ display: flex; width: 320px; contain: size; \}/, "beside a card of six rows or fewer from 1000 px, as tall as the card");
  assert.match(rs, /@media \(min-width: 1400px\) \{[^@]*\.rs-pair > \.rs-board \{ display: flex; width: 320px; contain: size; \}/, "beside a big line-up from 1400 px");
  assert.match(rs, /^\.rs-pair\.board-on > \.rs-card \{ display: none; \}/m, "narrow: the board takes the card's place");
  const sheet = read("js/results/sheet.js");
  assert.match(sheet, /board = null \}\) \{/);
  assert.match(sheet, /"← Results"/);
  assert.match(sheet, /trapFocus\(el, \{ initial: "\.rs-actions \.rs-btn"/, "the first focus is still Play again, never the board's button");
  for (const f of ["js/sports/main.js", "js/racing/main.js", "js/skiing/main.js", "js/surfing/main.js", "js/climbing/main.js", "js/golf/main.js", "js/meta/colosseum/lobby.js"]) assert.match(read(f), /board(: resultsBoard\(\)|: \{|,)/, `${f} gives the results its board`);
});

test("lobby lists: every ski event is under one tab, and the tiles have their icon beside the words", async () => {
  const { COURSE_IDS, GROUPS } = await import("../../public/js/skiing/courses.js");
  assert.deepEqual(GROUPS.flatMap((g) => g.list.map((c) => c.id)).sort(), [...COURSE_IDS].sort());
  for (const g of GROUPS) assert.ok(g.tab && g.tab.length <= 7 && g.list.length <= 10, `${g.name}: a short tab, and tiles for one view`);
  const ski = read("js/skiing/main.js"), at = (css, sel) => read(`css/${css}.css`).match(new RegExp(`^\\${sel} \\{[^}]*\\}`, "m"))[0];
  assert.match(ski, /kids: \[h\("div\.gf-box", \{\}, kinds, tilesOf\(kind\.name, kind\.list\), info\)\]/);
  for (const [css, sel] of [["racing", ".rc-course"], ["surfing", ".sf-spot"], ["climbing", ".cl-wall"]]) assert.match(at(css, sel), /grid-template-columns: auto minmax\(0, 1fr\)/, sel);
  // a pick made on another tab stays what a party starts with: the shown kind is never sent
  assert.doesNotMatch(ski, /op: "new", course, \.\.\.pick/);
});

test("party rooms: what you ride has a tab of its own, and phones leave out what is said twice", async () => {
  for (const [game, id, pick] of [["racing", "car", "carPicker"], ["skiing", "ride", "ridePicker"], ["surfing", "board", "boardPicker"], ["climbing", "kit", "kitPicker"]]) {
    const js = read(`js/${game}/main.js`);
    assert.match(js, new RegExp(`S\\.watching \\? null : \\{ id: "${id}", label: "[^"]{4,9}", name: "Your [^"]+", kids: \\[${pick}\\(`), `${game}: its own tab, none for a watcher`);
    assert.match(js, /h\("p\.gf-dim\.gf-aside", \{\}, `Frens join with the code/, game);
    assert.doesNotMatch(js, /label: "📨 Invite players"/, `${game}: Copy code, Invite and the lock share a phone's row`);
  }
  // a phone's short button says it all in its name
  globalThis.document = fakeDom();
  const { brief } = await import("../../public/js/engine/lobbycard.js"), [head, tail] = brief("←", " Back to the Universe");
  assert.equal(head, "←");
  assert.equal(tail.className, "gf-aside");
  for (const f of ["js/racing/main.js", "js/skiing/main.js", "js/surfing/main.js", "js/climbing/main.js", "js/golf/ui.js"]) assert.match(read(f), /"aria-label": "Back to the Universe" \}, brief\("←", " Back to the Universe"\)/, f);
  assert.match(read("css/golf.css"), /@media \(max-width: 900px\) and \(max-height: 860px\), \(max-height: 480px\) \{ \.gf-aside \{ display: none; \} \}/);
});

test("phones with their browser's bars (390 × 664, 844 × 340): Send Royale's, the Colosseum's and tournaments' choices are all in view", () => {
  // the last block of these exact sizes in a stylesheet, as one string
  const block = (css, head) => { const i = css.indexOf(`@media ${head} {`); assert.ok(i >= 0, head); let n = 0, j = css.indexOf("{", i); for (const from = j; ; j++) if ((n += css[j] === "{" ? 1 : css[j] === "}" ? -1 : 0) === 0) return css.slice(from, j + 1); };
  const ry = read("css/royale.css"), side = block(ry, "(max-height: 500px) and (min-width: 560px)");
  assert.match(block(ry, "(max-width: 760px) and (max-height: 760px)"), /\.ry-card \{ max-height: calc\(100% - var\(--ry-cb\) - 8px\)/, "upright: the card may take the map's place");
  for (const [part, area] of [["kind", "2 / 1"], ["party", "2 / 2"], ["modes", "3 / 1"], ["play", "3 / 2"]]) assert.ok(side.includes(`.ry-card .ry-${part} { grid-area: ${area};`), `sideways: ${part} has a place of its own`);
  const co = block(read("css/colosseum.css"), "(max-height: 500px) and (min-width: 560px)");
  assert.match(co, /> \.co-foot \{ grid-area: 1 \/ 2;/, "the main action beside the tabs");
  assert.match(co, /> \.co-body \{ grid-area: 2 \/ 1 \/ auto \/ -1; \}/, "the choices under them, as wide as the panel");
  assert.match(read("css/tournaments.css"), /@media \(max-height: 400px\) and \(orientation: landscape\) \{ \.st-head > \.gf-title \+ \.gf-dim \{ display: none; \}/);
});

test("phones: the play picker (football, basketball, baseball) is a sheet in the place of the stick, and a pick in play puts it away", () => {
  const css = read("css/sports.css"), at = css.indexOf("@media (pointer: coarse) and (max-width: 640px), (pointer: coarse) and (max-height: 500px) {"), sheet = css.slice(at, css.indexOf("\n}", at));
  assert.ok(at > css.indexOf("max-height: 48vh"), "after the older small-window rule, so it wins");
  assert.match(sheet, /\.sp-calls \{[^}]*top: auto; bottom: max\(8px, env\(safe-area-inset-bottom\)\)/);
  assert.match(sheet, /body:has\(\.sp-calls:not\(\[hidden\]\)\) :is\(\.sp-touch, \.sp-call\) \{ visibility: hidden; \}/, "one Snap, and the down said once");
  assert.match(read("js/sports/main.js"), /if \(S\.input === "touch" && !c\.open\) \(S\.callsOpen = false\), \(S\.callsShut = true\), drawCalls\(\);/);
});

test("the About page: on a phone the guide's parts and sections are two lists to pick from, nothing to swipe sideways", () => {
  const css = read("css/about.css"), js = read("js/engine/about.js");
  assert.doesNotMatch(css, /\.guide-(parts|nav)[^}]*overflow-x: auto/);
  assert.match(css, /@media \(max-width: 900px\), \(max-height: 519px\) \{\s*\.guide-picks \{ display: grid;[^}]*\}\s*\.guide-parts, \.guide-nav \{ display: none; \}/);
  assert.match(js, /pickPart\.value = p;\s*clear\(pickSection, /, "a part brings its own sections");
  assert.match(read("js/engine/about-tour.js"), /sel: "\.guide-nav, \.guide-picks"/, "Sendy's tour points at whichever is there");
});

test("bowling: whatever the window and however many bowlers, the score card never reaches down to the pins", () => {
  // `@media (max-height: H) { … .sp-card:has(> .sp-card-row:nth-child(K)) …`: up to that height, K rows and more (the head is one) show only who's up
  const rules = [...read("css/sports.css").matchAll(/@media \(max-height: (\d+)px\) \{([^@]*?)nth-child\((\d+)\)/g)].map((m) => ({ upTo: Number(m[1]), rows: Number(m[3]) }));
  assert.ok(rules.length >= 4, "a rule for each size of party");
  for (const high of [500, 640, 700, 720, 768, 800, 900, 950, 1024, 1080, 1200, 1440])
    for (let bowlers = 1; bowlers <= 8; bowlers++) {
      const rows = rules.some((r) => high <= r.upTo && bowlers + 1 >= r.rows) ? 1 : bowlers;
      assert.ok(84 + rows * 45 <= 0.385 * high, `${bowlers} bowlers in a window ${high} px high: ${rows} rows reach ${84 + rows * 45} px, the pins stand at ${Math.round(0.385 * high)}`);
    }
});
