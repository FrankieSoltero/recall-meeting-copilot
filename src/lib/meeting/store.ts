/**
 * In-memory event store for live meetings, with per-bot pub/sub.
 *
 * One session per bot holds three things: the ordered event log (the source of
 * truth for SSE replay), the reduced `MeetingState` (what the UI renders), and
 * the set of live subscribers (the SSE connections). `dispatch` is the single
 * writer: append, reduce, notify, log.
 *
 * The store is a process singleton stashed on `globalThis` because Next.js route
 * handlers are invoked per request against fresh module scopes in dev (and
 * across HMR reloads); a plain module-level `Map` would be silently recreated
 * and lose every open meeting. The stash key `__recallMeetingStore__` and the
 * shape of its entries are a contract shared with the routes that read it.
 *
 * Two durability rules:
 *  - The session log is observability, never a dependency: `appendEvent` is
 *    fire-and-forget and its failures are logged, never propagated to the
 *    webhook that triggered the dispatch.
 *  - A subscriber is untrusted: SSE writers throw once the client disconnects,
 *    so a throwing subscriber is logged and skipped rather than allowed to
 *    abort the dispatch or starve the other subscribers.
 *
 * Scope: single process, memory only. State is lost on restart and is not shared
 * across instances; the JSONL session log is the durable record.
 */

import type { MeetingEvent } from "../recall/events";
import { initialState, reduce } from "./reducer";
import type { MeetingState } from "./types";
import { appendEvent } from "./session-log";

/** Notified on every dispatch with the event and its index in the log. */
export type MeetingSubscriber = (event: MeetingEvent, index: number) => void;

/** Everything the store keeps for one bot. */
export type MeetingSession = {
  /** Every dispatched event, in arrival order. Index === SSE message id. */
  events: MeetingEvent[];
  /** `events` folded through `reduce`, kept up to date on every dispatch. */
  state: MeetingState;
  subscribers: Set<MeetingSubscriber>;
};

/** One row of `listBots()`. */
export type BotSummary = {
  botId: string;
  ended: boolean;
  eventCount: number;
};

declare global {
  // `var` is the only declaration form that contributes a property to
  // `globalThis`; `let`/`const` would not type the stash access below.
  var __recallMeetingStore__: Map<string, MeetingSession> | undefined;
}

/** The process-wide session map, created on first use. */
function store(): Map<string, MeetingSession> {
  globalThis.__recallMeetingStore__ ??= new Map<string, MeetingSession>();
  return globalThis.__recallMeetingStore__;
}

/**
 * The session for `botId`, created empty if this is the first time the bot is
 * seen. Called by both `dispatch` and `subscribe`, so an SSE client may connect
 * before the first webhook arrives without missing later events.
 */
function sessionFor(botId: string): MeetingSession {
  const existing = store().get(botId);
  if (existing) return existing;

  const created: MeetingSession = {
    events: [],
    state: initialState,
    subscribers: new Set(),
  };
  store().set(botId, created);
  return created;
}

/**
 * Record an event for a bot: append it to the log, fold it into the state,
 * notify subscribers, and persist it to the session log.
 *
 * Never throws — neither a failing subscriber nor a failing log write is allowed
 * to reach the caller, because the caller is a webhook handler whose response
 * decides whether Recall retries the delivery.
 */
export function dispatch(botId: string, event: MeetingEvent): void {
  const session = sessionFor(botId);

  const index = session.events.length;
  session.events.push(event);
  session.state = reduce(session.state, event);

  // Iterate a snapshot: a subscriber may unsubscribe (or subscribe) from within
  // its own callback, which would otherwise mutate the set mid-iteration.
  for (const subscriber of [...session.subscribers]) {
    try {
      subscriber(event, index);
    } catch (cause) {
      console.error(`[store] subscriber failed for bot ${botId}`, cause);
    }
  }

  // Fire-and-forget: the log write must not delay or fail ingestion.
  void appendEvent(botId, event).catch((cause: unknown) => {
    console.error(`[store] failed to log event for bot ${botId}`, cause);
  });
}

/** The reduced state for `botId`, or `null` if the bot is unknown. */
export function getState(botId: string): MeetingState | null {
  return store().get(botId)?.state ?? null;
}

/**
 * The bot's events from `fromIndex` onward (all of them by default).
 *
 * Returns a copy, so callers cannot mutate the stored log. Unknown bots and
 * out-of-range indices yield an empty array rather than an error: the SSE route
 * calls this with a client-supplied `Last-Event-ID`.
 */
export function getEvents(botId: string, fromIndex = 0): MeetingEvent[] {
  const session = store().get(botId);
  if (!session) return [];
  return session.events.slice(Math.max(0, fromIndex));
}

/**
 * Subscribe to a bot's future events.
 *
 * @returns an idempotent unsubscribe function; calling it more than once is a
 *          no-op, so a stream that both aborts and closes cannot undercount.
 */
export function subscribe(botId: string, fn: MeetingSubscriber): () => void {
  const session = sessionFor(botId);
  session.subscribers.add(fn);

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    session.subscribers.delete(fn);
  };
}

/** How many subscribers are currently attached to `botId`. */
export function subscriberCount(botId: string): number {
  return store().get(botId)?.subscribers.size ?? 0;
}

/** Summary of every bot the store knows about, in first-seen order. */
export function listBots(): BotSummary[] {
  return [...store().entries()].map(([botId, session]) => ({
    botId,
    ended: session.state.ended,
    eventCount: session.events.length,
  }));
}

/**
 * Drop every session.
 *
 * Test seam only: the store is a `globalThis` singleton, so without this a test
 * file's sessions would leak into the next test. Not used by application code.
 */
export function __resetMeetingStore(): void {
  globalThis.__recallMeetingStore__ = undefined;
}
