// The fight stance on the islands (G, gamepad L3, the touch kit's 🥊): the Kingdom Realm's fight (combat/: combos,
// a charged skill, the guard and its parry, rolls through blows, lock-on, spells) on the Universe's islands, with your
// Sendling's own hand pieces as its weapons (combat/weapons.js heldArms: a sword cuts, a hammer slams, a wand casts),
// and three sparring buddies popped up before you to try it on: two training dummies and a sparring dummy that swings
// back (parry it, roll through it, take a hit). G again puts it all away; so does a ride, a swim, a match or the sea.
//
//   const stance = createStance({ meta, hud, layer });
//   stance.toggle()     on or off;  stance.on   true while it's up;  stance.update(onFoot)   every frame
import { SEE } from "../vr/see.js";
import { heldArms } from "./combat/weapons.js";
import { toast } from "../ui.js";

export function createStance({ meta, hud = null, layer }) {
  let combat = null, starting = null, on = false;
  const { player, avatar } = meta;

  /** Where the buddies stand: in a fan 3–4 m before you, on open ground about your height (skipped where it isn't). */
  function buddies(space) {
    const yaw = player.yaw, out = [];
    for (const [type, side, d] of [["dummy", -0.55, 3.2], ["sparring", 0, 3.8], ["dummy_light", 0.55, 3.2]]) {
      const a = yaw + side, x = player.pos.x + Math.sin(a) * d, z = player.pos.z + Math.cos(a) * d;
      const g = space.groundAt(x, z, player.pos.y + 1.5);
      if (Math.abs(g - player.pos.y) > 0.6 || !space.free(x, z, 0.5, g)) continue;
      out.push({ type, at: [x, z], y: g, face: Math.atan2(player.pos.x - x, player.pos.z - z) });
    }
    return out;
  }

  async function start() {
    const { installCombat, islandSpace } = await import("./combat/index.js");
    if (!on) return;
    const space = islandSpace(meta);
    const loadout = heldArms(avatar.holding?.("R"), avatar.holding?.("L"));
    combat = await installCombat({ meta, hud, layer, space, loadout, selfDrive: true });
    if (!on) return stop();
    for (const b of buddies(space)) {
      combat.foes.spawn(b);
      meta.fx?.warp?.(b.at[0], space.groundAt(b.at[0], b.at[1], player.pos.y + 1.5), b.at[1], "#ff4a8a");
    }
    const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
    toast(SEE.on ? "Fight stance: swing and hit it with your weapon, hold it across you to guard · G puts it away" : touch ? "Fight stance: ⚔ swings (hold it for your skill), 🛡 guards, 🌀 rolls · 🥊 puts it away" : "Fight stance: click or J swings (hold to charge your skill), F guards, Q rolls · G to put it away", { ms: 3600 });
  }
  function stop() {
    combat?.dispose();
    combat = null;
  }
  return {
    get on() {
      return on;
    },
    get combat() {
      return combat;
    },
    /** The stance on or off; resolves once it's up (or down). */
    toggle(want = !on) {
      if (want === on) return starting ?? Promise.resolve(combat);
      on = want;
      if (!on) return (stop(), Promise.resolve(null));
      starting = start()
        .catch((e) => (console.error("the fight stance could not start", e), (on = false), stop()))
        .finally(() => (starting = null));
      return starting;
    },
    /** Every frame: off the islands' feet (a ride, a swim, a match, a land) the stance is put away. */
    update(onFoot) {
      if (on && !onFoot && !player.state.frozen) this.toggle(false);
    },
    /** What you hold changed (the wardrobe): the fight takes the new pieces. */
    rearm() {
      if (combat) combat.wield?.(heldArms(avatar.holding?.("R"), avatar.holding?.("L")));
    },
  };
}
