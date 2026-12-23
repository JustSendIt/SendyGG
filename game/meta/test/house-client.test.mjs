// House Send IDs on the page (round 5, the owner's decision on U14; game/public/js/house.js): the lists of players leave
// the house's Send IDs out, one list for all (world.json `published.house`, the page's C.manifest), and the cast stay
// where the cast is the content. The pages run as written (client-harness.mjs): the Frens Plaza's Who to follow and
// Follow all suggested, the ID Office's newest, the Send Power Tower's Biggest Sender and Hall of Fame, Season Hall's
// board; the chain's answers are a stand-in world of 40 Send IDs where #2-#8 are the cast and #23-#35 the house's others.
import assert from "node:assert/strict";
import { test } from "node:test";
import { H, clear, find, h, live, real, refuse, station, stationNamed, stub, textOf, verb, verbsIn } from "./client-harness.mjs";

const CAST = Array.from({ length: 7 }, (_, i) => "0x" + (i + 2).toString(16).padStart(40, "0")); // cast #1-7's wallets
const HOUSE = [2, 3, 4, 5, 6, 7, 8, ...Array.from({ length: 13 }, (_, k) => 23 + k)]; // the cast's Send IDs, then #23-#35
const COUNT = 40;
const ME = 40;
const manifest = {
  diamond: "0x" + "d".repeat(40),
  cast: CAST,
  published: { at: "t", accounts: Object.fromEntries(CAST.map((a, k) => [a, k + 2])), house: HOUSE, notHouse: {} },
};
const C = { manifest, accounts: [], ifaces: {}, names: new Map() };
const isHouse = (id) => HOUSE.includes(Number(id));
const isCast = (id) => Number(id) >= 2 && Number(id) <= 8;

// the chain's answers: the boards hold players and house accounts alike (a world before the marks), best first
const weekBoard = [35, 3, 12, 30, 1, 14, 2, 15, 16, 17].map((account, i) => ({ account: BigInt(account), score: BigInt(1000 - i * 50), rank: BigInt(i + 1), level: 0n, boost100: 0n }));
// a settled week whose board still holds house rows (the owner's import put #35 back; the cast's #3): the view ranks every
// row (rank and weekPrize100(rank)), the settle passed the house over (V16); RhWeekPrize says what each player was paid
const viewPrize = (r) => (r <= 7 ? 550 - 50 * r : 375 - 25 * r);
const lastBoard = [35, 12, 3, 1, 14, 15, 16].map((account, i) => ({ account: BigInt(account), score: BigInt(900 - i * 50), rank: BigInt(i + 1), level: 0n, boost100: BigInt(viewPrize(i + 1)) }));
let paid = [12, 1, 14, 15, 16].map((account, i) => ({ name: "RhWeekPrize", args: { week: 2899n, account: BigInt(account), rank: BigInt(i + 1), score: 0n, boost100: BigInt(viewPrize(i + 1)), until: 0n, applied: true } }));
const logsAsked = [];
const hall = [33, 12, 4, 1, 34, 14].map((account, i) => ({ account: BigInt(account), score: BigInt(9000 - i * 100), rank: BigInt(i + 1), level: 3n, boost100: 0n }));
const seasonBoard = [24, 12, 5, 13].map((account, i) => ({ account: BigInt(account), xp: BigInt(500 - i * 10), rank: BigInt(i + 1), reachedAt: 0n }));
async function view(facet, fn, args = []) {
  switch (fn) {
    case "rhAccountCount":
      return BigInt(COUNT);
    case "rhRaceWeek":
      return Object.assign([2900n, 0n, 1n], { week: 2900n, startsAt: 0n, endsAt: 1n });
    case "rhPointsConfig":
      return { firstWeek: 2900n, weekWinners: 10n };
    case "rhBiggestSender":
      return { week: 2900n, settled: false, standings: weekBoard, settleClosesAt: 0n, endsAt: 1n };
    case "rhLastBiggestSender":
      return { week: 2899n, settled: true, settledAt: 1n, until: 0n, standings: lastBoard, settleClosesAt: 0n, endsAt: 1n };
    case "rhWeekScoreOf":
      return 0n;
    case "rhAllTimeTop":
      return hall;
    case "seasonNow":
      return [1n];
    case "seasonBoard":
      return seasonBoard;
    case "rhSocialProfile":
      return { followers: 0n, posts: 0n, following: 0n };
    default:
      throw new Error(`stand-in chain: no ${facet}.${fn}`);
  }
}
const followed = [];
const names = (ids) => new Map(ids.map((id) => [Number(id), `Send ID #${Number(id)}`]));
const asked = { people: [] };

