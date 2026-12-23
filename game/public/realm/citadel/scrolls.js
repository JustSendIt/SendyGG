// Warding's scrolls (SPEC.md "Mini-games: Warding"): a contract scroll or a phisher's pitch shows 4 to 6 lines and the
// hero taps the red flags. Every line is a plain, true safety lesson; `why` is shown after the scroll is read. No
// price talk: the flags are about who can take, freeze, mint or trick, never about what a token is worth.
//   red: true  a red flag          topic: approvals, mint, blacklist, support, urgency, seed, links, code, control

export const CONTRACT = [
  { t: 'The owner can mint new tokens at any time, with no limit.', red: true, topic: 'mint', why: 'Unlimited mint authority lets one key dilute every holder.' },
  { t: 'The owner can add any wallet to a blacklist that cannot transfer.', red: true, topic: 'blacklist', why: 'A blacklist can freeze your tokens where they sit.' },
  { t: 'The owner can raise the sell tax as high as 100%.', red: true, topic: 'control', why: 'A tax with no ceiling can trap everyone who holds.' },
  { t: 'The owner can pause all transfers, with no end date.', red: true, topic: 'control', why: 'A pause with no limit can lock holders in for good.' },
  { t: 'One key can upgrade the contract at once, with no delay.', red: true, topic: 'code', why: 'An instant upgrade can swap the rules under you overnight.' },
  { t: 'The source code is not verified.', red: true, topic: 'code', why: 'If you cannot read it, you cannot know what it does.' },
  { t: 'Only wallets on a list may sell.', red: true, topic: 'blacklist', why: 'Anyone can buy, nobody else can leave: a honeypot.' },
  { t: 'The owner can move tokens out of any wallet.', red: true, topic: 'control', why: 'If someone else can move your tokens, they are not really yours.' },
  { t: 'Using it needs an unlimited approval of everything you hold.', red: true, topic: 'approvals', why: 'Approve only what one action needs; unlimited approvals are how wallets get drained.' },
  { t: 'The owner can set the most a wallet may hold to zero.', red: true, topic: 'control', why: 'A limit the owner can drop to zero can stop any wallet from moving.' },
  { t: 'The deployer can take ownership back through a hidden function.', red: true, topic: 'code', why: 'A renounce that can be undone was never a renounce.' },
  { t: 'Trading can be turned off again by the owner after launch.', red: true, topic: 'control', why: 'A switch that can stop trading can strand every holder.' },
  { t: 'The contract can burn tokens from any holder it chooses.', red: true, topic: 'mint', why: 'Burning from others\' wallets is taking, with extra steps.' },
  { t: 'The fee wallet can be changed to any address, with no limit on the fee.', red: true, topic: 'control', why: 'An open-ended fee to a wallet that can change is a tap on your balance.' },
  { t: 'The total supply is fixed when it is deployed.', red: false, topic: 'mint', why: 'A fixed supply cannot be diluted by a key.' },
  { t: 'Ownership has been renounced to a dead address.', red: false, topic: 'control', why: 'Nobody holds the owner powers any more.' },
  { t: 'The source code is verified and public.', red: false, topic: 'code', why: 'Anyone can read exactly what it does.' },
  { t: 'There is no mint function after deployment.', red: false, topic: 'mint', why: 'No key can make more later.' },
  { t: 'Upgrades wait behind a public 48-hour timelock.', red: false, topic: 'code', why: 'A delay gives holders time to see a change coming.' },
  { t: 'Approvals ask only for the amount of this one action.', red: false, topic: 'approvals', why: 'A limited approval caps what can ever be taken.' },
  { t: 'Transfers cannot be paused.', red: false, topic: 'control', why: 'Nobody can freeze the token for everyone.' },
  { t: 'The transfer tax is fixed at 1% and can never be raised.', red: false, topic: 'control', why: 'A capped, fixed tax cannot be turned into a trap.' },
  { t: 'There is no blacklist function.', red: false, topic: 'blacklist', why: 'No key can single out a wallet.' },
  { t: 'The pool\'s liquidity tokens sit in a public time lock.', red: false, topic: 'control', why: 'The liquidity cannot be pulled before the lock ends.' },
  { t: 'Holders can always transfer their own tokens.', red: false, topic: 'control', why: 'Nobody stands between you and your tokens.' },
];

