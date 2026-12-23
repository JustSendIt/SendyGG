/**
 * The site's numbers (GET /api/stats), the HUD's "🚀 N" pill and its panel (js/meta/online.js):
 *
 *   online    players in the 3D world right now, guests included (the world socket's instances)
 *   views     people's page views for the zone, never our own checks or crawlers (PEOPLE_FILTER): lifetime and the
 *             past 24 hours (Cloudflare's GraphQL Analytics API,
 *             with a token that can read the zone's analytics; none, or one that fails: null, shown as "—")
 *   guests    practice accounts with no Send ID yet
 *   signedUp  practice accounts with a Send ID
 *   verified  practice accounts connected to SendRH.com ("✓ sendrh.com #N")
 *
 * and a daily history of them for the panel's chart. The account lines are rebuilt from when each account was
 * made, took its Send ID and was connected (so they start on the first visitor's day); Cloudflare's days are kept
 * in `file` as they are read, so the lifetime count outlives Cloudflare's own retention. Days are Eastern dates
 * (the owner's), Cloudflare's are its own (UTC) dates.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { Interface } from "ethers";

export const SENDY_ZONE = "be0b609575e64c776a2fcdc136c38ce9"; // sendy.gg
const GRAPHQL = "https://api.cloudflare.com/client/v4/graphql";
const DAY_MS = 86_400_000;
const PEOPLE_MS = 60_000; // the account counts, at most once a minute
const VIEWS_MS = 10 * 60_000; // Cloudflare, at most every 10 minutes
const VIEWS_STALE_MS = 2 * 3600_000; // past this, the last good read is shown as "—"
const MAX_DAYS = 730;

const eastern = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
/** The Eastern date of a moment, "YYYY-MM-DD". */
export const easternDay = (ms) => eastern.format(new Date(ms));
const nextDay = (d) => new Date(Date.parse(`${d}T12:00:00Z`) + DAY_MS).toISOString().slice(0, 10);

/**
 * The daily lines, oldest first: [{ d, views, day, guests, signedUp, verified }]. `people` are
 * { created, joined, linked } (ms; null: not yet), `cfDays` { "YYYY-MM-DD": page views that day }.
 */
export function seriesOf({ people = [], cfDays = {}, today }) {
  const at = (ms) => (ms == null ? null : easternDay(ms));
  const rows = people.map((p) => ({ c: at(p.created), j: at(p.joined), l: at(p.linked) }));
  const firsts = [...rows.flatMap((r) => [r.c, r.j, r.l]), ...Object.keys(cfDays)].filter(Boolean).sort();
  let d = firsts[0] && firsts[0] < today ? firsts[0] : today;
  const days = [];
  for (let n = 0; d <= today && n < 10_000; n++, d = nextDay(d)) days.push(d);
  const kept = days.slice(-MAX_DAYS);
  let lifetime = Object.entries(cfDays).reduce((a, [k, v]) => a + (k < kept[0] ? v : 0), 0);
  return kept.map((d) => {
    lifetime += cfDays[d] ?? 0;
    let guests = 0, signedUp = 0, verified = 0;
    for (const r of rows) {
      const joined = r.j != null && r.j <= d;
      if (joined) signedUp++;
      else if (r.c != null && r.c <= d) guests++;
      if (r.l != null && r.l <= d) verified++;
    }
    return { d, views: lifetime, day: cfDays[d] ?? 0, guests, signedUp, verified };
  });
}

/**
 * A person's page view (the owner, 2026-12-05: leave out "our own automated checks and bots"): a page served to a
 * browser and answered 200 or 304, never to route-sweep's plain fetches ("node", Cloudflare's "Unknown"), a
 * playtest's headless Chrome, the Claude app's browser pane, or a crawler. On 2026-12-05 the checks were about
 * 4,700 of the day's 5,000 page views; Cloudflare's own pageViews counts them all.
 */
export const PEOPLE_FILTER =
  'requestSource:"eyeball",edgeResponseContentTypeName:"html",edgeResponseStatus_in:[200,304],userAgentBrowser_notin:["ChromeHeadless","Unknown"],' +
  'AND:[{userAgent_notlike:"%bot%"},{userAgent_notlike:"%Bot%"},{userAgent_notlike:"%spider%"},{userAgent_notlike:"%crawl%"},{userAgent_notlike:"% Claude/%"}]';
const WIDE_DAYS = 28; // Cloudflare's widest window for the per-request numbers (4w2d); older days stay as kept
const NEAR_DAYS = 7; // the past week asked on its own, so its counts aren't sampled
// Both start at a (UTC) midnight: a window opening mid-day would count only part of its first day, and that part,
// written over the whole day's count every 10 minutes, would leave each day with its last few minutes once it aged out.

/**
 * People's page views for a zone (PEOPLE_FILTER): () => Promise<{ days: { date: views }, day }> (each of the past
 * four weeks, and the past 24 hours), or null when there is no token. Throws on a refusal (an expired token, one
 * without Analytics Read) with Cloudflare's own words.
 */
