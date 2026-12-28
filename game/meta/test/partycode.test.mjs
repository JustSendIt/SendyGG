// A party's code (public/js/partycode.js): six letters, one module for the server's four games and every page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CODE_ALPHABET, CODE_EXAMPLE, CODE_LEN, CODE_PATTERN, CODE_RE, CODE_WORDS, isCode, makeCode, readCode } from "../../public/js/partycode.js";
import { createGolf } from "../golf.mjs";
import { clockAt, store } from "./helpers.mjs";

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(path.join(GAME, p), "utf8");

test("party codes: six letters from 24 (no I or O), read from what was typed or pasted", () => {
  assert.equal(CODE_LEN, 6);
  assert.equal(CODE_ALPHABET.length, 24);
  assert.doesNotMatch(CODE_ALPHABET, /[IO]/);
  assert.equal(CODE_ALPHABET.length ** CODE_LEN, 191_102_976); // (four letters were 331,776)
  assert.equal(new RegExp(`^${CODE_PATTERN}$`).source, CODE_RE.source);
  assert.ok(isCode(CODE_EXAMPLE) && CODE_WORDS.includes(CODE_EXAMPLE) && /six letters/.test(CODE_WORDS));
  for (const [typed, code] of [
    ["abcdef", "ABCDEF"], [" ab-cd ef ", "ABCDEF"], ["ABC DEF\n", "ABCDEF"], ["abcdefgh", "ABCDEF"], ["ab1cd2ef", "ABCDEF"],
    // never out of a link (the owner, 2026-12-28: a party is joined by its code)
    ["https://sendy.gg/golf?party=abcdef", ""], ["sendy.gg/racing?x=1&party=AB-CDEF#top", ""], ["/colosseum?watch=abcdef", ""], ["party=abcdef", ""], ["sendy.gg", ""],
    ["abcd", "ABCD"], ["", ""], [null, ""], [undefined, ""], [42, ""],
  ]) assert.equal(readCode(typed), code, JSON.stringify(typed));
  assert.equal(isCode("ABCDEF"), true);
  for (const no of ["ABCD", "abcdef", "ABCDEFG", "ABC EF", "", null]) assert.equal(isCode(no), false, String(no));
  // made codes: whole, from the alphabet, spread over it; a random() of exactly 1 (never, but) stays inside
  const seen = new Set();
  let n = 0;
  const random = () => ((n = (n * 1103515245 + 12345) % 2 ** 31), n / 2 ** 31);
  for (let i = 0; i < 2000; i++) {
    const c = makeCode(random);
    assert.ok(isCode(c) && [...c].every((ch) => CODE_ALPHABET.includes(ch)), c);
    seen.add(c);
  }
  assert.ok(seen.size > 1990, "two thousand codes: no real repeats");
  assert.ok(isCode(makeCode(() => 1)) && isCode(makeCode(() => 0)));
});

test("party codes: every game and page reads codes with the one module (no four-letter rule left behind)", () => {
  const server = ["meta/sports.mjs", "meta/colosseum.mjs", "meta/racing.mjs", "meta/skiing.mjs", "meta/surfing.mjs", "meta/climbing.mjs", "meta/golf.mjs", "meta/invites.mjs"];
  const pages = ["public/js/sports/main.js", "public/js/golf/ui.js", "public/js/racing/main.js", "public/js/skiing/main.js", "public/js/surfing/main.js", "public/js/climbing/main.js", "public/js/meta/colosseum/lobby.js", "public/js/meta/invites.js"];
  for (const f of [...server, ...pages]) {
    const src = read(f);
    assert.match(src, /from "(?:\.\.\/)+(?:public\/js\/)?partycode\.js"/, `${f} imports partycode.js`);
    assert.doesNotMatch(src, /four letters|like ABCD\b|slice\(0, 4\)|placeholder[:=] ?"ABCD"/, `${f} still has a four-letter rule`);
  }
  assert.match(read("meta/realm.mjs"), /colosseum-\[A-Z\]\{6\}\)\$/, "a party fight's realm room is its six-letter code");
  // the module is pure: no imports, no DOM (the server imports it)
  assert.doesNotMatch(read("public/js/partycode.js"), /^import |document\.|window\./m);
});

