// Your VR choices, kept in this browser (localStorage "send.vr"): Settings → VR view, and the same card on every
// game's own page (card.js). Pure but for the storage, so the tests read it too.
const KEY = "send.vr", NOW = 3; // (NOW: which defaults they were kept with)

/** Each choice: its values (the first is the default), and the words on its buttons. */
export const CHOICES = {
  offer: { label: "Enter VR button", tip: "Show the Enter VR button when a headset is here", values: [["on", "Shown"], ["off", "Hidden"]] },
  view: { label: "View from", tip: "Your Sendling's own eyes, or just behind it", values: [["eyes", "Your eyes"], ["behind", "Behind you"]] },
  turn: { label: "Turning", tip: "How the right stick turns you", values: [["smooth", "Smooth"], ["snap", "In steps"]] },
  tilt: { label: "Look up and down", tip: "The right stick pushed up looks up, or down if you flip it; off, only your own head does", values: [["on", "On"], ["flip", "Flipped"], ["off", "Off"]] },
  tunnel: { label: "Comfort", tip: "Darkens the edges of your view while you move fast", values: [["low", "A little"], ["high", "More"], ["off", "Off"]] },
  hand: { label: "Main hand", tip: "The hand that aims, points and grabs", values: [["right", "Right"], ["left", "Left"]] },
  arms: { label: "Use your arms", tip: "Swing, toss, throw and bowl with your own arms; pull with the grips to climb", values: [["on", "On"], ["off", "Off"]] },
  buzz: { label: "Buzz in your hands", tip: "What you touch, hit and ride, felt in your controllers", values: [["on", "On"], ["soft", "Softer"], ["off", "Off"]] },
  lean: { label: "Ride with your body", tip: "Lean to carve, crouch to go faster, spring up to jump", values: [["boards", "Boards and skis"], ["all", "Wheels too"], ["off", "Off"]] },
};

export const DEFAULTS = Object.fromEntries(Object.entries(CHOICES).map(([k, c]) => [k, c.values[0][0]]));

/** Whatever was stored, as a whole set of valid choices. */
export function clean(o) {
  const out = { ...DEFAULTS };
  // (turning in steps was the default once, and was kept beside whatever else you chose: it wasn't your choice. Nor was no
  // leaning, before boards were ridden so; whoever had it on leaned on everything)
  if (o?.kept && o.kept < 2) o = { ...o, turn: undefined };
  if (o?.kept && o.kept < 3) o = { ...o, lean: o.lean === "on" ? "all" : undefined };
  for (const k in CHOICES) if (CHOICES[k].values.some(([v]) => v === o?.[k])) out[k] = o[k];
  return out;
}

const read = () => {
  try {
    return clean({ kept: 1, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") });
  } catch {
    return { ...DEFAULTS };
  }
};

/**
 * How this browser is to draw both your eyes at once (pair.js): "kept", on two sheets of ours that go out on the plain surface
 * every headset's browser has; "layers", on the headset's own two sheets; "off", one eye after the other. It's the first, but
 * where it's told something else: localStorage "send.vr.two" ("on" is "layers"). A Quest 3 that had drawn on its own two sheets
 * ended every later visit in the moment it began, on every page, until its browser was closed (the owner's, 2026-12-29).
 */
export const bothEyes = () => {
  try {
    const told = localStorage.getItem("send.vr.two");
    return told === "on" || told === "layers" ? "layers" : told === "off" ? "off" : "kept";
  } catch {
    return "off"; // (where nothing's kept it can't be on trial either)
  }
};

/** Your choices now. */
export const VP = read();
const heard = new Set();
export function setPref(k, v) {
  Object.assign(VP, clean({ ...VP, [k]: v }));
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...VP, kept: NOW }));
  } catch {}
  for (const fn of heard) fn(k, VP[k]);
}
/** fn(name, value) on every change; returns the way to stop. */
export const onPref = (fn) => (heard.add(fn), () => heard.delete(fn));
