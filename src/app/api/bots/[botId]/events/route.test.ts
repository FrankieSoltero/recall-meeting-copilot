/**
 * Tests for the SSE stream route.
 *
 * The handler is called directly with constructed `Request`s — no HTTP server —
 * and the response body is drained with a reader guarded by a deadline, so a
 * stream that never produces the expected message fails the test instead of
 * hanging the suite. Only the extracted `startHeartbeat` unit uses fake timers;
 * the route rows stay on real timers because they exercise real stream plumbing.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `dispatch` appends every event to the session log. That write is filesystem
// I/O and irrelevant here, so it is mocked away: these tests must never touch
// the repository's `sessions/` directory.
vi.mock("../../../../../lib/meeting/session-log", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../../../../lib/meeting/session-log")
    >();
  return { ...actual, appendEvent: vi.fn(async () => {}) };
});

import type { MeetingEvent } from "../../../../../lib/recall/events";
import {
  __resetMeetingStore,
  dispatch,
  subscriberCount,
} from "../../../../../lib/meeting/store";
import { GET, HEARTBEAT_MS, startHeartbeat } from "./route";

const BOT_ID = "bot-1";
const URL_FOR_BOT = `http://localhost/api/bots/${BOT_ID}/events`;

/** How long a single `read()` may block before the test is declared failed. */
const READ_DEADLINE_MS = 1_000;

const decoder = new TextDecoder();

function statusEvent(code: string, botId = BOT_ID): MeetingEvent {
  return {
    kind: "status",
    botId,
    code,
    subCode: null,
    updatedAt: "2026-07-30T12:00:00.000Z",
  };
}

/** Invoke the route handler the way Next.js would, with awaited params. */
function callRoute(init?: RequestInit, botId = BOT_ID): Promise<Response> {
  return GET(new Request(URL_FOR_BOT, init), {
    params: Promise.resolve({ botId }),
  });
}

/** One parsed SSE message: its `id:` line as a number and its parsed `data:`. */
type SseMessage = { id: number; data: MeetingEvent };

function parseMessage(raw: string): SseMessage {
  const lines = raw.split("\n");
  const idLine = lines.find((line) => line.startsWith("id: "));
  const dataLine = lines.find((line) => line.startsWith("data: "));
  if (!idLine || !dataLine) throw new Error(`not an SSE message: ${raw}`);
  return {
    id: Number(idLine.slice("id: ".length)),
    data: JSON.parse(dataLine.slice("data: ".length)) as MeetingEvent,
  };
}

/**
 * Read from `reader` until `count` complete SSE messages have arrived.
 *
 * Chunk boundaries are not message boundaries, so the raw bytes are buffered and
 * split on the blank-line terminator. Each `read()` races a deadline: a stream
 * that stalls fails loudly rather than hanging the run.
 */
async function readMessages(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  count: number,
): Promise<SseMessage[]> {
  let buffer = "";
  const messages: SseMessage[] = [];

  while (messages.length < count) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new Error(
                  `timed out after ${READ_DEADLINE_MS}ms waiting for message ` +
                    `${messages.length + 1}/${count}; buffer so far: ${buffer}`,
                ),
              ),
            READ_DEADLINE_MS,
          );
        }),
      ]);
      if (result.done) {
        throw new Error(`stream closed after ${messages.length}/${count}`);
      }
      buffer += decoder.decode(result.value);
    } finally {
      if (timer) clearTimeout(timer);
    }

    const parts = buffer.split("\n\n");
    // The trailing part is whatever has not been terminated yet.
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      if (part.trim().length === 0 || part.startsWith(":")) continue;
      messages.push(parseMessage(part));
    }
  }

  return messages;
}

/** Readers opened by a test, closed in `afterEach` so no stream is left live. */
const openReaders: ReadableStreamDefaultReader<Uint8Array>[] = [];

async function openStream(init?: RequestInit): Promise<{
  response: Response;
  reader: ReadableStreamDefaultReader<Uint8Array>;
}> {
  const response = await callRoute(init);
  if (!response.body) throw new Error("route returned a response with no body");
  const reader = response.body.getReader();
  openReaders.push(reader);
  return { response, reader };
}

beforeEach(() => {
  __resetMeetingStore();
});

afterEach(async () => {
  // Cancelling releases the route's subscription and heartbeat interval; an
  // orphaned interval would otherwise keep the test process alive.
  await Promise.all(openReaders.splice(0).map((reader) => reader.cancel()));
  __resetMeetingStore();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("GET /api/bots/:botId/events", () => {
  it("replays the existing events on connect as ids 0..n", async () => {
    const events = [
      statusEvent("joining_call"),
      statusEvent("in_call_recording"),
      statusEvent("call_ended"),
    ];
    for (const event of events) dispatch(BOT_ID, event);

    const { response, reader } = await openStream();

    expect(response.headers.get("content-type")).toContain(
      "text/event-stream",
    );
    const messages = await readMessages(reader, 3);
    expect(messages.map((message) => message.id)).toEqual([0, 1, 2]);
    expect(messages.map((message) => message.data)).toEqual(events);
  });

  it("resumes after Last-Event-ID, starting the replay at the next id", async () => {
    dispatch(BOT_ID, statusEvent("joining_call"));
    dispatch(BOT_ID, statusEvent("in_call_recording"));
    dispatch(BOT_ID, statusEvent("call_ended"));

    const { reader } = await openStream({ headers: { "Last-Event-ID": "1" } });

    const [first] = await readMessages(reader, 1);
    expect(first.id).toBe(2);
    expect(first.data).toEqual(statusEvent("call_ended"));
  });

  it("pushes events dispatched after the connection with the next id", async () => {
    dispatch(BOT_ID, statusEvent("joining_call"));

    const { reader } = await openStream();
    const [replayed] = await readMessages(reader, 1);
    expect(replayed.id).toBe(0);

    const live = statusEvent("in_call_recording");
    dispatch(BOT_ID, live);

    const [pushed] = await readMessages(reader, 1);
    expect(pushed.id).toBe(1);
    expect(pushed.data).toEqual(live);
  });

  it("unsubscribes when the client disconnects", async () => {
    dispatch(BOT_ID, statusEvent("joining_call"));
    const before = subscriberCount(BOT_ID);

    const abort = new AbortController();
    const { reader } = await openStream({ signal: abort.signal });
    await readMessages(reader, 1);
    expect(subscriberCount(BOT_ID)).toBe(before + 1);

    abort.abort();
    // Let the abort event and the stream teardown settle.
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(subscriberCount(BOT_ID)).toBe(before);
  });
});

describe("startHeartbeat", () => {
  it("writes one :hb per interval and stops when disposed", () => {
    vi.useFakeTimers();
    expect(HEARTBEAT_MS).toBe(15_000);

    const enqueue = vi.fn();
    const controller = {
      enqueue,
    } as unknown as ReadableStreamDefaultController<Uint8Array>;

    const stop = startHeartbeat(controller);
    expect(enqueue).not.toHaveBeenCalled();

    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(decoder.decode(enqueue.mock.calls[0][0] as Uint8Array)).toBe(
      ":hb\n\n",
    );

    stop();
    vi.advanceTimersByTime(HEARTBEAT_MS * 3);
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
});
