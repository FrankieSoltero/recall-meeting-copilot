import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The store appends every dispatched event to the session log. That write is
// filesystem I/O and is deliberately fire-and-forget, so it is mocked here: the
// tests assert on the call, never on a file.
vi.mock("./session-log", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./session-log")>();
  return { ...actual, appendEvent: vi.fn(async () => {}) };
});

import { appendEvent } from "./session-log";
import {
  __resetMeetingStore,
  dispatch,
  getEvents,
  getState,
  listBots,
  subscribe,
  subscriberCount,
} from "./store";
import type { MeetingEvent } from "../recall/events";

function statusEvent(code: string, botId = "bot-1"): MeetingEvent {
  return {
    kind: "status",
    botId,
    code,
    subCode: null,
    updatedAt: "2026-07-30T12:00:00.000Z",
  };
}

function transcriptEvent(
  text: string,
  start: number,
  botId = "bot-1",
): MeetingEvent {
  return {
    kind: "transcript",
    botId,
    final: true,
    participant: { id: 7, name: "Ada", isHost: true },
    words: [{ text, start, end: start + 1 }],
  };
}

/** Lets the fire-and-forget log write settle so its rejection is observable. */
async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  __resetMeetingStore();
  vi.mocked(appendEvent).mockClear();
});

afterEach(() => {
  __resetMeetingStore();
  vi.restoreAllMocks();
});

describe("dispatch", () => {
  it("creates state from initialState for a new botId and notifies with index 0", () => {
    const seen = vi.fn();
    subscribe("bot-1", seen);
    const event = statusEvent("in_call_recording");

    dispatch("bot-1", event);

    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenCalledWith(event, 0);
    expect(getState("bot-1")).toEqual({
      botId: "bot-1",
      statuses: [{ code: "in_call_recording", subCode: null, updatedAt: "2026-07-30T12:00:00.000Z" }],
      utterances: [],
      partial: null,
      participants: [],
      chat: [],
      talkTimeSeconds: {},
      ended: false,
    });
  });

  it("keeps the singleton on the shared globalThis stash key", () => {
    dispatch("bot-1", statusEvent("joining_call"));

    const stash = (
      globalThis as { __recallMeetingStore__?: Map<string, unknown> }
    ).__recallMeetingStore__;
    expect(stash).toBeInstanceOf(Map);
    expect(stash?.has("bot-1")).toBe(true);
  });

  it("reduces successive events into the running state", () => {
    dispatch("bot-1", transcriptEvent("hello", 1));
    dispatch("bot-1", statusEvent("done"));

    const state = getState("bot-1");
    expect(state?.utterances).toHaveLength(1);
    expect(state?.utterances[0]?.text).toBe("hello");
    expect(state?.ended).toBe(true);
  });
});

describe("getState", () => {
  it("returns null for a bot that was never seen", () => {
    expect(getState("nobody")).toBeNull();
  });
});

describe("getEvents", () => {
  it("returns the events in dispatch order", () => {
    const events = [
      statusEvent("joining_call"),
      transcriptEvent("one", 1),
      transcriptEvent("two", 5),
    ];
    events.forEach((event) => dispatch("bot-1", event));

    expect(getEvents("bot-1")).toEqual(events);
  });

  it("returns only the events at or after fromIndex", () => {
    const events = [
      statusEvent("joining_call"),
      transcriptEvent("one", 1),
      transcriptEvent("two", 5),
    ];
    events.forEach((event) => dispatch("bot-1", event));

    expect(getEvents("bot-1", 2)).toEqual([events[2]]);
    expect(getEvents("bot-1", 3)).toEqual([]);
  });

  it("returns an empty array for an unknown bot", () => {
    expect(getEvents("nobody")).toEqual([]);
  });

  it("returns a copy that cannot mutate the stored log", () => {
    dispatch("bot-1", statusEvent("joining_call"));

    getEvents("bot-1").push(statusEvent("done"));

    expect(getEvents("bot-1")).toHaveLength(1);
  });
});

describe("subscribe / subscriberCount", () => {
  it("stops calling a subscriber after unsubscribe and decrements the count", () => {
    const seen = vi.fn();
    const unsubscribe = subscribe("bot-1", seen);
    expect(subscriberCount("bot-1")).toBe(1);

    unsubscribe();

    expect(subscriberCount("bot-1")).toBe(0);
    dispatch("bot-1", statusEvent("done"));
    expect(seen).not.toHaveBeenCalled();
  });

  it("counts 1 after subscribing twice and unsubscribing once", () => {
    const first = subscribe("bot-1", vi.fn());
    subscribe("bot-1", vi.fn());
    expect(subscriberCount("bot-1")).toBe(2);

    first();

    expect(subscriberCount("bot-1")).toBe(1);
  });

  it("is inert once used: a stale unsubscribe cannot cancel a later resubscribe", () => {
    const seen = vi.fn();
    const stale = subscribe("bot-1", seen);
    stale();
    subscribe("bot-1", seen);

    stale();

    expect(subscriberCount("bot-1")).toBe(1);
    dispatch("bot-1", statusEvent("done"));
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("returns 0 for a bot with no subscribers", () => {
    expect(subscriberCount("nobody")).toBe(0);
  });

  it("isolates a throwing subscriber from the others and from the caller", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    subscribe("bot-1", () => {
      throw new Error("stream closed");
    });
    const healthy = vi.fn();
    subscribe("bot-1", healthy);

    expect(() => dispatch("bot-1", statusEvent("done"))).not.toThrow();

    expect(healthy).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalled();
    expect(getEvents("bot-1")).toHaveLength(1);
  });
});

describe("isolation", () => {
  it("keeps each bot's state, events and subscribers independent", () => {
    const seenA = vi.fn();
    const seenB = vi.fn();
    subscribe("bot-a", seenA);
    subscribe("bot-b", seenB);

    dispatch("bot-a", transcriptEvent("alpha", 1, "bot-a"));
    dispatch("bot-b", statusEvent("done", "bot-b"));

    expect(getState("bot-a")?.utterances).toHaveLength(1);
    expect(getState("bot-a")?.ended).toBe(false);
    expect(getState("bot-b")?.utterances).toHaveLength(0);
    expect(getState("bot-b")?.ended).toBe(true);
    expect(seenA).toHaveBeenCalledTimes(1);
    expect(seenB).toHaveBeenCalledTimes(1);
  });
});

describe("listBots", () => {
  it("reports every known bot with its ended flag and event count", () => {
    dispatch("bot-a", transcriptEvent("alpha", 1, "bot-a"));
    dispatch("bot-a", statusEvent("done", "bot-a"));
    dispatch("bot-b", statusEvent("joining_call", "bot-b"));

    expect(listBots()).toEqual([
      { botId: "bot-a", ended: true, eventCount: 2 },
      { botId: "bot-b", ended: false, eventCount: 1 },
    ]);
  });

  it("is empty before anything is dispatched", () => {
    expect(listBots()).toEqual([]);
  });
});

describe("session log integration", () => {
  it("appends every dispatched event with (botId, event)", () => {
    const event = transcriptEvent("hello", 1);

    dispatch("bot-1", event);

    expect(appendEvent).toHaveBeenCalledTimes(1);
    expect(appendEvent).toHaveBeenCalledWith("bot-1", event);
  });

  it("swallows a log-write failure instead of propagating it", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(appendEvent).mockRejectedValueOnce(new Error("disk full"));

    expect(() => dispatch("bot-1", statusEvent("done"))).not.toThrow();
    await flushMicrotasks();

    expect(getState("bot-1")?.ended).toBe(true);
    expect(error).toHaveBeenCalled();
  });
});
