// Types for game/tools/storage-rule.mjs and storage-rule-git.mjs, for test/practice-upgrade.ts.
export class SourceTree {
  constructor(read: (rel: string) => string | null, label: string, list?: (() => string[]) | null);
  read(rel: string): string | null;
  list: (() => string[]) | null;
}
export interface Checked {
  sources: string;
  changed: string[];
  newStorage?: string[];
  /** the functions the replace retires (lib/replace.json's "remove"), sorted: the check passed with exactly these */
  removed?: string[];
}
/** lib/replace.json: the replaces, the retired functions ("removes") and the acknowledged initialiser edits ("inits"). */
export interface ReplaceList {
  replaces: any[];
  removes?: { id: string; reason: string; functions: string[]; module?: string; facets?: string[] }[];
  inits?: { module: string; reason: string; initCode: string; initData: string }[];
}
export function headTree(root: string): SourceTree;
export function sourceOf(root: string, name: string): string | null;
export function closureDigest(tree: SourceTree, rel: string): string;
export function checkReplace(o: { head: SourceTree; base: SourceTree; facet: string; rel: string; others?: Map<string, string | null>; newStorage?: string[]; removed?: string[] }): {
  ok: boolean;
  problems: string[];
  notes: string[];
  checked: Checked;
};
export function verifyChecked(o: {
  root: string;
  facet: string;
  rel: string;
  deployed: { commit: string; code: string; checked?: Checked };
  others?: Map<string, string | null>;
  trees?: Record<string, unknown>;
  newStorage?: string[];
  removed?: string[];
}): { ok: boolean; problems: string[]; notes: string[] };
export function readReplaceList(root: string): ReplaceList;
/** Is `x` a canonical function signature of elementary types and arrays (what "remove" and "removes" may name)? */
export function isFunctionSignature(x: unknown): boolean;
/** The 4-byte selector of a canonical signature, as 0x + 8 lowercase hex digits. */
export function selectorOf(signature: string): string;
export function comparableCode(code: string, immutableReferences?: Record<string, { start: number; length: number }[]>): string;
export function codeHashOf(code: string, immutableReferences?: Record<string, { start: number; length: number }[]>): string;
export function appliedIn(worldFile: string | null | undefined): Set<string>;
export function builtArtifact(root: string): (name: string) => any;
export function skipReason(e: any, d: { commit: string; code: string }, o?: { applied?: Set<string>; built?: (name: string) => any }): string | null;
export function staleRecords(o: { root: string; list?: { replaces: any[] }; head?: SourceTree; applied?: Set<string>; built?: (name: string) => any }): { id: string; facet: string; commit: string; why: string }[];
export function checkList(o: {
  root: string;
  list: { replaces: any[] };
  head?: SourceTree;
  baseOf: (commit: string) => SourceTree;
  others?: Map<string, string | null>;
  applied?: Set<string>;
  built?: (name: string) => any;
  write?: boolean;
  entry?: string | null;
}): { bad: number; lines: string[] };