test("party codes: Send Golf's parties are kept in the save, so a party from before (four letters) is still read; a new party's code is one the server gave out", () => {
  const clock = clockAt();
  const s = store(clock);
  try {
    const g = createGolf({ db: s.db, clock });
    const { code } = g.newGroup();
    assert.match(code, CODE_RE);
    const a = g.start({ account: 7, name: "@ada" }, { caddy: "sendy", group: code });
    assert.equal(a.grp, code);
    assert.equal(g.group(code).members.length, 1);
    // a party from before the change: its rows hold four letters
    s.db.prepare("UPDATE golf_rounds SET grp = 'OLDY' WHERE id = ?").run(a.id);
    assert.equal(g.group("oldy").members.length, 1, "still read");
    assert.equal(g.peek("OLDY").count, 1);
    const b = g.start({ account: 8, name: "@bo" }, { caddy: "sendy", group: "OLDY", join: true });
    assert.equal(b.grp, "OLDY", "and still joined, while it lasts");
    assert.equal(g.inParty("OLDY", a.id, a.token), true);
    // no such old party: a 404 (a miss, as the route counts them), told only what a code is
    assert.throws(() => g.start({ account: 9, name: "@cy" }, { caddy: "sendy", group: "NOPE", join: true }), (e) => e.status === 404 && /six letters/.test(e.message));
    assert.deepEqual(g.group("NOPE").members, []);
    for (const bad of ["ABC", "ABCDE", "", "12"]) assert.throws(() => g.group(bad), (e) => e.status === 400 && /six letters/.test(e.message), bad);
    // a code the server never gave out starts no party: "start" with it is a join, so a guess at it is a miss
    assert.throws(() => g.start({ account: 9, name: "@cy" }, { caddy: "sendy", group: "QQQQQQ" }), (e) => e.status === 404 && /no party has the code QQQQQQ/.test(e.message));
    // and with someone's live code it joins that party (never a second party by the same code); a given-out code is used once
    const c = g.start({ account: 9, name: "@cy" }, { caddy: "sendy", group: "OLDY" });
    assert.equal(g.group("OLDY").members.length, 3);
    assert.equal(c.grp, "OLDY");
    const fresh = g.newGroup().code;
    clock.advance(11 * 60_000);
    assert.throws(() => g.start({ account: 10, name: "@di" }, { caddy: "sendy", group: fresh }), (e) => e.status === 404, "ten minutes on, a given-out code nobody used is nobody's");
  } finally {
    s.close();
  }
});

test("party codes: golf's join box keeps one line about the code in it (a new code, a paste or a refusal puts the last one's words away; a locked party says so)", () => {
  const ui = read("public/js/golf/ui.js");
  // the line about the code: back to its hint as the code changes, is pasted, or a join is refused (no stale "No party has the code …")
  assert.match(ui, /const note = \(t = NOTE\) => groupNote\.textContent !== t && \(groupNote\.textContent = t\);/);
  assert.match(ui, /err\.textContent = "";\n\s+note\(\);\n\s+if \(c\.length === CODE_LEN\)/, "typing");
  assert.match(ui, /code\.value = c;\n\s+err\.textContent = "";\n\s+note\(\);\n\s+join\(\);/, "a paste");
  assert.match(ui, /err\.textContent = cap\(e\.message\);\n\s+note\(\);/, "a refused join: its words once, not twice");
  assert.ok(!/err\.textContent = e\.message/.test(ui), "the server's words begin a sentence (capital letter)");
  // a locked party answers a newcomer's look with 409 and the lock's words: the box says it's locked
  assert.match(ui, /e\.status === 409 && e\.message === PARTY_LOCKED && !mine\[c\] \? `🔒 Party \$\{c\} is locked\. Ask the host to unlock it\.`/);
  assert.match(read("meta/golf.mjs"), /if \(!own && m\.golf\.locked\(b\.code\)\) fail\(409, PARTY_LOCKED, \{ locked: true \}\);/);
});

test("party codes: the Colosseum's card says what the server said under the code box, and a guest (no Send ID: it can't fight) watches", () => {
  const lob = read("public/js/meta/colosseum/lobby.js");
  const box = lob.indexOf('<input class="co-code"'), said = lob.indexOf('<p class="co-err" role="alert">'), board = lob.indexOf("board: () => boardBox()"), host = lob.indexOf('btn("＋ Host a fight", "host", "primary big")');
  assert.ok(box > 0 && said > box && said < board && board < host, "the refusal and wrong-code words sit right under the code box (on a phone the card's foot is out of view)");
  assert.equal(lob.split('<p class="co-err" role="alert">').length, 2, "one place for them in the lobby");
  // a guest: Watch only (Enter and a paste watch too), and the sign-up where hosting would be
  assert.match(lob, /\$\{S\.guest \? "" : btn\("Join", "join"\)\}\$\{btn\("👀 Watch", "watch"\)\}/);
  assert.equal(lob.match(/enter\(S\.guest \? "watch" : "join"\)/g)?.length, 2, "Enter and a paste");
  assert.match(lob, /S\.guest \? btn\(SIGN_UP_LABEL, "signup", "primary big"\) : btn\("＋ Host a fight"/);
  assert.match(lob, /if \(act === "signup"\) return signUp\(\);/);
  assert.ok(!/sign in at Sendy Universe/.test(lob), "the one sign-up verb");
  assert.match(lob, /typed = norm\(panel\.querySelector\("\.co-code"\)\?\.value \?\? S\.typed \?\? ""\)/, "a redraw (or another tab of the card) keeps the letters typed");
  assert.match(lob, /value="\$\{esc\(typed \|\| code\)\}"/);
});
