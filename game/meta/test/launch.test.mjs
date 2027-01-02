// The first Sendling and the launch pad (the owner, 2026-12-02: "When a user first makes an account on Sendy.gg, give
// them their first Free sendling on a cut scene, make it fun like they are opening a present … Then have a pre-launch
// screen where users can pick which sendling they want to play with and where they can easily dress them before
// playing in the Sendy Universe or one of the sendy side server sports games … Also allow users to warp into the
// Sendy Universe at any point that is available to them in the menu already."): who gets which screen, where the pad
// can send you, and that every page the Menu can't reach yet has one with the warp in it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GOLF, SPORT_PAGES, WORDS } from "../../public/js/routes.js";
import { LAUNCH_SPORTS, LEARN, ROOMS, arrival, roomFor, warpChoices, warpLabel, warpOf } from "../../public/js/meta/sendlings/launchplan.js";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = (rel) => readFileSync(path.join(GAME, rel), "utf8");
const NEW = { joined: true, sendlings: true, fresh: true, gate: true, starterClaimed: false, active: 0n, boxes: { sealed: 0, opening: 0, opened: 0 } };

test("a fresh sign-up gets the present; sendy.gg/ the launch pad (gate: the home page, engine/home.js)", () => {
  assert.equal(arrival(NEW), "present");
  assert.equal(arrival({ ...NEW, fresh: false }), "present", "a Send ID that never opened its free box gets it on its next visit");
  assert.equal(arrival({ ...NEW, starterClaimed: true, boxes: { sealed: 0, opening: 1, opened: 0 } }), "present", "a present closed mid-way picks up from its box");
  assert.equal(arrival({ ...NEW, starterClaimed: true, boxes: { sealed: 0, opening: 0, opened: 1 } }), "present");
  assert.equal(arrival({ ...NEW, starterClaimed: true }), "launch", "claimed and adopted (or given away): the pad");
  assert.equal(arrival({ ...NEW, fresh: false, starterClaimed: true, active: 5n }), "launch");
  assert.equal(arrival({ ...NEW, gate: false, starterClaimed: true, active: 5n }), "launch", "a sign-up just now (arrive.js opens no pad off sendy.gg/)");
  assert.equal(arrival({ ...NEW, fresh: false, gate: false, starterClaimed: true, active: 5n }), null, "any other page: nothing first");
  assert.equal(arrival({ ...NEW, fresh: false, gate: false }), null);
});

test("guests and worlds without Sendlings get the pad too, never the present", () => {
  assert.equal(arrival({ ...NEW, joined: false }), "launch");
  assert.equal(arrival({ ...NEW, sendlings: false }), "launch");
  assert.equal(arrival({ gate: true }), "launch");
  assert.equal(arrival(null), null);
});

test("the pad offers golf, every sport's page, the Send Colosseum, Send Racing, Send Skiing, Send Surfing, Send Climbing, Send Royale and Sendy Skate, by its word", () => {
  assert.deepEqual(LAUNCH_SPORTS.map((s) => s.id), ["golf", ...Object.keys(SPORT_PAGES), "colosseum", "racing", "skiing", "surfing", "climbing", "royale", "skate"]);
  assert.deepEqual(LAUNCH_SPORTS.map((s) => s.word), [GOLF, ...Object.values(SPORT_PAGES), "colosseum", "racing", "skiing", "surfing", "climbing", "royale", "skate"]);
  for (const s of LAUNCH_SPORTS) {
    assert.ok(WORDS.includes(s.word), `/${s.word} is a page`);
    assert.ok(s.icon && s.name, `${s.id} has an icon and a name`);
  }
});

