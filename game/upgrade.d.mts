// Types for game/upgrade.mjs (cutting an optional module into a practice world in place), for test/practice-upgrade.ts.
export interface PowerKind {
  kind: string;
  base: bigint;
  cap: number;
}
export interface UpgradeWant {
  plan: boolean;
  ids: string[];
}
export interface UpgradeInspection {
  mod: { id: string; facets: string[]; init?: { contract: string; function: string } };
  diamond: string;
  owner: string;
  signer: { from: string | null; how: string };
  facets: { name: string; selectors: string[] }[];
  present: number;
  total: number;
  seed: { id: string } | null;
  kinds: PowerKind[];
}
export interface UpgradeCost {
  txs: number;
  gas: string;
  ms: number;
}
export interface ReplaceEntry {
  id?: string;
  facet: string;
  module?: string;
  reason: string;
  keep?: boolean;
  deployed?: { commit: string; code: string; checked?: { sources: string; changed: string[]; removed?: string[] } }[];
  /** the functions this replace retires, by canonical signature: the cut carries a Remove for exactly these */
  remove?: string[];
}
/** A "removes" entry of lib/replace.json: functions of code lib/world.json no longer has, taken off the diamond. */
export interface RemoveEntry {
  id: string;
  reason: string;
  functions: string[];
  module?: string;
  facets?: string[];
}
/** An "inits" entry of lib/replace.json: an edited initialiser of a module a world already has, acknowledged. */
export interface InitAck {
  module: string;
  reason: string;
  initCode: string;
  initData: string;
}
export interface Upgrade {
  inspect(manifest: any, id: string): Promise<UpgradeInspection>;
  run(value: string): Promise<
    | null
    | { plan: true; ids: string[]; published?: number[]; notHouse?: number[]; unmarked?: number[]; replace?: string[]; remove?: string[]; refused?: { facet?: string; remove?: string; why: string }[]; stale?: { facet: string; why: string }[] }
    | { done: string[]; published?: number[]; marked?: number[]; replaced?: string[]; removed?: string[]; replaceCost?: Record<string, UpgradeCost>; backup?: string | null; cost?: Record<string, UpgradeCost>; total?: UpgradeCost }
  >;
}
export function comparableCode(code: string, immutableReferences?: Record<string, { start: number; length: number }[]>): string;
export function codeHashOf(code: string, immutableReferences?: Record<string, { start: number; length: number }[]>): string;
export function powerKindsOf(id: string, source: string): PowerKind[];
export function parseWant(value: string, world: any, manifest: any): UpgradeWant | null;
export function createUpgrade(o: {
  rpc: (method: string, params?: unknown[]) => Promise<any>;
  send: (tx: { from: string; to?: string; data?: string; value?: string }) => Promise<string>;
  contracts: Record<string, { abi: any; bytecode: string }>;
  world: any;
  accounts: () => string[];
  isVisitor?: (address: string) => boolean;
  save: { dir: string; journal: string; world: string };
  powerSource: string;
  clock?: () => number;
  log?: (message: string) => void;
  artifact?: ((name: string) => Promise<{ deployedBytecode: string; sourceName?: string; immutableReferences?: any }>) | null;
  root?: string;
  replaceList?: { replaces: ReplaceEntry[]; removes?: RemoveEntry[]; inits?: InitAck[] } | null;
  checkStorage?: (args: { root: string; facet: string; rel: string; commit: string; deployed: { commit: string; code: string; checked?: { sources: string; changed: string[] } }; others: Map<string, string | null>; trees: Record<string, unknown>; newStorage?: string[]; removed?: string[] }) => { ok: boolean; problems: string[]; notes?: string[] };
  /** the practice chain's published accounts, on a public world (game/published.mjs); null leaves them alone */
  published?: (() => string[]) | null;
  /**
   * the public game's SendRH.com name rule for a cast member's @handle: why it is refused, or null; throws an error
   * marked `outage: true` when SendRH.com can't be asked (that cast member waits: game/published.mjs, U13)
   */
  handleGuard?: (handle: string) => Promise<string | null> | string | null;
  /** called once, before the first transaction is sent (round 7, H7: server.mjs sets the handle log's mark there) */
  beforeSend?: () => unknown;
}): Upgrade;
export function readPowerSource(root: string): string;
/** The cut, loupe and ownership functions (canonical signatures): no upgrade ever sends a Remove for one of them. */
export const PROTECTED_FUNCTIONS: string[];
/** The facets whose every function is protected the same way. */
export const PROTECTED_FACETS: string[];