stub("*", { h, clear, live, verb, station, refuse, grid: (...xs) => h("div.grid", ...xs), useCss: () => {}, rewards: () => h("div.rewards"), countdown: () => h("span.countdown"), meter: () => h("span.meter"), tile: (o) => h("button.tile", { "data-id": String(o?.sub ?? "") }, o?.title ?? ""), stat: () => h("span.stat"), presets: () => h("div.presets"), fold: () => h("details"), chipBtn: () => h("button.chip") });
stub("chain.js", { C, ZeroAddress: "0x" + "0".repeat(40), NET: { testnet: false, visitor: true }, TxError: class TxError extends Error {} });
stub("net.js", { NET: { testnet: false, visitor: true }, Wallet: {}, isRejection: () => false });
stub("game.js", { view, G: { refreshers: new Set() }, me: () => "0x" + "a".repeat(40), sendAs: async () => ({}), CAST: [], quietly: (f) => f });
stub("sendrh/rh.js", { RH: { account: ME, ready: true, session: {} }, onRh: () => () => {}, rhRefresh: async () => {}, rhSignedIn: () => true, rhJoined: () => true, rhAct: async () => ({}), rhRead: async () => new Map() });
stub("game/play/wall.js", {
  live,
  rhLogs: async (contract, event, topics) => (logsAsked.push([contract, event, topics]), event === "RhWeekPrize" ? paid : []),
  topicNum: (n) => "0x" + BigInt(n).toString(16).padStart(64, "0"),
  castIndexes: () => [1, 2, 3, 4, 5, 6, 7],
  castAccount: async (i) => i + 1,
  myId: () => ME,
  people: async (ids) => (asked.people.push([...ids]), new Map(ids.map((id) => [id, { id }]))),
  views: async (calls) => calls.map(() => ({ followers: 0n, posts: 0n })),
  followsOf: async (ids) => new Map(ids.map((id) => [id, isCast(id)])), // the player follows the whole cast already
  followButton: () => h("button.follow"),
  avatarOf: () => h("span.ava"),
  nameOfPerson: (p) => `Send ID #${p?.id}`,
  handleOf: () => "",
  identityStrip: () => h("div.strip"),
  setContext: () => {},
  getIdButton: () => h("button.getid"),
  rhMove: async (facet, fn, args) => (followed.push(Number(args[0])), { logs: [{ name: "RhFollowed", args: { on: true } }] }),
  markFollowing: () => {},
  tokenList: () => [],
  tokenBy: () => null,
  ownersDesk: () => h("div.desk"),
  alertButton: () => h("button.alert"),
  confirmButton: () => h("button.confirm"),
  tap: () => h("button.tap"),
  tickerChip: () => h("span.ticker"),
});
stub("game/play/idoffice.js", { live, hasPoints: () => true, rhNames: async (ids) => names(ids), rhAvatars: async () => new Map(), rhNow: async () => {}, rhBar: () => h("div.bar"), needJoin: () => h("p"), fold: () => h("details"), chipBtn: () => h("button.chip"), dateOf: () => "", timeOf: () => "" });
stub("sendrh/face.js", { rhPictures: async () => new Map(), withRhFace: (box) => box, myRhPicture: () => null, rhPictureAgainNote: () => null, rhPictureSrc: () => null });
stub("colorpick.js", { colorInput: ({ value = "#000000" } = {}) => h("input", { type: "text", value }) }); // (the ID Office's wall colours: the picker is a stand-in input)
stub("screens/kit.js", { live, refuse, isOwner: () => false, now: async () => 0, eventOf: () => null, fmtSend: (v) => String(v) });
stub("state.js", { P: { world: { modules: { rhAccounts: true, rhSocial: true, rhPoints: true, season: true } } }, master: () => {} });
real("house.js", "game/play/plaza.js", "game/play/power.js", "game/play/season.js");