export function cloudflareViews({ token, zone = SENDY_ZONE, fetch: f = globalThis.fetch, clock = Date.now }) {
  if (!token) return () => Promise.resolve(null);
  async function ask(query, variables) {
    const r = await f(GRAPHQL, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(15_000) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || j.errors?.length) throw new Error(`Cloudflare analytics: ${j?.errors?.map((e) => e.message).join("; ") || `HTTP ${r.status}`}`);
    const z = j.data?.viewer?.zones?.[0];
    if (!z) throw new Error("Cloudflare analytics: the token can't see this zone");
    return z;
  }
  return async () => {
    const now = clock();
    const time = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
    const midnight = (ms) => `${new Date(ms).toISOString().slice(0, 10)}T00:00:00Z`;
    const people = (byDate) =>
      `query($zone:String!,$from:Time!,$to:Time!){viewer{zones(filter:{zoneTag:$zone}){g:httpRequestsAdaptiveGroups(limit:40,filter:{datetime_geq:$from,datetime_lt:$to,${PEOPLE_FILTER}}${byDate ? ",orderBy:[date_ASC]){count dimensions{date}}" : "){count}"}}}}`;
    const [wide, near, day] = await Promise.all([
      ask(people(true), { zone, from: midnight(now - WIDE_DAYS * DAY_MS), to: time(now) }),
      ask(people(true), { zone, from: midnight(now - NEAR_DAYS * DAY_MS), to: time(now) }),
      ask(people(false), { zone, from: time(now - DAY_MS), to: time(now) }),
    ]);
    const days = {};
    for (const g of [...(wide.g ?? []), ...(near.g ?? [])]) days[g.dimensions.date] = Number(g.count) || 0;
    return { days, day: (day.g ?? []).reduce((a, g) => a + (Number(g.count) || 0), 0) };
  };
}

const IDS = new Interface([
  "function rhAccountOf(address wallet) view returns (uint256)",
  "function rhAccount(uint256 id) view returns (tuple(uint256 id, uint8 kind, uint64 createdAt, uint32 flags, string handle, address primary, address[] wallets, uint64[] linkedAt, uint256 invitedBy, bool adminInvite, address inviteCode, bytes32 termsVersion, uint8 strikes, uint64 readOnlyUntil, bool readOnly, bool relayOptIn))",
]);
/**
 * When each practice account took its Send ID: (addresses) => Promise<Map(address -> ms)>, read from the chain
 * (`rpc` its eth_call, `diamond()` its address). A Send ID found is remembered; one not taken yet is asked again.
 */
export function sendIdTimes({ rpc, diamond }) {
  const known = new Map();
  const read = async (to, fn, args) => IDS.decodeFunctionResult(fn, await rpc("eth_call", [{ to, data: IDS.encodeFunctionData(fn, args) }, "latest"]))[0];
  return async (addresses) => {
    const to = await diamond();
    if (!to) return known;
    const ask = addresses.filter((a) => !known.has(a));
    for (let i = 0; i < ask.length; i += 20) {
      await Promise.all(
        ask.slice(i, i + 20).map(async (a) => {
          const id = await read(to, "rhAccountOf", [a]).catch(() => 0n);
          if (id > 0n) known.set(a, Number((await read(to, "rhAccount", [id])).createdAt) * 1000);
        }),
      );
    }
    return known;
  };
}

/**
 * @param o.file     where Cloudflare's days are kept (JSON, 0600)
 * @param o.online   () => players in the world now
 * @param o.people   () => Promise<[{ created, joined, linked }]> (ms; null: not yet)
 * @param o.views    cloudflareViews(...)
 */
export function createSiteStats({ file, online = () => 0, people = async () => [], views = async () => null, clock = Date.now, log = () => {} }) {
  let kept = load();
  let viewsAt = 0, viewsOk = 0, day24 = null, viewsWhy = null, peopleAt = 0, peopleList = [], busy = null;

  function load() {
    try {
      const j = existsSync(file()) ? JSON.parse(readFileSync(file(), "utf8")) : null;
      return { cf: j?.cf && typeof j.cf === "object" ? j.cf : {} };
    } catch {
      return { cf: {} };
    }
  }
  function store() {
    const tmp = `${file()}.tmp`;
    writeFileSync(tmp, JSON.stringify({ v: 1, cf: kept.cf }) + "\n", { mode: 0o600 });
    renameSync(tmp, file());
  }
  async function refresh() {
    const t = clock();
    if (t - peopleAt >= PEOPLE_MS) {
      peopleAt = t;
      peopleList = await people().catch((e) => (log(`stats: the accounts weren't counted: ${e.message}`), peopleList));
    }
    if (t - viewsAt >= VIEWS_MS) {
      viewsAt = t;
      try {
        const v = await views();
        if (v) {
          kept.cf = { ...kept.cf, ...v.days };
          day24 = v.day;
          viewsOk = t;
          viewsWhy = null;
          store();
        } else viewsWhy = "no Cloudflare token";
      } catch (e) {
        if (viewsWhy !== e.message) log(`stats: ${e.message}`);
        viewsWhy = e.message;
      }
    }
  }
  return {
    /** What GET /api/stats answers. */
    async read() {
      await (busy ??= refresh().finally(() => (busy = null)));
      const t = clock();
      const history = seriesOf({ people: peopleList, cfDays: kept.cf, today: easternDay(t) });
      const last = history.at(-1);
      const fresh = viewsOk && t - viewsOk < VIEWS_STALE_MS;
      return {
        at: t,
        online: online(),
        views: fresh ? Object.values(kept.cf).reduce((a, n) => a + n, 0) : null,
        views24h: fresh ? day24 : null,
        guests: last.guests,
        signedUp: last.signedUp,
        verified: last.verified,
        history,
      };
    },
    /** Why the Cloudflare numbers are "—" (for the server's log and the tests), or null. */
    viewsProblem: () => viewsWhy,
  };
}