test("warping in: where you left off, then the Menu's own built places by region, then the Moon club", () => {
  const locations = { forge: { name: "The Forge", region: "forge", emoji: "🔨" }, site: { name: "Build Site", region: "forge" }, loom: { name: "The Loom", region: "sendlings", emoji: "🧶" }, far: { name: "Far", region: "frontier" } };
  const regions = { sendlings: { name: "Sendling Isle" }, forge: { name: "Diamond Forge" }, frontier: { name: "Frontier" } };
  const built = (id) => (id === "site" || id === "far" ? "scaffold" : "built");
  const out = warpChoices(locations, regions, built, ["forge", "sendlings"], { name: "Holo Moon Club" });
  assert.deepEqual(out.map((c) => c.value), ["", "region:forge", "place:forge", "region:sendlings", "place:loom", "moon"]);
  assert.equal(out[0].label, "📍 Where I left off");
  assert.ok(!out.some((c) => c.value.includes("frontier")), "a region with nothing built isn't offered");
  assert.deepEqual(warpOf("place:loom"), { place: "loom" });
  assert.deepEqual(warpOf("region:forge"), { region: "forge" });
  assert.deepEqual(warpOf("moon"), { moon: true });
  assert.equal(warpOf(""), null);
  assert.equal(warpOf("bogus"), null);
});

test("Play names the place you picked, and only a place", () => {
  assert.equal(warpLabel("place:bank", "🏦 The Bank"), "🏦 Play at the Bank");
  assert.equal(warpLabel("region:farms", "⤳ Send Farms"), "⤳ Play in Send Farms");
  assert.equal(warpLabel("moon", "🪩 The Holo Moon"), "🪩 Play at the Holo Moon");
  for (const [v, l] of [["", "🌌 Sendy Universe"], ["golf", "⛳ Golf"], ["place:bank", ""], [null, null]]) assert.equal(warpLabel(v, l), null, String(v));
});

// The owner, 2026-12-08: "reduce scrolling on the launch pad so everything is shown immediately"; 2027-01-02, "Yes, fix
// it": on a phone every world and game had scrolled in a strip 130 px tall. The pad now measures itself (launch.js
// fitRoom) and takes the roomiest of its layouts that shows them all.
test("the pad takes the roomiest layout in which everything to play shows, and every layout has its styles", () => {
  const tried = [];
  assert.equal(roomFor((r) => tried.push(r) && r === "snug"), "snug");
  assert.deepEqual(tried, ["roomy", "cozy", "snug"], "the roomiest first, and none past the one that fits");
  assert.equal(roomFor(() => true), "roomy");
  assert.equal(roomFor(() => false), "tight", "a screen too small for any: the tightest, and its list scrolls");
  const css = src("public/css/launch.css"), js = src("public/js/meta/sendlings/launch.js");
  const named = new Set([...css.matchAll(/\[data-room="(\w+)"\]/g)].map((m) => m[1]));
  assert.ok(named.size > 2 && [...named].every((r) => ROOMS.includes(r)), [...named].join());
  assert.match(js, /roomFor\(\(r\) => \(\(wrap\.dataset\.room = r\), playPanel\.scrollHeight <= playPanel\.clientHeight \+ 1\)\)/, "measured, never worked out from the screen's size");
  for (const what of ["host ?? wrap", "playSec", "playBtn.parentElement"]) assert.ok(/for \(const e of \[(.*?)\]\) sizes\.observe\(e\)/.exec(js)[1].includes(what), `fits itself again when ${what} changes size`);
});

