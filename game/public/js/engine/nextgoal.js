// The one next goal.
//
// The game counts progress in several places (a level, a daily streak, three daily quests, a pass's tiers), and each
// screen used to speak only for its own. This picks the single thing worth doing next, in one fixed order, so the HUD's
// strip, the Journal and the launch pad can all show the same line. It changes no reward and no rule: it only reads.
//
// The names it uses are the one name each number has everywhere:
//   Level          the number by your name (a Send ID's is the server's Universe XP; a guest's is this page's count)
//   Daily streak   days checked in running (🔥)
//   Daily quests   three a day (🎯)
//   Diamond shards the 💎 you spend (check-ins, quests, chapters, level-ups)
//   Pass rewards   the tiers waiting to be claimed (⚒️)
//
// Pure: the caller hands over what it knows (game/meta/test/shell-fixes.test.mjs).
import { ICON } from "../meta/icons.js";
import { fmtN } from "./fmt.js";

const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);

/**
 * @param {object} s
 * @param {boolean} s.guest         exploring with no account
 * @param {boolean} s.checkedIn     today's check-in is done
 * @param {number}  s.streakNext    the streak day a check-in now would make
 * @param {number}  s.checkInXp     what that check-in pays in XP
 * @param {Array}   s.quests        today's quests: { text, progress, target, xp, done }
 * @param {number}  s.unclaimed     pass tiers reached and not yet claimed
 * @param {number}  s.level         the level by your name
 * @param {number}  s.xpLeft        XP to the next level (null when there is none)
 * @returns {{ kind: string, icon: string, text: string, reward: string | null, quest?: object } | null}
 */
export function pickGoal({ guest = false, checkedIn = true, streakNext = 1, checkInXp = 0, quests = [], unclaimed = 0, level = 1, xpLeft = null } = {}) {
  const quest = quests.find((q) => !q.done);
  const questGoal = quest && { kind: "quest", icon: ICON.quests, text: `${quest.text} (${quest.progress}/${quest.target})`, reward: `+${quest.xp} XP`, quest };
  if (guest) return questGoal || { kind: "signup", icon: ICON.sendid, text: "Sign up free to keep what you earn", reward: null };
  if (!checkedIn) return { kind: "checkin", icon: ICON.checkin, text: `Check in: day ${streakNext} of your streak`, reward: checkInXp ? `+${checkInXp} XP` : null };
  if (unclaimed > 0) return { kind: "pass", icon: ICON.pass, text: `Claim ${unclaimed} pass ${plural(unclaimed, "reward")}`, reward: null };
  if (questGoal) return questGoal;
  if (xpLeft != null && xpLeft > 0) return { kind: "level", icon: ICON.level, text: `Level ${level + 1} in ${fmtN(Math.ceil(xpLeft))} XP`, reward: null };
  return null;
}

/** The goal as one line of words: "🎯 Talk to 2 of the characters (1/2) · +60 XP". */
export const goalLine = (g) => (g ? `${g.icon} ${g.text}${g.reward ? ` · ${g.reward}` : ""}` : "");
