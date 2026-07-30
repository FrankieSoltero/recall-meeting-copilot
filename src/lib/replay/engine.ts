/**
 * Replay engine: re-runs a recorded JSONL session through the live pipeline.
 *
 * Replay is the demo's no-credentials path. A recorded session is read back with
 * `readSession` and pushed through the very same `dispatch` the webhook handlers
 * use, so the reducer, the SSE stream, the session log and the UI cannot tell a
 * replay from a live meeting — there is no second code path to keep in sync.
 *
 * Three rules shape the design:
 *  - Every event is rewritten to a freshly allocated `replay-<n>` bot id, so a
 *    replay never collides with (or overwrites the log of) the bot that recorded
 *    it. `dispatch` persists to `sessions/replay-<n>.jsonl` on its own.
 *  - Pacing is what makes the demo legible: status changes land immediately (a
 *    lifecycle transition has no dwell time), everything else is spaced by
 *    `REPLAY_INTERVAL_MS` so transcripts and joins arrive at a readable rate.
 *  - Exactly one replay runs at a time. The single slot is claimed
 *    synchronously, before any `await`, so two racing callers cannot both win
 *    it; it is released whenever the loop ends — completed, aborted, or failed.
 *
 * The replay loop is detached: `startReplay` resolves as soon as the id is
 * allocated and the session has loaded, and the caller (an HTTP handler) returns
 * while events continue to stream.
 */

import type { MeetingEvent } from "../recall/events";
import { readSession } from "../meeting/session-log";
import { dispatch } from "../meeting/store";

/** Session replayed when the caller does not name one. */
export const DEFAULT_SESSION_PATH = "fixtures/demo-session.jsonl";

/** Delay before each non-status event. */
export const REPLAY_INTERVAL_MS = 350;

/** Prefix of every allocated replay bot id. */
const REPLAY_BOT_PREFIX = "replay-";

/** `{ botId }` on success; `{ error, botId }` when a replay is already running. */
export type StartReplayResult =
  | { botId: string }
  | { error: "already_running"; botId: string };

/** The in-flight replay, or `null` when the single slot is free. */
type ActiveReplay = { botId: string; controller: AbortController };

/**
 * Module-level, and deliberately so: the counter and the slot are per-process
 * state with a single writer. Unlike the meeting store they are not stashed on
 * `globalThis` — a replay lost to an HMR reload is a dropped demo, not corrupted
 * data, and ids only ever need to be unique within a process lifetime.
 */
let replayCounter = 0;
let active: ActiveReplay | null = null;

/** Raised by `delay` when the replay is aborted mid-wait. */
class ReplayAbortedError extends Error {
  constructor() {
    super("replay aborted");
    this.name = "ReplayAbortedError";
  }
}

/**
 * Resolve after `ms`, or reject as soon as `signal` aborts.
 *
 * Rejecting (rather than resolving late) is what lets an aborted replay stop
 * without waiting out its pending interval, and the timer is always cleared so
 * an aborted replay leaves nothing pending on the event loop.
 */
function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new ReplayAbortedError());
      return;
    }

    const onAbort = () => {
      clearTimeout(timer);
      reject(new ReplayAbortedError());
    };

    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Release the slot, but only if it is still held by `botId`. */
function releaseSlot(botId: string): void {
  if (active?.botId === botId) active = null;
}

/**
 * Push `events` through `dispatch` under `botId` at demo pace.
 *
 * Never throws: this runs detached, so an escaping rejection would surface as an
 * unhandled rejection with no caller to report it to.
 */
async function runReplay(
  botId: string,
  events: MeetingEvent[],
  signal: AbortSignal,
): Promise<void> {
  try {
    for (const event of events) {
      if (signal.aborted) return;
      // Status changes are lifecycle markers, not paced content.
      if (event.kind !== "status") await delay(REPLAY_INTERVAL_MS, signal);
      if (signal.aborted) return;
      dispatch(botId, { ...event, botId });
    }
  } catch (cause) {
    if (cause instanceof ReplayAbortedError) return;
    console.error(`[replay] replay ${botId} failed`, cause);
  } finally {
    releaseSlot(botId);
  }
}

/**
 * Start replaying a recorded session through the live pipeline.
 *
 * @param sessionPath path of the JSONL session to replay; defaults to the
 *        bundled demo fixture. Callers reached from the network MUST validate
 *        this value before passing it — the engine treats it as trusted.
 * @returns the new `replay-<n>` bot id, or `{ error: "already_running" }` with
 *          the in-flight replay's id when the single slot is taken.
 * @throws when the session cannot be read; the slot is released first, so a bad
 *         path never wedges replay for the life of the process.
 */
export async function startReplay(
  sessionPath: string = DEFAULT_SESSION_PATH,
): Promise<StartReplayResult> {
  if (active !== null) {
    return { error: "already_running", botId: active.botId };
  }

  // Claimed before the first `await`: two callers arriving in the same tick must
  // not both see a free slot.
  replayCounter += 1;
  const botId = `${REPLAY_BOT_PREFIX}${replayCounter}`;
  const controller = new AbortController();
  active = { botId, controller };

  let events: MeetingEvent[];
  try {
    events = await readSession(sessionPath);
  } catch (cause) {
    releaseSlot(botId);
    throw cause;
  }

  // Detached on purpose: the HTTP caller returns immediately while the replay
  // continues to stream. `runReplay` never rejects.
  void runReplay(botId, events, controller.signal);

  return { botId };
}

/** The in-flight replay's bot id, or `null` when no replay is running. */
export function activeReplayBotId(): string | null {
  return active?.botId ?? null;
}

/**
 * Abort any in-flight replay and reset id allocation.
 *
 * Test seam only: the counter and the slot are module state that would otherwise
 * leak between tests. Not used by application code.
 */
export function __resetReplayForTests(): void {
  active?.controller.abort();
  active = null;
  replayCounter = 0;
}
