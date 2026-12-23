// The hero market: list a hero (with the gear it wears) for SEND or ETH, buy
// one listed by another character, and watch the cast trade too.
import { actions, amount, bal, card, choice, currency, empty, eventOf, fields, fmtCur, fmtEth, fmtSend, h, moneyStrip, note, sym, tiles, TOKEN, SEND_UNIT } from "../kit.js";
import { NET, ethAmount, formatUnits } from "../../chain.js";
import {
  C,
  active,
  agoText,
  castCanPay,
  castFund,
  castSpare,
  castTx,
  classOf,
  heroById,
  heroBar,
  heroesOf,
  heroMeters,
  keep,
  me,
  n,
  nameEscrow,
  nameOf,
  region,
  resultBox,
  rivals,
  setActive,
  statusChip,
  statusOf,
  tx,
  v,
  who,
  youOr,
  doBtn,
} from "./common.js";
import { slotRow } from "./heroes.js";

/** Sends a buy as `i` (or the player), paying ETH with the call when the ledger is short. */
async function buyAs(i, listing) {
  const from = i == null ? me() : C.accounts[i];
  let value = 0n;
  if (BigInt(listing.currency) === TOKEN.ETH) {
    if (i != null) castCanPay(i, listing.price, "that listing");
    const have = await bal(TOKEN.ETH, from);
    if (have < listing.price) value = listing.price;
  } else if (i != null) await castFund(i, listing.price);
  return i == null ? tx("ExchangeFacet", "exchangeBuyHero", [listing.id], { value }) : castTx(i, "ExchangeFacet", "exchangeBuyHero", [listing.id], { value, label: `buys hero #${listing.heroId}` });
}

function soldReport(r, result, buyerLabel) {
  const e = eventOf(r, "ExchangeHeroSold");
  if (!e) return;
  result.show({
    title: `🤝 ${buyerLabel} bought ${heroNameSafe(e.heroId)} for ${fmtCur(e.price, e.currency)}`,
    lines: [`${nameOf(e.seller)} received ${fmtCur(e.price - e.fee, e.currency)}; ${fmtCur(e.fee, e.currency)} (5%) went to the treasury.`, "Any gear it wore went with it. It settles in for a day before it earns pot SEND."],
  });
}
const names = new Map();
const heroNameSafe = (id) => names.get(n(id)) ?? `hero #${id}`;