const plaza = (await import("../../public/js/game/play/plaza.js")).default;
const power = (await import("../../public/js/game/play/power.js")).default;

test("U14: the Frens Plaza's Who to follow lists the players first, then the cast, and leaves the house's other Send IDs out; Follow all suggested follows players only", async () => {
  plaza.play(h("main"), { go: () => {} });
  const st = stationNamed("Who to follow");
  const body = st.opts.children.find((c) => c.draw);
  await body.redraw();
  const shown = asked.people.at(-1);
  assert.equal(isCast(shown[0]) || isHouse(shown[0]), false, "a player first");
  assert.deepEqual(shown.slice(-7), [2, 3, 4, 5, 6, 7, 8], "the cast after every player");
  assert.deepEqual(shown.filter((id) => isHouse(id) && !isCast(id)), [], "none of the house's other Send IDs");
  assert.ok(shown.includes(36) && shown.includes(22), "the players around them are");
  await verbsIn(st, "Follow all suggested")[0].run();
  assert.deepEqual(followed, [39, 38, 37, 36, 22, 21, 20, 19], "the eight newest players the player doesn't follow yet");
});

test("U14: the Send Power Tower's Biggest Sender and Hall of Fame list players only, ranked as the chain's settle ranks them", async () => {
  power.play(h("main"), { go: () => {} });
  const race = stationNamed("Biggest Sender");
  await race.opts.children.find((c) => c.draw).redraw();
  const raceText = textOf(race);
  for (const id of HOUSE) assert.ok(!raceText.includes(`Send ID #${id}`), `Send ID #${id} on the race board`);
  for (const id of [12, 1, 14, 15, 16, 17]) assert.ok(raceText.includes(`Send ID #${id}`), `player #${id} on it`);
  // the podium: #12 first (the house's #35 and the cast's #3 above it are passed over), then #1, then #14
  const podium = find(race, (e) => e.className.includes("pl-power-step-1"))[0];
  assert.match(textOf(podium), /Send ID #12/);
  const fame = stationNamed("Hall of Fame");
  await fame.opts.children.find((c) => c.draw).redraw();
  const rows = find(fame, (e) => e.className.split(" ").includes("pl-power-row")).map((r) => textOf(r));
  assert.deepEqual(rows.map((t) => /Send ID #(\d+)/.exec(t)[1]), ["12", "1", "14"]);
  assert.match(rows[0], /^🥇/);
  assert.match(rows[2], /^🥉/);
});

test("V16: Last winners show the rank and rung each player was paid (RhWeekPrize), not the view's rank counting the house's rows", async () => {
  power.play(h("main"), { go: () => {} });
  const race = H.stations.filter((s) => s.opts.title === "Biggest Sender").at(-1);
  const body = race.opts.children.find((c) => c.draw);
  const tab = find(race, (e) => e.tagName === "BUTTON" && textOf(e) === "Last winners")[0];
  assert.ok(tab, "the Last winners tab");
  await tab.click();
  await body.redraw();
  assert.deepEqual(logsAsked.at(-1), ["RhPointsFacet", "RhWeekPrize", ["0x" + (2899).toString(16).padStart(64, "0")]], "the week's prizes, by its indexed week");
  const text = textOf(race);
  for (const id of [35, 3]) assert.ok(!text.includes(`Send ID #${id}`), `house Send ID #${id} shown`);
  // the podium: #12 paid first (5×), though the view ranks it second behind the house's #35
  const first = find(race, (e) => e.className.includes("pl-power-step-1"))[0];
  assert.match(textOf(first), /Send ID #12/);
  assert.match(textOf(first), /🥇/);
  // below the podium, the rung paid: #15 was paid rank 4 (3.5× on top: +2.5×), where the view says rank 6 (+1.5×)
  const rows = find(race, (e) => e.className.split(" ").includes("pl-power-row")).map((r) => textOf(r));
  const r15 = rows.find((t) => t.includes("Send ID #15"));
  assert.match(r15, /^#4/);
  assert.match(r15, /\+2\.5×/);
  const r16 = rows.find((t) => t.includes("Send ID #16"));
  assert.match(r16, /^#5/);
  assert.match(r16, /\+2×/);
});

// B1 (round 7): a week settled BEFORE the marks (5965e75's keeper settles with no house rule) paid a cast Send ID too; the
// page kept every RhWeekPrize row, so the cast's rank-1 row sat on the Last winners podium until the next settle
test("B1: Last winners leave out a house Send ID paid before the marks, and the players keep the rank and rung they were paid", async () => {
  const keep = paid;
  // the old settle: the cast's #3 paid first (5×), then #12 (4.5×), #1, #14, #15
  paid = [3, 12, 1, 14, 15].map((account, i) => ({ name: "RhWeekPrize", args: { week: 2899n, account: BigInt(account), rank: BigInt(i + 1), score: 0n, boost100: BigInt(viewPrize(i + 1)), until: 0n, applied: true } }));
  try {
    power.play(h("main"), { go: () => {} });
    const race = H.stations.filter((s) => s.opts.title === "Biggest Sender").at(-1);
    const body = race.opts.children.find((c) => c.draw);
    await find(race, (e) => e.tagName === "BUTTON" && textOf(e) === "Last winners")[0].click();
    await body.redraw();
    const text = textOf(race);
    assert.ok(!text.includes("Send ID #3"), "the cast's paid row is left out");
    // #12 heads the list but keeps the rung it was paid: second (🥈), not first
    const first = find(race, (e) => e.className.includes("pl-power-step-1"))[0];
    assert.match(textOf(first), /Send ID #12/);
    assert.match(textOf(first), /🥈/);
    assert.doesNotMatch(textOf(first), /🥇/);
    const rows = find(race, (e) => e.className.split(" ").includes("pl-power-row")).map((r) => textOf(r));
    const r15 = rows.find((t) => t.includes("Send ID #15"));
    assert.match(r15, /^#5/, "#15 was paid fifth");
    assert.match(r15, /\+2×/);
  } finally {
    paid = keep;
  }
});

test("U14: the ID Office's newest list leaves every house Send ID out, the cast's too", async () => {
  stub("game/play/idoffice.js", {}); // (the page itself is real below)
  real("game/play/idoffice.js");
  const office = (await import("../../public/js/game/play/idoffice.js?real")).default;
  try {
    office.play(h("main"), { go: () => {} });
  } catch (e) {
    console.log("office play:", e.message);
  }
  const dir = H.stations.filter((s) => s.opts.title === "The directory").at(-1);
  assert.ok(dir, "the directory station");
  const newest = dir.opts.children.find((c) => c?.draw);
  await newest.redraw();
  const tiles = find(dir, (e) => e.className === "tile").map((t) => Number(String(t.attrs["data-id"]).slice(1)));
  assert.deepEqual(tiles, [40, 39, 38, 37, 36, 22, 21, 20]);
});

test("U14: Season Hall's board lists players only, with the chain's ranks (the crowns go by them), and says only real players win", async () => {
  const season = (await import("../../public/js/game/play/season.js")).default;
  try {
    season.play(h("main"), { go: () => {} });
  } catch (e) {
    console.log("season play:", e.message);
  }
  const st = H.stations.filter((s) => s.opts.title === "The board").at(-1);
  assert.ok(st, "the board station");
  await st.opts.children.find((c) => c?.draw).redraw();
  const t = textOf(st);
  assert.ok(!/Send ID #24\b|Send ID #5\b/.test(t), "no house Send ID");
  assert.match(t, /#2🚀Send ID #12/);
  assert.match(t, /#4🚀Send ID #13/);
  assert.match(String(st.opts.desc), /Only real players win/);
});