test("on a screen with tabs: the same screens in every file, the community's worlds under yours, what gets you a Sendling among the tabs", () => {
  const TABBED = "(max-width: 899px), (max-height: 560px)";
  const css = src("public/css/launch.css"), js = src("public/js/meta/sendlings/launch.js"), vr = src("public/js/vr/boot.js");
  assert.ok(css.includes(`@media ${TABBED} {`) && js.includes(`matchMedia("${TABBED}")`) && vr.includes(`matchMedia?.("${TABBED}")`));
  assert.match(js, /\(tabbed\.matches \? ownEl\.parentElement : playSec\)\.append\(community\);\s*fitRoom\(\);/);
  assert.match(js, /h\("div\.lp-tabs", h\("div\.lp-tablist", \{ role: "tablist"[^}]*\}, tabBtns\), callBtn\)/, "a button beside the tabs, not one of them");
  assert.match(css, /\.lp\.nosend:not\(\.guest\) \.lp-call \{ display: grid; \}/);
  assert.match(js, /setCall\("🎁", "Open", "Open your free present/);
  // (a party by its code, right after the tournaments)
  assert.match(js, /h\("a\.lp-sport\.lp-cup\.[^\n]*\n\s*joinEl,\n\s*LAUNCH_SPORTS\.map/);
  assert.match(src("public/js/morebelow.js"), /MORE_SCROLLERS = "[^"]*\.lp-panel/, "what does scroll (your clothes, your stats) says there's more");
});

test("the explainer says what a Sendling is, how you play, and its care: pats, XP only from playing, the Day Care", () => {
  const all = LEARN.map((c) => `${c.title} ${c.text}`).join(" ");
  assert.equal(LEARN.length, 4);
  assert.match(all, /a week without play/i);
  assert.match(all, /XP only comes from really playing/);
  assert.match(all, /Day Care/);
  assert.match(all, /Frenship/);
  assert.doesNotMatch(all, /\bpat\b|friendship/i, "no pat, and it is Frenship (the owner, 2026-12-05)");
});

test("the present is the diamond's own free Toy Box: claim once, open, the keeper's settle, adopt", () => {
  const p = src("public/js/meta/sendlings/present.js");
  for (const fn of ["C.claimStarter(", "C.openBox(", "C.settleBox(", "C.adopt(", "C.choicesOf("]) assert.ok(p.includes(fn), `present.js uses ${fn}`);
  assert.match(p, /starterClaimed\) return null/, "an account whose free box is gone gets no second one");
  assert.match(p, /Skip ⏭/);
  assert.match(p, /SFX\.play\(/);
  const css = src("public/css/launch.css");
  assert.match(css, /@media \(max-width: 560px\)/, "laid out for phones");
  assert.match(css, /prefers-reduced-motion/);
  for (const m of css.matchAll(/font-size:\s*([^;]+);/g)) assert.match(m[1], /^max\(var\(--text-floor\)/, `every font-size has the floor: ${m[1]}`);
});

test("boot: a sign-up's present over the page it was on, before the story; at sendy.gg/ the check-in and story wait for the launch", () => {
  const main = src("public/js/main.js");
  const at = main.indexOf('import("./meta/sendlings/arrive.js")');
  assert.ok(at > 0 && at < main.indexOf("await route();") && main.indexOf("await route();") < main.indexOf("await present;"), "the present opens as the page routes, not after the world has loaded");
  assert.ok(main.indexOf("await present;") < main.indexOf("await homeLeft;") && main.indexOf("await homeLeft;") < main.indexOf("await Story.maybeIntro()"), "the present, then past sendy.gg/, then the story's intro");
  assert.match(main, /fresh && here\(\) !== "home" \? import\("\.\/meta\/sendlings\/arrive\.js"\)\.then\(\(m\) => m\.arrive\(\{ fresh \}\)\)/);
  assert.match(main, /leaveHome\(\);\n  armRouteTap\(head\);/, "any route but sendy.gg/ is past it");
  const menu = src("public/js/meta/menu.js");
  assert.match(menu, /\{ id: "launch", icon: "🚀", label: "Launch pad", [^\n]*open: \(\) => go\("home"\) \}/, "the Menu's Launch pad is sendy.gg/");
  assert.match(menu, /\{ id: "warp", icon: "🌌", label: "Warp to Sendy Universe"/);
  assert.match(menu, /LANDS\.includes\(/, "from a land the warp is a page load back to /world");
  assert.match(src("public/js/meta/controls.js"), /const modalUp = [^\n]*\.fs-present, \.lp:not\(\[hidden\]\)/, "the world's keys wait while the present or the pad shows");
});

test("every sport's page and golf has the Menu with the warp and the launch pad", () => {
  for (const page of ["public/sendsports/index.html", "public/sendgolf/index.html"]) assert.match(src(page), /<script type="module" src="\/js\/engine\/pagemenu\.js"><\/script>/, page);
  const pm = src("public/js/engine/pagemenu.js");
  assert.match(pm, /Warp to Sendy Universe/);
  assert.match(pm, /Launch pad/);
  assert.match(pm, /const launch = item\("\/", "🚀", "Launch pad"/, "its Launch pad is sendy.gg/");
  assert.ok(!/LAUNCH_KEY|sendy\.launch/.test(pm + src("public/js/meta/sendlings/arrive.js")), "no page asks for the pad over the Universe any more");
  assert.ok(!/from "\.\.\/(state|chain|game)\.js"/.test(pm), "the page menu carries nothing of the Universe's app");
});
