// The Sendlands' server calls (SPEC.md "B. Server", /api/rh/meta/citadel…), the relay and the wallet for the on-chain
// moves (citadelDeposit, citadelBarter: realm.js's relay pattern, with the citadel's own ABI), and the few chain reads
// the Exchange needs (the Bazaar's open lots, over /rpc like the main app). Everything answers JSON or throws an Error
// with .status and .body.

const API = '/api/rh/meta/citadel';
const NETQ = () => (window.REALM && REALM.NETQ) || '';

async function call(path, body) {
  const res = await fetch(API + path + NETQ(), {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? { accept: 'application/json' } : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw Object.assign(new Error(j.error || `The server said ${res.status}`), { status: res.status, body: j });
  return j;
}

/* ---------- the land's own door ---------- */
export const get = () => call('');
export const world = () => call('/world');
export const legends = () => call('/legends');
/** The one Proof of Play door: { ok, xp: {skill: +n}, levels, items: {key: +n}, pack, quest, world, error? }. */
export const act = (name, fields = {}) => call('/act', { act: name, ...fields });
export const bank = () => call('/bank', {});
export const withdrawn = (tx) => call('/withdrawn', { tx });
export const talent = (skill, id) => call('/talent', { skill, talent: id });
export const respec = (skill) => call('/respec', { skill });
let saveTimer = 0, pending = null;
/** The off-chain save (position, hp, mana, prefs, waypoints; ≤ 8 KB), debounced. */
export function save(s, now) {
  pending = s;
  clearTimeout(saveTimer);
  const go = () => { const b = JSON.stringify({ save: pending }); pending = null; if (b.length > 8000) return; fetch(API + '/save' + NETQ(), { method: 'POST', headers: { 'content-type': 'application/json' }, body: b, credentials: 'same-origin', keepalive: true }).catch(() => {}); };
  if (now) go(); else saveTimer = setTimeout(go, 2000);
}
if (typeof addEventListener === 'function') addEventListener('pagehide', () => { if (pending) save(pending, true); });

/* ---------- on-chain moves ---------- */
export const CITADEL_ABI = [
  'function citadelDeposit(uint16[] ids, uint256[] amounts)',
  'function citadelWithdraw(uint16 id, uint256 amount, address wallet)',
  'function citadelBarter(uint16 shop, uint16[] giveIds, uint256[] giveAmounts, uint16 wantId, uint256 wantAmount)',
];
export const BAZAAR_ABI = [
  'function bazaarListLot(uint256 tokenId, uint256 amount, uint256 currency, uint256 price)',
  'function bazaarCancel(uint256 listingId)',
  'function bazaarBuy(uint256 listingId, uint256 maxPrice)',
  'function bazaarOpenListingsOfKind(uint8 kind, uint256 offset, uint256 limit) view returns (tuple(uint256 id, uint8 status, address seller, address buyer, uint256 tokenId, uint8 kind, uint256 currency, uint256 price, uint256 feeBps, uint64 listedAt, uint64 closedAt, address referrer, uint256 referralCut, uint256 amount)[] page, uint256 next)',
];
let ethersP = null;
const ethers = () => (ethersP = ethersP || import('/vendor/ethers.min.js').catch((e) => { ethersP = null; throw new Error('Could not load the encoder, try again'); }));
async function encode(abi, fn, args) {
  const E = await ethers(), I = E.Interface || (E.utils && E.utils.Interface);
  return new I(abi).encodeFunctionData(fn, args);
}
/** A move through the relay (a keyless Send ID's vault signs nothing): { hash, fn }. */
export async function relay(fn, args) {
  const data = await encode(CITADEL_ABI, fn, args);
  const res = await fetch('/api/rh/relay' + NETQ(), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data }), credentials: 'same-origin' });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw Object.assign(new Error(j.error || `The relay said ${res.status}`), { status: res.status, body: j });
  return j;
}
let diamondP = null;
/** The world's diamond (the manifest the main app reads). */
export const diamond = () => (diamondP = diamondP || fetch('/api/world' + NETQ(), { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((m) => (m && m.diamond) || null).catch(() => { diamondP = null; return null; }));
/** Can this page sign a move from the hero's own wallet? A wallet in the page, or the practice world, where the game
 *  server signs for the hero's own practice account (practiceSend). */
export const canSign = () => Boolean(wallet() || !NETQ());
/** The wallet in the page (EIP-1193), if any. */
export const wallet = () => (typeof window !== 'undefined' && window.ethereum) || null;
/** A move signed in the hero's own wallet: the tx hash. */
export async function walletSend(abi, fn, args) {
  const eth = wallet(), to = await diamond();
  if (!to) throw new Error("The Vault isn't on this world yet");
  if (!eth || !NETQ()) return practiceSend(to, await encode(abi, fn, args)); // the practice world: banked items sit in the practice account, which the game server signs for (a wallet extension would sign from another)
  if (!eth || !to) throw new Error('No wallet in this browser: use the relay, or the Bazaar in the main game');
  const [from] = await eth.request({ method: 'eth_requestAccounts' });
  return eth.request({ method: 'eth_sendTransaction', params: [{ from, to, data: await encode(abi, fn, args) }] });
}
/* On the shared practice world the game server signs for the hero's own practice account (game/gate/rpc.mjs hooks
   eth_accounts and eth_sendTransaction on /rpc, as js/chain.js uses it): no wallet in the page needed. */
async function rpcCall(method, params) {
  const res = await fetch('/rpc' + (NETQ() ? '/testnet' : ''), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), credentials: 'same-origin' });
  const j = await res.json().catch(() => ({}));
  if (j.error) throw Object.assign(new Error((j.error.data && j.error.data.refusal && j.error.data.refusal.message) || j.error.message || 'The chain said no'), { body: j.error });
  return j.result;
}
async function practiceSend(to, data) {
  if (NETQ()) throw new Error('On the testnet, moves are signed in your own wallet: connect one in the game first');
  const [from] = (await rpcCall('eth_accounts', [])) || [];
  if (!from) throw new Error('Sign up first: the practice world signs for your own account');
  const tx = { from, to, data };
  const gas = BigInt(await rpcCall('eth_estimateGas', [tx]));
  tx.gas = '0x' + ((gas * 13n) / 10n + 30000n).toString(16);
  return rpcCall('eth_sendTransaction', [tx]);
}
/** citadelDeposit (Vault → pack) by the relay, else the wallet: the tx hash. */
export async function deposit(ids, amounts, viaWallet) {
  if (viaWallet) return walletSend(CITADEL_ABI, 'citadelDeposit', [ids, amounts]);
  return (await relay('citadelDeposit', [ids, amounts])).hash;
}
/** citadelBarter (give Vault items, take a shop's): the tx hash. */
export async function barter(shop, giveIds, giveAmounts, wantId, wantAmount, viaWallet) {
  const args = [shop, giveIds, giveAmounts, wantId, wantAmount];
  if (viaWallet) return walletSend(CITADEL_ABI, 'citadelBarter', args);
  return (await relay('citadelBarter', args)).hash;
}

