// The editor's undo and redo (editor.js): the world as it was before each change, the last 60 of them. Pure, so the
// tests walk it (kit-brain.test.mjs: the walkthrough's changes, undone and redone).
//
//   const U = createUndo()
//   U.record(before)      before a change: the world as it was (a document, kept as JSON)
//   U.undo(now) → doc     the world before the last change (now goes on the redo side), or null
//   U.redo(now) → doc     the change again, or null
export function createUndo(limit = 60) {
  const undos = [], redos = [];
  return {
    record(before) {
      undos.push(JSON.stringify(before));
      if (undos.length > limit) undos.shift();
      redos.length = 0;
    },
    undo(now) {
      if (!undos.length) return null;
      redos.push(JSON.stringify(now));
      return JSON.parse(undos.pop());
    },
    redo(now) {
      if (!redos.length) return null;
      undos.push(JSON.stringify(now));
      return JSON.parse(redos.pop());
    },
    get canUndo() {
      return undos.length > 0;
    },
    get canRedo() {
      return redos.length > 0;
    },
    get size() {
      return undos.length;
    },
  };
}