export const PITCH = [
  { t: '"Support here! Send me your 12 words and I\'ll fix your wallet."', red: true, topic: 'seed', why: 'Real support never asks for a seed phrase. Anyone with it owns your wallet.' },
  { t: '"Your wallet closes in 10 minutes unless you verify now."', red: true, topic: 'urgency', why: 'Rush is the phisher\'s favorite tool. Wallets do not expire.' },
  { t: '"Claim your airdrop at sendy-gg.claim-now.io"', red: true, topic: 'links', why: 'A lookalike address. Go to the real site yourself, never through a link.' },
  { t: '"Sign this blank approval to unlock your prize."', red: true, topic: 'approvals', why: 'A signature you do not understand can hand over your tokens.' },
  { t: '"Admins never message first, but I\'m the exception."', red: true, topic: 'support', why: 'There is no exception. A first message from "staff" is a scam.' },
  { t: '"Send me one coin and I\'ll send two straight back."', red: true, topic: 'support', why: 'Doubling offers only ever go one way.' },
  { t: '"Only 3 spots left. Connect in the next 60 seconds!"', red: true, topic: 'urgency', why: 'A countdown is there to stop you thinking.' },
  { t: '"Type your seed phrase into this form to sync."', red: true, topic: 'seed', why: 'Nothing real ever needs your seed phrase typed into a page.' },
  { t: '"Your account is flagged. Restore it at wallet-recovery-desk.com"', red: true, topic: 'links', why: 'A scary message with a link is the oldest trap there is.' },
  { t: '"Install this extension to see your hidden balance."', red: true, topic: 'links', why: 'There is no hidden balance; the extension is the thief.' },
  { t: '"Approve unlimited spending so the bonus pays out by itself."', red: true, topic: 'approvals', why: 'Unlimited approval lets them take everything, any time.' },
  { t: '"Share your screen and I\'ll walk you through it."', red: true, topic: 'support', why: 'A shared screen shows them your phrase, your codes and your wallet.' },
  { t: '"Keep this offer secret: it\'s only for you."', red: true, topic: 'urgency', why: 'Secrecy keeps you from asking someone who would warn you.' },
  { t: '"Your sendy.gg password expired. Reset it from this link."', red: true, topic: 'links', why: 'Reset from the site you open yourself, never from a link someone sent.' },
  { t: 'Real support never asks for your seed phrase or private key.', red: false, topic: 'seed', why: 'True: that rule has no exceptions.' },
  { t: 'A bookmarked link is safer than one in a message.', red: false, topic: 'links', why: 'True: you chose the bookmark, a stranger chose the link.' },
  { t: 'Check an address letter by letter before you sign.', red: false, topic: 'links', why: 'True: lookalikes change one letter.' },
  { t: 'Take your time: a real offer is still there tomorrow.', red: false, topic: 'urgency', why: 'True: only scams need you to hurry.' },
  { t: 'Revoke approvals you no longer use from your wallet.', red: false, topic: 'approvals', why: 'True: an old approval is an open door.' },
  { t: 'Open the site yourself instead of tapping the link.', red: false, topic: 'links', why: 'True: typing it yourself skips the lookalike.' },
  { t: 'Read what a signature asks for before you approve it.', red: false, topic: 'approvals', why: 'True: your wallet shows what you are agreeing to.' },
  { t: 'Ask in the official channel you found by yourself.', red: false, topic: 'support', why: 'True: a channel you found cannot be faked at you.' },
  { t: 'A hardware wallet shows the real address on its own screen.', red: false, topic: 'links', why: 'True: its screen cannot be changed by a web page.' },
  { t: 'Nobody can unlock a wallet for you with your phrase.', red: false, topic: 'seed', why: 'True: anyone who says they can is asking to empty it.' },
];

export const ALL = [...CONTRACT, ...PITCH];

/**
 * One scroll for a tier: 4 lines at tier 1 up to 6 at tier 7+, with 1 to 3 red flags, from one kind (a contract
 * scroll or a phisher's pitch). `rand` is a [0, 1) stream (seeded in the tests).
 */
export function makeScroll(tier = 1, rand = Math.random) {
  const kind = rand() < 0.5 ? 'contract' : 'pitch', pool = kind === 'contract' ? CONTRACT : PITCH;
  const n = Math.min(6, 4 + Math.floor((tier - 1) / 3)), reds = Math.max(1, Math.min(3, 1 + Math.floor(rand() * Math.min(3, 1 + tier / 3))));
  const pick = (list, k) => { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, k); };
  const lines = [...pick(pool.filter((l) => l.red), reds), ...pick(pool.filter((l) => !l.red), n - reds)];
  for (let i = lines.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [lines[i], lines[j]] = [lines[j], lines[i]]; }
  return { kind, title: kind === 'contract' ? 'A contract scroll' : "A stranger's message", lines };
}
/** How well a scroll was read: right flags minus wrong ones, over the red flags (0 to 1). */
export function scrollScore(scroll, flagged) {
  let right = 0, wrong = 0, reds = 0;
  scroll.lines.forEach((l, i) => { if (l.red) reds++; if (flagged.has(i)) { if (l.red) right++; else wrong++; } });
  return reds ? Math.max(0, Math.min(1, (right - wrong) / reds)) : 0;
}