/* ---------- the Exchange (the Bazaar's lots of citadel items, priced in SEND) ---------- */
export const KIND_ITEM = 4n, SEND = 2n;
/** An item's ledger id: KIND_ITEM << 248 | 4 << 200 | id (SPEC.md "Shared sources"). */
export const ledgerId = (id) => (KIND_ITEM << 248n) | (4n << 200n) | BigInt(id);
/** The citadel item id inside a ledger id, or 0 if it isn't one. */
export function citadelIdOf(tokenId) {
  const t = BigInt(tokenId);
  return t >> 248n === KIND_ITEM && ((t >> 200n) & ((1n << 48n) - 1n)) === 4n ? Number(t & ((1n << 200n) - 1n)) : 0;
}
async function rpc(method, params) {
  const res = await fetch(NETQ() ? '/rpc/testnet' : '/rpc', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await res.json();
  if (j.error) throw new Error(j.error.message || 'The chain said no');
  return j.result;
}
/** Up to 120 open lots of citadel items: [{ id, seller, item (catalogue id), amount, price (wei) }]. */
export async function exchangeLots() {
  const to = await diamond();
  if (!to) return [];
  const E = await ethers(), I = new (E.Interface || E.utils.Interface)(BAZAAR_ABI), out = [];
  let at = 0n;
  for (let page = 0; page < 3; page++) {
    const raw = await rpc('eth_call', [{ to, data: I.encodeFunctionData('bazaarOpenListingsOfKind', [Number(KIND_ITEM), at, 40n]) }, 'latest']);
    const [lots, next] = I.decodeFunctionResult('bazaarOpenListingsOfKind', raw);
    for (const l of lots) { const item = citadelIdOf(l.tokenId); if (item && BigInt(l.currency) === SEND) out.push({ id: BigInt(l.id), seller: l.seller, item, amount: BigInt(l.amount), price: BigInt(l.price) }); }
    if (!lots.length || BigInt(next) <= at) break;
    at = BigInt(next);
  }
  return out;
}
export const exchangeList = (itemId, amount, priceWei) => walletSend(BAZAAR_ABI, 'bazaarListLot', [ledgerId(itemId), BigInt(amount), SEND, BigInt(priceWei)]);
export const exchangeBuy = (lot) => walletSend(BAZAAR_ABI, 'bazaarBuy', [lot.id, lot.price]);
export const exchangeCancel = (lot) => walletSend(BAZAAR_ABI, 'bazaarCancel', [lot.id]);