export function exchangePanel(root) {
  const result = resultBox();
  root.append(moneyStrip(), heroBar({ what: "the market" }), result);

  root.append(
    card(
      "🏪",
      "The hero market",
      note("Listed heroes wait in the market's escrow with the gear they wear. A sale pays the seller the price less 5%, which goes to the diamond's treasury. A hero that changes hands (bought, or back from a delist) settles in for a day: it earns no pot SEND until then."),
      region(async () => {
        const [stats, count, esc, all] = await Promise.all([v("ExchangeFacet", "exchangeMarketStats"), v("ExchangeFacet", "exchangeCount"), v("ExchangeFacet", "exchangeEscrow"), v("ExchangeFacet", "exchangeListings")]);
        nameEscrow(esc, "🏪 Hero market escrow");
        const listings = await Promise.all(Array.from({ length: n(count) }, (_, i) => v("ExchangeFacet", "exchangeAt", [BigInt(i)])));
        const cheapest = (cur) => [...all].filter((l) => BigInt(l.currency) === cur).reduce((m, l) => (m === null || l.price < m ? l.price : m), null);
        const cs = cheapest(TOKEN.SEND);
        const ce = cheapest(TOKEN.ETH);
        const cards = [];
        for (const l of listings.reverse()) {
          const hero = await heroById(l.heroId);
          names.set(hero.id, hero.name);
          const [q, worn] = await Promise.all([v("ExchangeFacet", "exchangeQuoteHero", [l.id]), Promise.resolve(hero.gear.filter(Boolean).length)]);
          const mine = String(l.seller).toLowerCase() === me().toLowerCase();
          const buyers = rivals().filter((r) => r.addr !== l.seller).slice(0, 3);
          cards.push(
            h(
              `div.card.flat.kd-listing.kd-c${n(hero.heroClass)}`,
              h("div.row", h("span.kd-mon-face", { "aria-hidden": "true" }, classOf(hero).emoji), h("div", h("h3.kd-name", hero.name), h("span.dim", `Lv ${hero.level} ${classOf(hero).name} · #${hero.id}`))),
              h("div.kd-meters", heroMeters(hero)),
              h("p.dim", `💪 ${hero.strength} · ✨ ${hero.magic} · 🏃 ${hero.agility} · 🛡️ ${hero.defense}${worn ? ` · wears ${worn} piece${worn === 1 ? "" : "s"}` : ""}`),
              worn ? slotRow(hero) : null,
              h("div.row.between", h("span.chip.gold.kd-price", fmtCur(q.price, q.currency)), h("span.dim", `by ${youOr(l.seller)} · ${agoText(l.listedAt)}`)),
              h("p.dim", `Seller gets ${fmtCur(q.toSeller, q.currency)}, fee ${fmtCur(q.fee, q.currency)}.`),
              mine
                ? h(
                    "div.stack",
                    actions(doBtn("↩️ Delist", "Takes the hero back off the market (exchangeDelistHero); like any hero that changes hands, it then settles in for a day before it earns pot SEND", () => tx("ExchangeFacet", "exchangeDelistHero", [l.id]), { kind: "ghost", xp: 10, sound: "close" })),
                    h(
                      "div.row",
                      h("span.kicker", "Offer it to"),
                      buyers.map((b) =>
                        doBtn(`${b.label} buys`, `${b.label} buys your listing with their own ${sym(l.currency)}`, async () => {
                          const r = await buyAs(b.i, l);
                          soldReport(r, result, b.label);
                          return r;
                        }, { kind: "ghost", xp: 25, sound: "cashout", okText: `${b.label} bought your hero` }),
                      ),
                    ),
                  )
                : actions(
                    doBtn(`🤝 Buy for ${fmtCur(q.price, q.currency)}`, `Buys ${hero.name} (exchangeBuyHero)${BigInt(q.currency) === TOKEN.ETH ? ": pays from your ledger ETH, or sends ETH with the call" : ""}`, async () => {
                      const fresh = await v("ExchangeFacet", "exchangeListing", [l.id]);
                      const r = await buyAs(null, fresh);
                      soldReport(r, result, "You");
                      const e = eventOf(r, "ExchangeHeroSold");
                      if (e) setActive(e.heroId);
                      return r;
                    }, { kind: "gold", xp: 40, sound: "cashout" }),
                  ),
            ),
          );
        }
        return h(
          "div.stack",
          tiles([
            { k: "For sale", v: String(n(count)) },
            { k: "Sales", v: String(stats.sales), tip: `${stats.listingsMade} listings made in all` },
            { k: "SEND volume", v: fmtSend(stats.sendVolume, 0) },
            { k: "ETH volume", v: fmtEth(stats.ethVolume, 3) },
            cs !== null ? { k: "Cheapest (SEND)", v: fmtSend(cs, 0), small: true } : null,
            ce !== null ? { k: "Cheapest (ETH)", v: fmtEth(ce, 4), small: true } : null,
          ]),
          cards.length ? h("div.grid.kd-grid", cards) : empty("Nothing for sale. List a hero below, or ask a character to."),
        );
      }),
    ),
  );

  // sell
  // The price field follows the currency picker until the player types a price:
  // SEND starts at 500,000 (about 0.05 ETH at Robinhood Chain's ~10M SEND per
  // ETH); ETH starts at three times the hero mint price read from the chain.
  const cur = currency("Price in", "SEND or ETH");
  const price = amount("Price", "500000", "The price a buyer pays, in whole SEND or ETH");
  const PRICE = { send: "500000", eth: "0.048" };
  let typed = false;
  price.input.addEventListener("input", () => (typed = true));
  const follow = () => {
    if (!typed) price.input.value = cur.read() === TOKEN.ETH ? PRICE.eth : PRICE.send;
  };
  cur.sel.addEventListener("change", follow);
  v("HeroViewFacet", "heroConfig")
    .then((cfg) => {
      PRICE.eth = NET.testnet ? formatUnits(ethAmount(1), 18) : fmtEth(cfg.mintPrice * 3n, 6).replace(" ETH", "");
      follow();
    })
    .catch(() => {});
  root.append(
    card(
      "🏷️",
      "Sell a hero",
      fields(cur, price),
      region(async () => {
        const { hero } = await active();
        const mine = await v("ExchangeFacet", "exchangeListingsOf", [me()]);
        const lines = [];
        if (hero) {
          const l = await v("ExchangeFacet", "exchangeListingOfHero", [BigInt(hero.id)]);
          const idle = n(hero.status) === 0;
          lines.push(
            h("div.row", h("b", `${classOf(hero).emoji} ${hero.name}`), statusChip(hero.status), n(l.id) ? h("span.chip", `listing #${l.id}`) : null),
            actions(
              doBtn(`🏷️ List ${hero.name}`, "Puts the active hero up for sale with its gear (exchangeListHero)", async () => {
                const r = await tx("ExchangeFacet", "exchangeListHero", [BigInt(hero.id), cur.read(), price.read()]);
                const e = eventOf(r, "ExchangeHeroListed");
                result.show({ tone: "warn", title: `🏷️ ${hero.name} is listed for ${fmtCur(e?.price ?? price.read(), cur.read())}`, lines: ["It waits in the market's escrow until someone buys it or you delist it."] });
                return r;
              }, { kind: idle ? "gold" : "ghost", wait: !(idle), xp: 25, sound: "coin" }),
            ),
          );
          if (!idle) lines.push(h("p.dim", `Only an idle hero can be listed; ${hero.name} is ${statusOf(hero.status).t.toLowerCase()}.`));
        } else lines.push(empty("You have no hero to sell right now."));
        lines.push(h("p.dim", `You have ${mine.length} listing${mine.length === 1 ? "" : "s"} up${mine.length ? `: ${[...mine].map((x) => `#${x.id} (${fmtCur(x.price, x.currency)})`).join(", ")}` : ""}.`));
        return h("div.stack", lines);
      }),
    ),
  );

  // the cast sells
  root.append(
    card(
      "🧺",
      "Characters selling",
      note("Ask a character to list one of their heroes: they mint one first if they have none, and set their own price."),
      h(
        "div.row",
        [
          { i: 3, cur: TOKEN.SEND, price: 300_000n * SEND_UNIT },
          { i: 4, cur: TOKEN.ETH, price: ethAmount(0.05) }, // in game ETH: a thousandth on the testnet
          { i: 6, cur: TOKEN.SEND, price: 750_000n * SEND_UNIT },
        ]
          .filter((x) => C.accounts[x.i] && x.i !== n(C.accounts.indexOf(me())))
          .map((x) =>
            doBtn(`${who(x.i)} lists for ${fmtCur(x.price, x.cur, x.cur === TOKEN.ETH ? 6 : 2)}`, `${who(x.i)} lists an idle hero of theirs (exchangeListHero, sent by them)`, async () => {
              const spare = await castSpare(x.i); // on the testnet the cast keep their last hero
              return castTx(x.i, "ExchangeFacet", "exchangeListHero", [BigInt(spare.id), x.cur, x.price], { label: `lists ${spare.name}` });
            }, { kind: "ghost", xp: 15, sound: "coin", okText: `${who(x.i)} listed a hero` }),
          ),
      ),
    ),
  );
}
