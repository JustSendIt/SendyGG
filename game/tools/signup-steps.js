// Playtest steps (game/tools/playtest.mjs --script, with --title or not: the title shows for a new browser either way):
// signs up a fresh Send ID on the title screen (a unique handle, the two boxes, "Create my Send ID and play") and waits
// for the world. Pair it with --then <page> --then-script <steps> to play on as that Send ID (its cookie and all).
const b = await until(() => [...document.querySelectorAll('.title-screen button')].find((x) => /Sign up free/i.test(x.textContent)), 20000);
if (!b) throw new Error('no sign-up on the title');
await press(b);
const go = await until(() => [...document.querySelectorAll('button')].find((x) => /Create my Send ID/i.test(x.textContent)), 10000);
const handle = document.querySelector('.title-screen input[type=text], .title-screen input:not([type])');
handle.value = `pt${String(Date.now()).slice(-8)}`;
handle.dispatchEvent(new Event('input', { bubbles: true }));
for (const cb of document.querySelectorAll('.title-screen input[type=checkbox]')) { cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); }
await press(go);
await until(() => window.meta && window.meta.player, 60000);
await sleep(2500);
const skip = [...document.querySelectorAll('button')].find((x) => /^Skip$/.test(x.textContent.trim()));
if (skip) skip.click(); // (the story's first box)
return { handle: handle.value, err: document.querySelector('.rh-err')?.textContent || null, at: location.pathname };
