/**
 * `GET /api/bots/:botId/events` — the browser's live feed for one meeting.
 *
 * Server-Sent Events rather than WebSockets: the stream is one-directional
 * (server → browser), so SSE buys automatic reconnection from `EventSource` for
 * none of the upgrade/ping complexity.
 *
 * The contract the client depends on:
 *  - Every message carries `id: <index>`, where the index is the event's
 *    position in the store's log. `EventSource` echoes the last id it saw back
 *    as `Last-Event-ID` when it reconnects, so a dropped connection resumes at
 *    `Last-Event-ID + 1` with no gap and no duplicates.
 *  - On connect the backlog is replayed first, then live events are pushed. The
 *    replay and the subscription are wired up in the same synchronous turn, so
 *    an event dispatched "between" the two cannot slip through.
 *  - A `:hb` comment every `HEARTBEAT_MS` keeps proxies and load balancers from
 *    reaping an idle connection; comments are ignored by `EventSource`.
 *  - An unknown botId opens an empty stream instead of 404ing: the UI subscribes
 *    as soon as it starts a bot, which can race ahead of the first webhook.
 *
 * Cleanup is the thing that matters here. Every exit path — client abort, reader
 * cancel, a write to a dead controller — runs the same idempotent teardown that
 * unsubscribes from the store and clears the heartbeat interval; leaking either
 * one would leak memory and a timer per reconnect.
 *
 * Auth: deliberately unauthenticated for this demo. Anyone who knows a botId can
 * read that meeting's transcript. This is a ledgered trade-off, not an oversight
 * — a real deployment must gate this route on a session and check ownership of
 * the bot before streaming.
 */

import type { MeetingEvent } from "../../../../../lib/recall/events";
import { getEvents, subscribe } from "../../../../../lib/meeting/store";

/** Never prerender or cache: this route is a per-request live connection. */
export const dynamic = "force-dynamic";

/** Interval between keep-alive comments, in milliseconds. */
export const HEARTBEAT_MS = 15_000;

const encoder = new TextEncoder();

/**
 * Write a `:hb` comment to `controller` every `ms` milliseconds.
 *
 * Extracted from the route so the keep-alive can be tested with fake timers
 * without standing up a stream.
 *
 * The interval stops itself if the controller is already closed (`enqueue`
 * throws once the client is gone), which makes the returned disposer a
 * belt-and-braces guarantee rather than the only defence.
 *
 * @returns an idempotent disposer that clears the interval.
 */
export function startHeartbeat(
  controller: ReadableStreamDefaultController<Uint8Array>,
  ms: number = HEARTBEAT_MS,
): () => void {
  const timer = setInterval(() => {
    try {
      controller.enqueue(encoder.encode(":hb\n\n"));
    } catch {
      // The client vanished between ticks; stop writing to a dead controller.
      clearInterval(timer);
    }
  }, ms);

  // Node only: an idle heartbeat must not by itself hold the event loop open.
  (timer as { unref?: () => void }).unref?.();

  return () => clearInterval(timer);
}

/**
 * The index to start replaying from, given a client's `Last-Event-ID` header.
 *
 * The header is untrusted client input: anything non-numeric (or absent) means
 * "start from the beginning", and a negative id is clamped to 0 so the ids we
 * emit always match the store's real indices.
 */
function resumeIndex(lastEventId: string | null): number {
  if (lastEventId === null) return 0;
  const parsed = Number.parseInt(lastEventId.trim(), 10);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, parsed + 1);
}

/** One SSE message frame: `id:` + `data:` + the blank-line terminator. */
function frame(event: MeetingEvent, index: number): string {
  return `id: ${index}\ndata: ${JSON.stringify(event)}\n\n`;
}

export async function GET(
  req: Request,
  ctx: { params: Promise<{ botId: string }> },
): Promise<Response> {
  const { botId } = await ctx.params;
  const fromIndex = resumeIndex(req.headers.get("last-event-id"));

  let teardown = (): void => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let unsubscribe = (): void => {};
      let stopHeartbeat = (): void => {};

      const cleanup = (): void => {
        if (closed) return;
        closed = true;
        unsubscribe();
        stopHeartbeat();
        req.signal.removeEventListener("abort", cleanup);
        try {
          controller.close();
        } catch {
          // Already closed or errored — nothing left to do.
        }
      };
      teardown = cleanup;

      // The request may already have been aborted while `params` was awaited.
      if (req.signal.aborted) {
        cleanup();
        return;
      }

      const write = (chunk: string): void => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          // The client is gone; releasing the subscription is what matters.
          cleanup();
        }
      };

      // Replay, then subscribe — with no `await` between them, so no dispatch
      // can interleave and be missed.
      const backlog = getEvents(botId, fromIndex);
      let nextIndex = fromIndex;
      backlog.forEach((event, offset) => {
        write(frame(event, fromIndex + offset));
        nextIndex = fromIndex + offset + 1;
      });

      unsubscribe = subscribe(botId, (event, index) => {
        // Defensive: never re-send something the client already has.
        if (index < nextIndex) return;
        nextIndex = index + 1;
        write(frame(event, index));
      });

      stopHeartbeat = startHeartbeat(controller);
      req.signal.addEventListener("abort", cleanup);
    },

    cancel() {
      // The consumer let go of the stream (e.g. the response was discarded).
      teardown();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      // Nothing about this stream may be cached or buffered on the way out.
      "Cache-Control": "no-cache, no-store, no-transform",
      Connection: "keep-alive",
      // Tells nginx-style proxies not to buffer the response.
      "X-Accel-Buffering": "no",
    },
  });
}
