// One server per save. <save>/server.lock holds "<pid> <boot>" of the server that has the save (<boot>: when this Mac
// started, in seconds: a lock from before a restart is stale even if its pid is in use again). A second server on the same
// save (on sendy.gg, the next build started beside the live one: game/ops/live-switch.sh) gets through its slow start
// first (the imports, the artifacts), then stands by here until the first one has stopped, and takes the save over:
// the journal it replays is then all of it, and the handover takes only the replay (seconds), not the whole start.
import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const lockOf = (save) => path.join(save, "server.lock");

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM"; // (someone else's process: alive all the same)
  }
};
/** When this Mac started (s), or null when it can't be told. */
export function bootTime() {
  try {
    return Math.round(Date.now() / 1000 - os.uptime());
  } catch {
    return null;
  }
}
const lockText = (pid) => `${pid} ${bootTime() ?? ""}`.trim() + "\n";
const read = (f) => {
  try {
    const [pid, boot] = readFileSync(f, "utf8").trim().split(/\s+/).map((v) => Number.parseInt(v, 10));
    return { pid, boot };
  } catch {
    return { pid: NaN, boot: NaN };
  }
};
const holderOf = (f) => read(f).pid;
// a lock taken before this Mac last started is nobody's (its pid may be another process's now)
const fromEarlierBoot = (boot) => {
  const now = bootTime();
  return Number.isFinite(boot) && now !== null && Math.abs(now - boot) > 120;
};

/**
 * Takes `save` for this process, waiting while a live server has it. A save that doesn't exist yet is nobody's (the
 * caller takes it once it has made it: call again). onWait(pid) is called once, when it starts waiting.
 * @returns true once the save is this process's, false for a save that doesn't exist yet
 */
export async function holdSave(save, { pid = process.pid, onWait = () => {}, every = 100 } = {}) {
  if (!existsSync(save)) return false;
  const f = lockOf(save);
  let said = false;
  for (;;) {
    try {
      writeFileSync(f, lockText(pid), { flag: "wx", mode: 0o600 });
      return true;
    } catch (e) {
      if (e.code === "ENOENT") {
        if (!existsSync(save)) return false; // (set aside under us: a reset; the caller takes the new one it makes)
        continue;
      }
      if (e.code !== "EEXIST") throw e;
    }
    const { pid: holder, boot } = read(f);
    if (holder === pid && !fromEarlierBoot(boot)) return true;
    // a holder that has died (a crash leaves its lock) or from before a restart; a lock with no pid in it yet is one
    // being written, unless it's old
    let stale = holder > 0 ? fromEarlierBoot(boot) || !alive(holder) : false;
    if (!(holder > 0)) {
      try {
        stale = Date.now() - statSync(f).mtimeMs > 5000;
      } catch {
        stale = true; // (gone already)
      }
    }
    if (stale) {
      try {
        unlinkSync(f);
      } catch {}
      continue;
    }
    if (!said) {
      said = true;
      onWait(holder);
    }
    await new Promise((r) => setTimeout(r, every));
  }
}

/** Gives the save up, if it is this process's (never another's lock). */
export function releaseSave(save, pid = process.pid) {
  const f = lockOf(save);
  if (holderOf(f) !== pid) return;
  try {
    unlinkSync(f);
  } catch {}
}
