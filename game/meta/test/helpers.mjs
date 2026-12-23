/**
 * Test helpers for game/meta: fake sockets with ws's shape, stub sessions and facts, a moveable
 * clock, a temporary store, and a stub Anthropic client (no network, ever).
 */
import Anthropic from "@anthropic-ai/sdk";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createProgress } from "../progress.mjs";
import { openStore } from "../store.mjs";

export function tmpDir(prefix = "meta-test-") {
  return mkdtempSync(path.join(process.env.SEND_META_TEST_TMP ?? os.tmpdir(), prefix));
}

export function clockAt(t0 = Date.UTC(2026, 9, 29, 12)) {
  let t = t0;
  const clock = () => t;
  clock.advance = (ms) => (t += ms);
  return clock;
}

/** A store and progress in a fresh folder: { db, progress, dir, close }. */
export function store(clock) {
  const dir = tmpDir();
  const db = openStore(dir);
  return { dir, db, progress: createProgress({ db, clock }), close: () => (db.close(), rmSync(dir, { recursive: true, force: true })) };
}

/** A socket with ws's shape that records what it was sent. */
export function fakeSocket() {
  const handlers = {};
  const ws = {
    readyState: 1,
    bufferedAmount: 0,
    sent: [],
    pings: 0,
    closed: null,
    terminated: false,
    send(text) {
      this.sent.push(JSON.parse(text));
    },
    on(ev, fn) {
      (handlers[ev] ??= []).push(fn);
    },
    emit(ev, ...a) {
      for (const fn of handlers[ev] ?? []) fn(...a);
    },
    ping() {
      this.pings++;
    },
    close(code, reason) {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.closed = { code, reason };
      this.emit("close", code, reason);
    },
    terminate() {
      this.terminated = true;
      this.readyState = 3;
      this.emit("close", 1006, "");
    },
    /** Sends a frame from the client. */
    msg(obj) {
      this.emit("message", Buffer.from(typeof obj === "string" ? obj : JSON.stringify(obj)), false);
    },
    of(t) {
      return this.sent.filter((m) => m.t === t);
    },
    last(t) {
      return this.of(t).at(-1);
    },
    clear() {
      this.sent.length = 0;
    },
  };
  return ws;
}

/** Sessions by cookie: `rh_local=<account>` resolves to that Send ID (0 for none). */
export function fakeSessions() {
  return {
    current(req) {
      const m = /rh_local=(\w+)/.exec(req?.headers?.cookie ?? "");
      return m ? { token: m[1], account: Number(m[1]) || 0, wallet: null } : null;
    },
    async accountFor(s) {
      return s?.account ?? 0;
    },
    async isModeratorSession() {
      return false;
    },
  };
}
export const reqAs = (account) => ({ headers: account ? { cookie: `rh_local=${account}` } : {} });

/** Facts with knobs: standing, moderators, power and loadouts per Send ID. */
export function fakeFacts({ readOnly = [], banned = [], moderators = [], power = {}, loadouts = {} } = {}) {
  const calls = { loadouts: 0 };
  return {
    calls,
    standing: async (a) => ({ readOnly: readOnly.includes(a), banned: banned.includes(a), known: true }),
    name: async (a) => (a ? `@player${a}` : "Guest"),
    power: async (a) => power[a] ?? { points: 100 * a, level: 1 + a },
    async loadouts(accounts) {
      calls.loadouts++;
      return new Map(accounts.map((a) => [a, loadouts[a] ?? {}]));
    },
    forget() {},
    isModerator: async (s) => moderators.includes(s?.account),
    isOwnerSession: async () => false,
    season: async () => ({ live: false }),
  };
}

/**
 * A stub Anthropic client. `script` is a list of rounds, one per stream() call:
 *   { text: ["a", "b"], stop: "end_turn" | "tool_use" | "refusal" | "max_tokens", tools: [{ id, name, input }], fallback: true }
 *   { error: Error }
 * It records every request's params (deep copies) in `calls`.
 */
export function stubClient(script) {
  const calls = [];
  let i = 0;
  const client = {
    apiKey: "stub-not-a-key",
    calls,
    beta: {
      messages: {
        stream(params, opts) {
          calls.push(JSON.parse(JSON.stringify(params)));
          const r = script[Math.min(i++, script.length - 1)];
          const events = [];
          const content = [];
          if (!r.error) {
            if (r.fallback) content.push({ type: "thinking", thinking: "", signature: "x" }, { type: "fallback", from: { model: "claude-opus-5-5" }, to: { model: "claude-opus-5" } });
            for (const t of r.text ?? []) events.push({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } });
            if (r.text?.length) content.push({ type: "text", text: r.text.join("") });
            for (const tu of r.tools ?? []) content.push({ type: "tool_use", id: tu.id, name: tu.name, input: tu.input });
          }
          return {
            async *[Symbol.asyncIterator]() {
              if (r.error) throw r.error;
              for (const e of events) {
                if (opts?.signal?.aborted) throw new Anthropic.APIUserAbortError();
                yield e;
              }
            },
            async finalMessage() {
              if (r.error) throw r.error;
              return { role: "assistant", content, stop_reason: r.stop ?? "end_turn", usage: { input_tokens: 1, output_tokens: 1 } };
            },
          };
        },
      },
    },
  };
  return client;
}
export const rateLimitError = () => new Anthropic.RateLimitError(429, { type: "error", error: { type: "rate_limit_error" } }, "rate limited", new Headers());
export const overloadedError = () => new Anthropic.InternalServerError(529, { type: "error", error: { type: "overloaded_error" } }, "overloaded", new Headers());
export const authError = () => new Anthropic.AuthenticationError(401, { type: "error", error: { type: "authentication_error" } }, "bad key", new Headers());

/** Collects SSE `data:` events from a fetch Response. */
export async function sse(res) {
  const text = await res.text();
  return text
    .split("\n\n")
    .filter((b) => b.startsWith("data: "))
    .map((b) => JSON.parse(b.slice(6)));
}
